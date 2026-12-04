#!/usr/bin/env python3
"""server_routes/decisions.py — E15.13's HTTP exposure of E15.10's decision log
(iahp-desktop/server/server_decisionlog.py). Thin on purpose, matching config.py/projects.py: every
real decision (the option-count ceiling, the outcome-is-a-second-call rule, the laya
refusal) lives in server_decisionlog.py; this module only shapes HTTP bodies, maps the
module's own exceptions onto ApiError codes, and decides where the log file on disk
lives (server_decisionlog.py's own docstring: "the part that eventually attaches HTTP
decides where the real log lives").

THREE PROPERTIES THIS MODULE MUST NOT CREATE A WAY AROUND (docs/EPICS.md § E15.10, and
the task that added this file):

1. No `outcome` on creation. record_decision() has no outcome parameter, so even a
   client that SENDS one in the POST /decisions body is refused before the call is
   made — create_decision() checks for the key explicitly rather than relying on
   record_decision()'s signature to reject it with a bare TypeError (which would 500,
   not refuse cleanly). Completion is POST /decisions/<id>/complete, always a new call.
2. laya never decides. decided_by naming laya raises LayaMayNotDecide in the pure
   module; this file maps it to a structured 400 {"error": "laya_may_not_decide"} —
   never a 500 — rather than letting it propagate unhandled. A laya output may still
   ride along as `laya_suggestion` (confidence + what it would have picked), passed
   through unexamined: this module reads none of its fields to make a decision, it only
   validates shape before handing it to record_decision(), which is validation, not a
   gate (docs/EPICS.md § E15.10: 0.659 routing / 0.530 moderation / ECE 0.213 is why
   gating on it is excluded on principle, not by convention).
3. No destructive verb. This module has no DELETE/terminate route, and reads no laya
   field to decide anything (see 2) — so it cannot become the gate § E15.10 excludes.
   iahp-desktop/tests/test-server-routes-decisions.sh's absence check greps server_routes/*.py
   (excluding this file, which is expected to mention laya) for the string "laya" and
   asserts zero hits — the sibling check iahp-desktop/tests/test-server-decisionlog.sh already
   runs over iahp-desktop/server/server_*.py never looks inside server_routes/, so that population
   was incomplete for exactly the files this part adds; this file's suite closes that
   gap for server_routes/ rather than editing the suite it does not own.

THE OPTION-COUNT ROUTE COMPUTES, NEVER DECLARES: GET /decision-types reports each
type's `logged_max_options` from compute_option_counts(read_entries(...)) — a
measurement of what the log holds — alongside `declared_max_options` for contrast, per
docs/EPICS.md § E15.10's PROVEN BY ("computed from it rather than declared").

WHERE THE LOG FILE LIVES: <git-common-dir>/iahp-server/decisions.jsonl, the same
runtime directory iahp_server.py's runtime_dir_for() already mkdirs for the registry
cache before any route module loads (see main() in iahp_server.py) — so this module
adds no mkdir of its own, only the path server_decisionlog.py's explicit `log_path`
argument requires.

See also:
  iahp-desktop/server/server_decisionlog.py       - record_decision()/complete_decision()/
                                         read_entries()/compute_option_counts(); the two
                                         registered types, QUARANTINE_ADJUDICATION and
                                         SESSION_ATTENTION, this module exposes by name.
  iahp-desktop/server/server_routes/projects.py   - the do_rescan()-style precedent for a route
                                         computing a little orchestration glue (here:
                                         the log path) rather than being a bare passthrough.
  docs/e15-server-design.md § 8       - the route-module contract (PART/ROUTES/ERRORS).
  docs/EPICS.md § E15.10              - the measurements and the two structural guards
                                         this file must not create a way around.
"""

from pathlib import Path

import server_decisionlog as dl
import server_laya
import server_registry as sr
from server_config import ApiError

PART = "E15.10"
ERRORS = frozenset({
    "bad_request",
    "not_a_repo",
    "unknown_decision_type",
    "unknown_option",
    "too_many_options",
    "laya_may_not_decide",
    "no_such_decision",
    "already_completed",
})

# The only decision types this server registers today (server_decisionlog.py's own
# module-level register_decision_type() calls, run once at import). Looked up by name
# from the HTTP body rather than re-registering anything here — registration is that
# module's job, not this one's (§ 8: "calling the existing module and adding no logic").
_KNOWN_TYPES = {t.name: t for t in (dl.QUARANTINE_ADJUDICATION, dl.SESSION_ATTENTION)}


def _log_path(req) -> str:
    common = sr.git_common_dir(req.server_repo_root)
    return str(Path(common) / "iahp-server" / "decisions.jsonl")


def _decision_view(d: "dl.Decision") -> dict:
    return {
        "id": d.id,
        "type": d.type,
        "ts": d.ts,
        "options": list(d.options),
        "chosen": d.chosen,
        "decided_by": d.decided_by,
        "context": dict(d.context),
        "laya_suggestion": (
            {
                "model": d.laya_suggestion.model,
                "confidence": d.laya_suggestion.confidence,
                "suggested": d.laya_suggestion.suggested,
            }
            if d.laya_suggestion is not None
            else None
        ),
        "outcome": d.outcome,
        "outcome_ts": d.outcome_ts,
        "observed_by": d.observed_by,
    }


def list_decisions(req):
    entries = dl.read_entries(_log_path(req))
    option_counts = dl.compute_option_counts(entries)  # ALWAYS over the full log,
    # never the filtered view below -- the per-type count is a fact about the log, not
    # about one query's slice of it.

    view = entries
    type_filter = req.query.get("type")
    if type_filter is not None:
        view = [e for e in view if e.type == type_filter]
    if req.query.get("pending") == "true":
        view = dl.pending(view)

    return 200, {
        "decisions": [_decision_view(e) for e in view],
        "option_counts": option_counts,
    }


def get_decision(req, id):
    for e in dl.read_entries(_log_path(req)):
        if e.id == id:
            return 200, _decision_view(e)
    raise ApiError("no_such_decision", f"no such decision: {id}")


def create_decision(req):
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")

    # GUARD 1: an outcome attached at creation is a prediction wearing a measurement's
    # clothes (server_decisionlog.py's own docstring). record_decision() has no outcome
    # parameter at all, so passing one through as a stray kwarg would just TypeError into
    # a 500 -- refused here, explicitly and by name, instead.
    if "outcome" in body:
        raise ApiError(
            "bad_request",
            "'outcome' is not accepted on creation -- it is a prediction, not an "
            "outcome; attach one later via POST /decisions/<id>/complete",
        )

    type_name = body.get("type")
    decision_type = _KNOWN_TYPES.get(type_name)
    if decision_type is None:
        raise ApiError(
            "unknown_decision_type",
            f"unknown decision type: {type_name!r} (known: {sorted(_KNOWN_TYPES)})",
        )

    options = body.get("options")
    chosen = body.get("chosen")
    decided_by = body.get("decided_by")
    if not isinstance(options, list) or not options or not all(isinstance(o, str) for o in options):
        raise ApiError("bad_request", "'options' must be a non-empty list of strings")
    if not isinstance(chosen, str) or not chosen:
        raise ApiError("bad_request", "'chosen' must be a non-empty string")
    if not isinstance(decided_by, str) or not decided_by:
        raise ApiError("bad_request", "'decided_by' must be a non-empty string")

    context = body.get("context")
    if context is not None and not isinstance(context, dict):
        raise ApiError("bad_request", "'context' must be an object")

    laya_raw = body.get("laya_suggestion")
    laya_suggestion = None
    if laya_raw is not None:
        if not isinstance(laya_raw, dict) or not {"model", "confidence", "suggested"} <= laya_raw.keys():
            raise ApiError(
                "bad_request",
                "'laya_suggestion' must be {\"model\": ..., \"confidence\": ..., "
                "\"suggested\": ...}",
            )
        # Shape validation only -- this is not reading .confidence/.suggested to decide
        # anything (GUARD 2's "validation, not a gate"). record_decision() independently
        # re-validates range/membership below.
        laya_suggestion = dl.LayaSuggestion(
            model=laya_raw["model"],
            confidence=laya_raw["confidence"],
            suggested=laya_raw["suggested"],
        )
    else:
        # E15.22: no caller-supplied suggestion -- ask laya's own panel whether its
        # current behavior (off/propose, which types are ticked, the option ceiling)
        # says to attach one. None of this reads a laya field to DECIDE anything (GUARD
        # 2 below still runs); it only decides whether a suggestion rides along at all.
        # `options` is validated as a non-empty list of strings above this point.
        laya_suggestion = server_laya.maybe_consult(req.runtime_dir, type_name, options)

    # GUARD 2: laya never decides. LayaMayNotDecide is server_decisionlog.py's own
    # refusal when decided_by names laya -- mapped here to a structured 400, not a 500.
    try:
        decision = dl.record_decision(
            _log_path(req),
            decision_type,
            options,
            chosen,
            decided_by,
            context=context,
            laya_suggestion=laya_suggestion,
        )
    except dl.LayaMayNotDecide as e:
        raise ApiError("laya_may_not_decide", str(e))
    except dl.UnknownOption as e:
        raise ApiError("unknown_option", str(e))
    except dl.TooManyOptions as e:
        raise ApiError("too_many_options", str(e))

    return 201, _decision_view(decision)


def complete_decision_route(req, id):
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    outcome = body.get("outcome")
    observed_by = body.get("observed_by")
    if not isinstance(outcome, str) or not outcome:
        raise ApiError("bad_request", "'outcome' must be a non-empty string")
    if not isinstance(observed_by, str) or not observed_by:
        raise ApiError("bad_request", "'observed_by' must be a non-empty string")

    try:
        decision = dl.complete_decision(_log_path(req), id, outcome, observed_by)
    except dl.NoSuchDecision as e:
        raise ApiError("no_such_decision", str(e))
    except dl.AlreadyCompleted as e:
        raise ApiError("already_completed", str(e))

    return 200, _decision_view(decision)


def list_decision_types(req):
    entries = dl.read_entries(_log_path(req))
    logged = dl.compute_option_counts(entries)
    return 200, {
        "types": [
            {
                "name": t.name,
                "description": t.description,
                "declared_max_options": t.max_options,
                # THE PROOF VALUE (§ E15.10 PROVEN BY): computed from the log's own
                # entries, defaulting to 0 for a type nothing has recorded yet -- never
                # a restatement of declared_max_options above.
                "logged_max_options": logged.get(t.name, 0),
            }
            for t in _KNOWN_TYPES.values()
        ]
    }


ROUTES = [
    ("GET", r"^/decision-types$", list_decision_types),
    ("GET", r"^/decisions$", list_decisions),
    ("POST", r"^/decisions$", create_decision),
    ("GET", r"^/decisions/(?P<id>[^/]+)$", get_decision),
    ("POST", r"^/decisions/(?P<id>[^/]+)/complete$", complete_decision_route),
]
