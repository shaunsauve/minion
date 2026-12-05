#!/usr/bin/env python3
"""iahp_server — the E15.1 HTTP layer: bind, pidfile, request object, and the validating
route loader (docs/e15-server-design.md § 8).

WHAT THIS FILE OWNS AND WHAT IT DELIBERATELY DOES NOT. It owns binding loopback-only,
single-instance locking, parsing a raw HTTP request into a read-only `Request`, and
discovering/validating/dispatching route modules. It owns NO endpoint logic at all — every
handler lives in `minion-watch/server/server_routes/*.py`, so this file never grows a per-part branch
and never becomes the shared file § 8 is built to avoid.

THE LOADER'S WHOLE JOB IS FAILING LOUD (§ 8). A plugin loader that skips a broken module
gives an endpoint that is absent with no error — a 404 indistinguishable from a typo. So
every validation failure below is a startup refusal: `SystemExit` naming the file and the
reason, nothing bound. This is tested directly by `minion-watch/tests/test-server.sh` against a
fixture directory of deliberately broken modules; a loader that merely logs and continues
fails that test on purpose.

See also:
  minion-watch/server/server_config.py   - ConfigStore, ApiError, CORE_ERRORS; this file maps
                                ApiError to an HTTP status and renders the closed error body.
  minion-watch/server/server_registry.py - the registry cache this file never edits directly;
                                routes do.
  minion-watch/server/server_routes/*.py - the contract this file's loader validates
                                (PART/ROUTES/ERRORS).
  minion-watch/server/iahp-server.sh     - the start/stop/status wrapper that execs this file.
  _shared/native_ax.py:319-323 - the exact Popen(start_new_session=True) detachment this
                                file's wrapper reuses rather than inventing its own.
"""

from __future__ import annotations

import glob
import importlib.util
import inspect
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
# The library directory joins the path because `kb_*` and `server_marker` stayed behind in
# `_shared/` (§ 0 of docs/specs/minion-watch.md: the library may not import the desktop, so
# a module the library needs cannot move). `_shared/` is not a package, so this is a flat
# insertion and not an import of a parent.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared"))
import server_config as sc  # noqa: E402  (sys.path must be set first)
import server_registry as sr  # noqa: E402
from server_static import StaticBody  # noqa: E402
import server_usage  # noqa: E402
import server_daemons  # noqa: E402
import server_schedule  # noqa: E402
import server_browser  # noqa: E402

# PUT excluded on purpose (T-SERVER-PUT-DEAD): admitting it here without a do_PUT on
# Handler below let a route module declare PUT, load clean, pass validation, and 501
# on every real request -- the loader's own refusal (§ 8) delivered through the
# validator instead of around it. Nothing in this server needs PUT: /rescan and
# /config/reload already express non-idempotent mutations as POST, so the fix is a
# smaller admitted set rather than a new do_PUT. Adding PUT back requires adding
# do_PUT to Handler in the same change, or this regresses silently.
KNOWN_METHODS = frozenset({"GET", "POST", "PATCH", "DELETE"})


# ---------------------------------------------------------------------------
# Request: the only thing a route handler ever touches. Carries both the
# HTTP-derived fields (method/path/query/json/headers) AND the shared services
# a handler needs (config store, registry cache path, scan guard) as plain
# attributes — so a route module can read `req.config` without importing this
# file, which is what § 8 means by "nothing is imported from the server to
# declare them": PART/ROUTES/ERRORS need no server import; reaching shared
# state at call time is handed in, the same way path/body are.
# ---------------------------------------------------------------------------

class Request:
    __slots__ = ("method", "path", "query", "json", "headers",
                 "config", "registry_cache_path", "server_repo_root", "scan_guard",
                 "pid", "started_at", "parts", "runtime_dir", "port")

    def __init__(self, method, path, query, json_body, headers, ctx: "ServerContext"):
        self.method = method
        self.path = path
        self.query = query
        self.json = json_body
        self.headers = headers
        self.config = ctx.config
        self.runtime_dir = ctx.runtime_dir
        self.registry_cache_path = ctx.registry_cache_path
        self.server_repo_root = ctx.server_repo_root
        self.scan_guard = ctx.scan_guard
        self.pid = ctx.pid
        self.started_at = ctx.started_at
        self.parts = ctx.parts
        # THE ADDRESS THIS PROCESS BOUND, not the address the config asks for. They differ
        # whenever IAHP_SERVER_PORT overrides `server.port` — which is what every fixture does
        # — and a marker written with the configured port would tell an agent to talk to
        # somebody else's server. It is set in main() rather than in __init__ because the port
        # is not known until the config is resolved, which happens after the context exists.
        self.port = ctx.port


class ScanGuard:
    """409 scan_in_progress, never a queue (§ 5: 'two concurrent writers of the cache is
    the clobber this design spends § 3 and § 7 avoiding'). A plain non-blocking lock —
    the second racer is refused immediately, not made to wait."""

    def __init__(self):
        self._lock = threading.Lock()
        self.started_at: Optional[int] = None

    def start(self):
        if not self._lock.acquire(blocking=False):
            raise sc.ApiError(
                "scan_in_progress",
                f"a rescan is already running (started {self.started_at})")
        self.started_at = int(time.time())

    def finish(self):
        self.started_at = None
        self._lock.release()


class ServerContext:
    def __init__(self, repo_root: str, runtime_dir: Path, modules: "List[RouteModule]"):
        self.server_repo_root = repo_root
        self.runtime_dir = runtime_dir
        self.config = sc.ConfigStore(repo_root)
        self.registry_cache_path = str(runtime_dir / "registry.json")
        self.scan_guard = ScanGuard()
        self.started_at = time.time()
        self.pid = os.getpid()
        # Computed once from what the loader actually loaded (never a literal — § E15.13.a's
        # whole point is that a hardcoded list is wrong the first time a module is added) and
        # held here rather than recomputed per request, because it is startup-fixed data, not
        # a liveness answer — GET /health must stay safe to read during a rescan (§ 5).
        self.parts = tuple(sorted({rm.part for rm in modules}))
        # Until main() resolves the config there is no port to report. `None` rather than a
        # default, because the one default this repo has ever written for a port is 4247 and
        # 4247 is the operator's own server (iahp-server.sh's header says so at length).
        self.port: Optional[int] = None


# ---------------------------------------------------------------------------
# The route loader. Discovery + all seven refusals from § 8.
# ---------------------------------------------------------------------------

class RouteModule:
    __slots__ = ("part", "errors", "entries", "path", "default_source")

    def __init__(self, part, errors, entries, path, default_source="unknown"):
        self.part = part
        self.errors = errors
        self.entries = entries  # list of (method, pattern_str, compiled, group_names, handler)
        self.path = path
        # What a request to this module IS, when the caller declared nothing. Optional, and
        # `unknown` unless a module knows better. The console's static routes know exactly:
        # a browser fetching the page's own document and assets. Recording that as `unknown`
        # was more ignorant than the server actually is, and it hid the thing the 14-day
        # gate turns on — the console loading its own JS is the server observing itself,
        # which is the shape 19 of amux's 22 board cards had.
        self.default_source = default_source


def _fail(path: str, reason: str):
    raise SystemExit(f"iahp_server: refusing to start — {path}: {reason}")


def _load_module(path: str):
    spec = importlib.util.spec_from_file_location(f"server_routes_{Path(path).stem}", path)
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as e:  # noqa: BLE001 - any import-time failure is a startup refusal
        _fail(path, f"raised on import: {e!r}")
    return module


def _validate_module(module, path: str) -> RouteModule:
    part = getattr(module, "PART", None)
    routes = getattr(module, "ROUTES", None)
    errors = getattr(module, "ERRORS", None)

    if not isinstance(part, str) or not part:
        _fail(path, "PART is missing or not a non-empty string")
    if not isinstance(routes, list):
        _fail(path, "ROUTES is missing or not a list")
    if not isinstance(errors, (set, frozenset)) or not all(isinstance(e, str) for e in errors):
        _fail(path, "ERRORS is missing or not a set of strings")

    entries = []
    for i, item in enumerate(routes):
        if not (isinstance(item, tuple) and len(item) == 3):
            _fail(path, f"ROUTES[{i}] is not a 3-tuple")
        method, pattern, handler = item
        if not isinstance(method, str) or method.upper() not in KNOWN_METHODS:
            _fail(path, f"ROUTES[{i}]: method {method!r} is not a known HTTP verb")
        if not isinstance(pattern, str):
            _fail(path, f"ROUTES[{i}]: pattern is not a string")
        if not (pattern.startswith("^") and pattern.endswith("$")):
            _fail(path, f"ROUTES[{i}]: pattern {pattern!r} is not anchored (^...$) — "
                        f"an unanchored pattern can silently shadow another part's route")
        try:
            compiled = re.compile(pattern)
        except re.error as e:
            _fail(path, f"ROUTES[{i}]: pattern {pattern!r} does not compile: {e}")
        if not callable(handler):
            _fail(path, f"ROUTES[{i}]: handler is not callable")
        group_names = frozenset(compiled.groupindex.keys())
        _validate_signature(handler, group_names, path, pattern)
        entries.append((method.upper(), pattern, compiled, group_names, handler))

    return RouteModule(part=part, errors=frozenset(errors), entries=entries, path=path,
                       default_source=getattr(module, "DEFAULT_SOURCE", "unknown"))


def _validate_signature(handler, group_names, path, pattern):
    try:
        sig = inspect.signature(handler)
    except (TypeError, ValueError) as e:
        _fail(path, f"handler for {pattern!r} has no inspectable signature: {e}")
    params = list(sig.parameters.values())
    if not params:
        _fail(path, f"handler for {pattern!r} takes no arguments (needs req as the first)")
    rest = params[1:]
    has_varkw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in rest)
    named = {p.name for p in rest
             if p.kind in (inspect.Parameter.POSITIONAL_OR_KEYWORD, inspect.Parameter.KEYWORD_ONLY)}
    if not has_varkw and named != set(group_names):
        _fail(path, f"handler for {pattern!r} expects keyword args {sorted(named)} but the "
                    f"pattern's named groups are {sorted(group_names)}")


def load_routes(routes_dir: str) -> List[RouteModule]:
    """Discover, validate, and check for cross-module collisions. Sorted glob so the
    result — and any failure — is reproducible (§ 8). Zero modules discovered is itself
    a refusal, lifted verbatim from _shared/run-suites.sh's 'EMPTY IS A REFUSAL, NOT A
    PASS': a server that binds a port having loaded no routes is the same lie as a test
    runner reporting green having executed nothing."""
    paths = sorted(glob.glob(os.path.join(routes_dir, "*.py")))
    if not paths:
        _fail(routes_dir, "zero route modules discovered — refusing to bind with no routes loaded")

    modules = []
    claimed: Dict[Tuple[str, str], str] = {}
    for path in paths:
        module = _load_module(path)
        rm = _validate_module(module, path)
        for method, pattern, _compiled, _groups, _handler in rm.entries:
            claim_key = (method, pattern)
            if claim_key in claimed:
                _fail(path, f"{method} {pattern!r} is already claimed by {claimed[claim_key]} — "
                            f"two modules cannot register the same (method, pattern)")
            claimed[claim_key] = path
        modules.append(rm)
    return modules


def build_dispatch_table(modules: List[RouteModule]):
    """One flat list of (method, compiled, group_names, handler, part). Collisions were
    already refused at load time, so order here only matters for determinism, not safety."""
    table = []
    for rm in modules:
        for method, _pattern, compiled, group_names, handler in rm.entries:
            table.append((method, compiled, group_names, handler, rm.part, rm.default_source))
    return table


# ---------------------------------------------------------------------------
# Error -> HTTP status mapping. Only this file knows the mapping; everything
# upstream of it routes on `.code`, never a status number or a sentence.
# ---------------------------------------------------------------------------

_STATUS_FOR_CODE = {
    "bad_request": 400,
    "stale_config": 409,
    "stale_preview": 409,
    "no_such_project": 404,
    "not_a_repo": 400,
    "scan_in_progress": 409,
    "write_failed": 500,
    "not_found": 404,
    "method_not_allowed": 405,
    "inject_refused": 400,
    "foreign_request": 403,
}


def _status_for(code: str) -> int:
    return _STATUS_FOR_CODE.get(code, 400)


def _foreign_request(headers, port: int) -> Optional[str]:
    """Why a browser must not be served this request, or None.

    Binding to loopback does not stop the operator's own browser, so any page they open can
    send to this server: a POST it cannot read the answer to still types into a session.
    A Host that is not this server is DNS rebinding, a foreign page reading us under its own
    name. Browsers send Origin on every cross-site write, and "null" counts as foreign. No
    Origin is a same-origin read or a non-browser client, neither of them a page's request.

    An extension's origin is allowed because extension/panel.js is a client of this server,
    and a page cannot claim that scheme.
    """
    local = (f"127.0.0.1:{port}", f"localhost:{port}")
    host = headers.get("Host")
    if host not in local:
        return f"Host {host!r} is not this server"
    origin = headers.get("Origin")
    if origin is None or origin.startswith("chrome-extension://"):
        return None
    if origin not in tuple(f"http://{name}" for name in local):
        return f"Origin {origin!r} is not this server"
    return None


class Handler(BaseHTTPRequestHandler):
    dispatch_table = []  # set once by main() before serve_forever()
    ctx: Optional[ServerContext] = None

    def log_message(self, fmt, *args):  # noqa: A003 - quiet by default; iahp-server.sh owns the log file
        pass

    def _send_json(self, status: int, body: Dict):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _send_static(self, status: int, body: "StaticBody"):
        """The one non-JSON response path (E15.25). Kept beside _send_json rather than
        inside the console route module because the dispatcher is the only place that
        writes a response, and a second writer is how a route starts answering in a shape
        the error mapping below never sees."""
        self.send_response(status)
        self.send_header("Content-Type", body.content_type)
        self.send_header("Content-Length", str(len(body.data)))
        # No-store, deliberately: the console is read off a developer's own machine while
        # its build output is being rewritten, and a cached module graph showed a page
        # that no file on disk matched.
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body.data)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length == 0:
            return None
        raw = self.rfile.read(length)
        try:
            return json.loads(raw)
        except ValueError:
            raise sc.ApiError("bad_request", "request body is not valid JSON")

    def _dispatch(self, method: str):
        # Here and not per route: a route added later is covered without remembering to be.
        refusal = _foreign_request(self.headers, self.server.server_address[1])
        if refusal:
            # Drained, because closing on unread bytes can reset the connection before the
            # client reads the answer.
            self.rfile.read(int(self.headers.get("Content-Length", 0) or 0))
            self._send_json(_status_for("foreign_request"),
                            {"error": "foreign_request", "detail": refusal})
            return

        split = urlsplit(self.path)
        # Matched RAW (still percent-encoded): a project key is an absolute path like
        # `/Users/me/src/foo/.git` (§ 5, "<key> is URL-encoded"), so unquoting the whole
        # path before matching would put literal `/` characters back into it and break
        # every `[^/]+` capture group — the key would stop matching one segment and the
        # route would 404. Only the CAPTURED group values are unquoted, after matching.
        raw_path = split.path
        display_path = unquote(raw_path)  # for error messages only
        query = {k: v[0] for k, v in parse_qs(split.query).items()}

        try:
            body = self._read_json_body()
        except sc.ApiError as e:
            self._send_json(_status_for(e.code), {"error": e.code, "detail": e.detail})
            return

        matched_other_method = False
        for tbl_method, compiled, _group_names, handler, part, default_source in self.dispatch_table:
            m = compiled.match(raw_path)
            if not m:
                continue
            if tbl_method != method:
                matched_other_method = True
                continue
            groups = {k: unquote(v) for k, v in m.groupdict().items()}
            # Counted HERE, where the matched route's part is known, and before the
            # handler runs — a request this server served is a request it served whatever
            # the handler then answers. E15.24's dashboard reads and the amux gate's
            # per-part count are the same measurement; nothing was taking it.
            try:
                server_usage.record_request(
                    self.ctx.runtime_dir, part,
                    source=self.headers.get("X-Iahp-Source") or default_source)
            except Exception:  # noqa: BLE001 - a counter must never break a request
                pass
            req = Request(method, display_path, query, body, self.headers, self.ctx)
            try:
                status, resp_body = handler(req, **groups)
            except sc.ApiError as e:
                self._send_json(_status_for(e.code), {"error": e.code, "detail": e.detail})
                return
            except Exception as e:  # noqa: BLE001 - never let a handler bug hang the request
                self._send_json(500, {"error": "write_failed", "detail": f"unhandled: {e!r}"})
                return
            if isinstance(resp_body, StaticBody):
                self._send_static(status, resp_body)
            else:
                self._send_json(status, resp_body)
            return

        if matched_other_method:
            self._send_json(405, {"error": "method_not_allowed", "detail": f"{method} not allowed on {display_path}"})
        else:
            self._send_json(404, {"error": "not_found", "detail": f"no route matches {method} {display_path}"})

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PATCH(self):
        self._dispatch("PATCH")

    def do_DELETE(self):
        self._dispatch("DELETE")


# ---------------------------------------------------------------------------
# Single-instance lock and runtime dir (§ 6): <git-common-dir-of-THIS-repo>/iahp-server/
# ---------------------------------------------------------------------------

def runtime_dir_for(repo_root: str) -> Path:
    common = sr.git_common_dir(repo_root)
    d = Path(common) / "iahp-server"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def acquire_singleton_lock(runtime_dir: Path, port: int | None = None) -> Path:
    """mkdir, copying iahp-land-lock exactly (§ 6): one racer succeeds, pid written
    inside. A lock whose pid fails kill -0 is stale and is cleared — re-reading the
    machine rather than trusting the lock's existence, same doctrine as land-lock and
    worktree-reap.sh's liveness nets.

    THE LOCK IS PER-PORT, AND IT MUST BE. It was `<runtime_dir>/lock` — ONE directory for
    the whole repository, which conflated "a server for this repo" with "a server on this
    port". Two consequences, both measured:

      * The operator's server and a fixture's server could not coexist. The second to
        start was refused with "already running" even on a different port.
      * Worse, the shell wrapper's `stop` read the same shared pidfile, so stopping a
        FIXTURE killed the OPERATOR'S server — it stopped whatever pid the one file
        named. A test suite starting on a harness port and then stopping "its own"
        server took down the operator's 4247 with it.

    Keyed on the port, one server per port, and a port's server is found only by that
    port. The pidfile inside records the port too, so a file left by a different port is
    recognised rather than trusted."""
    if port is None:
        port = int(os.environ.get("IAHP_SERVER_PORT", "0") or 0)
    lock_dir = runtime_dir / f"lock.{port}"
    try:
        lock_dir.mkdir()
    except FileExistsError:
        pid_file = lock_dir / "pid"
        try:
            existing = int(pid_file.read_text().strip())
        except (OSError, ValueError):
            existing = None
        if existing is not None and _pid_alive(existing):
            raise SystemExit(f"iahp_server: already running on port {port} (pid {existing})")
        import shutil
        shutil.rmtree(lock_dir, ignore_errors=True)
        lock_dir.mkdir()
    (lock_dir / "pid").write_text(str(os.getpid()))
    (lock_dir / "port").write_text(str(port))
    return lock_dir


def release_singleton_lock(lock_dir: Path):
    import shutil
    shutil.rmtree(lock_dir, ignore_errors=True)


# ---------------------------------------------------------------------------

def _watch_daemons(runtime_dir, repo_root, config, own_port, registry_cache_path,
                   interval=1.0, debounce=0.75):
    """Poll the mtimes of each RUNNING daemon's watch paths and restart it when they move.

    A crash does NOT restart. The row stays `exited` with its code and Restart is the
    operator's control — docs/DESIGN.md § Servers is explicit, and a supervisor that
    revives a crashing process turns one failure into a loop nobody is watching.

    **AND A `self` DAEMON IS NOT POLLED AT ALL.** Its recipe says the daemon watches itself,
    iahp handed it the paths at launch, and this loop skips the row BEFORE it stats
    anything. That is the whole point of the mode: two supervisors for one process is the
    same defect as the crash rule, arriving through the reload path instead of the crash
    one — one file save, two restarts, and a port that flaps between them. The stale
    fingerprint is dropped too, so flipping the mode back to `watch` starts from a fresh
    baseline rather than comparing against a snapshot taken before the flip.

    The debounce exists because an editor writes a file in several syscalls; without it a
    single save restarts the daemon two or three times. The detail records WHICH path
    changed, because "something changed" is a restart the operator cannot account for.

    `config` IS THE STORE, not a resolved snapshot, and `managed` is re-resolved on every
    tick. It was the snapshot: `main()` resolved once at startup and handed that one object
    in, so `/daemons` — which re-resolves per request and has always seen a newly added
    project immediately — and this poller disagreed about which projects exist, and a daemon
    registered after the server started was never watched at all. Two halves of one server
    holding two answers to the same question is the defect; the fix is the store, not a
    longer interval.

    WHAT IT COSTS: `ConfigStore.resolve()` re-stats both config files and returns its cache
    when neither moved, so the steady-state price is two `stat` calls per tick and a
    re-parse only on a real edit. That is noise beside what a tick already does — a glob of
    every skill directory, a read of every recipe file, and a stat of every file under every
    watch path. Reading `managed` from anywhere else (a snapshot, a poll interval widened to
    amortise it) would buy nothing and reintroduce the disagreement. `registry_cache_path`
    joins it for the same reason: `servable_projects()` is the ONE place the declared ∪
    registered answer is computed, and both this loop and the routes ask it there rather than
    each resolving their own.

    **E25.3 PUT THE AGENT-REQUEST PASS ON THIS LOOP, WHICH IS WHY THE MECHANISM IS "THE SERVER
    NOTICES" AND NOT A ROUTE.** An agent needs no address and no credential to write a file into
    its own project, so there is nothing for it to call and nothing here to authenticate; what
    it needs instead is a loop that already runs, already holds the one answer about which
    projects may serve a daemon, and already cannot act twice on one file without the file
    saying it has. A route would have needed all three built, and would have put a fifth verb
    on the operator's page that does nothing this loop does not already do for free.
    """
    prints = {}
    while True:
        time.sleep(interval)
        try:
            managed = config.resolve().config.get("managed") or []
            projects = server_daemons.servable_projects(managed, registry_cache_path)
        except Exception:  # noqa: BLE001 - the watcher never takes the server down
            continue
        try:
            rows = server_daemons.view(runtime_dir, repo_root, projects, own_port)
        except Exception:  # noqa: BLE001 - the watcher never takes the server down
            continue
        # AN AGENT'S REQUESTS ARE SETTLED HERE, ON THE SAME TICK AND AGAINST THE SAME ROWS,
        # and that placement is the reason it costs nothing: `view()` has already globbed every
        # recipe in the repository, so the pass needs no second `discover()` — it is handed this
        # tick's rows and asked what to do about the files agents have written. Before it, so a
        # restart an agent just asked for is in force before the watcher fingerprints anything,
        # and therefore gets a FRESH baseline rather than being compared against the argv of a
        # process that no longer exists.
        try:
            server_daemons.settle_requests(
                runtime_dir, repo_root, projects, own_port, rows=rows,
                say=lambda m: print(f"iahp-server: {m}", flush=True))
        except Exception as exc:  # noqa: BLE001 - a bad request must not stop the watcher
            print(f"iahp-server: request pass failed: {exc!r}", flush=True)
        for row in rows:
            key = row.get("key")
            if key is None or row.get("state") != "running" or not row.get("watch"):
                prints.pop(key, None)
                continue
            if row.get("reload") != server_daemons.RELOAD_WATCH:
                prints.pop(key, None)
                continue
            try:
                now = server_daemons.watch_fingerprint(row)
            except Exception:  # noqa: BLE001
                continue
            previous = prints.get(key)
            prints[key] = now
            if previous is None:
                continue
            changed = server_daemons.changed_paths(previous, now)
            if not changed:
                continue
            time.sleep(debounce)
            try:
                settled = server_daemons.watch_fingerprint(row)
            except Exception:  # noqa: BLE001
                continue
            if server_daemons.changed_paths(now, settled):
                # Still moving. Leave it for the next pass rather than restarting into the
                # middle of a write.
                prints[key] = settled
                continue
            prints[key] = settled
            try:
                server_daemons.stop(runtime_dir, repo_root, key, projects)
                server_daemons.start(runtime_dir, repo_root, key, projects, own_port,
                                     reason=f"watched path changed: {changed[0]}")
            except Exception as exc:  # noqa: BLE001
                print(f"iahp-server: watch restart of {key} failed: {exc!r}", flush=True)


def _run_schedules(runtime_dir, managed_roots, interval=None):
    """Start E15.18's scheduler pass.

    A thread beside `daemon-watch`, not a new architecture: same shape (sleep, act,
    swallow), same daemon flag, same failure posture — a pass that raises prints and the
    next one tries again. It is started here rather than inside `server_schedule` because
    this file owns what the process runs, and a module that started its own thread on
    import would start it in every test that imported it.

    `managed_roots` is snapshotted at startup, and NO LONGER for the same reason
    `_watch_daemons` did: a project added to `managed` while the server runs is now
    watched, and a schedule in that project still is not picked up until the server
    restarts. The two halves disagree again — exactly the defect this call's sibling
    comment used to wave at — and it is not fixed here because the fix belongs in
    `minion-watch/server/server_schedule.py`: `run_forever` takes a list, so re-resolving means
    giving it a reader. Stated rather than hidden, which is what the old comment did.
    """
    kwargs = {} if interval is None else {"interval": interval}
    threading.Thread(target=server_schedule.run_forever,
                     args=(runtime_dir, managed_roots), kwargs=kwargs,
                     daemon=True, name="schedule").start()


def main():
    repo_root = os.environ.get("IAHP_SERVER_REPO") or str(Path(__file__).resolve().parents[2])
    runtime_dir = runtime_dir_for(repo_root)
    lock_dir = acquire_singleton_lock(runtime_dir)

    # Loaded before the context exists: ServerContext.parts is derived from what the loader
    # actually found, so there is no window where ctx carries a parts list the modules don't
    # back yet (and no later mutation of ctx needed once request handling starts).
    routes_dir = os.environ.get("IAHP_SERVER_ROUTES") or str(Path(__file__).resolve().parent / "server_routes")
    modules = load_routes(routes_dir)

    ctx = ServerContext(repo_root, runtime_dir, modules)
    resolved = ctx.config.resolve()
    port = int(os.environ.get("IAHP_SERVER_PORT") or resolved.config["port"])
    ctx.port = port
    server_browser.ensure_pair(runtime_dir)

    Handler.dispatch_table = build_dispatch_table(modules)
    Handler.ctx = ctx

    # E15.16's supervisor, in this order on purpose: bring back what the operator had
    # started BEFORE accepting requests, so the first read of /daemons is not a snapshot
    # taken mid-restore that shows a started daemon as stopped. Only daemons carrying the
    # operator's intent come back; the rest stay stopped, which is the whole reason intent
    # is recorded rather than inferred.
    try:
        restored = server_daemons.restore(
            runtime_dir, repo_root,
            server_daemons.servable_projects(resolved.config.get("managed") or [],
                                             ctx.registry_cache_path),
            port)
        for r in restored:
            print(f"iahp-server: restored {r.get('key')}: {r.get('reason')}", flush=True)
    except Exception as exc:  # noqa: BLE001 - a daemon must never stop the server starting
        print(f"iahp-server: restore failed, daemons stay stopped: {exc!r}", flush=True)

    watcher = threading.Thread(
        target=_watch_daemons,
        args=(runtime_dir, repo_root, ctx.config, port, ctx.registry_cache_path),
        daemon=True, name="daemon-watch")
    watcher.start()

    # E15.18's interval (T-SWEEP-3). Started AFTER the daemon restore so a schedule that
    # fires on its minute cannot start a session while the supervisor is still deciding
    # which daemons came back — the same ordering rule the restore comment above states.
    _run_schedules(runtime_dir, resolved.config.get("managed") or [])

    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True
    try:
        httpd.serve_forever()
    finally:
        release_singleton_lock(lock_dir)


if __name__ == "__main__":
    main()
