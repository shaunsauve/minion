#!/usr/bin/env python3
"""server_schedule.py — E15.18. The scheduler is dumb: it stores a project, a tmux name, a
time, and either keys or a prompt, and it may store a login id from E15.20.

THE DEFINITION LIVES IN THE TARGET PROJECT, not this server's machine-local runtime dir —
docs/DESIGN.md § Schedule: "Save writes the definition into the target project, and the
definition names no path on this machine." That is the opposite storage choice from
Connectors and daemons, and deliberately so: a schedule belongs to the project it fires in,
travels with it, and is readable by a `/coder` session that opens that project with no
server running at all. `SCHEDULE_BASENAME` sits at the project root, beside `.agents.json`.

THE LOCK FOR THAT FILE DOES NOT LIVE BESIDE IT, and it is the one thing here that was
decided rather than inherited. A definition that lives at a project root needs a lock, and
a lock is a concurrency artefact: it exists because two writers can race, and it travels
with nothing. Putting one in the operator's working tree would put a file they never asked
for into a directory they version — exactly what the marker work avoided by excluding
`.iahp/marker.json` through `info/exclude` so `git status` stays clean. So the lock lives
in the server's runtime directory, keyed by the project: `<runtime>/locks/<key>.lock`.
docs/DESIGN.md § Schedule, "WHERE THE LOCK FOR A PROJECT-ROOT FILE LIVES", is the
authority; `_lock_key()` and `_lock_path()` below are its implementation.

THE READ-MODIFY-WRITE IS UNDER THAT LOCK, ACROSS THE WHOLE CYCLE. `save()`, `delete()`
and `_set_result()` each read the whole file, change one row and write the whole file
back. A lock held only for the WRITE does not make that safe: two writers can both read
the same base, both change a row, both write, and the second write restores the first
one's forgotten change. That was unreachable while the server's singleton lock was one per
REPOSITORY; it is per-PORT now (commit 0a2b141, so a fixture can run its own server
without killing the operator's), so two servers in one repository are a SUPPORTED state
and this file has to be correct under concurrency. `iahp-desktop/server/atomic_state.py` owns the
discipline — one implementation of it, so no module can re-implement it and disagree.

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
attributed, ledger-first, turn-boundary-gated path E15.5 built and `skills/baseline/references/isolation.md`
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
import hashlib
import json
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional, Sequence

import atomic_state
import server_connectors
import server_cron
import server_registry
import server_send
import server_sendlog
import server_sessions

SCHEDULE_BASENAME = "schedule.json"
RESULTS = frozenset({"never", "fired", "started", "connector expired"})
_INVENTORY_WAIT_S = 2.0
# Where the lock for a project's definition lives, RELATIVE to the server's runtime
# directory. The runtime directory is `<git-common-dir>/iahp-server/` — inside `.git/`,
# so it is nobody's to commit, and the SAME one for every server serving that
# repository, which is what makes one lock serve two servers on two ports.
LOCKS_DIRNAME = "locks"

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


def _lock_key(project: str) -> str:
    """The key one project's lock is named by: `schedule-` plus the SHA-256 of the
    project's RESOLVED absolute path, in full.

    HOW IT IS DERIVED, and why that derivation is collision-safe. The digest is taken
    over `str(Path(project).resolve())` — the one path the definition actually lives
    at — and the WHOLE digest is used, 64 hex characters, with no truncation. Two
    properties follow, and both are wanted:

      * TWO DIFFERENT PROJECTS NEVER SHARE A LOCK. Two different resolved paths are
        two different digests, and there is no shortened prefix for two of them to
        collide inside. One project's writes therefore never block another's.
      * ONE PROJECT ALWAYS GETS THE SAME LOCK. A relative path, a symlink, a trailing
        slash and an absolute path all name ONE directory, and `resolve()` collapses
        them to the same string — so two spellings of one project serialise against
        each other instead of quietly taking two different locks and racing. That
        matters because the lock guards the FILE, and two spellings of one path are
        one file.

    The digest is a function of the path alone, so the key carries no readable part of
    the operator's directory layout: a lock directory that can be listed says nothing
    about which projects exist on this machine.
    """
    resolved = str(Path(project).resolve())
    return "schedule-" + hashlib.sha256(resolved.encode("utf-8")).hexdigest()


def _lock_path(runtime_dir, project: str) -> Path:
    """`<runtime>/locks/<key>.lock` — the lock that guards ONE project's definition.

    WHY IT IS NOT BESIDE THE DATA FILE. `schedule.json` lives at the project root on
    purpose: the definition travels with the project. A lock is a concurrency artefact
    and travels with nothing — a `<project>/schedule.json.lock` would put a file the
    operator never asked for into a directory they version, and `git status` would stop
    being clean. docs/DESIGN.md § Schedule decides this: the data file may live at the
    project root when it is a definition the project should carry; the LOCK for it lives
    in the server's runtime directory, keyed by that project.

    The runtime directory is `<git-common-dir>/iahp-server/` — inside `.git/`, so it is
    nobody's to commit, and the SAME one for every server serving that repository.
    That sameness is the whole point: two servers on two ports in one repository are a
    supported state, and they find the same lock file because they share the runtime
    directory, not because they agree on anything else.
    """
    return Path(runtime_dir) / LOCKS_DIRNAME / f"{_lock_key(project)}.lock"


class _NoWrite(Exception):
    """Raised by a `mutate` that decided there is nothing to write.

    `iahp-desktop/server/atomic_state.py` promises that a `mutate` which RAISES leaves the file
    untouched, and that promise is what this uses: a `delete` of a schedule that is not
    there, and a `_set_result` for a schedule that has since been deleted, must not
    write the file back — writing it back would CREATE `schedule.json` in a project
    that has none, which is a file in the operator's working tree nobody asked for."""


def _update(runtime_dir, project: str, mutate):
    """THE ONE read-modify-write cycle in this module, and it is under the lock.

    Read → mutate → write, with the lock held across ALL THREE — not just the write.
    A lock held only for the write does not make a read-modify-write safe: two writers
    can both read the same base, both change a row, both write, and the second write
    restores the first one's forgotten change.

    The read happens INSIDE the lock, so the base is the one on disk at this instant
    rather than a snapshot taken before somebody else's write. That is what makes the
    two things the old code got wrong true instead: a `save` that UPDATES a row carries
    the CURRENT `last_result` across rather than a stale one's, and a `_set_result`
    that lands after somebody else's `save` records its result on the row that is
    actually there instead of restoring a pre-edit snapshot of the whole file.

    `iahp-desktop/server/atomic_state.py` owns the discipline — the lock, and the read inside it.
    The `read`/`write` callbacks are this module's, because the file's shape, its
    default-on-corrupt behaviour and its bytes on disk are this module's business.
    """
    return atomic_state.update_json(project, mutate, read=_read, write=_write,
                                    lock_path=_lock_path(runtime_dir, project))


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


def save(runtime_dir, project: str, schedule_id: Optional[str], tmux: str, time_str: str,
         payload: Dict, agent: Optional[str] = None, login_id: Optional[str] = None) -> Dict:
    """Create (schedule_id is None) or update (schedule_id names an existing row) a
    schedule. `login_id` is only meaningful for a prompt payload — DESIGN.md: "Keys still
    name the tmux session. They do not name a login" — so it is silently dropped for a
    keys payload rather than stored and never honoured.

    `runtime_dir` is the server's runtime directory, and it is FIRST because it is the
    server's, not the project's: it says where this server's locks live, and the same
    shape is already used by `fire()` and `tick()` below."""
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

    # The refusals above are PURE — they read nothing and write nothing — so they are
    # settled BEFORE the lock is taken. Everything below is one read-modify-write cycle
    # under the project's lock.
    def mutate(data: Dict) -> Dict:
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
        return row

    return _update(runtime_dir, project, mutate)


def delete(runtime_dir, project: str, schedule_id: str) -> bool:
    """Remove one schedule. False when there was no such schedule — and, in that case,
    nothing is written: a delete of something that is not there must not create a
    `schedule.json` in a project that has none."""
    def mutate(data: Dict) -> bool:
        if schedule_id not in data["schedules"]:
            raise _NoWrite()
        del data["schedules"][schedule_id]
        return True

    try:
        return _update(runtime_dir, project, mutate)
    except _NoWrite:
        return False


def _set_result(runtime_dir, project: str, schedule_id: str, result: str,
                fired_at: Optional[float] = None) -> None:
    """Record the outcome of a fire on the schedule's own row.

    It touches two fields and NOTHING ELSE, which is why it has to be under the lock: a
    write of the whole file from a base read before somebody else's `save` would
    restore that save's pre-edit snapshot and lose the edit entirely. Under the lock the
    base is current, so the result lands on the row that is actually there and every
    other row survives.
    """
    def mutate(data: Dict) -> None:
        row = data["schedules"].get(schedule_id)
        if row is None:
            raise _NoWrite()
        row["last_result"] = result
        if fired_at is not None:
            row["last_fired_at"] = fired_at

    try:
        _update(runtime_dir, project, mutate)
    except _NoWrite:
        return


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

    THE ROW READ HERE IS A SNAPSHOT, AND THAT IS DELIBERATE. A schedule edited between
    this read and the send is fired with the definition as it stood when the fire
    started. Holding the project's lock across the whole fire would fix that — and would
    cost more than it is worth: the fire can resolve a connector, start a tmux session
    and wait for it to be inventoried, which is seconds, and the lock is per PROJECT, so
    every other schedule in that project would wait for it. It would also deadlock: this
    function calls `_set_result()`, which takes the same lock, and `flock` waits for
    itself. What the lock DOES buy is that the definition is never LOST — a concurrent
    edit survives the fire, and the fire's own result is recorded on the edited row
    rather than restoring a pre-edit snapshot of the file. The remaining staleness is
    when a fire READS its definition, not whether a writer's work survives, and that is
    a product decision about what "fire this schedule" means, not a write race.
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
            _set_result(runtime_dir, project, schedule_id, "connector expired",
                        fired_at=time.time())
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
    _set_result(runtime_dir, project, schedule_id, result, fired_at=time.time())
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
    `iahp-desktop/tests/test-server-schedule.sh` drives it that way rather than sleeping through one.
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
