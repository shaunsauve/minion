#!/usr/bin/env python3
"""server_sessions — the pure-logic half of E15.4: inventory the tmux sessions that are
iahp-engaged, read their liveness fresh every time, and gate the one destructive verb
(terminate) behind the same question /reap asks.

The amux lesson this module is built to not repeat (docs/EPICS.md § "The amux gate"):
`amux-rs workers list` reported empty while a worker ran, and `running: true` for a pane
that died at launch. A cached liveness bit is worse than no answer because it arrives with
authority. So every liveness-shaped read here goes to tmux (or the OS process table) on
every call — nothing in this module stores a "last known running" bit anywhere, and
inventory()/liveness()/terminate_check() each shell out to `tmux` themselves rather than
share a snapshot a caller might hold onto past its freshness.

"iahp-engaged" is defined by what is TRUE of a session, not by how it was named: a live
process whose cwd resolves, via tmux's own panes, inside one of the caller's managed
roots. `rtmux`/`tm`/`rtm` (dotfiles `shell.aliases`) are how seats are started today; this
module inventories whatever exists, including a session nothing here ever heard of.

A finding worth recording because it is the whole reason § cwd resolution reads panes and
not sessions: tmux's own `#{session_path}` is the directory a session was CREATED in and
goes stale the moment a pane `cd`s elsewhere — measured on this machine, a session whose
every pane now sits in `.../iahp-private/.claude/worktrees/iahp-private-2` still reports
`session_path` as `/Users/user/src/iahp-private`, the directory it was born in. Only
`pane_current_path`, read per pane, is live.

See also:
  docs/EPICS.md § E15.4             - the spec: inventory, terminate's gate, the three
                                       machine-state proofs this module must satisfy.
  docs/internal/E15-server-design.md §§ 1-2 - stdlib-only / 3.9 floor, flat _shared/,
                                       underscore-vs-hyphen naming this file follows.
  _shared/park-marker.sh            - the park-marker gate terminate_check() consults.
  _shared/classify-dirty.sh         - tracked-vs-ignored-dirt classifier terminate_check()
                                       consults rather than re-deriving.
  _shared/server_reap.py            - the sibling pure-logic module for E15.6; same
                                       "relay/gate, never re-derive" discipline.
  _shared/test-server-sessions.sh   - this module's suite.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Dict, Iterable, List, NamedTuple, Optional, Tuple, Union

_SHARED_DIR = Path(__file__).resolve().parent
_PARK_MARKER_SH = _SHARED_DIR / "park-marker.sh"
_CLASSIFY_DIRTY_SH = _SHARED_DIR / "classify-dirty.sh"

StrPath = Union[str, "os.PathLike[str]"]


class Pane(NamedTuple):
    """One pane row, read fresh from `tmux list-panes -a`. Nothing here is ever cached."""
    session: str
    window_index: str
    pane_index: str
    pid: int
    cwd: str
    dead: bool
    active: bool
    session_created: int


class Session(NamedTuple):
    """One tmux session with at least one pane inside a managed root. `cwd` is the
    representative pane's (active window's active pane, else the first); `panes` carries
    every pane so a caller can see a multi-window spread. `created` is informational only
    — never part of a liveness decision."""
    name: str
    cwd: str
    panes: Tuple[Pane, ...]
    created: int


class Liveness(NamedTuple):
    """liveness()'s answer, always freshly read. `exists` is `tmux has-session`; `pane_alive`
    is a fresh OS-level process check on the resolved pane's pid, `None` only when `exists`
    is False (no pane to ask). `reason` is prose for a human, never parsed by a caller."""
    exists: bool
    pane_alive: Optional[bool]
    reason: str


class Refusal(NamedTuple):
    """terminate_check()'s answer. Never a bare bool — `reason` is why, `evidence` is the
    classify-dirty.sh rows or the park-marker summary line that produced the verdict, so a
    caller can print back exactly what was read rather than a re-derived guess."""
    allowed: bool
    reason: str
    evidence: Tuple[str, ...] = ()


class TerminateResult(NamedTuple):
    """terminate()'s answer: what it actually did. `terminated` is False whenever
    terminate_check() refused — the reason is carried through unchanged."""
    terminated: bool
    session: str
    reason: str


class TmuxUnavailable(RuntimeError):
    """tmux itself could not be asked — binary missing, call timed out, or an unparseable
    response. Distinct from an ordinary "no such session" / "no server running" result,
    which is a normal, meaningful answer and never raises."""


# Order matters: it is the exact order _parse_pane_line splits on. One list shared by the
# format-string builder and the parser so the two can never drift apart.
_PANE_FIELDS = (
    "session_name",
    "window_index",
    "pane_index",
    "pane_pid",
    "pane_current_path",
    "pane_dead",
    "window_active",
    "pane_active",
    "session_created",
)


def _run_tmux(args: List[str], timeout: float = 5.0) -> "subprocess.CompletedProcess[str]":
    """Run one tmux subcommand and hand back the raw CompletedProcess — callers decide what
    a nonzero exit means (often "no such session", a normal answer, never raised here).
    Only a missing binary or a hang raises, because those are not answers at all."""
    try:
        return subprocess.run(
            ["tmux", *args], capture_output=True, text=True, timeout=timeout
        )
    except FileNotFoundError as exc:
        raise TmuxUnavailable(f"tmux is not on PATH: {exc}") from exc
    except subprocess.TimeoutExpired as exc:
        raise TmuxUnavailable(
            f"tmux {' '.join(args)} timed out after {timeout}s"
        ) from exc


def list_panes() -> List[Pane]:
    """Every pane on the machine, read fresh from `tmux list-panes -a`. The one place this
    module talks to tmux's pane table; every other function composes this.

    Resolving cwd here (`pane_current_path`) rather than from `#{session_path}` is the
    module's central decision — see the module docstring for the measured staleness that
    made that the wrong field."""
    fmt = "\t".join(f"#{{{f}}}" for f in _PANE_FIELDS)
    proc = _run_tmux(["list-panes", "-a", "-F", fmt])
    if proc.returncode != 0:
        stderr = (proc.stderr or "").strip().lower()
        # No tmux server running at all is a population of zero sessions, not an error —
        # a fresh machine or one between server restarts must inventory as empty, not raise.
        if "no server running" in stderr or "no such file or directory" in stderr:
            return []
        raise TmuxUnavailable(
            f"tmux list-panes -a failed: {proc.stderr.strip() or '(no stderr)'}"
        )
    panes: List[Pane] = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        fields = line.split("\t")
        if len(fields) != len(_PANE_FIELDS):
            raise TmuxUnavailable(f"unexpected tmux list-panes row shape: {line!r}")
        row: Dict[str, str] = dict(zip(_PANE_FIELDS, fields))
        panes.append(
            Pane(
                session=row["session_name"],
                window_index=row["window_index"],
                pane_index=row["pane_index"],
                pid=int(row["pane_pid"]),
                cwd=row["pane_current_path"],
                dead=row["pane_dead"] == "1",
                active=(row["window_active"] == "1" and row["pane_active"] == "1"),
                session_created=int(row["session_created"]),
            )
        )
    return panes


def _representative(panes: List[Pane]) -> Pane:
    """The pane that stands in for the whole session when one cwd must be picked: the
    active window's active pane, else whichever pane tmux listed first."""
    for p in panes:
        if p.active:
            return p
    return panes[0]


def _group_into_sessions(panes: List[Pane]) -> List[Session]:
    order: List[str] = []
    by_session: Dict[str, List[Pane]] = {}
    for p in panes:
        if p.session not in by_session:
            by_session[p.session] = []
            order.append(p.session)
        by_session[p.session].append(p)
    sessions: List[Session] = []
    for name in order:
        ps = tuple(by_session[name])
        rep = _representative(list(ps))
        sessions.append(Session(name=name, cwd=rep.cwd, panes=ps, created=rep.session_created))
    return sessions


def _is_within(path: Path, root: Path) -> bool:
    """True iff `path` is `root` or a descendant of it — never a string prefix test, which
    would let `~/src/iahp` match `~/src/iahp-private` (and in this repo's own inventory,
    `~/src/iahp` really does sit beside `~/src/iahp-private`)."""
    try:
        resolved = path.resolve()
    except OSError:
        resolved = path
    try:
        resolved.relative_to(root)
        return True
    except ValueError:
        return False


def inventory(managed_roots: Iterable[StrPath]) -> List[Session]:
    """Every live tmux session with at least one pane whose cwd is inside one of
    `managed_roots`. Resolves cwd from tmux's own panes, every call — never from a naming
    convention, and never from a list this module or a caller kept from a previous call.

    A session qualifies if ANY pane's cwd is inside ANY managed root — a multi-window seat
    with one window elsewhere is still an iahp-engaged seat, because each pane is its own
    live process and "a live process whose cwd is inside a managed project" (docs/EPICS.md
    § E15.4) does not require every pane to agree."""
    roots = [Path(r).resolve() for r in managed_roots]
    if not roots:
        return []
    sessions = _group_into_sessions(list_panes())
    return [
        s
        for s in sessions
        if any(_is_within(Path(p.cwd), root) for p in s.panes for root in roots)
    ]


def _pid_alive(pid: int) -> bool:
    """A fresh OS-level check — the "pane's process" half of liveness(), independent of
    whatever tmux itself believes (`pane_dead`). Checked in addition to, not instead of,
    `pane_dead`: tmux's flag can be stale for a brief window right at process exit, and the
    OS table is the ground truth neither this module nor tmux gets to cache."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        # Exists, owned by someone else — still a running process.
        return True
    except OSError:
        return False
    return True


def liveness(session: str) -> Liveness:
    """Read `session`'s liveness from the machine, right now. `exists` is `tmux has-session`.
    `pane_alive` folds together tmux's own `pane_dead` flag and a fresh `kill(pid, 0)` on
    the representative pane's pid — either one saying "dead" is enough, because the amux
    failure mode this module exists to avoid was trusting a single stale-capable source.

    Never consults anything this module or its caller may have cached about `session`
    previously — every call re-runs `has-session` and re-lists panes."""
    proc = _run_tmux(["has-session", "-t", session])
    if proc.returncode != 0:
        return Liveness(exists=False, pane_alive=None, reason="tmux has-session: no such session")

    panes = [p for p in list_panes() if p.session == session]
    if not panes:
        return Liveness(
            exists=True,
            pane_alive=None,
            reason="session exists but tmux reported no panes for it",
        )
    rep = _representative(panes)
    os_alive = _pid_alive(rep.pid)
    if rep.dead or not os_alive:
        return Liveness(
            exists=True,
            pane_alive=False,
            reason=(
                f"pane pid {rep.pid} is not running "
                f"(tmux pane_dead={rep.dead}, os process alive={os_alive})"
            ),
        )
    return Liveness(exists=True, pane_alive=True, reason=f"pane pid {rep.pid} is running")


def _git_dir(path: Path) -> Optional[str]:
    """`git -C path rev-parse --git-dir`, or None when `path` is not inside a git worktree
    at all — in which case there is no tracked state for terminate_check() to protect."""
    proc = subprocess.run(
        ["git", "-C", str(path), "rev-parse", "--git-dir"],
        capture_output=True,
        text=True,
        timeout=5,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _park_marker_summary(path: Path) -> Optional[str]:
    """Shell into `_shared/park-marker.sh` and ask it, in `path`, whether this seat is
    parked — never re-derives the marker format. Returns the one-line summary
    (`park_marker_summary`) when parked, else None. `park-marker.sh` is written to be
    sourced, not executed, so this sources it inside a throwaway bash -c."""
    proc = subprocess.run(
        [
            "bash",
            "-c",
            'cd "$1" && . "$2" && park_marker_present && park_marker_summary',
            "server_sessions",
            str(path),
            str(_PARK_MARKER_SH),
        ],
        capture_output=True,
        text=True,
        timeout=5,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _classify_dirty(path: Path) -> Tuple[Tuple[str, ...], bool]:
    """Shell into `_shared/classify-dirty.sh --repo path` and relay its rows verbatim —
    never re-derives "is this dirt tracked or ignored", which is exactly what that script
    exists to settle. Returns (rows, could_not_verify): `could_not_verify` is True only on
    the script's exit 3 (not a repo / no target ref); rows is every TAB-row it printed,
    regardless of its own stale/novel/unknown verdict per row, because terminate_check()'s
    question is "is there tracked dirt at all", not "is it recoverable"."""
    proc = subprocess.run(
        [str(_CLASSIFY_DIRTY_SH), "--repo", str(path)],
        capture_output=True,
        text=True,
        timeout=10,
    )
    rows = tuple(line for line in proc.stdout.splitlines() if line.strip())
    could_not_verify = proc.returncode == 3
    return rows, could_not_verify


def terminate_check(session: str) -> Refusal:
    """The gate. Refuses when `session`'s seat — any of its panes' distinct cwds that
    resolve to a git worktree — carries a park marker or holds tracked, uncommitted dirt.
    Gitignored build output never counts: classify-dirty.sh's rows come from `git status
    --porcelain`, which already excludes ignored paths, so a nonempty row set is tracked
    dirt by construction, never a build artifact.

    Checks every distinct pane cwd in the session, not just the representative one — a
    multi-window seat with dirty work in a second window is still a seat terminate must
    not destroy. First refusal found wins; evidence carries exactly what was read."""
    proc = _run_tmux(["has-session", "-t", session])
    if proc.returncode != 0:
        return Refusal(allowed=False, reason="no such session", evidence=())

    panes = [p for p in list_panes() if p.session == session]
    if not panes:
        return Refusal(
            allowed=True,
            reason="session exists but tmux reported no panes; nothing to protect",
            evidence=(),
        )

    seen: set = set()
    cwds: List[str] = []
    for p in panes:
        if p.cwd and p.cwd not in seen:
            seen.add(p.cwd)
            cwds.append(p.cwd)

    for cwd in cwds:
        path = Path(cwd)
        if _git_dir(path) is None:
            continue  # not a git worktree: no tracked state this gate protects
        marker = _park_marker_summary(path)
        if marker is not None:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: seat is parked — {marker}",
                evidence=(marker,),
            )
        rows, could_not_verify = _classify_dirty(path)
        if could_not_verify:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: could not verify git state — refusing rather than guessing",
                evidence=rows,
            )
        if rows:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: {len(rows)} tracked path(s) are dirty",
                evidence=rows,
            )

    return Refusal(
        allowed=True,
        reason="no park marker and no tracked dirt in any pane's worktree",
        evidence=(),
    )


def terminate(session: str) -> TerminateResult:
    """Kill `session` only after terminate_check() passes. Never calls `tmux kill-session`
    otherwise — the check runs first, unconditionally, every time."""
    check = terminate_check(session)
    if not check.allowed:
        return TerminateResult(terminated=False, session=session, reason=check.reason)
    proc = _run_tmux(["kill-session", "-t", session])
    if proc.returncode != 0:
        return TerminateResult(
            terminated=False,
            session=session,
            reason=f"tmux kill-session failed: {proc.stderr.strip() or '(no stderr)'}",
        )
    return TerminateResult(terminated=True, session=session, reason="killed")
