#!/usr/bin/env python3
"""server_decisionlog — the pure-logic half of E15.10: a structured, typed log of the
decisions the server mediates, independently worth having as the evidence of whether the
server is used at all (docs/EPICS.md § "The amux gate"), and — only if the measurements
ever justify it — the corpus that could one day decide whether laya is worth training.

THIS MODULE DOES NOT INTEGRATE laya. docs/EPICS.md § E15.10's own measurements fix its
shape: laya's headline 0.766 is a training-split number above its own teacher's ceiling;
held-out figures are 0.762 / 0.659 / 0.530; base checkpoints sit below the majority-class
baseline; accuracy collapses as the option count grows (Banking77 0.425 vs Jev 0.870);
calibration is poor (ECE 0.213). So: laya may propose and rank, never decide or act, and
this module enforces the sharpest version of that it can — `record_decision()` REFUSES
outright when `decided_by` names laya as the chooser (see `LayaMayNotDecide`). A laya
output may only ride along as a labelled `laya_suggestion` (confidence + what it would have
picked), never as the thing that happened.

THE TWO STRUCTURAL GUARDS, both refusals rather than conventions:

1. **A decision type's option count is capped at registration, not by discipline.**
   `register_decision_type()` raises `TooManyOptions` above 20 — the point docs/EPICS.md §
   E15.10 cites Banking77 (77 options, 0.425 accuracy) collapsing against Jev (few options,
   0.870) to justify. `record_decision()` independently re-checks both the type's own cap
   and the absolute ceiling against the actual option list it was given, so a `DecisionType`
   built by hand instead of through the registration function (bypassing the first check)
   still cannot get a decision recorded under it.
2. **An outcome is attached later, by a separate call, never at decision time.** A decision
   logged with its outcome already known is a prediction wearing a measurement's clothes —
   exactly the overconfidence the 0.213 ECE already shows. `record_decision()` has no
   outcome parameter at all; `complete_decision()` is the only way one is ever attached, and
   most decisions in any real log have none yet — `read_entries()` represents that as
   `outcome=None`, the default and expected shape, not an error state.

STORAGE: append-only JSONL, one event per line, two kinds (`decision`, `outcome`), tied
together by the decision's `id`. Append-only rather than a digest-guarded rewrite (the
pattern `server_apocrypha.py` and T1's config writer use) because nothing here is ever
edited in place — a decision's own fields are immutable once written, and attaching an
outcome is always a NEW line, never a rewrite of the old one. `fcntl.flock` around each
write is still required: two processes appending short lines at once is still a race on
the underlying file object, just not the kind a digest guards against.

Every function takes `log_path` explicitly — no hidden default location and no module-level
mutable path. Pure-logic modules in this codebase do not own a file location (see
`minion-watch/server/server_apocrypha.py`'s per-call `_apocrypha_root()` and `minion-watch/server/server_reap.py`'s
per-call `repo` argument); the part that eventually attaches HTTP decides where the real log
lives, and every test here points at its own scratch fixture.

See also:
  docs/EPICS.md § E15.10              - the measurements that fix this module's shape, the
                                         DONE/PROVEN BY text this module is built to satisfy.
  docs/e15-server-design.md §§ 5, 8   - the HTTP surface and route-module contract this
                                         module's eventual HTTP half will have to follow.
  minion-watch/server/server_reap.py              - quarantine_adjudication's source: skills/reap/SKILL.md §
                                         Quarantine branches' merge/delete/escalate judgement.
  minion-watch/server/server_sessions.py          - session_attention's source: inventory()'s live session
                                         list is exactly the candidate set that decision ranks.
  minion-watch/tests/test-server-decisionlog.sh  - this module's suite.
"""

from __future__ import annotations

import fcntl
import json
import secrets
import threading
import time
from typing import Any, Dict, List, Mapping, NamedTuple, Optional, Sequence, Tuple

# The absolute ceiling docs/EPICS.md § E15.10 cites Banking77/Jev to justify. Not
# configurable: a caller who needs more than 20 options has a different kind of decision
# (or needs to decompose it), not a reason to raise this number.
_MAX_OPTIONS_HARD_CEILING = 20


class DecisionType(NamedTuple):
    """A declared kind of decision the server mediates, built only by
    register_decision_type() (never this constructor directly — nothing enforces that in
    Python, but record_decision() independently re-validates `max_options` regardless of how
    the object reached it, so a hand-built one gains nothing)."""
    name: str
    description: str
    max_options: int


class LayaSuggestion(NamedTuple):
    """A laya output riding along with a human/agent decision — never the decider. `model`
    names what produced it (e.g. "laya-v0"), `confidence` is laya's own number, `suggested`
    is what it would have picked. Carried in the entry as clearly-labelled context, exactly
    docs/EPICS.md § E15.10's "appears with a confidence and is labelled a suggestion"."""
    model: str
    confidence: float
    suggested: str


class Decision(NamedTuple):
    """One decision, read back from the log with its outcome merged in if one has been
    attached. `outcome` is None for the common case — a decision whose result has not been
    observed yet — never a sentinel string, so a caller cannot mistake "pending" for a real
    outcome value by comparing strings."""
    id: str
    type: str
    ts: float
    options: Tuple[str, ...]
    chosen: str
    decided_by: str
    context: Mapping[str, Any]
    laya_suggestion: Optional[LayaSuggestion]
    outcome: Optional[str]
    outcome_ts: Optional[float]
    observed_by: Optional[str]


class TooManyOptions(ValueError):
    """A decision type, or a decision's own option list, exceeds its cap — either the
    type's declared `max_options` or the absolute ceiling of 20, whichever is tighter."""


class UnknownOption(ValueError):
    """`chosen` (or a `laya_suggestion.suggested`) is not a member of `options` — a typed
    decision whose recorded choice is not one of its own options is not a measurement of
    anything."""


class LayaMayNotDecide(ValueError):
    """`decided_by` names laya as the chooser. docs/EPICS.md § E15.10: "laya may propose and
    rank, and may not decide or act." A laya output belongs in `laya_suggestion`, never here."""


class DuplicateDecisionType(ValueError):
    """`register_decision_type()` was called twice for the same name with a DIFFERENT shape
    (description or max_options). Two callers disagreeing about what a decision type means is
    exactly the "two modules claim the same route" collision docs/e15-server-design.md § 8
    treats as a crash, not a coin flip — same principle, applied to decision types instead of
    routes. Re-registering the same name with the IDENTICAL shape is fine and returns the
    existing type, because a module re-imported or re-run should not need to coordinate who
    registers first."""


class NoSuchDecision(LookupError):
    """complete_decision() was given an id no decision record in this log ever used."""


class AlreadyCompleted(RuntimeError):
    """complete_decision() was called twice for the same id. An outcome is observed once;
    a second, different observation is not a correction mechanism this module provides —
    the log is append-only and a decision's outcome does not change after being recorded."""


# name -> DecisionType, in-memory only. Decision types are code-declared vocabulary, the
# same way `_shared/worktree-reap.sh`'s REAP_CODES or a route module's `ERRORS` are — never
# persisted as data, because a type's option-count CAP is a code-level invariant, not
# runtime state a request could edit (the same distrust of "a field that could be wrong"
# that keeps liveness off the registry record everywhere else in this epic).
_TYPES: Dict[str, DecisionType] = {}
_TYPES_LOCK = threading.Lock()


def register_decision_type(name: str, description: str, max_options: int) -> DecisionType:
    """The only sanctioned way to get a DecisionType. Raises TooManyOptions above 20 —
    "the type registry must make a >20-option type impossible to declare" (dispatch for this
    part) — and DuplicateDecisionType if `name` is already registered with a different
    shape. Re-registering the identical shape is idempotent and returns the existing type."""
    if max_options < 1:
        raise TooManyOptions(f"{name!r}: max_options must be at least 1, got {max_options}")
    if max_options > _MAX_OPTIONS_HARD_CEILING:
        raise TooManyOptions(
            f"{name!r}: max_options={max_options} exceeds the ceiling of "
            f"{_MAX_OPTIONS_HARD_CEILING} (docs/EPICS.md § E15.10 — this is where laya "
            f"collapses: Banking77's 77 options score 0.425 against Jev's 0.870)"
        )
    candidate = DecisionType(name=name, description=description, max_options=max_options)
    with _TYPES_LOCK:
        existing = _TYPES.get(name)
        if existing is not None and existing != candidate:
            raise DuplicateDecisionType(
                f"{name!r} is already registered as {existing!r}, which disagrees with "
                f"the new {candidate!r}"
            )
        _TYPES[name] = candidate
    return candidate


def _validate_options(decision_type: DecisionType, options: Sequence[str], chosen: str) -> None:
    # Re-checked here independently of register_decision_type(), so a DecisionType built by
    # hand (bypassing the registration guard) still cannot get a decision recorded under it.
    if decision_type.max_options > _MAX_OPTIONS_HARD_CEILING:
        raise TooManyOptions(
            f"decision type {decision_type.name!r} declares max_options="
            f"{decision_type.max_options}, above the ceiling of {_MAX_OPTIONS_HARD_CEILING} "
            f"— refusing to record under a type that should never have been registered"
        )
    if len(options) > decision_type.max_options:
        raise TooManyOptions(
            f"decision type {decision_type.name!r} caps options at "
            f"{decision_type.max_options}, got {len(options)}"
        )
    if len(options) > _MAX_OPTIONS_HARD_CEILING:
        raise TooManyOptions(
            f"{len(options)} options exceeds the absolute ceiling of "
            f"{_MAX_OPTIONS_HARD_CEILING}"
        )
    if chosen not in options:
        raise UnknownOption(f"chosen={chosen!r} is not in options={list(options)!r}")


def _append_json_line(log_path: str, obj: dict) -> None:
    """Append one JSON object as one line, under an exclusive flock held only for the write
    itself. `a` mode plus flock, not a read-modify-write — this module never rewrites a line
    that already exists."""
    with open(log_path, "a", encoding="utf-8") as f:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        try:
            f.write(json.dumps(obj, sort_keys=True))
            f.write("\n")
            f.flush()
        finally:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)


def record_decision(
    log_path: str,
    decision_type: DecisionType,
    options: Sequence[str],
    chosen: str,
    decided_by: str,
    *,
    context: Optional[Mapping[str, Any]] = None,
    laya_suggestion: Optional[LayaSuggestion] = None,
) -> Decision:
    """Record one decision. No outcome parameter exists — see the module docstring's second
    structural guard; attaching one is complete_decision()'s job, always later.

    Refuses (never logs a malformed entry):
      TooManyOptions    - decision_type's cap, or the absolute ceiling, exceeded.
      UnknownOption     - `chosen` (or laya_suggestion.suggested, if given) not in `options`.
      LayaMayNotDecide  - `decided_by` names laya as the chooser."""
    _validate_options(decision_type, options, chosen)
    if "laya" in decided_by.lower():
        raise LayaMayNotDecide(
            f"decided_by={decided_by!r} names laya as the chooser — laya may propose and "
            f"rank (pass its output via laya_suggestion), never decide (docs/EPICS.md § "
            f"E15.10)"
        )
    if laya_suggestion is not None and laya_suggestion.suggested not in options:
        raise UnknownOption(
            f"laya_suggestion.suggested={laya_suggestion.suggested!r} is not in "
            f"options={list(options)!r}"
        )
    if laya_suggestion is not None and not (0.0 <= laya_suggestion.confidence <= 1.0):
        raise ValueError(
            f"laya_suggestion.confidence={laya_suggestion.confidence!r} must be in [0, 1]"
        )

    decision_id = secrets.token_hex(8)
    ts = time.time()
    row: Dict[str, Any] = {
        "kind": "decision",
        "id": decision_id,
        "type": decision_type.name,
        "ts": ts,
        "options": list(options),
        "chosen": chosen,
        "decided_by": decided_by,
        "context": dict(context or {}),
    }
    if laya_suggestion is not None:
        row["laya_suggestion"] = {
            "model": laya_suggestion.model,
            "confidence": laya_suggestion.confidence,
            "suggested": laya_suggestion.suggested,
        }
    _append_json_line(log_path, row)
    return Decision(
        id=decision_id,
        type=decision_type.name,
        ts=ts,
        options=tuple(options),
        chosen=chosen,
        decided_by=decided_by,
        context=dict(context or {}),
        laya_suggestion=laya_suggestion,
        outcome=None,
        outcome_ts=None,
        observed_by=None,
    )


def complete_decision(log_path: str, decision_id: str, outcome: str, observed_by: str) -> Decision:
    """Attach `outcome` to a previously recorded decision — the ONLY way an outcome ever
    gets attached, and always a new appended line, never a rewrite of the decision's own.

    Raises:
      NoSuchDecision    - no decision record in this log used `decision_id`.
      AlreadyCompleted  - this decision already has an outcome attached."""
    with open(log_path, "a", encoding="utf-8") as f:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        try:
            entries = {d.id: d for d in _read_entries_unlocked(log_path)}
            found = entries.get(decision_id)
            if found is None:
                raise NoSuchDecision(f"no decision with id {decision_id!r} in {log_path}")
            if found.outcome is not None:
                raise AlreadyCompleted(
                    f"decision {decision_id!r} already has outcome {found.outcome!r} "
                    f"(observed by {found.observed_by!r})"
                )
            outcome_ts = time.time()
            f.write(json.dumps(
                {
                    "kind": "outcome",
                    "decision_id": decision_id,
                    "ts": outcome_ts,
                    "outcome": outcome,
                    "observed_by": observed_by,
                },
                sort_keys=True,
            ))
            f.write("\n")
            f.flush()
        finally:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)
    return found._replace(outcome=outcome, outcome_ts=outcome_ts, observed_by=observed_by)


def _read_entries_unlocked(log_path: str) -> List[Decision]:
    """The actual parse, shared by read_entries() and complete_decision()'s own pre-append
    check (which already holds the lock, so it calls this instead of re-entering read_entries()
    and flocking the same file a second time from the same process)."""
    decisions: Dict[str, Dict[str, Any]] = {}
    outcomes: Dict[str, Dict[str, Any]] = {}
    order: List[str] = []
    try:
        with open(log_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                row = json.loads(line)
                if row.get("kind") == "decision":
                    decisions[row["id"]] = row
                    order.append(row["id"])
                elif row.get("kind") == "outcome":
                    # First outcome wins; complete_decision() is what actually prevents a
                    # second one from ever being written for the same id.
                    outcomes.setdefault(row["decision_id"], row)
    except FileNotFoundError:
        return []

    result: List[Decision] = []
    for decision_id in order:
        d = decisions[decision_id]
        o = outcomes.get(decision_id)
        ls = d.get("laya_suggestion")
        result.append(
            Decision(
                id=d["id"],
                type=d["type"],
                ts=d["ts"],
                options=tuple(d["options"]),
                chosen=d["chosen"],
                decided_by=d["decided_by"],
                context=d.get("context", {}),
                laya_suggestion=(
                    LayaSuggestion(
                        model=ls["model"], confidence=ls["confidence"], suggested=ls["suggested"]
                    )
                    if ls
                    else None
                ),
                outcome=o["outcome"] if o else None,
                outcome_ts=o["ts"] if o else None,
                observed_by=o["observed_by"] if o else None,
            )
        )
    return result


def read_entries(log_path: str) -> List[Decision]:
    """Every decision in `log_path`, outcome merged in where one has been attached, in the
    order decisions were recorded. A log that does not exist yet reads as empty, not an
    error — a server that has mediated nothing has an empty, not a missing, history."""
    with open(log_path, "a", encoding="utf-8") as f:
        # Opened 'a' only to get a flock-able handle without racing a concurrent writer's
        # own append; nothing is written here.
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        try:
            return _read_entries_unlocked(log_path)
        finally:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)


def compute_option_counts(entries: Sequence[Decision]) -> Dict[str, int]:
    """Per decision type, the largest option-list size actually recorded — computed from
    the log's own entries, never from a type's declared cap. This is docs/EPICS.md §
    E15.10's PROVEN BY: "the per-type option counts computed from it rather than declared" —
    a measurement of what the log holds, not a restatement of what record_decision() promised
    when it accepted each entry."""
    counts: Dict[str, int] = {}
    for e in entries:
        counts[e.type] = max(counts.get(e.type, 0), len(e.options))
    return counts


def pending(entries: Sequence[Decision]) -> List[Decision]:
    """Every decision with no outcome attached yet — the common case in any real log, not
    an edge case, per the module docstring's second structural guard."""
    return [e for e in entries if e.outcome is None]


# ---------------------------------------------------------------------------------------
# Decision types the server's EXISTING pure-logic modules actually mediate TODAY, grounded
# in landed code rather than invented — see minion-watch/tests/test-server-decisionlog.sh and this
# part's report for what was considered and explicitly excluded (a fixed rule is not a
# decision; a deterministic safety gate is not a judgement call).
# ---------------------------------------------------------------------------------------

QUARANTINE_ADJUDICATION = register_decision_type(
    "quarantine_adjudication",
    "Is a wip/quarantine/* branch's content still applicable, superseded by work already on "
    "the landing branch, or impossible to tell from the repo alone and routed to the user "
    "(skills/reap/SKILL.md § Quarantine branches; server_reap.py's QUARANTINE_CODE)?",
    max_options=3,
)

SESSION_ATTENTION = register_decision_type(
    "session_attention",
    "Which live iahp-engaged tmux session — the exact candidate set server_sessions.py's "
    "inventory() returns — is worth a human's attention right now?",
    max_options=_MAX_OPTIONS_HARD_CEILING,
)
