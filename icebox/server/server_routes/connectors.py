#!/usr/bin/env python3
"""server_routes/connectors.py — E15.20's registry of authenticated sessions, over HTTP.

Thin, same posture as server_routes/daemons.py: every decision lives in
minion-watch/server/server_connectors.py, including the one that shapes the whole part — a row's
`secret` and `browser_profile` never leave that module's `_public()` view, so there is
nothing for this file to accidentally forward. `GET /connectors/<id>` IS the "resolve"
DESIGN.md describes ("a request resolves the id it named and not the other") — it is a
plain by-id read, same shape as the list's rows, just the one row. The secret-bearing
in-process `resolve_for_use()` has no route here at all; see that function's docstring.
"""

from server_config import ApiError

import server_connectors

PART = "E15.20"
ERRORS = frozenset({"bad_request", "not_found"})


def list_connectors(req):
    return 200, {"connectors": server_connectors.list_connectors(req.runtime_dir)}


def get_connector(req, connector_id):
    row = server_connectors.detail(req.runtime_dir, connector_id)
    if row is None:
        raise ApiError("not_found", f"no connector {connector_id!r}")
    return 200, row


def establish(req):
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    try:
        row = server_connectors.establish(
            req.runtime_dir,
            body.get("platform"),
            body.get("label"),
            body.get("secret"),
            body.get("browser_profile"),
        )
    except server_connectors.ConnectorError as exc:
        raise ApiError("bad_request", str(exc)) from exc
    return 200, row


def replace_connector(req, connector_id):
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    try:
        row = server_connectors.replace(
            req.runtime_dir,
            connector_id,
            body.get("secret"),
            body.get("browser_profile"),
        )
    except server_connectors.ConnectorError as exc:
        raise ApiError("bad_request", str(exc)) from exc
    return 200, row


ROUTES = [
    ("GET", r"^/connectors$", list_connectors),
    ("GET", r"^/connectors/(?P<connector_id>[^/]+)$", get_connector),
    ("POST", r"^/connectors$", establish),
    ("POST", r"^/connectors/(?P<connector_id>[^/]+)/replace$", replace_connector),
]
