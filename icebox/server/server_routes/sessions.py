#!/usr/bin/env python3
"""server_routes/sessions.py — E15.4's /sessions inventory and lifecycle (start,
rename, terminate).

THIN ON PURPOSE (docs/EPICS.md § E15.13): every real decision — what counts as
iahp-engaged, how liveness is read, whether terminate is safe — lives in
server_sessions.py, read fresh from tmux and the OS on every call, never cached here.
This file only shapes HTTP bodies.

TERMINATE IS THE ONE DESTRUCTIVE VERB. `do_terminate` calls server_sessions.terminate(),
which runs terminate_check()'s gate internally and returns a TerminateResult —
`terminated=False` with its `reason` whenever the seat is parked or dirty. That result
is returned as an ordinary 200 body, exactly as server_board.py passes through a
`REFUSED ...` message: a refusal is a normal, structured answer, not an exception, and
turning it into one here would be the thing that risks losing the reason to the
generic-exception 500 one layer up. Nothing in this module calls `tmux kill-session`,
`new-session` or `rename-session` directly — only server_sessions' own gated functions.

See also:
  _shared/server_sessions.py       - inventory()/liveness()/terminate()/start()/
                                      rename() and their *_check() gates, unchanged.
  _shared/server_agentstate.py      - E19.3a's per-agent fields, read fresh from the
                                      machine on every call, like everything else here.
  _shared/server_routes/config.py  - req.config, the shared ConfigStore read here for
                                      the `managed` roots inventory() is scoped to.
  docs/e15-server-design.md § 8    - the route contract this module satisfies.
"""

import server_sessions
import server_agentstate
from server_config import ApiError

PART = "E15.4"
ERRORS = frozenset({"bad_request"})


def _pane_dict(p):
    return {
        "session": p.session,
        "window_index": p.window_index,
        "pane_index": p.pane_index,
        "pid": p.pid,
        "cwd": p.cwd,
        "dead": p.dead,
        "active": p.active,
        "session_created": p.session_created,
    }


def _session_dict(s):
    return {
        "name": s.name,
        "cwd": s.cwd,
        "created": s.created,
        "panes": [_pane_dict(p) for p in s.panes],
    }


def list_sessions(req):
    managed = req.config.resolve().config["managed"]
    sessions = server_sessions.inventory(managed)
    return 200, {"sessions": [_session_dict(s) for s in sessions]}


def get_liveness(req, name):
    return 200, server_sessions.liveness(name)._asdict()


def do_start(req):
    body = req.json or {}
    if not isinstance(body, dict) or "name" not in body or "cwd" not in body:
        raise ApiError("bad_request", 'body must be {"name": ..., "cwd": ...}')
    result = server_sessions.start(body["name"], body["cwd"])
    return 200, result._asdict()


def do_rename(req, name):
    body = req.json or {}
    if not isinstance(body, dict) or "new" not in body:
        raise ApiError("bad_request", 'body must be {"new": ...}')
    result = server_sessions.rename(name, body["new"])
    return 200, result._asdict()


def do_terminate(req, name):
    result = server_sessions.terminate(name)
    return 200, result._asdict()


def _prompt_index(req):
    """The prompt selector, `?prompt=<n>`: 0 is the session's FIRST typed prompt, -1 its
    last. A selector rather than "the first user record" because a session's first user
    record is often a system blob, which is not a prompt (E19.3a)."""
    raw = req.query.get("prompt")
    if raw in (None, ""):
        return 0
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ApiError("bad_request", f"prompt must be an integer, got {raw!r}")


def get_agent(req, name):
    """E19.3a's per-agent surface for one seat. Thin like everything else here: every
    decision — which transcript belongs to this seat, whether it is too stale to serve,
    which field is absent and why — is server_agentstate's, read from the machine fresh on
    every call. A refusal is an ordinary 200 body for the same reason terminate()'s is: a
    seat with no attributable transcript is a structured answer, not an exception, and
    turning it into one would lose the named absence to the generic 500 one layer up."""
    return 200, server_agentstate.from_session(
        name, prompt_index=_prompt_index(req)).as_payload()


ROUTES = [
    ("GET",  r"^/sessions$",                                list_sessions),
    ("POST", r"^/sessions$",                                do_start),
    ("GET",  r"^/sessions/(?P<name>[^/]+)/liveness$",       get_liveness),
    ("POST", r"^/sessions/(?P<name>[^/]+)/rename$",         do_rename),
    ("POST", r"^/sessions/(?P<name>[^/]+)/terminate$",      do_terminate),
    ("GET",  r"^/sessions/(?P<name>[^/]+)/agent$",          get_agent),
]
