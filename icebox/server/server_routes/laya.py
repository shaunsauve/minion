#!/usr/bin/env python3
"""server_routes/laya.py — E15.22's control panel, over HTTP.

Thin, same posture as server_routes/daemons.py and server_routes/connectors.py: every
decision lives in iahp-desktop/server/server_laya.py. The one write route is digest-gated, same
contract as PATCH /config — a stale digest is refused rather than silently merged.

Declared as a laya carrier alongside server_laya.py, server_decisionlog.py and
server_routes/decisions.py — see those two tests' CARRIERS lists. No DELETE/terminate verb
exists here, matching E15.10's own rule: a destructive verb must never read a laya answer.
"""

from server_config import ApiError

import server_laya

PART = "E15.22"
ERRORS = frozenset({"bad_request", "stale_laya"})


def get_laya(req):
    return 200, server_laya.resolve(req.runtime_dir)


def save_laya(req):
    body = req.json
    if not isinstance(body, dict) or not isinstance(body.get("digest"), str):
        raise ApiError("bad_request", 'body must be {"digest": ..., "config": {...}?, "behavior": {...}?}')
    config_patch = body.get("config")
    behavior_patch = body.get("behavior")
    if config_patch is not None and not isinstance(config_patch, dict):
        raise ApiError("bad_request", "'config' must be an object")
    if behavior_patch is not None and not isinstance(behavior_patch, dict):
        raise ApiError("bad_request", "'behavior' must be an object")
    try:
        return 200, server_laya.save(req.runtime_dir, body["digest"], config_patch, behavior_patch)
    except server_laya.Stale as exc:
        raise ApiError("stale_laya", str(exc)) from exc
    except server_laya.LayaError as exc:
        raise ApiError("bad_request", str(exc)) from exc


ROUTES = [
    ("GET", r"^/laya$", get_laya),
    ("POST", r"^/laya$", save_laya),
]
