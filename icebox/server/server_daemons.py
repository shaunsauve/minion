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

E25.1 ADDED THREE FACTS TO THIS MODULE, and each of them exists because iahp was already
holding the truth and not showing it.

  - **TWO RELOAD MODES, DECLARED, AND ONE SUPERVISOR PER PROCESS.** `watch` is iahp's own
    poll: it stats the declared paths and restarts the process. `self` is the other shape —
    the daemon watches itself, iahp hands it the paths (`{watch}` in the argv, plus
    `IAHP_WATCH_PATHS`) and NEVER stats them. The distinction is not cosmetic and the reason
    is the same rule the crash rule above rests on: a supervisor that revives a process
    unasked is a loop nobody is watching, and TWO supervisors restarting one process on one
    file save is that loop with a second timer. So the mode is part of the recipe, it is
    VALIDATED here (a `self` daemon with nothing to watch is a refusal with a sentence, not
    a daemon that quietly never reloads), and `minion-watch/server/iahp_server.py § _watch_daemons` skips
    every row that is not `watch` mode before it stats anything.

  - **THE PROJECTIONS: WHAT WOULD RUN NEXT, AGAINST WHAT IS RUNNING.** A running process
    keeps the argv it was spawned with, and the recipe is re-read on every request, so an
    edit to `daemon.json` is invisible on the page for ever — the operator presses Restart
    and cannot tell whether there was anything to apply. `view()` therefore returns `pending`
    (the launch the NEXT start would use, with `{port}` substituted when a port exists) and
    `running` (the launch the live process holds), plus `pending_changes`, which NAMES the
    difference the way `changed_paths` names the file that moved. It compares `argv` and
    `cwd` ONLY: those are the two fields a process actually holds. `reload` and `watch` are
    excluded deliberately, because the watcher reads them fresh off the recipe on every tick
    and they are therefore never pending — reporting them as pending would invent a
    difference and then ask for a restart to apply it.

  - **DISCOVERY IS FED DECLARED ∪ REGISTERED, NOT `server.managed`.** It was `server.managed`
    alone, which is correct for a recipe and fatal for a promise: `server_marker` writes
    `.iahp/marker.json` for EVERY registered project, and that file's first ask is "write a
    `daemon.json` at the project root and iahp will list it". A project registered only
    because a scan root happened to contain it therefore carried an ask that could not
    succeed — the agent obeyed, nothing listed, and iahp looked broken
    (T-DAEMON-DISCOVERY-MANAGED-ONLY). `servable_projects()` is the one place the union is
    computed, so the routes and the watcher cannot hold two answers to "which projects exist"
    — the defect `minion-watch/server/iahp_server.py § _watch_daemons` was already written to prevent.
    WHAT IT COSTS, measured on the operator's own registry before the change: 5 rows, all
    `discovered`, none of them shipping a root `daemon.json`, so the Servers screen grew by
    ZERO rows. What it changes is the promise, not the board: a scan-discovered project can
    now serve a daemon, which is what the marker told its agents it could.

E25.2 ADDED TWO FACTS, and the first of them is what makes `forget` reachable at all.

  - **A RECORD WHOSE RECIPE IS GONE KEEPS ITS ROW.** `view()` used to build every row from
    `discover()`, which means a row on the Servers screen is BY DEFINITION a recipe that is
    still registered — and `forget()` refuses a registered daemon. A `forget` control on a
    listed row would therefore be refused on every press, ever; and the step that refusal
    names (delete the recipe) makes `discover()` stop yielding the key, so the row DISAPPEARS
    with its port still reserved. Since `start()` treats every recorded port as taken, a port
    nobody can see holds itself against every future daemon for ever: the exact leak
    `forget()` was written to close, unreachable from the one surface that could reach it.
    `_orphan_row()` is that missing row — `registered: false`, the port still on it, the state
    still computed from the process table, and `forget` the one verb that can act on it.

  - **EVERY ROW CARRIES ITS PROJECT'S OWN LIFETIME** (`project_lifetimes()` /
    `project_fact()`). The union above made a registry row outlive the declaration that
    produced it, so `forget` and `POST /projects/<key>/forget` are two verbs with two
    different lifetimes and the operator meets both — while the second is refused outright,
    for ever, while the row's `origin` is `declared`. Whether it can be forgotten at all is a
    decision a rescan made, so it is read from the registry beside the union rather than
    inferred in the page from a row's `source`. Measured on the operator's own registry before
    the change: 5 projects, none `declared`, and an empty `daemons.json` — so this added ZERO
    rows to their Servers screen today, and the branch that costs them nothing is the branch
    that had to be there before they paid for it.

E25.3 ADDED THE REQUEST PASS, and the four decisions in it are the whole part.

  - **A REQUEST IS A FILE, AND THE KEY IS DERIVED FROM WHERE THE FILE WAS FOUND — NEVER FROM
    INSIDE IT.** An agent writes `<project>/.iahp/requests/*.json`; the server reads the
    directory of every project `servable_projects()` returns and builds the daemon key as
    `f"{directory}::{id}"`, which is the same composite `_read_recipe_file` builds. The
    request's own `project` field is not consulted for attribution and a `project` field that
    disagrees is ignored — so a request placed in one repository cannot name a daemon in
    another, with no allowlist and no check to forget. That is the property that makes the
    whole mechanism safe to open to any agent in a registered project: the agent's reach is
    its own project, structurally, rather than by a rule it is asked to respect.

  - **THE SERVER DECIDES WHICH VERBS AN AGENT MAY CARRY** (`AGENT_VERBS`), and the set is
    `{restart, stop}` — a strict subset of the four the page offers, chosen on one test:
    **whose fact does the effect change?** `stop` and `restart` change a fact about the
    daemon named, and both are undone by an ordinary start from the same recipe, which nobody
    has lost. `forget` is out because the port it releases goes to whatever is allocated NEXT —
    an agent naming its own daemon does not get to decide what a different daemon binds to —
    and because it deletes the log, which no start can bring back. `start` is out because it
    is the one verb that sets the intent `started: true`, which is what `restore()` uses to
    bring a daemon back after the server itself restarts: enrolling a process in a lifetime
    that outlives the session is the operator's decision, not one an agent makes on its own
    initiative. **AND `restart` IS REFUSED ON A DAEMON THAT IS NOT RUNNING**, so `restart`
    cannot become a back door to `start` — it applies a launch edit to something already
    running, and a daemon nobody started has nothing to apply it to.

  - **A REQUEST IS SETTLED EXACTLY ONCE, AND THE RECEIPT IS WRITTEN BEFORE THE VERB RUNS.**
    `settled` appearing in the file IS the state: a request carrying one is skipped forever,
    which is why a request cannot re-fire on every poll — a daemon that restarts for ever is
    the loop the crash rule exists to prevent, arriving through a new door. The receipt goes
    down as `state: "acting"` BEFORE the verb and is rewritten with the outcome after, so the
    window where a server that dies mid-actuation could act twice is closed rather than
    narrowed. A request left `acting` is reported to the operator as an unknown outcome and is
    NOT retried: re-running a restart nobody can account for is worse than a visible gap.

  - **A REQUEST THE SERVER CANNOT PARSE IS NEVER WRITTEN TO.** A receipt is a rewrite of a
    file the agent wrote, so it is only ever written where the file parsed into an object;
    anything else is reported in `GET /daemons` and left exactly as it is. That is the same
    rule `project_asks.read_recipe` follows about `daemon.json` — do not silently replace a
    file you could not read — and it is what makes "a bad request leaves nothing behind"
    literally true rather than nearly true.
"""

import json
import os
import signal
import socket
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import atomic_state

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

# THE TWO RELOAD MODES (E25.1). `watch` is iahp's own poll and is the DEFAULT, because it is
# what every recipe written before this existed meant and a silent default that reinterprets
# an existing recipe is not a default, it is a migration nobody was told about. `self` hands
# the paths to the daemon and stops polling them.
RELOAD_WATCH = "watch"
RELOAD_SELF = "self"
RELOAD_MODES = (RELOAD_WATCH, RELOAD_SELF)
# WHAT THE SUBSTITUTED PATH LIST LOOKS LIKE IN AN ARGV. Colon, one token, PATH-like: the
# command is an argv and never a shell string, so a token that needed quoting could not be
# quoted. `IAHP_WATCH_PATHS` carries the same string for a daemon that reads its environment
# instead of its argv.
WATCH_SEP = ":"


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
        watch = [w for w in entry.get("watch", []) if isinstance(w, str)]
        # THE RELOAD MODE, validated rather than defaulted silently. An unknown mode is a
        # refusal and not a fallback to `watch`: a recipe that says `"reload": "restart"` was
        # written by somebody who believes iahp will restart the process, and quietly polling
        # under a name they never wrote is how a recipe and a supervisor disagree without
        # anybody being able to see it.
        reload_mode = entry.get("reload", RELOAD_WATCH)
        if reload_mode not in RELOAD_MODES:
            out.append({"source": source, "path": str(path), "id": entry["id"],
                        "invalid": "`reload` must be one of "
                                   + " or ".join(f'"{m}"' for m in RELOAD_MODES)
                                   + f", not {reload_mode!r}"})
            continue
        # A `self` daemon with nothing to watch is the second half of the same rule: iahp
        # would hand it an empty path list and stop polling, so it would never reload and
        # nothing would say so. Refused here, with the sentence, because the operator reading
        # a row marked invalid learns it in one glance and learns nothing at all from a
        # daemon that silently never comes back.
        if reload_mode == RELOAD_SELF and not watch:
            out.append({"source": source, "path": str(path), "id": entry["id"],
                        "invalid": '`reload: "self"` hands the watch paths to the daemon and '
                                   "stops polling them, so it needs at least one path in "
                                   "`watch` — a `self` daemon with no paths never reloads"})
            continue
        out.append({
            "key": f"{path.parent}::{entry['id']}",
            "id": entry["id"],
            "source": source,
            "path": str(path),
            "dir": str(path.parent),
            "command": command,
            "cwd": entry.get("cwd", "."),
            "watch": watch,
            "reload": reload_mode,
            "ready": entry.get("ready"),
        })
    return out


def servable_projects(managed: Optional[List[str]],
                      registry_cache_path: Optional[str] = None) -> List[str]:
    """Every project this daemon path can serve: what the operator DECLARED (`server.managed`)
    plus every project the server's own REGISTRY holds, resolved, deduplicated and sorted.

    THE UNION IS COMPUTED HERE AND NOWHERE ELSE, because the two halves of one server holding
    two answers to "which projects exist" is the defect `minion-watch/server/iahp_server.py § _watch_daemons`
    already documents having shipped. The routes and the watcher both call this.

    RESOLVED, not passed through: the registry stores physical paths (`git_common_dir` is
    resolved by git) while a hand-typed `managed` entry may be the `/var`→`/private/var`
    symlink form, and `discover()` keys a recipe by the string it was handed — so the same
    directory in both forms would list one daemon twice under two keys. `os.path.realpath`
    collapses them, which is the same answer the rest of this module already prints.

    A registry that cannot be read is NOT an error here. The declared list is enough for
    every recipe that existed before this, and a cache that has never been written is the
    normal state of a server that has never been rescanned.
    """
    out = set()
    for path in list(managed or []) + _registered_project_paths(registry_cache_path):
        if path:
            out.add(os.path.realpath(str(path)))
    return sorted(out)


def _registry_rows(registry_cache_path: Optional[str]) -> List[Tuple[str, Dict]]:
    """(RESOLVED working-tree path, the row) for every registry entry, or [] when there is
    no cache to read.

    `server_registry` is imported BY PATH inside the function, exactly as `server_marker` does
    it, so this module's import graph stays a DAG: the registry does not know the daemon
    supervisor exists and must not have to.

    RESOLVED here, ONCE, because the two callers need the same answer and a realpath applied
    on one side and not the other is the `/var` → `/private/var` disagreement
    `servable_projects()` already documents having shipped. It re-resolves, which is
    idempotent.
    """
    if not registry_cache_path:
        return []
    try:
        from server_registry import load_registry_cache  # noqa: PLC0415 - keeps the graph a DAG
        entries = load_registry_cache(registry_cache_path).get("entries") or {}
    except Exception:  # noqa: BLE001 - discovery falls back to the declared list, never fails
        return []
    out = []
    for entry in entries.values():
        row = entry or {}
        path = row.get("path")
        if path:
            out.append((os.path.realpath(str(path)), row))
    return out


def _registered_project_paths(registry_cache_path: Optional[str]) -> List[str]:
    """The working-tree path of every registry row — `servable_projects()`'s half of the union."""
    return [path for path, _ in _registry_rows(registry_cache_path)]


def project_lifetimes(registry_cache_path: Optional[str]) -> Dict[str, Dict]:
    """Resolved project path -> `{"key", "origin"}` for every registry row.

    THE PROJECT ROW'S OWN LIFETIME, which is neither the daemon record's nor the recipe's.
    E25.1 made a registry row outlive the declaration that produced it — `rescan` is a union
    merge — so two forget verbs now exist with two different lifetimes and the operator meets
    both:

      - `POST /daemons/<key>/forget` releases a DAEMON's record and the port it holds, and
        refuses while the daemon is still registered or still running.
      - `POST /projects/<key>/forget` drops a PROJECT's registry row, and
        `server_registry.forget()` refuses it outright, for ever, while the row's `origin` is
        `declared` — only editing `server.managed` can undo that.

    So whether a project row can be forgotten at all is a question about the registry's
    `origin`: a decision a rescan made, not a property of a path. It is computed HERE, beside
    the union, rather than in the page — a page inferring it from a row's `source` would be
    guessing at a fact the server already holds, which is the same guessing E25.1 removed.
    """
    return {path: {"key": row.get("key"), "origin": row.get("origin")}
            for path, row in _registry_rows(registry_cache_path)}


def project_fact(directory: Optional[str],
                 projects: Optional[Dict[str, Dict]]) -> Optional[Dict]:
    """What a page must be able to say about the project a recipe lives in.

    `forgettable` is the fact and it is deliberately BARE — no sentence. The registry's
    refusal text belongs to the route that raises it (`minion-watch/server/server_registry.py § forget`),
    and every sentence on the Servers screen is written by the page, so a copy of the
    registry's wording here would be a second place for it to drift.

    `registered: False` means this directory is in no registry cache at all — a recipe served
    through the DECLARED list before the first rescan, or a project whose row has not been
    written yet. `forgettable` is then None rather than True: an absent fact is not
    permission, and a page reading None must be able to say "not known yet" where it would
    otherwise promise a forget the registry may refuse.
    """
    if projects is None or not directory:
        return None
    row = projects.get(directory)
    if row is None:
        return {"registered": False, "key": None, "origin": None, "forgettable": None}
    return {"registered": True, "key": row.get("key"), "origin": row.get("origin"),
            "forgettable": row.get("origin") != "declared"}


def discover(repo_root: str, project_paths: Optional[List[str]] = None) -> List[Dict]:
    """Every recipe this server can see: one per skill directory in its own repo that
    ships a `daemon.json`, plus one at the root of each project it can serve.

    `project_paths` is what `servable_projects()` produced — declared ∪ registered, already
    resolved and sorted. The name changed from `managed_projects` with that union because a
    parameter named for one of its two inputs is a parameter a future caller will fill with
    one of them, and the whole defect this was fixed for was a caller holding only one.

    Skills first and projects second, both sorted, so two runs list them in the same order
    — an order that changes between reads makes a list nobody can diff."""
    found: List[Dict] = []
    root = Path(repo_root)
    # The library keeps skills at skills/<name>/SKILL.md. A fixture, and any
    # repo that has not moved, still places <name>/SKILL.md one level down.
    # Use the skills/ tree when it holds any; otherwise the one-level form.
    skill_mds = sorted(root.glob("skills/*/SKILL.md"))
    if not skill_mds:
        skill_mds = sorted(root.glob("*/SKILL.md"))
    for skill in skill_mds:
        recipe = skill.parent / RECIPE_BASENAME
        if recipe.is_file():
            found.extend(_read_recipe_file(recipe, f"skill:{skill.parent.name}"))
    for project in sorted(project_paths or []):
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


def _update_state(runtime_dir, mutate):
    """THE ONLY way to read-modify-write the daemon record file, and the reason it exists.

    THE RECORD FILE IS SHARED. It lives in the server's runtime directory, which is
    `<git-common-dir>/iahp-server/` — ONE directory for every server that serves this
    repository, whatever port it is on. Two servers on two ports in one repo is a
    SUPPORTED state (the singleton lock is per-PORT now, deliberately, so a fixture can
    run its own server without killing the operator's), and the record file was written
    with no lock at all: read the whole file, change one daemon's row, write the whole
    file back. Two servers doing that at once means the second write restores the first
    one's forgotten daemon, and its port — the exact leak `forget()` exists to close,
    closed again by the next writer.

    `mutate` receives the file as it is ON DISK AT THIS INSTANT, read UNDER the lock,
    and changes it in place. Whatever it does not touch is written back, so one server's
    change never costs another server's row.

    The lock is a sibling file, `<runtime>/daemons.json.lock`, and it is the same lock for
    every writer of this file — `minion-watch/server/atomic_state.py` owns it."""
    return atomic_state.update_json(
        state_path(runtime_dir), mutate,
        read=lambda path: _read_state(Path(path).parent),
        write=lambda path, data: _write_state(Path(path).parent, data),
    )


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

def substitute(arg: str, port: Optional[int], watch_paths: Optional[List[str]] = None) -> str:
    """One argv token with iahp's placeholders replaced.

    `{port}` becomes the allocated port, and with no port allocated it is left ALONE rather
    than blanked: the launch a never-started daemon would run genuinely does still contain the
    token, and printing an empty string where the token was would be a claim about a launch
    nobody composed.

    `{watch}` becomes the declared paths joined by WATCH_SEP. It is substituted in BOTH
    reload modes, because substitution is what the recipe asked for and deciding otherwise
    would mean a recipe that worked under one mode quietly produced a different argv under
    the other. Which supervisor is responsible for acting on those paths is the `reload`
    field's job, and it is stated there.
    """
    out = arg.replace("{port}", str(port)) if port is not None else arg
    if "{watch}" in out:
        out = out.replace("{watch}", WATCH_SEP.join(watch_paths or []))
    return out


def launch(recipe: Dict, port: Optional[int] = None) -> Dict:
    """The launch this recipe composes, resolved: argv, cwd, and the two fields of the recipe
    that decide WHO reloads it. One function, because `start()` and `view()` must not each
    hold their own idea of what the next launch is — the whole of E25.1's pending-versus-
    running comparison is a fact both already held and neither showed."""
    return {
        "argv": [substitute(a, port, recipe.get("watch")) for a in recipe["command"]],
        "cwd": str((Path(recipe["dir"]) / recipe["cwd"]).resolve()),
        "reload": recipe.get("reload", RELOAD_WATCH),
        "watch": list(recipe.get("watch", [])),
    }


# WHAT A PENDING DIFFERENCE MAY BE ABOUT. `argv` and `cwd` are the two fields a running
# process actually holds — it was handed an argument list and a working directory, and it
# will keep both until something replaces it. `reload` and `watch` are deliberately NOT here:
# `_watch_daemons` reads them off the fresh recipe on every tick, so a change to either is
# already in force, and reporting one as pending would ask the operator for a restart that
# would change nothing.
PENDING_FIELDS = ("argv", "cwd")


def launch_changes(running: Optional[Dict], pending: Dict) -> List[Dict]:
    """What the next launch would do differently, NAMED — the same rule `changed_paths`
    follows for "which path changed": a restart nobody can account for is a restart nobody
    should agree to. One entry per differing field, each carrying both readings.

    `running` is None when there is no live process to compare against, and the answer is
    then [] rather than "everything changed" — a daemon nobody has started has nothing
    pending, it simply has not started.
    """
    if not running:
        return []
    out = []
    for name in PENDING_FIELDS:
        was, now = running.get(name), pending.get(name)
        if was != now:
            out.append({"field": name, "was": was, "now": now})
    return out


def view(runtime_dir, repo_root: str, project_paths: Optional[List[str]] = None,
         own_port: Optional[int] = None,
         registry_cache_path: Optional[str] = None) -> List[Dict]:
    """Every recipe, with its state COMPUTED from the process table right now, PLUS every
    record whose recipe is gone.

    The five states and what each one is derived from:
      stopped   — no pid recorded, or the operator stopped it
      running   — a recorded pid that `kill -0` answers for
      exited    — the operator started it, and the pid is gone; `exit_code` if we reaped one
      starting  — a pid was recorded within the last second and has not answered yet
      invalid   — the recipe does not parse; the row says so rather than vanishing

    AND THE TWO LAUNCHES, on every row that has a recipe. `pending` is what the next start
    would run — substituted with this daemon's own port, which is left as `{port}` when none
    has been allocated. `running` is what the live process was actually launched with, taken
    from the record and present ONLY while the process is alive, because a launch nobody is
    running is not a launch. `pending_changes` names the difference between them.

    `registry_cache_path` is OPTIONAL and answers one question only: what the registry says
    about the project each recipe lives in (`project_fact`). A caller that passes None gets
    `project: null` on every row rather than a guess — which is why the watcher may leave it
    unset: it reads rows to restart daemons and never renders one.

    THE ROWS A GONE RECIPE STILL OWNS, and why this function grew them. `forget()` refuses a
    daemon whose recipe is still registered, and refuses one whose process is alive — and a
    row built from `discover()` alone is BY DEFINITION a registered recipe. So a `forget`
    control placed on a listed row would be refused on every press, ever; and the moment the
    operator deletes the recipe, which is the step that refusal tells them to take, `discover()`
    stops yielding the key and **the row disappears with the port still reserved**. The leak
    `forget()` was written to close — `start()` treats every recorded port as taken, so a
    port nobody can see holds itself against every future daemon for ever — was unreachable
    from the only surface that could reach it.

    So a record with no discoverable recipe keeps its row, marked `registered: false`, and
    `forget` is the one verb that can still act on it. What it costs, measured on the
    operator's own registry before the change: five projects, and an empty `daemons.json`, so
    the Servers screen grew by **zero rows**.
    """
    data = _read_state(runtime_dir)
    projects = (project_lifetimes(registry_cache_path)
                if registry_cache_path is not None else None)
    rows = []
    listed = set()
    for recipe in discover(repo_root, project_paths):
        if "invalid" in recipe:
            listed.add(recipe.get("key"))
            rows.append({**recipe, "registered": False, "state": "invalid"})
            continue
        listed.add(recipe["key"])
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
        pending = launch(recipe, record.get("port"))
        running = None
        if alive and record.get("argv"):
            running = {"argv": list(record["argv"]), "cwd": record.get("cwd")}
        changes = launch_changes(running, pending)
        rows.append({
            **recipe,
            # THE FACT THE FORGET CONTROL READS. `True` for every recipe this server can
            # see, which is exactly the condition `forget()` refuses on — so the page can
            # say what the server will do before the operator presses anything.
            "registered": True,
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
            "pending": pending,
            "running": running,
            "pending_differs": bool(changes),
            "pending_changes": changes,
            "project": project_fact(recipe.get("dir"), projects),
        })
    for key in sorted(data["daemons"]):
        if key in listed or not isinstance(data["daemons"][key], dict):
            continue
        rows.append(_orphan_row(key, data["daemons"][key], projects))
    return rows


# THE SOURCE PREFIX FOR A ROW WHOSE RECIPE IS GONE. Not `project:`, because a row naming a
# directory that no longer registers a daemon must not read as a live registration — and the
# page's project filter accepts both prefixes, so filtering to a project still shows the
# daemon the operator just unregistered there.
GONE_SOURCE_PREFIX = "gone:"


def _orphan_row(key: str, record: Dict,
                projects: Optional[Dict[str, Dict]]) -> Dict:
    """One record whose recipe is no longer discoverable, as a row the operator can act on.

    The id and the directory come out of the KEY, because a recipe is gone and there is
    nothing left to read them from — `_read_recipe_file` keys every recipe `<dir>::<id>`, and
    `rpartition` splits at the LAST separator so a directory containing `::` still resolves.

    `state` is computed exactly as it is for any other row, from the process table, and the
    liveness is the fact that decides what the operator may do: a running orphan is the one
    case `forget` refuses for a second reason, and `stop` is the verb that clears it — from
    the record alone, because `stop()`'s fallback already exists for exactly this shape.

    `pending` is None and `command` is the argv the process was last launched with. There is
    no recipe, so there is no next launch to compose and nothing `start` could run; printing
    the recorded argv under a `command` label would be a claim that the file still says it.
    """
    directory, _, ident = key.rpartition("::")
    pid = record.get("pid")
    alive = _pid_alive(pid)
    reaped = None if alive else _reap_exit_code(key, pid)
    if alive:
        state = "running"
    elif record.get("started") and pid:
        state = "exited"
    else:
        state = "stopped"
    return {
        "key": key,
        "id": ident or key,
        "source": f"{GONE_SOURCE_PREFIX}{Path(directory).name}" if directory else GONE_SOURCE_PREFIX.rstrip(":"),
        "path": str(Path(directory) / RECIPE_BASENAME) if directory else "",
        "dir": directory,
        "cwd": record.get("cwd") or directory,
        "command": list(record.get("argv") or []),
        "watch": [],
        "reload": RELOAD_WATCH,
        "registered": False,
        "state": state,
        "pid": pid if alive else None,
        "port": record.get("port"),
        "started_at": record.get("started_at"),
        "stopped_at": record.get("stopped_at"),
        "exit_code": reaped if reaped is not None else record.get("exit_code"),
        "last_restart_reason": record.get("last_restart_reason"),
        "should_be_running": bool(record.get("started")),
        "pending": None,
        "running": ({"argv": list(record["argv"]), "cwd": record.get("cwd")}
                    if alive and record.get("argv") else None),
        "pending_differs": False,
        "pending_changes": [],
        "project": project_fact(directory, projects),
    }


def _recipe_for(runtime_dir, repo_root, project_paths, key) -> Dict:
    for recipe in discover(repo_root, project_paths):
        if recipe.get("key") == key:
            if "invalid" in recipe:
                raise DaemonError(f"{key} does not parse: {recipe['invalid']}")
            return recipe
    raise DaemonError(f"no registered daemon with key {key!r}")


def start(runtime_dir, repo_root: str, key: str, project_paths=None,
          own_port: Optional[int] = None, reason: str = "operator") -> Dict:
    """Run the recipe's argv in its cwd, on its port.

    A daemon already running is NOT restarted and says so — a start that silently became a
    restart would drop whatever the running process was doing, on a control the operator
    pressed expecting nothing to happen.

    **THE READ, THE PORT AND THE LAUNCH ARE ONE CRITICAL SECTION.** Two servers starting
    two daemons at the same time would otherwise both read the same record file, both see
    the same set of taken ports and hand out the SAME one — and two servers starting the
    SAME daemon would each spawn a process, with the second write dropping the first
    one's pid and orphaning it. The sibling lock on the record file is what stops both,
    and it is held across the whole of it rather than only across the write."""
    import subprocess

    recipe = _recipe_for(runtime_dir, repo_root, project_paths, key)

    def mutate(data: Dict) -> Dict:
        record = data["daemons"].get(key, {})
        if _pid_alive(record.get("pid")):
            return {"started": False,
                    "reason": f"{recipe['id']} is already running on pid {record['pid']}",
                    "port": record.get("port"), "pid": record["pid"]}

        port = record.get("port")
        if port is None:
            taken = {r.get("port") for r in data["daemons"].values() if r.get("port")}
            (low, high), reserved = port_plan(repo_root)
            port = _free_port(taken, own_port, low, high, reserved)

        cwd = str((Path(recipe["dir"]) / recipe["cwd"]).resolve())
        if not Path(cwd).is_dir():
            raise DaemonError(f"cwd does not exist: {cwd}")
        argv = launch(recipe, port)["argv"]
        watch_paths = recipe.get("watch") or []
        reload_mode = recipe.get("reload", RELOAD_WATCH)
        env = dict(os.environ, PORT=str(port), IAHP_PORT=str(port),
                   # WHO OWNS THE RELOAD, told to the process rather than left to be inferred from
                   # whether the paths happen to arrive. Set in both modes because it is a fact
                   # about this launch either way.
                   IAHP_RELOAD_MODE=reload_mode)
        if reload_mode == RELOAD_SELF:
            # THE HANDOVER, and only here. `IAHP_WATCH_PATHS` is the list iahp has just agreed not
            # to poll, so passing it under `watch` mode would be handing a daemon the paths of a
            # supervisor that is already watching them — the two-supervisors defect arrives
            # through exactly this door.
            env["IAHP_WATCH_PATHS"] = WATCH_SEP.join(watch_paths)
        else:
            env.pop("IAHP_WATCH_PATHS", None)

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
        return {"started": True, "reason": f"{recipe['id']} started on pid {proc.pid}, port {port}",
                "port": port, "pid": proc.pid}

    return _update_state(runtime_dir, mutate)


def stop(runtime_dir, repo_root: str, key: str, project_paths=None) -> Dict:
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

    **THE RECORD IS UPDATED AGAINST THE FRESH FILE.** The signal and the wait happen
    OUTSIDE the lock — a process that takes two seconds to die must not hold the record
    file for two seconds — and the update is then made against what is on disk NOW, so a
    server that wrote to the record file while this one was waiting does not lose its
    change to this one's write."""
    snapshot = _read_state(runtime_dir)
    record = snapshot["daemons"].get(key, {})
    try:
        recipe = _recipe_for(runtime_dir, repo_root, project_paths, key)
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
    reaped = record.get("exit_code")
    if child is not None:
        try:
            reaped = child.wait(timeout=2)
        except Exception:  # noqa: BLE001 - a stop must not hang on a child that will not go
            pass
    stopped_at = time.time()

    def mutate(data: Dict) -> Optional[Dict]:
        current = data["daemons"].get(key)
        base = current if isinstance(current, dict) else record
        merged = {**base, "pid": None,
                  # The INTENT is cleared, which is what makes a parent restart leave it alone.
                  "started": False,
                  "stopped_at": stopped_at}
        merged["exit_code"] = reaped if reaped is not None else base.get("exit_code")
        data["daemons"][key] = merged
        return merged

    _update_state(runtime_dir, mutate)
    return {"stopped": stopped, "port": record.get("port"),
            "reason": f"{name} stopped" if stopped else f"{name} was not running"}


def forget(runtime_dir, repo_root: str, key: str, project_paths=None) -> Dict:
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
    registered = {r.get("key") for r in discover(repo_root, project_paths)
                  if "invalid" not in r}
    if key in registered:
        raise DaemonError(
            f"{key} is still registered — remove its daemon.json (or take the project out "
            f"of server.managed) before forgetting it, or a future daemon will be handed "
            f"the port this one is holding")

    def mutate(data: Dict) -> Dict:
        record = data["daemons"].get(key)
        if record is None:
            return {"forgotten": False, "key": key, "reason": f"no record for {key}"}
        if _pid_alive(record.get("pid")):
            raise DaemonError(
                f"{key} is still running on pid {record['pid']} — stop it before forgetting it, "
                f"or the process is left with no handle this server can reach it by")
        del data["daemons"][key]
        return {"forgotten": True, "key": key, "port": record.get("port")}

    result = _update_state(runtime_dir, mutate)
    if not result.get("forgotten"):
        return result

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
    out = {"forgotten": True, "key": key, "port": result.get("port"),
           "log_removed": removed}
    if log_error:
        out["log_error"] = log_error
    return out


def restore(runtime_dir, repo_root: str, project_paths=None, own_port=None) -> List[Dict]:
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
            result = start(runtime_dir, repo_root, key, project_paths, own_port,
                           reason="restored after the server restarted")
            out.append({"key": key, **result})
        except DaemonError as exc:
            out.append({"key": key, "started": False, "reason": str(exc)})
    return out


# -- agent requests (E25.3) --------------------------------------------------

# WHAT AN AGENT MAY ASK FOR. A strict subset of the four verbs the page offers, and the test
# every one of them answers is a single question: WHOSE FACT DOES THE EFFECT CHANGE?
#   restart, stop — a fact about the daemon named, undone by an ordinary start from the same
#     recipe. Nobody has lost anything that cannot be got back from the file the agent already
#     wrote.
#   forget — OUT. It releases the port to whatever is allocated NEXT, so an agent naming its own
#     daemon would be deciding what a *different* daemon binds to; and it deletes the log, which
#     no start brings back.
#   start — OUT. It is the one verb that sets the intent `started: true`, which is exactly what
#     `restore()` reads to bring a daemon back after the server itself restarts. Enrolling a
#     process in a lifetime that outlives the session that asked for it is the operator's
#     decision.
# AND `restart` IS REFUSED ON A DAEMON THAT IS NOT RUNNING, so it cannot become a back door to
# `start` through the same allowlist.
AGENT_VERBS = ("restart", "stop")

REQUEST_KIND = "iahp.daemon-request"
REQUEST_VERSION = 1


def _request_dir(project_path: str) -> Optional[Path]:
    """`<project>/.iahp/requests`, or None when iahp has no marker machinery importable.

    Imported BY PATH inside the function, exactly as `_registry_rows` imports the registry, so
    this module's import graph stays a DAG: the marker module writes notices into projects and
    must not have to know a daemon supervisor exists.
    """
    try:
        from server_marker import request_dir  # noqa: PLC0415 - keeps the graph a DAG
    except Exception:  # noqa: BLE001 - a request pass that cannot find the door reads nothing
        return None
    return Path(request_dir(project_path))


def read_request(path: Path) -> Tuple[Optional[Dict], str]:
    """One request file, or the sentence saying why it is not one. Never raises.

    A file that cannot be parsed is NOT rewritten by anything here: a receipt is a write to a
    file the agent wrote, and a writer that replaces a file it could not read is the exact
    clobbering `project_asks.read_recipe` refuses about `daemon.json`. So "unreadable" is
    reported and left alone, for ever, which is what makes an unreadable request leave nothing
    behind — not even an annotation."""
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        return None, f"{path.name} could not be read ({exc})"
    if not isinstance(data, dict):
        return None, f"{path.name} is not a JSON object, so there is nothing to act on"
    return data, ""


def _request_key(directory: str, ident) -> Optional[str]:
    """`<directory>::<id>`, or None when this request cannot name a daemon here.

    The directory is WHERE THE FILE WAS FOUND and never a field inside it. That is the whole of
    why a request cannot reach outside its own project: the id is a suffix the server builds
    beside the directory it read, so a request carrying `"project": "/somewhere/else"` names
    nothing else at all. An id containing `::` is refused outright rather than matched, because
    a key split at the last separator could otherwise be made to name a different directory.
    """
    if not isinstance(ident, str) or not ident.strip() or "::" in ident:
        return None
    return f"{directory}::{ident}"


def request_row(directory: str, path: Path, doc: Optional[Dict], invalid: str = "") -> Dict:
    """One request as the page reads it: what was asked, by whom, and what became of it."""
    ident = (doc or {}).get("id")
    verb = (doc or {}).get("verb")
    settled = (doc or {}).get("settled")
    return {
        "path": str(path),
        "project": directory,
        "project_name": Path(directory).name,
        "id": ident if isinstance(ident, str) and ident else None,
        "verb": verb if isinstance(verb, str) and verb else None,
        "why": (doc or {}).get("why") if isinstance((doc or {}).get("why"), str) else None,
        "requested_by": ((doc or {}).get("requested_by")
                          if isinstance((doc or {}).get("requested_by"), str) else None),
        "requested_at": ((doc or {}).get("requested_at")
                         if isinstance((doc or {}).get("requested_at"), str) else None),
        "key": _request_key(directory, ident),
        "settled": settled if isinstance(settled, dict) else None,
        "invalid": invalid or None,
    }


def read_requests(project_paths: Optional[List[str]]) -> List[Dict]:
    """Every request file this server can see, oldest name first within each project.

    Filesystem order is the order asks were written in, because the tool names them by the
    moment it wrote them. The ORDER IS ALSO THE SAFETY RULE in `settle_requests`: two asks for
    one daemon in one pass must not become two acts, and the only way to choose is to have a
    fixed order to choose from.

    One `isdir` per project and one glob per project that HAS a requests directory, which is why
    this is affordable on every tick of a server carrying sixty-eight projects: 68 stats a
    second, and a read of the requests only for the projects that have any.
    """
    out: List[Dict] = []
    for project in sorted(project_paths or []):
        directory = _request_dir(project)
        if directory is None or directory.is_symlink() or not directory.is_dir():
            continue
        try:
            paths = sorted(directory.glob("*.json"))
        except OSError:
            continue
        for path in paths:
            if path.is_symlink() or not path.is_file():
                continue
            doc, invalid = read_request(path)
            out.append(request_row(project, path, doc, invalid))
    return out


def _write_receipt(path: Path, receipt: Dict) -> bool:
    """Put the server's answer in the agent's own request file, atomically.

    `settled` APPEARING IS THE STATE — the presence of the key is what stops the request being
    acted on again, so the idempotence is a property of the CONTENT and needs no memory of what
    has already run. That is what makes a re-fire impossible rather than unlikely: there is no
    store to lose, no list to reset on a server restart, and no window between "decided to act"
    and "wrote the fact that it acted".
    """
    doc, invalid = read_request(path)
    if doc is None:
        return False
    doc["settled"] = receipt
    tmp = path.with_name(path.name + ".settled.tmp")
    try:
        tmp.write_text(json.dumps(doc, indent=1, sort_keys=True) + "\n")
        os.replace(tmp, path)
    except OSError:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        return False
    return True


def _receipt(state: str, reason: str, key: Optional[str] = None,
             **extra) -> Dict:
    now = time.time()
    return {"state": state, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
            "at_epoch": now, "key": key, "reason": reason, **extra}


def _refuse_verb(verb: str) -> str:
    """Why this verb is not an agent's, in the words the agent and the operator both read.

    `forget` and `start` get their own sentence rather than a shared one because the two
    refusals are different refusals, and a message that says "not allowed" for both teaches an
    agent that the rule is a list rather than a reason."""
    if verb == "forget":
        return ("forget is the operator's verb: it gives this daemon's port back to whatever is "
                "allocated next, so an agent naming its own daemon would be deciding what a "
                "different daemon binds to, and it deletes the output as well. The Servers "
                "screen does it, and it says what it costs before it does.")
    if verb == "start":
        return ("start is the operator's verb: it is the one that marks this daemon as one the "
                "server should bring back after the server itself restarts, and a process "
                "enrolled in that lifetime outlives the session that asked for it. Restart is "
                "the agent's verb for applying a launch you have just edited.")
    return (f"{verb!r} is not a verb this server offers. The verbs an agent-request may carry "
            f"are: {', '.join(AGENT_VERBS)}.")


def _settle_one(row: Dict, rows: List[Dict], runtime_dir, repo_root,
                projects, own_port) -> Tuple[Dict, bool]:
    """One unsettled request: the receipt it gets, and whether a verb actually ran.

    Returns `(receipt, acted)`. The receipt is returned rather than written so the CALLER can
    write it — and the caller writes the `acting` claim before this is even called, which is
    what closes the window where a server that dies mid-verb would act twice on the next boot.

    `rows` is `view()`'s output and the ONLY source of the target daemon's state. The request
    file is never consulted for anything but the verb and the id: a request that CLAIMED a
    daemon was running would otherwise be a way for a file to assert a fact about the world."""
    ident, verb = row.get("id"), row.get("verb")
    if not ident:
        return _receipt("refused", 'this request names no daemon: add "id", spelled exactly as '
                                     'it is in this project\'s daemon.json'), False
    key = row.get("key")
    match = next((r for r in rows if r.get("key") == key), None)
    if match is None:
        known = sorted({str(r.get("id")) for r in rows if r.get("dir") == row.get("project")})
        return _receipt("refused",
                        f"this project registers no daemon with the id {ident!r}"
                        + (f" — the ids here are: {', '.join(known)}" if known else
                           " — it registers no daemon at all"), key), False
    if verb == "restart":
        if match.get("registered") is False:
            return _receipt("refused",
                            "the recipe that registered this daemon is gone, so there is nothing "
                            "to run again and nothing to apply an edit to. Stop still works from "
                            "the record alone, and giving the port back is the operator's forget.",
                            key), False
        if match.get("state") not in ("running", "starting"):
            return _receipt("refused",
                            f"nothing is running on {ident} (the server says "
                            f"{match.get('state')}), so there is no launch to apply. Starting one "
                            "is the operator's verb; press start on the Servers screen.", key), False
    try:
        if verb == "stop":
            result = stop(runtime_dir, repo_root, key, projects)
        elif verb == "restart":
            # THE SERVER'S OWN `restart`, so the request and the operator's button are one verb
            # and not two spellings: stop-then-start with the intent never cleared in between.
            stop(runtime_dir, repo_root, key, projects)
            result = start(runtime_dir, repo_root, key, projects, own_port,
                           reason=f"restart asked for by {row.get('requested_by') or 'an agent in this project'}")
        elif verb == "forget":
            # UNREACHABLE UNDER THE CURRENT POLICY, AND DELIBERATELY PRESENT. `AGENT_VERBS`
            # excludes `forget` for a reason stated where the exclusion is; this branch is what
            # makes widening it a ONE-LINE change that behaves correctly rather than a change
            # that silently falls back to the `else` below and RESTARTS a daemon when somebody
            # meant to free a port. `server_routes/daemons.forget_daemon` argues the same thing
            # about a typo: a verb that releases things must never be reachable where a restart
            # was meant.
            result = forget(runtime_dir, repo_root, key, projects)
        else:
            # REFUSED BY NAME, NEVER FALLEN BACK ONTO — `AGENT_VERBS` is a POLICY somebody can
            # widen, and this is where a verb with no implementation behind it says so instead
            # of doing the nearest dangerous thing.
            return _receipt("refused", f"this server has no verb named {verb!r}", key), False
    except DaemonError as exc:
        return _receipt("failed", str(exc), key), False
    return _receipt("done", str(result.get("reason") or f"{verb} done"), key,
                    port=result.get("port")), True


def settle_requests(runtime_dir, repo_root: str, project_paths: Optional[List[str]],
                    own_port: Optional[int] = None, rows: Optional[List[Dict]] = None,
                    say=None) -> List[Dict]:
    """Act on every request nobody has answered yet, and report what became of them.

    `rows` is the watcher's `view()` output, handed in rather than recomputed because that call
    globs every skill directory and reads every recipe in the repository: on the operator's own
    server this pass runs once a second, and a second `discover()` a tick is a cost nobody
    chose. A caller with no rows gets its own.

    **AT MOST ONE ACT PER DAEMON PER PASS, AND THE REST ARE REFUSED.** Two asks for one daemon
    in one tick cannot both be the one the agent meant, and a supervisor acting twice for one
    ask is the loop the crash rule exists to prevent arriving through a new door. The oldest
    wins, because the order files were written in is the only order available. A REFUSAL does
    not consume the slot — it changed nothing, and one bad ask must not hide a second, different
    one from the operator for a whole tick.

    **A REQUEST ALREADY CARRYING `settled` IS SKIPPED, ALWAYS.** That single check is the whole
    of the re-fire prevention, and it is why it is a property of the file rather than of a set
    this process is holding: there is nothing to lose on a restart and nothing to reset."""
    pending = [r for r in read_requests(project_paths) if not r["settled"]]
    if not pending:
        return []
    all_rows = rows if rows is not None else view(runtime_dir, repo_root, project_paths, own_port)
    seen = set()
    out = []
    for row in pending:
        if row["invalid"]:
            # NEVER WRITTEN TO. The file is not ours to rewrite when we could not read it, and
            # this is the branch that makes "a bad request leaves nothing behind" literally
            # true: no receipt, no record, no port touched, the file byte-identical to what the
            # agent wrote.
            out.append({**row, "acted": False, "reason": row["invalid"]})
            if say:
                say(f"request {Path(row['path']).name} in {row['project']} refused: {row['invalid']}")
            continue
        verb = row.get("verb")
        if verb not in AGENT_VERBS:
            receipt = _receipt("refused", _refuse_verb(str(verb)), row.get("key"))
            _write_receipt(Path(row["path"]), receipt)
            out.append({**row, "settled": receipt, "acted": False})
            if say:
                say(f"request {Path(row['path']).name} refused: {verb!r} is not an agent verb")
            continue
        key = row.get("key")
        if key in seen:
            receipt = _receipt("refused",
                               "another request for this daemon was acted on in this same pass, "
                               "so this one was not: two acts on one daemon inside one tick is a "
                               "supervisor acting more than once for one ask. Read that "
                               "request's receipt and ask again if you still want this.", key)
            _write_receipt(Path(row["path"]), receipt)
            out.append({**row, "settled": receipt, "acted": False})
            if say:
                say(f"request {Path(row['path']).name} refused: {key} was already acted on this pass")
            continue
        # THE CLAIM GOES DOWN BEFORE THE VERB RUNS. `acting` is written first so a server that
        # dies between here and the outcome leaves a request nobody will retry; the alternative
        # — writing the receipt afterwards — is a daemon that restarts for ever whenever the
        # server happens to be restarted mid-act.
        _write_receipt(Path(row["path"]),
                       _receipt("acting", f"the server is acting on this {verb} now", key))
        receipt, did = _settle_one(row, all_rows, runtime_dir, repo_root, project_paths, own_port)
        _write_receipt(Path(row["path"]), receipt)
        # ONLY AN ACT CONSUMES THE SLOT. A refusal changed nothing, so suppressing the next
        # request for the same daemon would mean one bad ask hides a second, different one from
        # the operator for a whole tick — and the whole point of reporting both is that the two
        # refusals say different things.
        if did:
            seen.add(key)
        out.append({**row, "settled": receipt, "acted": did})
        if say and receipt["state"] != "done":
            say(f"request {Path(row['path']).name} refused: {receipt['reason']}")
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
