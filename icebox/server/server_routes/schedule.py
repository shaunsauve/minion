#!/usr/bin/env python3
"""server_routes/schedule.py — E15.18's scheduler, over HTTP.

Thin, same posture as server_routes/daemons.py and server_routes/connectors.py: every
decision lives in minion-watch/server/server_schedule.py. `<repo>` is the project's working-tree path,
URL-encoded — same convention as apocrypha and reap, because the definition lives IN that
project (docs/DESIGN.md § Schedule), not under a registry key.

THE WRITERS ARE GIVEN THE SERVER'S RUNTIME DIRECTORY, and that is not ceremony: the
definition lives at the project root but its LOCK does not (docs/DESIGN.md § Schedule,
"WHERE THE LOCK FOR A PROJECT-ROOT FILE LIVES"), so the lock is keyed by the project and
lives under `<runtime>/locks/`. `req.runtime_dir` is that directory — the same one the
fire path already uses.
"""

from pathlib import Path

from server_config import ApiError

import server_schedule

PART = "E15.18"
ERRORS = frozenset({"bad_request", "not_found"})


def _managed(req):
    return req.config.resolve().config.get("managed") or []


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


def _require_managed(req, repo):
    path = Path(repo)
    if not path.is_dir():
        raise ApiError("bad_request", f"{repo} is not a directory")
    if not _in_managed(path, _managed(req)):
        raise ApiError("bad_request", f"{path} is not inside a managed root")
    return str(path.resolve())


def list_schedules(req, repo):
    project = _require_managed(req, repo)
    return 200, {"schedules": server_schedule.list_schedules(project)}


def create_schedule(req, repo):
    project = _require_managed(req, repo)
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    try:
        row = server_schedule.save(
            req.runtime_dir, project, None, body.get("tmux"), body.get("time"),
            body.get("payload"), agent=body.get("agent"), login_id=body.get("login_id"),
        )
    except server_schedule.ScheduleError as exc:
        raise ApiError("bad_request", str(exc)) from exc
    return 200, row


def update_schedule(req, repo, schedule_id):
    project = _require_managed(req, repo)
    if server_schedule.get(project, schedule_id) is None:
        raise ApiError("not_found", f"no schedule {schedule_id!r}")
    body = req.json
    if not isinstance(body, dict):
        raise ApiError("bad_request", "body must be a JSON object")
    try:
        row = server_schedule.save(
            req.runtime_dir, project, schedule_id, body.get("tmux"), body.get("time"),
            body.get("payload"), agent=body.get("agent"), login_id=body.get("login_id"),
        )
    except server_schedule.ScheduleError as exc:
        raise ApiError("bad_request", str(exc)) from exc
    return 200, row


def delete_schedule(req, repo, schedule_id):
    project = _require_managed(req, repo)
    if not server_schedule.delete(req.runtime_dir, project, schedule_id):
        raise ApiError("not_found", f"no schedule {schedule_id!r}")
    return 200, {"deleted": schedule_id}


def fire_schedule(req, repo, schedule_id):
    project = _require_managed(req, repo)
    if server_schedule.get(project, schedule_id) is None:
        raise ApiError("not_found", f"no schedule {schedule_id!r}")
    try:
        result = server_schedule.fire(req.runtime_dir, project, schedule_id, _managed(req))
    except server_schedule.ScheduleError as exc:
        raise ApiError("bad_request", str(exc)) from exc
    return 200, result


ROUTES = [
    ("GET", r"^/schedule/(?P<repo>[^/]+)$", list_schedules),
    ("POST", r"^/schedule/(?P<repo>[^/]+)$", create_schedule),
    ("POST", r"^/schedule/(?P<repo>[^/]+)/(?P<schedule_id>[^/]+)$", update_schedule),
    ("DELETE", r"^/schedule/(?P<repo>[^/]+)/(?P<schedule_id>[^/]+)$", delete_schedule),
    ("POST", r"^/schedule/(?P<repo>[^/]+)/(?P<schedule_id>[^/]+)/fire$", fire_schedule),
]
