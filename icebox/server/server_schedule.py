#!/usr/bin/env python3
"""server_schedule.py — E15.18. The scheduler is dumb: it stores a project, a tmux name, a
time, and either keys or a prompt, and it may store a login id from E15.20.

THE DEFINITION LIVES IN THE TARGET PROJECT, not this server's machine-local runtime dir —
docs/DESIGN.md § Schedule: "Save writes the definition into the target project, and the
definition names no path on this machine." That is the opposite storage choice from
Connectors and daemons, and deliberately so: a schedule belongs to the project it fires in,
travels with it, and is readable by a `/coder` session that opens that project with no
server running at all. `SCHEDULE_BASENAME` sits at the project root, beside `.agents.json`.

THE SERVER DOES NOT INTERPRET THE PROMPT. `fire()` passes the stored text to
`server_send.send_text()` as opaque bytes. Parsing it, templating it, or reaching into a
project's own manifest of watched items is `../daily-research`'s job, not this module's —
docs/EPICS.md § E15.18: "A manifest of watched items stays in the project that owns the
prompt."

ORDER OF OPERATIONS ON A FIRE, and why it is this order and not "start, then check the
login": docs/DESIGN.md says a named login that is `expired` or `unknown` means "nothing is
sent, and no session is started" — so the login is checked FIRST, before any tmux is
touched, not as a late refusal after a cold start already happened. Starting a session only
to then refuse to send into it would leave a seat running for no reason the operator asked
for.

EVERY FIRE GOES THROUGH `server_send.send_text(..., origin="scheduled_fire")` — the same
attributed, ledger-first, turn-boundary-gated path E15.5 built and `baseline/references/isolation.md`
guards, never a second send mechanism. See that module and `server_sendlog.peer_from_scheduled_fire()`
for why a second origin tag was the right fix rather than a second path.
"""

import json
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional

import server_connectors
import server_send
import server_sendlog
import server_sessions

SCHEDULE_BASENAME = "schedule.json"
RESULTS = frozenset({"never", "fired", "started", "connector expired"})
_INVENTORY_WAIT_S = 2.0


class ScheduleError(RuntimeError):
    pass


def _path(project: str) -> Path:
    return Path(project) / SCHEDULE_BASENAME


def _read(project: str) -> Dict:
    try:
        data = json.loads(_path(project).read_text())
    except (OSError, ValueError):
        return {"schedules": {}}
    if not isinstance(data, dict) or not isinstance(data.get("schedules"), dict):
        return {"schedules": {}}
    return data


def _write(project: str, data: Dict) -> None:
    path = _path(project)
    tmp = tempfile.NamedTemporaryFile("w", dir=str(path.parent), delete=False)
    try:
        json.dump(data, tmp, indent=2, sort_keys=True)
        tmp.flush()
        os.fsync(tmp.fileno())
    finally:
        tmp.close()
    os.replace(tmp.name, path)


def list_schedules(project: str) -> List[Dict]:
    return list(_read(project)["schedules"].values())


def get(project: str, schedule_id: str) -> Optional[Dict]:
    return _read(project)["schedules"].get(schedule_id)


def _validate_payload(payload) -> Dict:
    if not isinstance(payload, dict) or payload.get("kind") not in ("prompt", "keys"):
        raise ScheduleError('payload must be {"kind": "prompt"|"keys", "text": ...}')
    text = payload.get("text")
    if not isinstance(text, str) or not text:
        raise ScheduleError("payload needs a non-empty string text")
    return {"kind": payload["kind"], "text": text}


def save(project: str, schedule_id: Optional[str], tmux: str, time_str: str, payload: Dict,
         agent: Optional[str] = None, login_id: Optional[str] = None) -> Dict:
    """Create (schedule_id is None) or update (schedule_id names an existing row) a
    schedule. `login_id` is only meaningful for a prompt payload — DESIGN.md: "Keys still
    name the tmux session. They do not name a login" — so it is silently dropped for a
    keys payload rather than stored and never honoured."""
    if not tmux:
        raise ScheduleError("tmux is required")
    if not time_str:
        raise ScheduleError("time is required")
    clean_payload = _validate_payload(payload)
    data = _read(project)
    existing = data["schedules"].get(schedule_id) if schedule_id else None
    sid = schedule_id if existing is not None else uuid.uuid4().hex[:12]
    row = {
        "id": sid,
        "tmux": tmux,
        "time": time_str,
        "payload": clean_payload,
        "agent": agent,
        "login_id": login_id if clean_payload["kind"] == "prompt" else None,
        "last_result": existing["last_result"] if existing is not None else "never",
    }
    data["schedules"][sid] = row
    _write(project, data)
    return row


def delete(project: str, schedule_id: str) -> bool:
    data = _read(project)
    if schedule_id not in data["schedules"]:
        return False
    del data["schedules"][schedule_id]
    _write(project, data)
    return True


def _set_result(project: str, schedule_id: str, result: str) -> None:
    data = _read(project)
    row = data["schedules"].get(schedule_id)
    if row is None:
        return
    row["last_result"] = result
    _write(project, data)


def _sender(project: str, row_id: str) -> Optional[str]:
    for row in server_sendlog.read_rows(project):
        if row.get("row_id") == row_id:
            return row.get("sender")
    return None


def _wait_until_inventoried(session: str, project: str) -> bool:
    deadline = time.monotonic() + _INVENTORY_WAIT_S
    while True:
        names = {s.name for s in server_sessions.inventory([project])}
        if session in names:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.05)


def fire(runtime_dir, project: str, schedule_id: str, managed_roots) -> Dict:
    """Perform one fire now. Returns {"result": ..., "row_id": ..., "sender": ...}.

    The login check comes BEFORE any tmux is touched — see the module docstring for why
    that ordering, not an afterthought, is what DESIGN.md's "no session is started" means.
    """
    row = get(project, schedule_id)
    if row is None:
        raise ScheduleError(f"no schedule {schedule_id!r} in {project}")

    login_id = row.get("login_id")
    if login_id:
        try:
            full = server_connectors.resolve_for_use(runtime_dir, login_id,
                                                      used_by=f"schedule:{schedule_id}")
        except server_connectors.ConnectorError as exc:
            raise ScheduleError(str(exc)) from exc
        if full.get("state") != "ready":
            _set_result(project, schedule_id, "connector expired")
            return {"result": "connector expired", "row_id": None, "sender": None}
        # The secret and browser profile are this function's business only as far as
        # confirming readiness — neither is threaded any further, and neither is returned.

    tmux = row["tmux"]
    project_s = str(Path(project).resolve())
    seats = server_sessions.inventory([project_s])
    started = False
    if tmux not in {s.name for s in seats}:
        agent = row.get("agent")
        if not agent:
            raise ScheduleError(f"schedule {schedule_id!r} names no agent to start {tmux!r} with")
        created = server_sessions.start_command(tmux, project_s, agent)
        if not created.started:
            raise ScheduleError(f"could not start {tmux!r}: {created.reason}")
        if not _wait_until_inventoried(tmux, project_s):
            raise ScheduleError(f"started {tmux!r} but it never entered the project inventory")
        started = True

    text = row["payload"]["text"]
    sent = server_send.send_text(tmux, text, managed_roots, repo=project_s,
                                 dry_run=False, origin="scheduled_fire")
    result = "started" if started else "fired"
    _set_result(project, schedule_id, result)
    return {"result": result, "row_id": sent.row_id, "sender": _sender(project_s, sent.row_id)}
