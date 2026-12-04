#!/usr/bin/env python3
"""server-state-concurrency — THE CONCURRENCY GUARD for the server's shared state files.

WHAT THIS IS, and why it exists at all.

Every server state file the iahp server keeps is shared by every server that serves the
same repository, and since the singleton lock became PER-PORT, two servers on two ports in
one repo is a SUPPORTED state — deliberately, so a fixture can run its own server without
killing the operator's (commit 0a2b141). The state files did not get that news. They were
written with the lock held only for the WRITE, or with no lock at all, so two writers can
read the same base and the second write drops the first one's work.

THE SHAPE OF THE PROOF, and why it is a real proof rather than a sleep-and-hope. Two
SEPARATE PROCESSES are started at the same time, each doing one read-modify-write on the
same file. The window between the read and the write is then WIDENED ON PURPOSE, so that
the two windows certainly overlap:

  * For the registry, a BARRIER. `apocrypha_key()` is patched to announce arrival and wait
    for the other worker. In the code as it was, the cache was READ before the candidate
    loop, so both workers had read the cache before either reached the barrier — both
    held the same stale base, and the second write dropped the first one's row. In the
    code as it is now, the read happens UNDER the lock at merge time, so the barrier is
    reached before either read and the two merges serialise.
  * For the rest, a SLEEP inside the module's own read function, immediately after it has
    read. That is the same seam in both versions, so the same test is the red-proof
    before the fix and the guard after it.

NO PORT IS BOUND AND NO SERVER IS STARTED. The state files are read and written through
the modules' own public functions, in throwaway temp directories, so the operator's live
server on 4247 is not touched, stopped, or even noticed.

EXIT CODES: 0 pass · 1 fail · 2 the guard could not run.

Run: python3 iahp-desktop/tests/server-state-concurrency.test.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# The server modules are in iahp-desktop/server/, and the library modules they reach (kb_*,
# server_marker) in _shared/ — the two directories this suite's own directory held before
# the desktop move. Library first, so the server directory ends up at sys.path[0].
SERVER = HERE.parent / "server"
for _root in (HERE.parents[1] / "_shared", SERVER):
    if str(_root) not in sys.path:
        sys.path.insert(0, str(_root))

SLEEP = 0.6          # the widened window, in seconds
BARRIER_TIMEOUT = 60

PASSED = 0
FAILED = 0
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
    return Path(tempfile.mkdtemp(prefix="iahp-state-race."))


def make_repo(path: Path) -> str:
    """A real git repo, because the registry's whole subject is git repositories. Returns
    the resolved git common dir — the registry's primary key."""
    path.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    out = subprocess.run(["git", "init", "-q", str(path)], capture_output=True,
                         text=True, env=env, check=False)
    if out.returncode != 0:
        raise GuardCouldNotRun(f"git init failed in {path}: {out.stderr.strip()}")
    common = subprocess.run(
        ["git", "-C", str(path), "rev-parse", "--path-format=absolute", "--git-common-dir"],
        capture_output=True, text=True, env=env, check=False)
    if common.returncode != 0:
        raise GuardCouldNotRun(f"git rev-parse failed in {path}: {common.stderr.strip()}")
    return common.stdout.strip()


# -- the workers -------------------------------------------------------------
#
# Each worker is a SEPARATE PROCESS, because that is the shape the defect has: two
# servers, not two threads in one server. The seam each worker opens is the module's own
# read function, which is where the read happens in every version of the code.

def worker_registry(spec: dict) -> dict:
    import server_registry as sr
    from server_config import ConfigStore

    barrier = Path(spec["barrier"])
    barrier.mkdir(parents=True, exist_ok=True)
    original = sr.apocrypha_key

    def gated(path):
        value = original(path)
        (barrier / spec["name"]).write_text("arrived")
        deadline = time.time() + BARRIER_TIMEOUT
        while not (barrier / spec["peer"]).exists():
            if time.time() > deadline:
                raise RuntimeError("barrier timeout: the other worker never arrived")
            time.sleep(0.005)
        return value

    sr.apocrypha_key = gated
    store = ConfigStore(spec["repo"])
    sr.rescan([], [spec["managed"]], store, spec["cache"])
    return {"ok": True}


def worker_config(spec: dict) -> dict:
    import server_config as sc

    original = sc._read_json

    def slow(path):
        data = original(path)
        time.sleep(SLEEP)
        return data

    sc._read_json = slow
    store = sc.ConfigStore(spec["repo"])
    store.write_forgotten(spec["key"], {"at": 1, "watermark": 2})
    return {"ok": True}


def worker_daemons(spec: dict) -> dict:
    import server_daemons as sd

    original = sd._read_state

    def slow(runtime_dir):
        data = original(runtime_dir)
        time.sleep(SLEEP)
        return data

    sd._read_state = slow
    sd.forget(spec["runtime"], spec["repo"], spec["key"])
    return {"ok": True}


def worker_connectors(spec: dict) -> dict:
    import server_connectors as sc

    original = sc._read_state

    def slow(runtime_dir):
        data = original(runtime_dir)
        time.sleep(SLEEP)
        return data

    sc._read_state = slow
    row = sc.establish(spec["runtime"], "platform", "label", "secret")
    return {"ok": True, "id": row.get("id")}


def worker_usage(spec: dict) -> dict:
    import server_usage as su

    original = su._read_counts

    def slow(path):
        data = original(path)
        time.sleep(SLEEP)
        return data

    su._read_counts = slow
    su.record_request(spec["runtime"], spec["part"], spec["source"])
    return {"ok": True}


def worker_laya(spec: dict) -> dict:
    import server_laya as sl

    original = sl._read

    def slow(runtime_dir):
        data = original(runtime_dir)
        time.sleep(SLEEP)
        return data

    sl._read = slow
    try:
        sl.save(spec["runtime"], spec["digest"],
                config_patch={spec["field"]: spec["value"]})
    except sl.Stale as exc:
        # A REFUSAL IS NOT A LOSS. The digest guard exists to refuse a write that was
        # composed against a config that has since changed; refusing is the honest
        # answer, and the caller is told. What must never happen is a SILENT loss: a
        # writer that reported success and whose work is not on disk.
        return {"ok": False, "refused": "stale", "detail": str(exc)}
    return {"ok": True, "refused": None}


WORKERS = {
    "registry": worker_registry,
    "config": worker_config,
    "daemons": worker_daemons,
    "connectors": worker_connectors,
    "usage": worker_usage,
    "laya": worker_laya,
}


def run_workers(root: Path, specs: list[tuple[str, dict]]) -> dict:
    """Start every worker at once, then wait for all of them."""
    procs = []
    for name, spec in specs:
        spec = dict(spec, name=name)
        spec_path = root / f"spec-{name}.json"
        spec_path.write_text(json.dumps(spec))
        procs.append((name, subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--worker", str(spec_path)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)))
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


# -- the sections ------------------------------------------------------------

def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def section_registry(root: Path) -> None:
    """THE REGISTRY CACHE — the file this whole exercise is about.

    Two servers rescan the same cache at the same time, each declaring a DIFFERENT
    repository. The union merge is supposed to keep both rows. Before the fix, the second
    server's write dropped the first server's row, because both merged into a base they
    had read before the other one wrote."""
    print("registry.json — two concurrent rescans, one repository each")
    cache = root / "runtime" / "registry.json"
    cache.parent.mkdir(parents=True, exist_ok=True)
    repo_a = root / "repo-a"
    repo_b = root / "repo-b"
    common_a = make_repo(repo_a)
    common_b = make_repo(repo_b)
    cfg_repo = root / "config-repo"
    cfg_repo.mkdir(parents=True, exist_ok=True)
    barrier = root / "barrier"

    results = run_workers(root, [
        ("a", {"action": "registry", "cache": str(cache), "repo": str(cfg_repo),
               "managed": str(repo_a), "barrier": str(barrier), "peer": "b"}),
        ("b", {"action": "registry", "cache": str(cache), "repo": str(cfg_repo),
               "managed": str(repo_b), "barrier": str(barrier), "peer": "a"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"registry: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    entries = (read_json(cache, {}) or {}).get("entries", {})
    missing = [c for c in (common_a, common_b) if c not in entries]
    check("registry: both repositories survive two concurrent rescans",
          missing, [])
    # ONE LOCK PER DATA FILE. The lock is the sibling `<path>.lock`, and it is the SAME
    # one `save_registry_cache` has always used — not a second lock beside it.
    siblings = sorted(p.name for p in cache.parent.iterdir() if p.name.endswith(".lock"))
    check("registry: exactly one sibling lock file", siblings, ["registry.json.lock"])


def section_config(root: Path) -> None:
    """.agents.local.json — ALREADY ATOMIC, and this is the proof that it is.

    `ConfigStore._atomic_update_local()` has always taken its sibling lock around the
    READ as well as the write, so two servers forgetting two different repositories at
    the same time cannot lose one. This section is here to KEEP that true: a file that
    was right once can be broken by the next person who touches it."""
    print(".agents.local.json — two concurrent forgets, one repository each")
    repo = root / "config-repo"
    repo.mkdir(parents=True, exist_ok=True)
    results = run_workers(root, [
        ("a", {"action": "config", "repo": str(repo), "key": "/repo/a"}),
        ("b", {"action": "config", "repo": str(repo), "key": "/repo/b"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"config: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    forgotten = ((read_json(repo / ".agents.local.json", {}) or {})
                 .get("server", {}).get("forgotten", {}))
    missing = [k for k in ("/repo/a", "/repo/b") if k not in forgotten]
    check("config: both forget floors survive two concurrent writes", missing, [])


def section_daemons(root: Path) -> None:
    """daemons.json — the daemon record file, in the SAME shared runtime dir.

    Two servers forgetting two DIFFERENT daemons at the same time: the second server's
    write used to restore the first server's forgotten row, because it wrote back a
    snapshot it had read before the first server's write."""
    print("daemons.json — two concurrent forgets, one daemon each")
    runtime = root / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    repo = root / "daemon-repo"
    repo.mkdir(parents=True, exist_ok=True)
    key_a, key_b = "repo-a::worker", "repo-b::worker"
    (runtime / "daemons.json").write_text(json.dumps({"daemons": {
        key_a: {"port": 1, "pid": None, "started": False},
        key_b: {"port": 2, "pid": None, "started": False},
    }}))
    results = run_workers(root, [
        ("a", {"action": "daemons", "runtime": str(runtime), "repo": str(repo), "key": key_a}),
        ("b", {"action": "daemons", "runtime": str(runtime), "repo": str(repo), "key": key_b}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"daemons: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    daemons = (read_json(runtime / "daemons.json", {}) or {}).get("daemons", {})
    left = [k for k in (key_a, key_b) if k in daemons]
    check("daemons: both forgets survive two concurrent writes", left, [])


def section_connectors(root: Path) -> None:
    """connectors.json — the CANONICAL shape: two writers each ADDING a distinct entry.

    This is the same defect as the registry's, in a file nobody had looked at: two
    servers establishing two different logins at the same time, and the second write
    dropping the first one's row."""
    print("connectors.json — two concurrent establishes, one login each")
    runtime = root / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    results = run_workers(root, [
        ("a", {"action": "connectors", "runtime": str(runtime)}),
        ("b", {"action": "connectors", "runtime": str(runtime)}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"connectors: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    rows = (read_json(runtime / "connectors.json", {}) or {}).get("connectors", {})
    check("connectors: both logins survive two concurrent writes", len(rows), 2)


def section_usage(root: Path) -> None:
    """usage-counts.json — a counter, and a counter that loses counts is a lie."""
    print("usage-counts.json — two concurrent counts, one part each")
    runtime = root / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    results = run_workers(root, [
        ("a", {"action": "usage", "runtime": str(runtime), "part": "E15.1",
               "source": "harness-a"}),
        ("b", {"action": "usage", "runtime": str(runtime), "part": "E15.2",
               "source": "harness-b"}),
    ])
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"usage: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
    parts = (read_json(runtime / "usage-counts.json", {}) or {}).get("parts", {})
    missing = [p for p in ("E15.1", "E15.2") if p not in parts]
    check("usage: both counted parts survive two concurrent counts", missing, [])


def section_laya(root: Path) -> None:
    """laya.json — digest-GATED, so the loss was SILENT and the guard never fired.

    Two servers saving a config at the same time, each changing a different field. Both
    read the same digest, so both passed the guard, and the second write dropped the
    first one's field while reporting success. A refusal is not a loss: what must never
    happen is a writer that reported success and whose work is not on disk."""
    print("laya.json — two concurrent saves, one field each")
    import server_laya as sl

    runtime = root / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    digest = sl.resolve(str(runtime))["digest"]
    results = run_workers(root, [
        ("a", {"action": "laya", "runtime": str(runtime), "digest": digest,
               "field": "daemon_id", "value": "worker-a"}),
        ("b", {"action": "laya", "runtime": str(runtime), "digest": digest,
               "field": "endpoint", "value": "worker-b"}),
    ])
    outcomes = {}
    for name, res in results.items():
        if res["rc"] != 0:
            bad(f"laya: worker {name} ran", f"exit {res['rc']}\n{res['stderr']}")
            return
        outcomes[name] = json.loads(res["stdout"].strip().splitlines()[-1])
    config = (read_json(runtime / "laya.json", {}) or {}).get("config", {})
    lost = []
    for name, field, value in (("a", "daemon_id", "worker-a"), ("b", "endpoint", "worker-b")):
        if config.get(field) == value:
            continue
        if outcomes.get(name, {}).get("refused") == "stale":
            continue  # refused, and told so — not a loss
        lost.append(f"{name}:{field}")
    check("laya: neither save is silently lost", lost, [])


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
        ("registry", section_registry),
        ("config", section_config),
        ("daemons", section_daemons),
        ("connectors", section_connectors),
        ("usage", section_usage),
        ("laya", section_laya),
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
    print(f"\n{PASSED} checks passed, {FAILED} failed, {elapsed:.1f}s")
    if FAILED:
        print("\n".join(f"  - {f}" for f in FAILURES))
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
