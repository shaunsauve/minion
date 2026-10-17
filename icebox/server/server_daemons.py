#!/usr/bin/env python3
"""server_daemons.py — E15.16. A registered daemon is a recipe the operator starts.

REGISTRATION IS A FILE, NOT CODE THIS SERVER IMPORTS. A skill ships `daemon.json` beside
its `SKILL.md`; a managed project ships the same file at its root. Finding one lists the
daemon as `stopped` and starts nothing — the recipe says how to invoke it, not that it
should be running.

THE ONE RULE THAT SHAPES EVERYTHING HERE, from the amux gate at the top of
docs/EPICS.md § E15: **a status field in the server's own database is the defect, not the
feature.** `amux-rs workers list` reported empty while a worker ran, and `running: true`
for a pane that died at launch, and that is why nobody trusted it. So this module stores
only what cannot be re-derived — the recipe's source, the allocated port, the pid, the
operator's INTENT, and the exit code of a process that has already gone — and computes
`state` from `kill -0` at the moment it is asked. Nothing writes `running` anywhere.

The intent is the subtle half. "Did the operator start this" is not observable from the
process table: a daemon the operator started and that then crashed looks exactly like one
nobody ever started, and the difference decides whether a parent restart brings it back.
So intent is recorded, and liveness never is.

PORTS. The lowest free port inside the range the REPO DECLARES — `harness.agentPortRange`
in its own `.agents.json`, with `harness.reservedPorts` held off — on 127.0.0.1 only, never
this server's own. The assignment is remembered against `source path + id` so a restart
keeps it — and a port is allocated at FIRST START rather than at registration, because a
recipe nobody has run has no claim on one.

The range was `range(4300, 4400)` here once, and that was the defect: an agent reading only
`.agents.json` could not know which ports a registered daemon might bind, because the
declared range and the real one disagreed and only one of them was in the file agents read.
So it is read, not declared here — and a repo that declares none gets a refusal, never a
fallback, for the reason `_shared/harness-rung.sh` gives at its own default: a guessed port
range is how something binds a port somebody else declared theirs.
"""

import json
import os
import signal
import socket
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

STATE_BASENAME = "daemons.json"
RECIPE_BASENAME = "daemon.json"
LOG_DIRNAME = "daemon-logs"
# What the detail shows. Bounded on READ rather than on write: a daemon's own output is its
# business and truncating the file would lose the line somebody needs; reading the tail
# costs the same whether the file is a kilobyte or a gigabyte.
LOG_TAIL_BYTES = 16384

# Skipped when walking a watch path, even when the path names one of them. A watcher that
# stats node_modules is a watcher nobody will leave running.
SKIP_DIRS = frozenset({"node_modules", ".git", "dist", "__pycache__", ".venv"})


class DaemonError(RuntimeError):
    pass


# -- recipes -----------------------------------------------------------------

def _read_recipe_file(path: Path, source: str) -> List[Dict]:
    """One `daemon.json`, as a list of recipes. A malformed file is REPORTED, never
    skipped: a registration that silently does not register is indistinguishable from one
    nobody wrote, and the operator who wrote it will be looking for their daemon."""
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        return [{"source": source, "path": str(path), "invalid": str(exc)}]
    entries = data.get("daemons") if isinstance(data, dict) else None
    if not isinstance(entries, list):
        return [{"source": source, "path": str(path),
                 "invalid": "daemon.json must be an object with a `daemons` list"}]
    out = []
    for entry in entries:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not entry["id"]:
            out.append({"source": source, "path": str(path),
                        "invalid": "every daemon needs a non-empty string id"})
            continue
        command = entry.get("command")
        if not isinstance(command, list) or not command or not all(isinstance(c, str) for c in command):
            out.append({"source": source, "path": str(path), "id": entry["id"],
                        "invalid": "`command` must be a non-empty list of strings"})
            continue
        out.append({
            "key": f"{path.parent}::{entry['id']}",
            "id": entry["id"],
            "source": source,
            "path": str(path),
            "dir": str(path.parent),
            "command": command,
            "cwd": entry.get("cwd", "."),
            "watch": [w for w in entry.get("watch", []) if isinstance(w, str)],
            "ready": entry.get("ready"),
        })
    return out


def discover(repo_root: str, managed_projects: Optional[List[str]] = None) -> List[Dict]:
    """Every recipe this server can see: one per skill directory in its own repo that
    ships a `daemon.json`, plus one at the root of each managed project.

    Skills first and projects second, both sorted, so two runs list them in the same order
    — an order that changes between reads makes a list nobody can diff."""
    found: List[Dict] = []
    root = Path(repo_root)
    for skill in sorted(root.glob("*/SKILL.md")):
        recipe = skill.parent / RECIPE_BASENAME
        if recipe.is_file():
            found.extend(_read_recipe_file(recipe, f"skill:{skill.parent.name}"))
    for project in sorted(managed_projects or []):
        recipe = Path(project) / RECIPE_BASENAME
        if recipe.is_file():
            found.extend(_read_recipe_file(recipe, f"project:{Path(project).name}"))
    return found


# -- the record (intent, port, pid — never liveness) -------------------------

def state_path(runtime_dir) -> Path:
    return Path(runtime_dir) / STATE_BASENAME


def log_path(runtime_dir, key: str) -> Path:
    """One file per daemon, stdout and stderr COMBINED — the order they were written in is
    information, and two files lose it."""
    safe = "".join(c if c.isalnum() or c in "-_." else "_" for c in key)
    return Path(runtime_dir) / LOG_DIRNAME / f"{safe}.log"


def log_tail(runtime_dir, key: str, limit: int = LOG_TAIL_BYTES) -> str:
    path = log_path(runtime_dir, key)
    try:
        with open(path, "rb") as fh:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - limit))
            data = fh.read()
    except OSError:
        return ""
    text = data.decode("utf-8", errors="replace")
    if size > limit:
        # Said outright. A tail presented as the whole output is a reader concluding the
        # daemon printed nothing before this point.
        text = f"[... {size - limit} earlier bytes not shown ...]\n" + text
    return text


def _read_state(runtime_dir) -> Dict:
    try:
        data = json.loads(state_path(runtime_dir).read_text())
    except (OSError, ValueError):
        return {"daemons": {}}
    if not isinstance(data, dict) or not isinstance(data.get("daemons"), dict):
        return {"daemons": {}}
    return data


def _write_state(runtime_dir, data: Dict) -> None:
    path = state_path(runtime_dir)
    tmp = tempfile.NamedTemporaryFile("w", dir=str(path.parent), delete=False)
    try:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    finally:
        tmp.close()
    os.replace(tmp.name, path)


# The Popen handles for daemons THIS server process started. Held in memory only, and
# deliberately not persisted: after a restart the handles are gone and the pids belong to
# no one this process can wait on, which is the case `kill -0` answers correctly.
_CHILDREN: Dict[str, "object"] = {}


def _pid_alive(pid: Optional[int]) -> bool:
    """The thing itself, asked now. Never a stored flag.

    `kill -0` ALONE IS NOT ENOUGH when this server is the parent, and that is a real defect
    this module shipped first: a child that has exited but not been waited on is a ZOMBIE,
    and a zombie answers `kill -0` perfectly happily. The suite killed a daemon behind the
    server's back and the server still called it running — the exact "status that lies"
    failure the amux gate names, arrived by a route nobody expected.

    So: when we hold the Popen, `poll()` decides, because it reaps and knows the exit code.
    When we do not — any daemon started before this server process existed — `kill -0` is
    the right and only answer.
    """
    if not isinstance(pid, int) or pid <= 0:
        return False
    for key, child in list(_CHILDREN.items()):
        if getattr(child, "pid", None) == pid:
            if child.poll() is None:
                return True
            _CHILDREN.pop(key, None)
            return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        # It exists and belongs to someone else. Alive is the honest answer; whether we
        # may signal it is a different question, asked when we try.
        return True


def _reap_exit_code(key: str, pid: Optional[int]) -> Optional[int]:
    """The exit code of a child we are the parent of, once it has gone. None when the
    process is alive, or when it was not ours to wait on."""
    child = _CHILDREN.get(key)
    if child is None or getattr(child, "pid", None) != pid:
        return None
    return child.poll()


def _free_port(taken: set, own_port: Optional[int], low: int, high: int,
               reserved: frozenset) -> int:
    """The lowest port in the DECLARED range that is free NOW, not already assigned, and
    not reserved.

    Bound-and-closed rather than merely absent from the record: another program may hold a
    port this server never assigned, and allocating it would hand the daemon a failure at
    start that reads as the daemon's fault.

    `reserved` is `harness.reservedPorts`, and it is a SEPARATE check from `own_port` rather
    than a redundant one. `own_port` covers the single case this repo happens to have — its
    own server — and a reserved port that is not this server's port is exactly the one an
    allocator knowing only its own would hand to something that was told to stay off it.
    """
    for port in range(low, high + 1):
        if port in taken or port == own_port or port in reserved:
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
        return port
    raise DaemonError(
        f"no free port in the declared range {low}-{high}"
        + (f" ({len(reserved)} of them reserved)" if reserved else ""))


# -- the declared range ------------------------------------------------------
#
# Read from the repo's own `.agents.json`, which is where `_shared/harness-rung.sh` reads
# it from and where every other harness in this repo gets its ports. `.agents.local.json`
# is deliberately NOT consulted: `harness` is a declared, hand-written block of
# `.agents.json`, and a second file holding a second opinion about which ports an agent may
# bind is precisely the disagreement this section exists to remove.

_RANGE_CACHE: Dict[str, tuple] = {}
_RANGE_CACHE_MAX = 8


def _harness_block(repo_root: str) -> Dict:
    """The `harness` block, or {} for a repo that has none. An unparseable file reads as
    absent and never fatal — nothing in this module writes it."""
    try:
        with open(os.path.join(repo_root, ".agents.json")) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {}
    block = data.get("harness") if isinstance(data, dict) else None
    return block if isinstance(block, dict) else {}


def _valid_range(raw) -> Optional[Tuple[int, int]]:
    """A declared range, or None when it is not one. `low == high` is a legal one-port
    range and is honoured: a fixture declaring exactly the ports it wants is the sharpest
    statement of intent available, and quietly widening it would undo that."""
    if (not isinstance(raw, list) or len(raw) != 2
            or not all(isinstance(v, int) and not isinstance(v, bool) for v in raw)):
        return None
    low, high = raw
    if not (1 <= low <= high <= 65535):
        return None
    return (low, high)


def declared_ports(repo_root: str) -> Optional[Tuple[Tuple[int, int], frozenset]]:
    """`((low, high), reserved)` from `harness`, or None when the repo declares no usable
    range. None rather than a raise, because a caller DISPLAYING the range (`GET /daemons`)
    has to answer either way; `port_plan()` is the one that refuses.

    Cached on the file's (mtime_ns, size), exactly as server_config.ConfigStore.resolve()
    caches and for the same reason: two stats are the price of noticing a hand edit, a
    re-parse is the price of having one. The server already re-resolves its whole `server`
    block on every request, so this adds no new discipline — it is that cache applied to a
    different top-level key, because ConfigStore merges `server` and nothing else."""
    path = os.path.join(repo_root, ".agents.json")
    try:
        st = os.stat(path)
        key = (st.st_mtime_ns, st.st_size)
    except OSError:
        key = None
    cached = _RANGE_CACHE.get(repo_root)
    if cached is not None and cached[0] == key:
        return cached[1]

    harness = _harness_block(repo_root)
    span = _valid_range(harness.get("agentPortRange"))
    plan = None
    if span is not None:
        declared = harness.get("reservedPorts")
        reserved = frozenset(
            p for p in declared
            if isinstance(p, int) and not isinstance(p, bool) and 1 <= p <= 65535
        ) if isinstance(declared, list) else frozenset()
        plan = (span, reserved)

    if len(_RANGE_CACHE) >= _RANGE_CACHE_MAX:
        _RANGE_CACHE.clear()
    _RANGE_CACHE[repo_root] = (key, plan)
    return plan


def port_plan(repo_root: str) -> Tuple[Tuple[int, int], frozenset]:
    """`declared_ports`, or a refusal naming the key that is missing.

    NO FALLBACK RANGE. That was the whole defect: a hardcoded 4300–4399 meant the range an
    agent could read and the range a daemon actually got were two different facts, and only
    the first was written down anywhere. With nothing declared there is no honest port to
    hand out, so the sentence names which file and which key instead."""
    plan = declared_ports(repo_root)
    if plan is None:
        raise DaemonError(
            f"no port range is declared for daemons: {repo_root}/.agents.json has no usable "
            f"`harness.agentPortRange` (a two-element [low, high] list). The server will not "
            f"guess one — declare it, the way _shared/harness-rung.sh reads it.")
    return plan


# -- the view ----------------------------------------------------------------

def view(runtime_dir, repo_root: str, managed_projects: Optional[List[str]] = None,
         own_port: Optional[int] = None) -> List[Dict]:
    """Every recipe, with its state COMPUTED from the process table right now.

    The five states and what each one is derived from:
      stopped   — no pid recorded, or the operator stopped it
      running   — a recorded pid that `kill -0` answers for
      exited    — the operator started it, and the pid is gone; `exit_code` if we reaped one
      starting  — a pid was recorded within the last second and has not answered yet
      invalid   — the recipe does not parse; the row says so rather than vanishing
    """
    data = _read_state(runtime_dir)
    rows = []
    for recipe in discover(repo_root, managed_projects):
        if "invalid" in recipe:
            rows.append({**recipe, "state": "invalid"})
            continue
        record = data["daemons"].get(recipe["key"], {})
        pid = record.get("pid")
        started_by_operator = bool(record.get("started"))
        alive = _pid_alive(pid)
        # Asked AFTER the liveness check, because poll() is what reaps and therefore what
        # makes the code available at all.
        reaped = None if alive else _reap_exit_code(recipe["key"], pid)
        if alive:
            state = "running"
        elif started_by_operator and pid:
            state = "exited"
        else:
            state = "stopped"
        rows.append({
            **recipe,
            "state": state,
            "pid": pid if alive else None,
            # The port stays on the row after a stop: it is this daemon's assignment, and
            # a restart keeps it. A row with no port has never been started.
            "port": record.get("port"),
            "started_at": record.get("started_at"),
            "stopped_at": record.get("stopped_at"),
            "exit_code": reaped if reaped is not None else record.get("exit_code"),
            "last_restart_reason": record.get("last_restart_reason"),
            # The operator's INTENT, which is the one thing that cannot be re-derived.
            "should_be_running": started_by_operator,
        })
    return rows


def _recipe_for(runtime_dir, repo_root, managed_projects, key) -> Dict:
    for recipe in discover(repo_root, managed_projects):
        if recipe.get("key") == key:
            if "invalid" in recipe:
                raise DaemonError(f"{key} does not parse: {recipe['invalid']}")
            return recipe
    raise DaemonError(f"no registered daemon with key {key!r}")


def start(runtime_dir, repo_root: str, key: str, managed_projects=None,
          own_port: Optional[int] = None, reason: str = "operator") -> Dict:
    """Run the recipe's argv in its cwd, on its port.

    A daemon already running is NOT restarted and says so — a start that silently became a
    restart would drop whatever the running process was doing, on a control the operator
    pressed expecting nothing to happen."""
    import subprocess

    recipe = _recipe_for(runtime_dir, repo_root, managed_projects, key)
    data = _read_state(runtime_dir)
    record = data["daemons"].get(key, {})
    if _pid_alive(record.get("pid")):
        return {"started": False, "reason": f"{recipe['id']} is already running on pid {record['pid']}",
                "port": record.get("port"), "pid": record["pid"]}

    port = record.get("port")
    if port is None:
        taken = {r.get("port") for r in data["daemons"].values() if r.get("port")}
        (low, high), reserved = port_plan(repo_root)
        port = _free_port(taken, own_port, low, high, reserved)

    cwd = str((Path(recipe["dir"]) / recipe["cwd"]).resolve())
    if not Path(cwd).is_dir():
        raise DaemonError(f"cwd does not exist: {cwd}")
    argv = [a.replace("{port}", str(port)) for a in recipe["command"]]
    env = dict(os.environ, PORT=str(port), IAHP_PORT=str(port))

    try:
        # Its own session, so a stop can end the whole process group rather than orphaning
        # whatever the daemon spawned.
        logfile = log_path(runtime_dir, key)
        logfile.parent.mkdir(parents=True, exist_ok=True)
        # Appended, never truncated: a restart's output belongs after the output of the run
        # that preceded it, and the banner below is what tells them apart. Overwriting
        # would delete the crash the operator is restarting because of.
        handle = open(logfile, "ab", buffering=0)
        handle.write(f"\n=== {time.strftime('%Y-%m-%dT%H:%M:%S')} start: {' '.join(argv)} (cwd {cwd}, port {port}, {reason}) ===\n".encode())
        proc = subprocess.Popen(argv, cwd=cwd, env=env, start_new_session=True,
                                stdout=handle, stderr=subprocess.STDOUT)
        handle.close()
    except OSError as exc:
        raise DaemonError(f"could not start {recipe['id']}: {exc}") from exc
    # Held so liveness can be read by poll() rather than by kill -0, which cannot tell a
    # zombie from a running process.
    _CHILDREN[key] = proc

    data["daemons"][key] = {
        **record,
        "port": port,
        "pid": proc.pid,
        "started": True,
        "started_at": time.time(),
        "stopped_at": None,
        "exit_code": None,
        "last_restart_reason": reason,
        "argv": argv,
        "cwd": cwd,
    }
    _write_state(runtime_dir, data)
    return {"started": True, "reason": f"{recipe['id']} started on pid {proc.pid}, port {port}",
            "port": port, "pid": proc.pid}


def stop(runtime_dir, repo_root: str, key: str, managed_projects=None) -> Dict:
    """SIGTERM the daemon's session and leave the recipe. The port assignment stays too —
    it belongs to this daemon, and a later start reuses it.

    AN UNREGISTERED DAEMON THAT IS STILL RUNNING IS STOPPABLE, from the record alone. It
    raised `no registered daemon with key` before, which left exactly the case `forget()`
    refuses — the project was deleted while its process ran — with no way to end that
    process short of killing the pid by hand from outside. The recipe is only ever used
    here for the sentence; the pid, the session and the port all come from the record, so
    falling back to the record when the recipe has gone is the same operation with one name
    missing rather than a new one. A key with neither a recipe nor a recorded pid still
    raises, because there is nothing to act on and silence would read as a stop.
    """
    data = _read_state(runtime_dir)
    record = data["daemons"].get(key, {})
    try:
        recipe = _recipe_for(runtime_dir, repo_root, managed_projects, key)
        name = recipe["id"]
    except DaemonError:
        if record.get("pid") is None:
            raise
        name = key
    pid = record.get("pid")
    stopped = False
    if _pid_alive(pid):
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
            stopped = True
        except (ProcessLookupError, PermissionError) as exc:
            raise DaemonError(f"could not stop pid {pid}: {exc}") from exc
        for _ in range(40):
            if not _pid_alive(pid):
                break
            time.sleep(0.05)
    # Reap it, so the pid stops answering kill -0 as a zombie. Without this a stopped
    # daemon reads `running` to anything that asks the OS directly.
    child = _CHILDREN.pop(key, None)
    exit_code = record.get("exit_code")
    if child is not None:
        try:
            exit_code = child.wait(timeout=2)
        except Exception:  # noqa: BLE001 - a stop must not hang on a child that will not go
            pass
    data["daemons"][key] = {
        **record,
        "pid": None,
        # The INTENT is cleared, which is what makes a parent restart leave it alone.
        "started": False,
        "stopped_at": time.time(),
        "exit_code": exit_code,
    }
    _write_state(runtime_dir, data)
    return {"stopped": stopped, "port": record.get("port"),
            "reason": f"{name} stopped" if stopped else f"{name} was not running"}


def forget(runtime_dir, repo_root: str, key: str, managed_projects=None) -> Dict:
    """Release everything the server remembers about a daemon that is GONE: its record, the
    port it held, and its log. This is the route a removed project needed and did not have —
    without it a record outlived the project, and because `start()` treats every recorded
    port as taken, that port stayed reserved against every future daemon for ever.

    TWO REFUSALS, because the alternative to each is worse than the leak this fixes:

      - the recipe is still registered. Dropping the record of a daemon that still exists
        frees its port to the next daemon while it still lists as `stopped` — the two rows
        then disagree about one port, which is the exact confusion a forget is meant to
        end. Unregister it first: remove the `daemon.json`, or take the project out of
        `server.managed`.
      - the process is still alive. The record is the only handle this server has on a pid
        it started, and deleting it orphans a process nothing here can stop again. Stop it
        first; `stop` clears the intent and the pid, and then this succeeds.

    Neither is a confirmation step — both are facts about the world, asked rather than
    assumed. Forgetting something already forgotten is not an error: it is the idempotent
    answer, and it is how a caller learns the port is free.
    """
    registered = {r.get("key") for r in discover(repo_root, managed_projects)
                  if "invalid" not in r}
    if key in registered:
        raise DaemonError(
            f"{key} is still registered — remove its daemon.json (or take the project out "
            f"of server.managed) before forgetting it, or a future daemon will be handed "
            f"the port this one is holding")

    data = _read_state(runtime_dir)
    record = data["daemons"].get(key)
    if record is None:
        return {"forgotten": False, "key": key, "reason": f"no record for {key}"}
    if _pid_alive(record.get("pid")):
        raise DaemonError(
            f"{key} is still running on pid {record['pid']} — stop it before forgetting it, "
            f"or the process is left with no handle this server can reach it by")

    del data["daemons"][key]
    _write_state(runtime_dir, data)

    # The log goes with the record, and it is a real deletion rather than a truncation: a
    # key freed and then re-registered would otherwise inherit the previous daemon's
    # output, and one file interleaving two daemons is a log nobody can read. Reported
    # rather than raised, because the port is already released and a stale log is not a
    # failed transaction.
    log = log_path(runtime_dir, key)
    removed = False
    log_error = None
    try:
        log.unlink()
        removed = True
    except FileNotFoundError:
        pass
    except OSError as exc:
        log_error = f"{log}: {exc}"
    out = {"forgotten": True, "key": key, "port": record.get("port"),
           "log_removed": removed}
    if log_error:
        out["log_error"] = log_error
    return out


def restore(runtime_dir, repo_root: str, managed_projects=None, own_port=None) -> List[Dict]:
    """After the iahp server itself restarts, bring back ONLY the daemons the operator had
    started — on the same port. A daemon that was never started stays stopped, and that
    distinction is exactly why intent is recorded rather than inferred from a pid that is
    gone either way."""
    data = _read_state(runtime_dir)
    out = []
    for key, record in list(data["daemons"].items()):
        if not record.get("started"):
            continue
        if _pid_alive(record.get("pid")):
            continue
        try:
            result = start(runtime_dir, repo_root, key, managed_projects, own_port,
                           reason="restored after the server restarted")
            out.append({"key": key, **result})
        except DaemonError as exc:
            out.append({"key": key, "started": False, "reason": str(exc)})
    return out


# -- watching ----------------------------------------------------------------

def watch_fingerprint(recipe: Dict) -> Dict[str, float]:
    """The mtime of every watched file. Directories are walked, skipping SKIP_DIRS even
    when a watch path names one — a watcher that stats node_modules is one nobody leaves
    running."""
    out: Dict[str, float] = {}
    base = Path(recipe["dir"])
    for rel in recipe.get("watch", []):
        target = (base / rel).resolve()
        if target.is_file():
            try:
                out[str(target)] = target.stat().st_mtime
            except OSError:
                continue
            continue
        if not target.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(target):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for name in filenames:
                p = Path(dirpath) / name
                try:
                    out[str(p)] = p.stat().st_mtime
                except OSError:
                    continue
    return out


def changed_paths(before: Dict[str, float], after: Dict[str, float]) -> List[str]:
    """What actually changed, named — the detail says WHICH path, because "something
    changed" is a restart the operator cannot account for."""
    changed = [p for p, m in after.items() if before.get(p) != m]
    changed += [p for p in before if p not in after]
    return sorted(set(changed))
