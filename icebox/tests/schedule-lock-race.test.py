#!/usr/bin/env python3
"""schedule-lock-race — THE CONCURRENCY GUARD for a schedule's definition.

WHAT THIS IS, and why it exists at all.

`schedule.json` lives at the PROJECT ROOT — docs/DESIGN.md § Schedule: "Save writes the
definition into the target project, and the definition names no path on this machine."
The definition travels with the project, so it is the one shared state file the server
does not keep in its own runtime directory. And because the server's singleton lock
became PER-PORT (commit 0a2b141, so a fixture can run its own server without killing the
operator's), two servers serving one repository are a SUPPORTED state. `save()`,
`delete()` and `_set_result()` each read the whole file, change one row and write the
whole file back — a read-modify-write with no lock — so two of them can read the same
base and the second write can restore the first one's forgotten change.

THE SHAPE OF THE PROOF, and why it is a real proof rather than a sleep-and-hope. Two
SEPARATE PROCESSES are started at the same time, each doing one read-modify-write on the
same file. The window between the read and the write is then WIDENED ON PURPOSE, so that
the two windows certainly overlap: the module's own read function is patched to sleep
after it has read, exactly as `minion-watch/tests/server-state-concurrency.test.py` does for the six
files whose lock is a SIBLING of the data file. In the code as it was, the file was read
before any lock, so both workers had read the same base and the second write dropped the
first one's row. In the code as it is now, the read happens UNDER the lock, so the second
worker cannot even reach its read until the first has written.

THE SAME TEST, BEFORE AND AFTER. The fix threaded the server's runtime directory into
`save()` and `_set_result()`, so those functions have a different signature now. The
workers ADAPT to whichever signature the module under test has, so this one file is the
red-proof against the old code and the guard against the new one — the claim is measured,
not asserted.

WHY A SLEEP AND NOT A BARRIER, when a barrier would be stronger. A barrier cannot be used
at this seam: in the fixed code the read is INSIDE the lock, so the first worker would
hold the lock and wait for a second worker that cannot get the lock — a deadlock, not a
test. The sleep is what the sibling suite uses for the same reason, and its adequacy is
not taken on trust: the MUTANT section below runs the same race with the lock removed and
asserts that the mutant LOSES a row, so a sleep too short to overlap would turn that
assertion red rather than quietly make the suite vacuous.

NO PORT IS BOUND AND NO SERVER IS STARTED. The file is read and written through the
module's own functions, in throwaway temp directories, so the operator's live server on
4247 is not touched, stopped, or even noticed.

EXIT CODES: 0 pass · 1 fail · 2 the guard could not run.

Run: python3 minion-watch/tests/schedule-lock-race.test.py
"""

from __future__ import annotations

import inspect
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# The server modules are in minion-watch/server/, and the library modules they reach (kb_*,
# server_marker) in _shared/ — the two directories this suite's own directory held before
# the desktop move. Library first, so the server directory ends up at sys.path[0].
SERVER = HERE.parent / "server"
for _root in (HERE.parents[1] / "_shared", SERVER):
    if str(_root) not in sys.path:
        sys.path.insert(0, str(_root))

SLEEP = 0.6          # the widened window, in seconds

PASSED = 0
FAILED = 0
SKIPPED = 0
FAILURES: list[str] = []


def ok(name: str) -> None:
    global PASSED
    PASSED += 1
    print(f"  ok    {name}")


def bad(name: str, why: str) -> None:
    global FAILED
    FAILED += 1
    FAILURES.append(f"{name}\n     {why}")
    print(f"  FAIL  {name} — {why}")


def skip(name: str, why: str) -> None:
    global SKIPPED
    SKIPPED += 1
    print(f"  skip  {name} — {why}")


def check(name: str, got, want) -> None:
    if got == want:
        ok(name)
    else:
        bad(name, f"expected {want!r}, got {got!r}")


# -- the fixture -------------------------------------------------------------

class GuardCouldNotRun(RuntimeError):
    pass


def _inside_a_repo(path: Path) -> bool:
    """Whether `path` already belongs to a git repo this fixture did not create.

    The repo's own `_shared/fixture-root.sh` refuses a fixture root that is, or is
    inside, a real checkout, and says why: `mktemp -d` with no template inherits
    TMPDIR, and one session's TMPDIR resolved into a live checkout and the fixture
    landed on the repo root. The suite passed, on a repo whose README it had just
    destroyed. This is the same guard, in Python."""
    probe = path
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    env = {k: v for k, v in os.environ.items()
           if k not in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR")}
    out = subprocess.run(["git", "-C", str(probe), "rev-parse", "--absolute-git-dir"],
                         capture_output=True, text=True, env=env, check=False)
    return out.returncode == 0 and bool(out.stdout.strip())


def fixture_root() -> Path:
    base = Path(tempfile.gettempdir()).resolve()
    if _inside_a_repo(base):
        raise GuardCouldNotRun(
            f"the temporary directory is inside a git checkout ({base}); refusing to "
            f"build a fixture there — set TMPDIR to somewhere no repo contains")
    home = str(Path.home())
    if base == Path(home) / "src" or str(base).startswith(str(Path(home) / "src") + os.sep):
        raise GuardCouldNotRun(f"the temporary directory is under ~/src ({base}); refusing")
    return Path(tempfile.mkdtemp(prefix="iahp-schedule-race."))


# -- calling a module whose signature may or may not carry a runtime dir ------
#
# The fix threaded the server's runtime directory into the three writers, so a module
# that predates the fix has a different signature. The workers adapt, which is what lets
# ONE test be the red-proof against the old code AND the guard against the new one.

def _takes_runtime(fn) -> bool:
    try:
        params = list(inspect.signature(fn).parameters)
    except (TypeError, ValueError):
        return False
    return bool(params) and params[0] == "runtime_dir"


def call_save(ss, runtime: str, project: str, schedule_id, tmux: str, time_str: str,
              text: str, agent=None):
    payload = {"kind": "prompt", "text": text}
    if _takes_runtime(ss.save):
        return ss.save(runtime, project, schedule_id, tmux, time_str, payload, agent=agent)
    return ss.save(project, schedule_id, tmux, time_str, payload, agent=agent)


def call_set_result(ss, runtime: str, project: str, schedule_id: str, result: str,
                    fired_at: float) -> None:
    if _takes_runtime(ss._set_result):
        ss._set_result(runtime, project, schedule_id, result, fired_at=fired_at)
    else:
        ss._set_result(project, schedule_id, result, fired_at=fired_at)


# -- the workers -------------------------------------------------------------
#
# Each worker is a SEPARATE PROCESS, because that is the shape the defect has: two
# servers, not two threads in one server.

def _slow_read(original):
    """The widened window: read, then wait, so the two workers' read→write windows
    overlap. The sleep is AFTER the read, so both workers have read the same base
    before either writes — which is exactly the state the defect needs."""
    def wrapper(project):
        data = original(project)
        time.sleep(SLEEP)
        return data
    return wrapper


def worker_save(spec: dict) -> dict:
    """Create a schedule, or update one, the way the route does."""
    import server_schedule as ss

    original = ss._read
    ss._read = _slow_read(original)
    try:
        row = call_save(ss, spec["runtime"], spec["project"], spec.get("schedule_id"),
                        spec["tmux"], spec["time"], spec["text"], agent=spec.get("agent"))
    finally:
        ss._read = original
    return {"ok": True, "id": row.get("id")}


def worker_result(spec: dict) -> dict:
    """Record a fire's result on a row — the write that must not restore a snapshot."""
    import server_schedule as ss

    original = ss._read
    ss._read = _slow_read(original)
    try:
        call_set_result(ss, spec["runtime"], spec["project"], spec["schedule_id"],
                        spec["result"], time.time())
    finally:
        ss._read = original
    return {"ok": True}


WORKERS = {
    "save": worker_save,
    "result": worker_result,
}


def run_workers(root: Path, specs: list[tuple[str, dict]], mutant: Path | None = None) -> dict:
    """Start every worker at once, then wait for all of them.

    `mutant` is a directory holding a COPY of `server_schedule.py` with the lock
    removed. It goes FIRST on the worker's `sys.path`, so `import server_schedule`
    finds the copy and the real module — the one under test — is not imported at all.
    The copy's own imports (`server_cron`, `server_connectors`, `atomic_state`) still
    resolve to the real ones, because the mutant directory holds nothing else."""
    procs = []
    for name, spec in specs:
        spec = dict(spec, name=name)
        spec_path = root / f"spec-{name}.json"
        spec_path.write_text(json.dumps(spec))
        env = dict(os.environ)
        if mutant is not None:
            env["IAHP_SCHEDULE_MUTANT"] = str(mutant)
        procs.append((name, subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--worker", str(spec_path)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)))
    out = {}
    for name, proc in procs:
        try:
            stdout, stderr = proc.communicate(timeout=180)
        except subprocess.TimeoutExpired:
            proc.kill()
            stdout, stderr = proc.communicate()
            out[name] = {"rc": 2, "stdout": stdout, "stderr": stderr + "\nTIMED OUT"}
            continue
        out[name] = {"rc": proc.returncode, "stdout": stdout, "stderr": stderr}
    return out


def worker_main(spec_path: str) -> int:
    spec = json.loads(Path(spec_path).read_text())
    mutant = os.environ.get("IAHP_SCHEDULE_MUTANT")
    if mutant:
        sys.path.insert(0, mutant)
    fn = WORKERS[spec["action"]]
    try:
        result = fn(spec)
    except Exception as exc:  # noqa: BLE001 - the worker's failure IS the finding
        import traceback
        traceback.print_exc()
        print(json.dumps({"ok": False, "error": repr(exc)}))
        return 1
    print(json.dumps(result))
    return 0


# -- the mutant --------------------------------------------------------------

# THE UNLOCKED `_update`, exactly as the code read before the fix: read the whole
# file, change one row, write the whole file back, with no lock anywhere. It is
# written out here rather than patched in with a regular expression so that the
# mutant IS the old code, not something that merely resembles it.
UNLOCKED_UPDATE = '''def _update(runtime_dir, project: str, mutate):
    """THE MUTANT: the read-modify-write with NO LOCK AT ALL - the code as it was."""
    data = _read(project)
    result = mutate(data)
    _write(project, data)
    return result
'''


def make_mutant(root: Path) -> Path:
    """A copy of the module with the lock removed.

    A module that has no `_update()` at all is ALREADY the unlocked code — that is
    what the code looked like before the fix — so it is copied as it stands. Raises if
    the copy cannot be made: a mutant that silently failed to apply would make the
    red-proof vacuous."""
    src = (SERVER / "server_schedule.py").read_text()
    if "def _update(" in src:
        start = src.index("def _update(")
        end = src.index("\ndef ", start + 1)
        mutant_src = src[:start] + UNLOCKED_UPDATE + src[end + 1:]
        if "atomic_state.update_json" in mutant_src:
            raise GuardCouldNotRun("the mutation did not remove the lock — the red-proof "
                                   "would be vacuous")
    else:
        mutant_src = src
    out = root / "mutant"
    out.mkdir(parents=True, exist_ok=True)
    (out / "server_schedule.py").write_text(mutant_src)
    return out


# -- the sections ------------------------------------------------------------

def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def rows_of(project: Path) -> dict:
    return (read_json(project / "schedule.json", {}) or {}).get("schedules", {})


def make_project(root: Path, name: str) -> Path:
    project = root / name
    project.mkdir(parents=True, exist_ok=True)
    return project


def section_create(root: Path) -> None:
    """TWO CONCURRENT CREATES — the shape that LOSES A ROW.

    Each worker creates a schedule of its own in the same project. Both read the same
    base (the file the first one wrote is not there yet), each adds its own row, each
    writes the whole file back — and the second write restores the file as it was
    before the first write. One row is gone, and BOTH workers were told they succeeded."""
    print("schedule.json — two concurrent creates, one project")
    project = make_project(root, "create-project")
    runtime = root / "runtime"
    results = run_workers(root, [
        ("a", {"action": "save", "runtime": str(runtime), "project": str(project),
               "tmux": "tmux-a", "time": "0 0 1 1 *", "text": "alpha"}),
        ("b", {"action": "save", "runtime": str(runtime), "project": str(project),
               "tmux": "tmux-b", "time": "0 0 1 1 *", "text": "bravo"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"create: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    rows = rows_of(project)
    check("create: both schedules survive two concurrent creates", len(rows), 2)
    tmuxes = sorted(r.get("tmux") for r in rows.values())
    check("create: …and they are the two different ones", tmuxes, ["tmux-a", "tmux-b"])


def section_update(root: Path) -> None:
    """TWO CONCURRENT UPDATES, EACH OF A DIFFERENT ROW.

    The rows exist before the race, so the base both writers read is not empty — and
    each writer's change is to a row the other does not touch. The lost update here is
    not a missing row but a REVERTED one: the second write puts the first writer's
    edited value back to what it was."""
    print("schedule.json — two concurrent updates, one row each")
    project = make_project(root, "update-project")
    runtime = root / "runtime"
    seeds = {"row-a": {"id": "row-a", "tmux": "tmux-a", "time": "0 0 1 1 *",
                       "payload": {"kind": "prompt", "text": "original-a"},
                       "agent": None, "login_id": None, "last_result": "never",
                       "last_fired_at": None},
             "row-b": {"id": "row-b", "tmux": "tmux-b", "time": "0 0 1 1 *",
                       "payload": {"kind": "prompt", "text": "original-b"},
                       "agent": None, "login_id": None, "last_result": "never",
                       "last_fired_at": None}}
    (project / "schedule.json").write_text(json.dumps({"schedules": seeds}, indent=2))
    results = run_workers(root, [
        ("a", {"action": "save", "runtime": str(runtime), "project": str(project),
               "schedule_id": "row-a", "tmux": "tmux-a2", "time": "0 0 1 1 *",
               "text": "edited-a"}),
        ("b", {"action": "save", "runtime": str(runtime), "project": str(project),
               "schedule_id": "row-b", "tmux": "tmux-b2", "time": "0 0 1 1 *",
               "text": "edited-b"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"update: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    rows = rows_of(project)
    check("update: row-a kept its edit", rows.get("row-a", {}).get("tmux"), "tmux-a2")
    check("update: row-b kept its edit", rows.get("row-b", {}).get("tmux"), "tmux-b2")
    check("update: the payload of row-a kept its edit",
          (rows.get("row-a", {}).get("payload") or {}).get("text"), "edited-a")
    check("update: the payload of row-b kept its edit",
          (rows.get("row-b", {}).get("payload") or {}).get("text"), "edited-b")


def section_result(root: Path) -> None:
    """A FIRE'S RESULT LANDING ON TOP OF SOMEBODY ELSE'S EDIT.

    `_set_result()` writes the whole file back after changing one field. From a base
    read before somebody else's `save`, that write restores the pre-edit snapshot —
    the edit is not merely stale, it is GONE. This is the sharpest form of the defect:
    the writer reports success, and its work is not on disk."""
    print("schedule.json — a fire's result racing an edit of the same row")
    project = make_project(root, "result-project")
    runtime = root / "runtime"
    seeds = {"row-a": {"id": "row-a", "tmux": "tmux-a", "time": "0 0 1 1 *",
                       "payload": {"kind": "prompt", "text": "original-a"},
                       "agent": None, "login_id": None, "last_result": "never",
                       "last_fired_at": None}}
    (project / "schedule.json").write_text(json.dumps({"schedules": seeds}, indent=2))
    results = run_workers(root, [
        ("a", {"action": "result", "runtime": str(runtime), "project": str(project),
               "schedule_id": "row-a", "result": "fired"}),
        ("b", {"action": "save", "runtime": str(runtime), "project": str(project),
               "schedule_id": "row-a", "tmux": "tmux-a-edited", "time": "0 0 1 1 *",
               "text": "edited-a"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"result: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    rows = rows_of(project)
    row = rows.get("row-a", {})
    check("result: the edit the fire raced is still on disk", row.get("tmux"), "tmux-a-edited")
    check("result: …and the fire's own result was recorded", row.get("last_result"), "fired")


def section_lock_placement(root: Path) -> None:
    """WHERE THE LOCK LIVES, AND HOW IT IS KEYED.

    docs/DESIGN.md § Schedule: the definition may live at the project root, but the LOCK
    for it lives in the server's runtime directory, keyed by that project. So:
      * the lock is NOT in the operator's working tree — `git status` stays clean;
      * it IS under `<runtime>/locks/`;
      * two projects get two different locks, so one project's writes never block
        another's;
      * one project gets exactly one lock, however it is spelled."""
    print("schedule.json — the lock's placement and its key")
    import server_schedule as ss

    if not hasattr(ss, "_lock_path"):
        skip("lock: the module under test has no lock yet",
             "this is the state BEFORE the fix; the red-proof is the race above")
        return

    runtime = root / "runtime"
    project_a = make_project(root, "lock-project-a")
    project_b = make_project(root, "lock-project-b")
    lock_a = ss._lock_path(runtime, str(project_a))
    lock_b = ss._lock_path(runtime, str(project_b))
    check("lock: the lock for a project is under <runtime>/locks/",
          lock_a.parent, runtime / "locks")
    check("lock: two projects get two different locks", lock_a == lock_b, False)
    check("lock: the lock file is named for the project",
          lock_a.name.startswith("schedule-"), True)
    check("lock: the key is a digest, not the project's path",
          str(project_a) in lock_a.name, False)
    # One project, two spellings, one lock.
    same = ss._lock_path(runtime, str(project_a) + "/")
    check("lock: one project spelled two ways gets ONE lock", same, lock_a)

    # A real write puts the lock where it belongs, and leaves the project clean.
    call_save(ss, str(runtime), str(project_a), None, "tmux-a", "0 0 1 1 *", "t")
    check("lock: a write creates the lock under <runtime>/locks/", lock_a.exists(), True)
    strays = sorted(p.name for p in project_a.iterdir() if p.name.endswith(".lock"))
    check("lock: NO lock file in the operator's project directory", strays, [])
    check("lock: the project's only file is its own definition",
          sorted(p.name for p in project_a.iterdir()), ["schedule.json"])


def section_mutant(root: Path) -> None:
    """THE RED-PROOF: the same race, against a copy of the module with NO LOCK.

    If the copy did NOT lose a row, this suite would be a guard that cannot fail. So
    the copy is asserted to lose one, every run."""
    print("schedule.json — the RED-PROOF: the same race with the lock removed")
    mutant = make_mutant(root)
    project = make_project(root, "mutant-project")
    runtime = root / "mutant-runtime"
    results = run_workers(root, [
        ("a", {"action": "save", "runtime": str(runtime), "project": str(project),
               "tmux": "tmux-a", "time": "0 0 1 1 *", "text": "alpha"}),
        ("b", {"action": "save", "runtime": str(runtime), "project": str(project),
               "tmux": "tmux-b", "time": "0 0 1 1 *", "text": "bravo"}),
    ], mutant=mutant)
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"mutant: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    rows = rows_of(project)
    check("mutant: the UNLOCKED copy LOSES a row (so this guard CAN fail)", len(rows), 1)


# -- the run -----------------------------------------------------------------

def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--worker":
        if len(sys.argv) < 3:
            print("worker mode needs a spec path", file=sys.stderr)
            return 2
        return worker_main(sys.argv[2])

    started = time.time()
    try:
        root = fixture_root()
    except GuardCouldNotRun as exc:
        print(f"GUARD COULD NOT RUN: {exc}", file=sys.stderr)
        return 2

    sections = [
        ("create", section_create),
        ("update", section_update),
        ("result", section_result),
        ("lock", section_lock_placement),
        ("mutant", section_mutant),
    ]
    try:
        for name, fn in sections:
            try:
                fn(root)
            except GuardCouldNotRun as exc:
                print(f"GUARD COULD NOT RUN in {name}: {exc}", file=sys.stderr)
                return 2
            except Exception as exc:  # noqa: BLE001 - a section that cannot run is a FAIL
                import traceback
                traceback.print_exc()
                bad(f"{name}: the section ran", repr(exc))
    finally:
        import shutil
        shutil.rmtree(root, ignore_errors=True)

    elapsed = time.time() - started
    print(f"\n{PASSED} checks passed, {FAILED} failed, {SKIPPED} skipped, {elapsed:.1f}s")
    if FAILED:
        print("\n".join(f"  - {f}" for f in FAILURES))
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
