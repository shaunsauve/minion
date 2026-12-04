#!/usr/bin/env python3
"""server_questions — E15.29. Which decisions are open right now, computed from the machine.

THIS MODULE FLAGS. IT DOES NOT DECIDE. It reports that a question is open and what the option
set is; the answer is recorded through `server_decisionlog.record_decision()` by whoever
actually chose, with that chooser as `decided_by`. Nothing here picks an option, ranks one,
reads any model's output, or writes to the decision log — docs/EPICS.md § E15.10's
measurements bind unchanged, and this module is deliberately not one of the files allowed to
name the model they bind: see that section and `server_decisionlog.py` for the vocabulary.

COMPUTED LIVE, NEVER STORED, and that is the whole shape. An open question is derived at the
moment it is asked, from the reaper's own rows and tmux's own tables. A `questions.json` would
be the amux `workers list` defect in a new costume — a status field in the server's own
database, still reporting a question answered an hour ago, or missing one raised a minute ago
(docs/EPICS.md § The amux gate: "Any liveness answer this server gives must come from the thing
itself ... never from a cached record of it").

A QUESTION WITH NO SIGNAL BEHIND IT IS NOT RAISED. E15.10's give-up condition is a corpus of
non-decisions, and the cheapest way to build one is a surface that asks "which session wants
attention?" every time anyone looks. A clean repo and a healthy session produce zero questions.

See also:
  iahp-desktop/server/server_decisionlog.py - the recorder an answer goes to; owns the type registry and
                           the refusal § E15.10 requires. This module registers no types.
  iahp-desktop/server/server_reap.py   - relays the reaper's rows; `needing_adjudication` is the candidate
                           set for the quarantine question, never recomputed here.
  iahp-desktop/server/server_sessions.py - inventory() and liveness(), the live session table.
  skills/reap/SKILL.md            - owns merge/delete/escalate, the quarantine option vocabulary.
"""

from __future__ import annotations

import subprocess
import time
from typing import Dict, List, NamedTuple, Optional

import server_decisionlog as dl
import server_reap
import server_sessions

# A session quiet for longer than this is a candidate for the attention question. Deliberately
# generous: the cost of asking too often is a corpus of non-decisions, which E15.10 names as
# fatal, and the cost of asking too rarely is a question raised on the next look.
IDLE_SECONDS = 1800

# skills/reap/SKILL.md's own vocabulary for adjudicating a quarantine branch. Named here because the
# option set has to be stated to be offered; the VERDICT that a branch needs adjudicating is
# still the reaper's, read from its rows.
QUARANTINE_OPTIONS = ("merge", "delete", "escalate")


class Question(NamedTuple):
    """One open decision. `type` is a registered decision type, so an answer can go straight to
    record_decision() without translation. `options` is what the decider picks from — already
    capped for the type. `because` is the live reading that raised it, in the words of whatever
    produced it (a reaper reason, a tmux fact), so a reader can check the question rather than
    trust it."""
    type: str
    subject: str
    options: List[str]
    because: str
    project: Optional[str] = None


def _tmux_sessions() -> List[Dict[str, str]]:
    """Every session with its last-activity epoch, read fresh from tmux. Separate from
    server_sessions.list_panes() because that function captures the pane fields it needs and
    `session_activity` is not one of them; adding it there would change a shape four other
    callers read. No tmux server at all is a population of zero, never an error."""
    proc = subprocess.run(
        ["tmux", "list-sessions", "-F", "#{session_name}\t#{session_activity}"],
        capture_output=True, text=True, check=False,
    )
    if proc.returncode != 0:
        return []
    out = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        name, _, activity = line.partition("\t")
        try:
            out.append({"name": name, "activity": int(activity)})
        except ValueError:
            continue
    return out


def quarantine_questions(projects: List[str]) -> List[Question]:
    """One question per quarantine branch the reaper flags, per project.

    The candidate set is `server_reap.preview()`'s `needing_adjudication` — the script's own
    verdict, relayed. This function does not decide what a quarantine branch is, does not read
    the branch, and does not rank the three options. A project the reaper cannot run against
    (not a repo, unreadable) contributes nothing rather than raising an error: one bad project
    must not make the whole surface unanswerable."""
    out: List[Question] = []
    for project in projects:
        try:
            preview = server_reap.preview(project)
        except Exception:
            continue
        for row in preview.needing_adjudication:
            out.append(Question(
                type=dl.QUARANTINE_ADJUDICATION.name,
                subject=row.branch,
                options=list(QUARANTINE_OPTIONS),
                because=f"the reaper flagged it: {row.reason}",
                project=project,
            ))
    return out


def session_attention_questions(managed_roots: List[str], now: Optional[float] = None) -> List[Question]:
    """At most ONE question: "which of these sessions wants attention", raised only when at least
    one of them shows a real stall signal.

    Two signals, both read from the machine: a session whose pane is dead (tmux still lists the
    session, nothing is running in it), and a session quiet longer than IDLE_SECONDS by tmux's
    own `session_activity`. With neither present the question is not raised at all — a healthy
    fleet produces an empty list, which is the case that fails if this surface is noise.

    The options are the live sessions, capped at the registered type's own maximum. The cap is the
    type's, not this function's invention: accuracy collapses above roughly twenty options,
    which is why the type declares a cap at all (docs/EPICS.md § E15.10)."""
    sessions = server_sessions.inventory(managed_roots)
    if not sessions:
        return []
    names = [s.name for s in sessions]
    activity = {s["name"]: s["activity"] for s in _tmux_sessions()}
    stamp = time.time() if now is None else now

    stalled: List[str] = []
    for name in names:
        live = server_sessions.liveness(name)
        if live.exists and live.pane_alive is False:
            stalled.append(f"{name}: {live.reason}")
            continue
        last = activity.get(name)
        if last is not None and (stamp - last) >= IDLE_SECONDS:
            stalled.append(f"{name}: quiet for {int((stamp - last) // 60)}m")

    if not stalled:
        return []

    cap = dl.SESSION_ATTENTION.max_options
    return [Question(
        type=dl.SESSION_ATTENTION.name,
        subject="which session wants attention",
        options=names[:cap],
        because="; ".join(stalled),
    )]


def open_questions(projects: List[str], managed_roots: List[str]) -> List[Question]:
    """Every open question, computed now. The order is stable (quarantine first, then sessions) so
    a caller rendering it twice gets the same order, but it carries no ranking — nothing here
    says which question matters more, because that judgement is exactly what this part refuses
    to make on the operator's behalf."""
    return quarantine_questions(projects) + session_attention_questions(managed_roots)
