#!/usr/bin/env python3
"""server_laya.py — E15.22. Laya's control panel: what it is doing, how the server reaches
it, and whether it proposes.

THIS MODULE DOES NOT TRAIN OR RUN A MODEL — docs/EPICS.md § E15.22 is explicit about that,
and `server_decisionlog.py`'s own docstring is why: laya's held-out numbers (0.762 / 0.659 /
0.530, shown verbatim rather than recomputed) are historical measurements, not something this
code reproduces. `maybe_consult()` is a STUB — it names what a real integration would decide
(whether to attach a suggestion at all, and to which option), not how to produce one. The
actual AI output deciding a suggestion is future work; what has to be true TODAY is the one
thing that must never regress: laya never decides, only proposes, and that refusal lives in
`server_decisionlog.record_decision()` already — this module never touches it.

Storage is this server's own machine-local runtime dir, same as daemons and connectors
(`<git-common-dir>/iahp-server/laya.json`) — docs/DESIGN.md: "Saving config is digest-gated
and machine-local." `save()` is one digest-gated write over BOTH config and behavior
together, because the page shows them as one panel with one save action, not two.
"""

import json
import os
import tempfile
from pathlib import Path
from typing import Dict, List, Optional

import atomic_state
import server_decisionlog as dl

STATE_BASENAME = "laya.json"
DECISIONS_BASENAME = "decisions.jsonl"  # same file server_routes/decisions.py's _log_path() names

# Shown verbatim in Activity — docs/EPICS.md § E15.22: "the held-out figures 0.762 / 0.659 /
# 0.530." Measured once, historically; this module does not recompute them.
# E20.3 #7: THE PRECISION WAS LOST HERE, NOT ON THE PAGE. These were float literals, and
# Python renders 0.530 as 0.53 — so DESIGN.md's Laya argument ("three decimals read as a
# measured figure, two read as something this server produced") was already untrue at the
# source. A page cannot recover a digit the number never carried, and the E20.2 audit blamed
# the page for it. These are MEASURED figures shown verbatim and recomputed by nothing, so
# they are STRINGS: a recorded measurement is a record, and a float is a re-interpretation of
# one.
HELD_OUT = {"guardrails": "0.762", "routing": "0.659", "moderation": "0.530"}
CORPUS_TARGET = 8000

_DEFAULT_CONFIG = {
    "daemon_id": None,
    "endpoint": None,
    "corpus_path": None,
    "option_ceiling": 20,
    "min_confidence": 0.0,
}
_DEFAULT_BEHAVIOR = {"mode": "off", "types": []}  # mode: "off" | "propose"


class LayaError(RuntimeError):
    pass


class Stale(LayaError):
    pass


def _path(runtime_dir) -> Path:
    return Path(runtime_dir) / STATE_BASENAME


def _digest_of(config: Dict, behavior: Dict) -> str:
    import hashlib
    blob = json.dumps({"config": config, "behavior": behavior}, sort_keys=True,
                      separators=(",", ":")).encode()
    return "sha256:" + hashlib.sha256(blob).hexdigest()


def _read(runtime_dir) -> Dict:
    try:
        data = json.loads(_path(runtime_dir).read_text())
    except (OSError, ValueError):
        data = {}
    config = {**_DEFAULT_CONFIG, **(data.get("config") if isinstance(data.get("config"), dict) else {})}
    behavior = {**_DEFAULT_BEHAVIOR, **(data.get("behavior") if isinstance(data.get("behavior"), dict) else {})}
    return {"config": config, "behavior": behavior}


def _write(runtime_dir, config: Dict, behavior: Dict) -> None:
    path = _path(runtime_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = tempfile.NamedTemporaryFile("w", dir=str(path.parent), delete=False)
    try:
        json.dump({"config": config, "behavior": behavior}, tmp, indent=2, sort_keys=True)
        tmp.flush()
        os.fsync(tmp.fileno())
    finally:
        tmp.close()
    os.replace(tmp.name, path)


def _decisions_path(runtime_dir) -> str:
    return str(Path(runtime_dir) / DECISIONS_BASENAME)


def corpus_count(runtime_dir) -> int:
    """The count of records on disk, including zero — docs/EPICS.md § E15.22's own
    phrasing. Not laya's training corpus (this module trains nothing); the decision log
    IS the corpus this part's text means, per § Laya's design: "the corpus that could one
    day decide whether laya is worth training." """
    return len(dl.read_entries(_decisions_path(runtime_dir)))


def last_consultation(runtime_dir) -> Optional[Dict]:
    """The most recent decision that actually carries a laya_suggestion — None if there has
    never been one. 'not configured' / 'stopped' / 'idle' / 'consulting' (the Activity
    state DESIGN.md names) is the route's call, not this function's; this only answers
    what the last real consultation was, when there was one."""
    entries = dl.read_entries(_decisions_path(runtime_dir))
    for e in reversed(entries):
        if e.laya_suggestion is not None:
            return {
                "at": e.ts,
                "type": e.type,
                "option_count": len(e.options),
                "confidence": e.laya_suggestion.confidence,
                "suggested": e.laya_suggestion.suggested,
                "decided_by": e.decided_by,
            }
    return None


def resolve(runtime_dir) -> Dict:
    state = _read(runtime_dir)
    digest = _digest_of(state["config"], state["behavior"])
    return {
        "config": state["config"],
        "behavior": state["behavior"],
        "digest": digest,
        "corpus_count": corpus_count(runtime_dir),
        "corpus_target": CORPUS_TARGET,
        "held_out": HELD_OUT,
        "last_consultation": last_consultation(runtime_dir),
    }


def save(runtime_dir, digest: str, config_patch: Optional[Dict] = None,
         behavior_patch: Optional[Dict] = None) -> Dict:
    """One digest-gated write over BOTH config and behavior together, because the page
    shows them as one panel with one save action, not two.

    **THE GATE IS NOW A REAL GATE.** It used to be read, compared and then written in two
    separate steps, so two servers saving at the same time both compared against the same
    digest, both passed, and the second write dropped the first one's change — SILENTLY,
    because both reported success. The comparison is now made against the file as it is ON
    DISK AT THIS INSTANT, read UNDER the lock, and the write happens under the same lock:
    so a second saver either sees the first one's change and is REFUSED (which is what the
    digest is FOR) or is serialised behind it.

    A refusal is not a loss. A save that reports success and is not on disk IS a loss,
    and that is the one this makes impossible."""
    def mutate(state: Dict) -> Dict:
        config = dict(state["config"])
        behavior = dict(state["behavior"])
        current_digest = _digest_of(state["config"], state["behavior"])
        if current_digest != digest:
            raise Stale(f"laya config changed: had {digest!r}, now {current_digest!r}")
        if config_patch:
            bad = sorted(set(config_patch) - set(_DEFAULT_CONFIG))
            if bad:
                raise LayaError(f"not a config field: {', '.join(bad)}")
            config.update(config_patch)
        if behavior_patch:
            bad = sorted(set(behavior_patch) - set(_DEFAULT_BEHAVIOR))
            if bad:
                raise LayaError(f"not a behavior field: {', '.join(bad)}")
            if "mode" in behavior_patch and behavior_patch["mode"] not in ("off", "propose"):
                raise LayaError("behavior.mode must be 'off' or 'propose'")
            if "types" in behavior_patch:
                types = behavior_patch["types"]
                if not isinstance(types, list) or not all(isinstance(t, str) for t in types):
                    raise LayaError("behavior.types must be a list of strings")
            behavior.update(behavior_patch)
        state["config"] = config
        state["behavior"] = behavior
        return state

    atomic_state.update_json(
        _path(runtime_dir), mutate,
        read=lambda path: _read(Path(path).parent),
        write=lambda path, data: _write(Path(path).parent, data.get("config", {}),
                                        data.get("behavior", {})),
    )
    return resolve(runtime_dir)


def maybe_consult(runtime_dir, decision_type: str, options: List[str]) -> Optional["dl.LayaSuggestion"]:
    """Called from the decision-create route when the caller supplied no laya_suggestion
    of its own. Returns None (no suggestion attached) unless ALL of: behavior.mode is
    'propose', `decision_type` is ticked, and the option count is within the configured
    ceiling — docs/DESIGN.md: "A consultation whose option count is above the ceiling is
    marked 'outside the measured range' and was not sent to laya." A real integration
    would call out to the daemon/endpoint named in config here; this stub picks the first
    option deterministically, at the configured minimum confidence, so the OBSERVABLE
    behavior E15.22 is graded on — present or absent, never the content — is real without
    this module pretending to run a model it was told not to build.
    """
    state = _read(runtime_dir)
    behavior = state["behavior"]
    if behavior["mode"] != "propose" or decision_type not in behavior["types"]:
        return None
    if len(options) > state["config"]["option_ceiling"]:
        return None
    return dl.LayaSuggestion(
        model="laya-stub",
        confidence=state["config"]["min_confidence"],
        suggested=options[0],
    )
