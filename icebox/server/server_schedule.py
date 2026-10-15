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
to then refuse to send into it would leave a session running for no reason the operator asked
for.

EVERY FIRE GOES THROUGH `server_send.send_text(..., origin="scheduled_fire")` — the same
attributed, ledger-first, turn-boundary-gated path E15.5 built and `baseline/references/isolation.md`
guards, never a second send mechanism. See that module and `server_sendlog.peer_from_scheduled_fire()`
for why a second origin tag was the right fix rather than a second path. The scheduler below
reuses that one path for both routes on purpose: a fire on its `time` and a fire-now press are
the same act, so they are the same call.

THE `time` FIELD IS HONOURED, AND WHAT IT IS IS REFUSED RATHER THAN STORED (T-SWEEP-3).
It used to be neither: `save()` required it, wrote it, and nothing read it — there was no
scheduler pass and no cron parse anywhere, so a `*/1 * * * *` schedule sat across three
wall-clock minute boundaries and added no ledger row while the page showed the expression
under a neutral label. So `time` is now the five-field cron subset `server_cron` documents,
`tick()` fires what is due once per matching minute, and an expression outside that subset
is a save-time refusal carrying the subset in its own words. There is deliberately no
third state: a stored `time` this server would not act on is the defect, so it cannot be
stored at all.
"""

import datetime
import json
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional, Sequence

import server_connectors
import server_cron
import server_registry
import server_send
import server_sendlog
import server_sessions

SCHEDULE_BASENAME = "schedule.json"
RESULTS = frozenset({"never", "fired", "started", "connector expired"})
_INVENTORY_WAIT_S = 2.0

# How often the background pass asks "is anything due?". A schedule is due on a MINUTE
# boundary, so a pass that runs more often than once a minute would simply ask the same
# question repeatedly; 20s keeps the worst-case delay after a minute boundary under 20s and
# leaves the pass three times a minute instead of sixty. `last_fired_at` is what makes the
# repetition harmless, not the interval — see `tick()`.
DEFAULT_PASS_INTERVAL_S = 20.0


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
        raise ScheduleError(f"time is required — {server_cron.SUPPORTED}")
    # A `time` THE SCHEDULER CANNOT HONOUR IS REFUSED, not stored (T-SWEEP-3). The defect
    # this replaced was subtler than a missing feature: `time` was written, never read, and
    # presented under a neutral label, so an expression this server would silently never
    # act on looked exactly like one it would. A 400 naming the supported subset is the
    # whole honesty fix — there is then no stored-but-inert field for a page to display.
    # `parse()` carries the second gate too (T-SWEEP-16): an expression whose date cannot
    # occur is refused there too, so `0 0 30 2 *` is a 400 rather than a row that reads
    # `last_result: never` for the life of the project.
    try:
        server_cron.parse(time_str)
    except server_cron.CronError as exc:
        raise ScheduleError(str(exc)) from exc
    clean_payload = _validate_payload(payload)
    data = _read(project)
    existing = data["schedules"].get(schedule_id) if schedule_id else None
    sid = schedule_id if existing is not None else uuid.uuid4().hex[:12]
    row = {
        "id": sid,
        "tmux": tmux,
        "time": time_str.strip(),
        "payload": clean_payload,
        "agent": agent,
        "login_id": login_id if clean_payload["kind"] == "prompt" else None,
        "last_result": existing["last_result"] if existing is not None else "never",
        # Carried across an update rather than reset, for the same reason `last_result` is:
        # editing a schedule's prompt must not make it re-fire the minute it already fired.
        "last_fired_at": existing.get("last_fired_at") if existing is not None else None,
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


def _set_result(project: str, schedule_id: str, result: str,
                fired_at: Optional[float] = None) -> None:
    data = _read(project)
    row = data["schedules"].get(schedule_id)
    if row is None:
        return
    row["last_result"] = result
    if fired_at is not None:
        row["last_fired_at"] = fired_at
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
            _set_result(project, schedule_id, "connector expired", fired_at=time.time())
            return {"result": "connector expired", "row_id": None, "sender": None}
        # The secret and browser profile are this function's business only as far as
        # confirming readiness — neither is threaded any further, and neither is returned.

    tmux = row["tmux"]
    project_s = str(Path(project).resolve())
    sessions = server_sessions.inventory([project_s])
    started = False
    if tmux not in {s.name for s in sessions}:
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
                                 dry_run=False, origin=server_sendlog.VIA_SCHEDULED_FIRE)
    result = "started" if started else "fired"
    _set_result(project, schedule_id, result, fired_at=time.time())
    return {"result": result, "row_id": sent.row_id, "sender": _sender(project_s, sent.row_id)}


# ---------------------------------------------------------------------------
# The pass: one question asked every DEFAULT_PASS_INTERVAL_S, answered by firing.
# ---------------------------------------------------------------------------

def _same_minute(first: Optional[float], second: float) -> bool:
    """Both moments are inside the same wall-clock minute. The whole reason a schedule
    fires ONCE per matching minute rather than once per pass."""
    if first is None:
        return False
    a = datetime.datetime.fromtimestamp(first)
    b = datetime.datetime.fromtimestamp(second)
    return (a.year, a.month, a.day, a.hour, a.minute) == (b.year, b.month, b.day, b.hour, b.minute)


def due_schedules(project: str, now: Optional[datetime.datetime] = None) -> List[Dict]:
    """The schedules in `project` whose `time` is due now and that have not already fired
    in this minute.

    The `last_fired_at` test is load-bearing rather than an optimisation: cron fires on a
    MINUTE, and the pass runs every 20 seconds, so without it `* * * * *` would fire three
    times a minute. It also covers a manual fire — pressing fire-now inside a matching
    minute means that minute's fire has happened, which is the honest reading and the one
    that keeps the ledger's count equal to the expression's intent.

    State lives in the project's own `schedule.json` rather than in the server's memory, so
    a server restart does not replay a minute that already fired.
    """
    when = now or datetime.datetime.now()
    stamp = when.timestamp()
    out = []
    for row in list_schedules(project):
        if not server_cron.due(row.get("time", ""), when):
            continue
        if _same_minute(row.get("last_fired_at"), stamp):
            continue
        out.append(row)
    return out


def tick(runtime_dir, managed_roots: Sequence[str], projects: Sequence[str],
         now: Optional[datetime.datetime] = None) -> List[Dict]:
    """One scheduler pass: fire everything due, across every project, right now.

    Returns one result per fire that HAPPENED. A schedule that raises is recorded on its
    own row by `fire()`'s own failure paths and skipped here, because one broken schedule
    must not stop the other twenty from firing — and the loop that calls this runs forever.

    `now` is the moment the due-ness question is asked. It is a parameter, not a global, so
    the question can be asked at a chosen minute and still fire for real;
    `_shared/test-server-schedule.sh` drives it that way rather than sleeping through one.
    """
    fired: List[Dict] = []
    for project in projects:
        for row in due_schedules(project, now):
            try:
                result = fire(runtime_dir, project, row["id"], managed_roots)
            except ScheduleError as exc:
                print(f"iahp-schedule: {row['id']} in {project} could not fire: {exc}", flush=True)
                continue
            except Exception as exc:  # noqa: BLE001 - one schedule must not stop the pass
                print(f"iahp-schedule: {row['id']} in {project} raised on fire: {exc!r}",
                      flush=True)
                continue
            fired.append(dict(result, schedule_id=row["id"], project=project))
    return fired


def managed_schedule_projects(runtime_dir, managed_roots: Sequence[str]) -> List[str]:
    """Every managed project that actually has a `schedule.json`, read from the registry
    CACHE rather than by scanning.

    Two reasons, both inherited rather than invented. The cache is a file read and a stat
    per entry, where a scan would be a filesystem sweep every 20 seconds across every scan
    root; and `server_routes/usage.py` already answers "which projects does this server
    know about" from exactly this cache, so a second answer derived some other way is how
    two surfaces come to disagree about the population.

    `schedule.json` has to live at the project root (DESIGN.md § Schedule), so the stat is
    on the working-tree path and not on a common dir. Sorted, so two passes list the same
    projects in the same order and a log diff means something.
    """
    cache = server_registry.load_registry_cache(str(Path(runtime_dir) / "registry.json"))
    out = []
    for entry in cache.get("entries", {}).values():
        path = entry.get("path") if isinstance(entry, dict) else None
        if not path:
            continue
        try:
            resolved = Path(path).resolve()
        except OSError:
            continue
        if not any(_inside(resolved, Path(root)) for root in managed_roots):
            continue
        if (resolved / SCHEDULE_BASENAME).is_file():
            out.append(str(resolved))
    return sorted(out)


def _inside(path: Path, root) -> bool:
    try:
        path.relative_to(Path(root).resolve())
        return True
    except (OSError, ValueError):
        return False


def run_forever(runtime_dir, managed_roots: Sequence[str],
                interval: float = DEFAULT_PASS_INTERVAL_S) -> None:
    """The background thread's whole body — the same shape as `iahp_server._watch_daemons`:
    sleep, ask, swallow. It never exits, never raises into the server, and never restarts
    anything. A pass that fails prints and tries again in `interval`; a scheduler that
    could take the server down would be a worse trade than a missed fire."""
    while True:
        time.sleep(interval)
        try:
            projects = managed_schedule_projects(runtime_dir, managed_roots)
            if not projects:
                continue
            tick(runtime_dir, managed_roots, projects)
        except Exception as exc:  # noqa: BLE001 - the watcher never takes the server down
            print(f"iahp-server: schedule pass failed, schedules stay as they are: {exc!r}",
                  flush=True)
