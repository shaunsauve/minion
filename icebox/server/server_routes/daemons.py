#!/usr/bin/env python3
"""server_routes/daemons.py — E15.16's supervisor, over HTTP.

Thin on purpose: every decision lives in _shared/server_daemons.py, including the one that
shapes the whole part — a daemon's `state` is COMPUTED from the process table when it is
asked, never stored. This module shapes HTTP bodies and lets DaemonError become a refusal.

`restart` exists as its own verb rather than as stop-then-start by the caller, because the
two are not the same thing: a restart keeps the port and the operator's intent, and a stop
clears the intent so a parent restart leaves the daemon alone. A client composing them
would clear an intent it meant to keep.
"""

from server_config import ApiError

import server_daemons

PART = "E15.16"
ERRORS = frozenset({"bad_request", "not_found", "write_failed"})


def _managed(req):
    return req.config.resolve().config.get("managed") or []


def _own_port(req):
    try:
        return int(req.config.resolve().config.get("port"))
    except (TypeError, ValueError):
        return None


def list_daemons(req):
    rows = server_daemons.view(req.runtime_dir, req.server_repo_root,
                               _managed(req), _own_port(req))
    return 200, {"daemons": rows, "port_range": [server_daemons.PORT_RANGE.start,
                                                 server_daemons.PORT_RANGE.stop - 1]}


def get_log(req, key):
    """The daemon's own combined output, tail-first-bounded. § Servers puts the last lines
    under the detail, in monospace, and this is where they come from."""
    return 200, {"key": key, "log": server_daemons.log_tail(req.runtime_dir, key)}


def _act(req, key, verb):
    try:
        if verb == "start":
            return server_daemons.start(req.runtime_dir, req.server_repo_root, key,
                                        _managed(req), _own_port(req))
        if verb == "stop":
            return server_daemons.stop(req.runtime_dir, req.server_repo_root, key,
                                       _managed(req))
        # restart: stop then start, but the intent is never cleared in between — see the
        # module docstring for why that is not the same as a client doing both.
        server_daemons.stop(req.runtime_dir, req.server_repo_root, key, _managed(req))
        return server_daemons.start(req.runtime_dir, req.server_repo_root, key,
                                    _managed(req), _own_port(req),
                                    reason="restarted by the operator")
    except server_daemons.DaemonError as exc:
        raise ApiError("bad_request", str(exc)) from exc


def start_daemon(req, key):
    return 200, _act(req, key, "start")


def stop_daemon(req, key):
    return 200, _act(req, key, "stop")


def restart_daemon(req, key):
    return 200, _act(req, key, "restart")


ROUTES = [
    ("GET", r"^/daemons$", list_daemons),
    ("GET", r"^/daemons/(?P<key>[^/]+)/log$", get_log),
    ("POST", r"^/daemons/(?P<key>[^/]+)/start$", start_daemon),
    ("POST", r"^/daemons/(?P<key>[^/]+)/stop$", stop_daemon),
    ("POST", r"^/daemons/(?P<key>[^/]+)/restart$", restart_daemon),
]
