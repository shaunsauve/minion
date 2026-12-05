#!/usr/bin/env python3
"""server_routes/inject.py — E15.19's POST /inject.

THIN ON PURPOSE. Delivery, the turn-boundary wait, and the ledger row that names
the sender all stay in server_send.send_text(). This module only decides which
session is legal, starts the named session when the project has none, and then calls
that path with delivery on. dry_run stays the default for every other caller.

A legal target is one of two things:
  - a session inventory() already lists for this project, or
  - the session named in the body, and only when that inventory is empty.
Anything else is inject_refused and send_text is not called. An empty session with
no payload is POST /sessions (server_routes/sessions.py), not this route, and
this route never calls start().

See also:
  minion-watch/server/server_send.py       - send_text(); the ledger row is written there, first.
  minion-watch/server/server_sessions.py   - inventory(), start_command(), start() (unchanged).
  minion-watch/server/server_sendlog.py    - the row this module reads back for the sender.
"""

import time
from pathlib import Path

import server_send
import server_sendlog
import server_sessions
from server_config import ApiError

PART = "E15.19"
ERRORS = frozenset({"bad_request", "inject_refused"})

_INVENTORY_WAIT_S = 2.0


def _in_managed(path: Path, managed) -> bool:
    resolved = path.resolve()
    for root in managed:
        try:
            root_path = Path(root).resolve()
        except OSError:
            continue
        try:
            resolved.relative_to(root_path)
            return True
        except ValueError:
            continue
    return False


def _require_text(body, key):
    value = body.get(key)
    if not isinstance(value, str) or not value:
        raise ApiError("bad_request", f"body needs a non-empty string {key}")
    return value


def _sender(repo, row_id):
    for row in server_sendlog.read_rows(repo):
        if row.get("row_id") == row_id:
            return row.get("sender")
    return None


def _wait_until_inventoried(session, project):
    deadline = time.monotonic() + _INVENTORY_WAIT_S
    while True:
        names = {s.name for s in server_sessions.inventory([project])}
        if session in names:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.05)


def _result(delivered, session, started, reason, row_id, sender):
    return 200, {
        "delivered": delivered,
        "session": session,
        "started": started,
        "reason": reason,
        "row_id": row_id,
        "sender": sender,
    }


def do_inject(req):
    body = req.json or {}
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be an object")
    project = _require_text(body, "project")
    session = _require_text(body, "session")
    text = _require_text(body, "text")

    path = Path(project)
    if not path.is_dir():
        raise ApiError("bad_request", f"{project} is not a directory")
    managed = req.config.resolve().config["managed"]
    if not _in_managed(path, managed):
        raise ApiError("inject_refused", f"{path} is not inside a managed root")
    project_s = str(path.resolve())

    sessions = server_sessions.inventory([project_s])
    started = False
    if sessions:
        if session not in {s.name for s in sessions}:
            raise ApiError(
                "inject_refused",
                f"{session!r} is not an inventoried session of this project, "
                f"and the project already has a session",
            )
    else:
        agent = body.get("agent")
        if not isinstance(agent, str) or not agent:
            raise ApiError("bad_request", "a project with no session needs an agent")
        if not server_sessions.command_token_ok(agent):
            raise ApiError("bad_request", "agent must be a single command token")
        created = server_sessions.start_command(session, project_s, agent)
        if not created.started:
            return _result(False, session, False, created.reason, None, None)
        if not _wait_until_inventoried(session, project_s):
            return _result(
                False, session, True,
                "started but the session never entered the project inventory",
                None, None,
            )
        started = True

    try:
        sent = server_send.send_text(
            session, text, [project_s], repo=project_s, dry_run=False,
        )
    except server_send.TargetRefused as exc:
        raise ApiError("inject_refused", str(exc)) from exc

    return _result(
        sent.delivered, session, started, sent.reason, sent.row_id,
        _sender(project_s, sent.row_id),
    )


ROUTES = [
    ("POST", r"^/inject$", do_inject),
]
