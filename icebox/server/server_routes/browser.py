#!/usr/bin/env python3
"""server_routes/browser.py — the side panel's HTTP peer.

Thin. Pairing, the grant, the second tmux client, and the two tool answers
live in server_browser.py. Every route here requires the pairing token. The
token is never copied into a response.
"""

from server_config import ApiError

import server_browser
import server_connectors
import server_sessions

PART = "E27.1"
ERRORS = frozenset({"bad_request"})


def _body(req):
    body = req.json
    if body is None:
        return {}
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    return body


def _require_pair(req):
    presented = req.headers.get("X-Iahp-Pair") if req.headers is not None else None
    if not server_browser.pair_ok(req.runtime_dir, presented):
        raise ApiError("bad_request", server_browser.UNPAIRED_SENTENCE)


def _managed(req):
    return req.config.resolve().config.get("managed") or []


def _session_name(body, query):
    name = body.get("session") or query.get("session")
    if not isinstance(name, str) or not name:
        raise ApiError("bad_request", "body needs a non-empty string session")
    return name


def _claim(body):
    claim = body.get("claim")
    if not isinstance(claim, str) or not claim:
        raise ApiError("bad_request", "body needs a non-empty string claim")
    return claim


def _project_for(req, session, body):
    project = body.get("project")
    if isinstance(project, str) and project:
        return project
    found = server_browser.project_for_session(session, _managed(req))
    if not found:
        raise ApiError("bad_request", f"{session} is not an inventoried session")
    return found


def choices(req):
    _require_pair(req)
    managed = _managed(req)
    names = [s.name for s in server_sessions.inventory(managed)]
    connectors = server_connectors.list_connectors(req.runtime_dir)
    return 200, server_browser.choice_payload(managed, names, connectors)


def grant(req):
    _require_pair(req)
    session = _session_name({}, req.query)
    return 200, {"session": session, "holder": server_browser.holder(session)}


def attach(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    claim = _claim(body)
    project = _project_for(req, session, body)
    pair_file = str(server_browser.pair_path(req.runtime_dir))
    result = server_browser.open_channel(session, project, claim, req.port, pair_file)
    status = 200 if result.get("attached") else 400
    return status, result


def keys(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    claim = _claim(body)
    text = body.get("text")
    if not isinstance(text, str) or text == "":
        raise ApiError("bad_request", "body needs a string text")
    result = server_browser.type_keys(session, claim, text)
    status = 200 if result.get("typed") else 400
    return status, result


def screen(req):
    _require_pair(req)
    session = _session_name({}, req.query)
    return 200, server_browser.screen_of(session)


def detach(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    claim = _claim(body)
    project = _project_for(req, session, body)
    result = server_browser.close_channel(session, claim, project, req.port)
    status = 200 if result.get("closed") else 400
    return status, result


def start(req):
    _require_pair(req)
    body = _body(req)
    name = body.get("name")
    project = body.get("project")
    if not isinstance(name, str) or not name:
        raise ApiError("bad_request", "body needs a non-empty string name")
    if not isinstance(project, str) or not project:
        raise ApiError("bad_request", "body needs a non-empty string project")
    command = body.get("command") if isinstance(body.get("command"), str) else ""
    connector = server_browser.public_connector(req.runtime_dir, body.get("connector_id"))
    claim = body.get("claim") if isinstance(body.get("claim"), str) and body.get("claim") else name
    pair_file = str(server_browser.pair_path(req.runtime_dir))
    result = server_browser.bridge_start(
        name, project, command, connector, _managed(req), claim, req.port, pair_file)
    return 200, result


def observe(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    if not server_browser.is_holder(session):
        raise ApiError("bad_request", server_browser.LOSS_SENTENCE)
    page = body.get("page") if isinstance(body.get("page"), dict) else {}
    text = page.get("text") if isinstance(page.get("text"), str) else ""
    return 200, server_browser.remember(session, body.get("tabs"), text)


def tabs(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    result = server_browser.tabs_for(session)
    if not result.get("ok"):
        raise ApiError("bad_request", result["detail"])
    return 200, result


def page(req):
    _require_pair(req)
    body = _body(req)
    session = _session_name(body, {})
    result = server_browser.page_for(session)
    if not result.get("ok"):
        raise ApiError("bad_request", result["detail"])
    return 200, result


ROUTES = [
    ("GET", r"^/browser/choices$", choices),
    ("GET", r"^/browser/grant$", grant),
    ("GET", r"^/browser/screen$", screen),
    ("POST", r"^/browser/attach$", attach),
    ("POST", r"^/browser/keys$", keys),
    ("POST", r"^/browser/detach$", detach),
    ("POST", r"^/browser/start$", start),
    ("POST", r"^/browser/observe$", observe),
    ("POST", r"^/browser/tabs$", tabs),
    ("POST", r"^/browser/page$", page),
]
