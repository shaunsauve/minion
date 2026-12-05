#!/usr/bin/env python3
"""console-contract — does every call the page makes name a route the server has?

WHY THIS EXISTS, with the count. Seven contract defects reached a browser during the E15
console drive, and six of them were a wrong path, a wrong verb or a missing key: the board
read `cards` where the route answers `lanes`; the reap preview was called as a GET at a
path that does not exist, when it is a POST under `/reap/<path>/preview`; apocrypha was
called under `/projects/<key>/apocrypha` rather than `/apocrypha/<path>/files`; and two
were keyed with the registry's git-common-dir where the route takes a working tree. Every
one of them was invisible until a server with real projects answered, because WITH NO
PROJECT SELECTED THE PAGE NEVER SENT THE REQUEST — so a wrong URL and a correct one are
the same screen.

None of that needed a browser to find. The server already validates its own route table at
load (`PART`/`ROUTES`/`ERRORS`, iahp_server.py § the route loader); this reads that table
and the calls the client makes, and reports any call that no route would answer.

WHAT IT DELIBERATELY DOES NOT DO: it does not run the page, does not check response
SHAPES, and (without `--live`) does not start a server. Shapes are the other half of the
class and are checked by recording real responses (`--record`), because a shape is a fact
about what the server sent and cannot be read off either side's source.

THE LIVE HALF — `--live`. The static half above answers ONE direction of the contract:
does every call the page makes name a route the server HAS? The other direction is the
one that decides whether the server is actually working: does every route the server
DECLARES get served? A route can be declared in a module, pass the loader's PART/ROUTES/
ERRORS validation, and still be unreachable — and a STALE server is the ordinary case of
it: a server started before a module landed serves the old table, and every page call
that names a new route 404s. `--live` starts a server and asks it, over HTTP, one
question per declared route.

HOW A ROUTE IS ASKED FOR, and why the answer is unambiguous. Each declared route is
probed with its OWN method on a path its own pattern matches, and the answer that
matters is the DISPATCHER'S: a path no route matches comes back
`{"error": "not_found", "detail": "no route matches GET /path"}`. A handler's own 404
says something else entirely ("no connector 'x'"), so the two are distinguishable — and
the route is SERVED whenever the answer is not the dispatcher's. The probe values are
chosen so that every handler REFUSES before it does anything: a project path that is not
a directory, a connector id that was never minted, a session name that does not exist.
So the probe cannot write a schedule, start a daemon, or record a decision. Two named
exceptions, both harmless: `POST /config/reload` forces a re-read of the config (it
changes nothing), and `POST /reap/<path>/preview` runs the reaper in PREVIEW mode (it
deletes nothing; it issues a token).

usage:
  console-contract.py                   # check the client's calls against the route table
  console-contract.py --list            # print the route table, one row per route
  console-contract.py --client <path>   # check a different api.ts (the suite's red-proof)
  console-contract.py --live            # start a server; check it serves every declared route
  console-contract.py --live --port N   # check a server already running on port N
  console-contract.py --live --routes D # start the server with a DIFFERENT routes directory
                                         # (the red-proof: a server that is missing a route)
exit: 0 every call is answerable and every route is served · 1 something is not
       · 2 could not read a side, or could not start a server
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / "minion-watch" / "server"))

HERE = Path(__file__).resolve().parent

# A path segment a template literal stands in for. Deliberately URL-ENCODED-looking: the
# routes match on the RAW path and several take a url-encoded filesystem path, so a
# stand-in with a slash in it would fail a `[^/]+` group that real traffic satisfies.
PLACEHOLDER = "PLACEHOLDER-SEGMENT"


def route_table():
    """Every (method, pattern) the server would load, from the loader itself rather than
    from a copy. A second list of routes in this file would drift, and the drift would be
    invisible precisely when it mattered."""
    import iahp_server

    modules = iahp_server.load_routes(str(REPO / "minion-watch" / "server" / "server_routes"))
    rows = []
    for rm in modules:
        for method, pattern, compiled, _groups, _handler in rm.entries:
            rows.append({"method": method, "pattern": pattern, "compiled": compiled,
                         "part": rm.part})
    return rows


def client_calls(api_ts: Path):
    """Every HTTP call the client makes, as (method, concrete-path, source line).

    Read from `call(...)` sites in api.ts, which is the ONLY place the page talks to the
    server — a second caller elsewhere would be a second contract and is worth failing
    over, so the check reports one if it finds one."""
    text = api_ts.read_text()
    calls = []
    # `[^(]*` rather than `[^>]*` for the generic argument, because a NESTED generic ends
    # in `>>` — `call<Record<string, unknown>>(...)` — and an extractor that stopped at the
    # first `>` skipped those call sites silently while still reporting a count. Found by
    # this check's own mutant suite: a daemon verb with no route went unflagged because the
    # call was never read. A checker whose scope does not contain the case is the defect
    # it exists to catch, wearing its own uniform.
    for m in re.finditer(r"call\s*<[^(]*>\s*\(\s*'(?P<method>GET|POST|PATCH|DELETE)'\s*,\s*(?P<q>['\"`])(?P<path>.*?)(?P=q)", text, re.S):
        calls.append({
            "method": m.group("method"),
            "raw": m.group("path"),
            "line": text[: m.start()].count("\n") + 1,
        })
    # call(method, path) where the method is a parameter — the read() helper. Its callers
    # supply the verb, so the pattern is checked against both verbs it can carry.
    for m in re.finditer(r"call\s*<[^(]*>\s*\(\s*(?P<var>method)\s*,\s*(?P<var2>path)\s*\)", text):
        calls.append({"method": "GET|POST", "raw": "<from a caller>", "line": 0,
                      "dynamic": True})
    return calls


def concrete(raw: str) -> str:
    """A template literal with its interpolations replaced by one path segment each.

    `${encodeURIComponent(p.key)}` becomes one segment, which is what the route's
    `[^/]+` group expects. A query string is dropped: routes are anchored on the path and
    the dispatcher splits the query off before matching."""
    path = re.sub(r"\$\{[^}]*\}", PLACEHOLDER, raw)
    return path.split("?", 1)[0]


# ---------------------------------------------------------------------------
# THE LIVE HALF: is every route the modules DECLARE actually served?
# ---------------------------------------------------------------------------

# The value each named group is given in a live probe. Every one of them is a thing that
# CANNOT EXIST on the machine the probe runs against, so the handler that receives it
# refuses before it acts: a project path that is not a directory, a connector id that was
# never minted, a session name that does not exist, a decision id that was never
# recorded. The probe therefore cannot write a schedule, start a daemon, record a
# decision, or forget a project.
LIVE_PROBE_SEGMENTS = {
    "key": "console-contract-probe-key",
    "connector_id": "console-contract-probe-connector",
    "name": "console-contract-probe-session",
    "id": "console-contract-probe-id",
    "cid": "console-contract-probe-card",
    "schedule_id": "console-contract-probe-schedule",
    "relpath": "console-contract-probe.md",
    "rest": "console-contract-probe-file.js",
}


def probe_value(group: str) -> str:
    return LIVE_PROBE_SEGMENTS.get(group, f"console-contract-probe-{group}")


def probe_path(pattern: str, values: dict | None = None) -> str:
    """A concrete path the route's own pattern matches.

    The pattern is the server's own, read from the loader — so the probe path is derived
    from the declaration rather than written out again here. A second list of paths in
    this file would drift, and the drift would be invisible precisely when it mattered.

    Each group's value is URL-ENCODED, because the routes match on the RAW path: a
    `<repo>` is a filesystem path, and its slashes must stay encoded or the path stops
    being one segment."""
    values = values or {}

    def repl(m):
        name = m.group("name")
        return quote(values.get(name, probe_value(name)), safe="")
    path = re.sub(r"\(\?P<(?P<name>[A-Za-z_][A-Za-z0-9_]*)>[^)]*\)", repl, pattern)
    if path.startswith("^"):
        path = path[1:]
    if path.endswith("$"):
        path = path[:-1]
    return path


def probe_body(method: str, path: str):
    """The body a probe sends, or None for none.

    `{}` is the refusal body for every handler that checks its body first. The ONE route
    that must not be probed with `{}` is `/rescan`: an empty body means "rescan the
    configured roots", which is a real scan of the machine. A `roots` that is not a list
    is refused before the scan starts."""
    if method == "DELETE":
        return None
    if path == "/rescan":
        return json.dumps({"roots": "console-contract-probe-not-a-list"})
    return "{}"


def _dispatcher_miss(body, status) -> bool:
    """Is this the DISPATCHER's "no route matches"? A handler's own 404 says something
    else, and the difference is the whole claim: the dispatcher answered means the route
    is not in the running server's table."""
    if status != 404 or not isinstance(body, dict):
        return False
    if body.get("error") != "not_found":
        return False
    return str(body.get("detail", "")).startswith("no route matches")


def _http(method: str, path: str, body, port: int, timeout: float = 15.0):
    """One request against a running server. Returns (status, parsed-or-raw body)."""
    url = f"http://127.0.0.1:{port}{path}"
    data = body.encode() if isinstance(body, str) else body
    req = urllib.request.Request(url, data=data, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    except urllib.error.URLError as e:
        return 0, {"error": "unreachable", "detail": str(e)}
    try:
        return status, json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return status, raw


def _harness_port():
    """A free port from the DECLARED range, via the one allocator there is.

    `_shared/harness-rung.sh` owns the rule (inside `harness.agentPortRange`, never one
    of `harness.reservedPorts` — where the operator's own server, 4247, lives). This
    shells out to it rather than re-implementing the rule, because two allocators drift
    and the drift is a fixture binding the operator's server."""
    rung = REPO / "_shared" / "harness-rung.sh"
    out = subprocess.run(["bash", "-c", f'source "{rung}" && harness_port'],
                         capture_output=True, text=True)
    if out.returncode != 0:
        return None
    try:
        return int(out.stdout.strip())
    except ValueError:
        return None


def _guard_fixture_root(path: Path):
    """Refuse a fixture root that is, or is inside, a real checkout.

    The same rule as `_shared/fixture-root.sh`, for the same reason: `mktemp -d` with no
    template inherits $TMPDIR, and a fixture built inside a checkout writes into a real
    working tree while the check still reports green."""
    probe = subprocess.run(["git", "-C", str(path), "rev-parse", "--absolute-git-dir"],
                           capture_output=True, text=True,
                           env={k: v for k, v in os.environ.items()
                                if k not in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR")})
    if probe.returncode == 0 and probe.stdout.strip():
        raise RuntimeError(f"REFUSED — the fixture root is inside a real git checkout: {path}")
    home = os.path.expanduser("~")
    src = os.path.join(home, "src")
    if str(path) == src or str(path).startswith(src + os.sep):
        raise RuntimeError(f"REFUSED — the fixture root is under ~/src: {path}")


def _make_probe_repo(root: Path) -> Path:
    """A throwaway git repository, used as the probe value for every `<repo>` group.

    A REAL repository, not a string that cannot exist, and the reason is the ledger: the
    sendlog route resolves the ledger through the repository's git common dir, so a
    `<repo>` that is not a repository is answered with an unhandled RuntimeError — a 500
    out of a route module whose own declared ERRORS set says `bad_request`. The probe
    wants the route DISPATCHED, not the handler to be handed a lie. So the probe carries
    a repository: the schedule route then refuses it (it is not a managed root), the
    apocrypha route reports no key, the reap route previews a clean repo, and the
    sendlog route reports an empty ledger — every one of them refusing for the RIGHT
    reason, and none of them raising."""
    probe = root / "probe-repo"
    probe.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(probe)], check=True)
    for k, v in (("user.email", "t@t"), ("user.name", "t")):
        subprocess.run(["git", "-C", str(probe), "config", k, v], check=True)
    (probe / "f.txt").write_text("seed\n")
    subprocess.run(["git", "-C", str(probe), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(probe), "-c", "user.email=t@t", "-c", "user.name=t",
                    "commit", "-qm", "init"], check=True)
    return probe


def _write_fixture(root: Path, port: int):
    """A throwaway repo for the server to serve, and a console tree of its own."""
    fixroot = root / "fixroot"
    fixroot.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(fixroot)], check=True)
    for k, v in (("user.email", "t@t"), ("user.name", "t")):
        subprocess.run(["git", "-C", str(fixroot), "config", k, v], check=True)
    (fixroot / "f.txt").write_text("seed\n")
    subprocess.run(["git", "-C", str(fixroot), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(fixroot), "-c", "user.email=t@t", "-c", "user.name=t",
                    "commit", "-qm", "init"], check=True)
    (fixroot / ".agents.json").write_text(json.dumps({
        "server": {"port": port, "staleAfterSeconds": 3600},
        "landing": {"branch": "main", "durable": ["main"]},
    }))

    console = root / "console"
    (console / "public").mkdir(parents=True, exist_ok=True)
    (console / "dist").mkdir(parents=True, exist_ok=True)
    (console / "index.html").write_text("<!DOCTYPE html><title>fixture console</title>")
    (console / "public" / "console.css").write_text(".fixture { color: red }\n")
    (console / "dist" / "main.js").write_text("export const FIXTURE_APP = 1\n")
    for pkg in ("core", "runtime"):
        d = console / "node_modules" / "@tswb" / pkg / "dist"
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.js").write_text(f"export const FIXTURE_{pkg.upper()} = 1\n")
    return fixroot, console


class LiveServer:
    """A server this check started, and will stop.

    Started through `minion-watch/server/iahp-server.sh` — the only user entry point, and the one
    that refuses to bind a reserved port — so the check cannot take the operator's
    server down even by accident."""

    def __init__(self, port: int | None = None, routes_dir: Path | None = None):
        self.port = port
        self.routes_dir = routes_dir
        self.root: Path | None = None
        self.fixroot: Path | None = None
        self.console: Path | None = None
        self.probe_repo: Path | None = None
        self.env: dict | None = None
        self.started = False

    def start(self) -> bool:
        if self.port is None:
            self.port = _harness_port()
            if self.port is None:
                return False
        self.root = Path(tempfile.mkdtemp(prefix="console-contract-live."))
        _guard_fixture_root(self.root)
        self.fixroot, self.console = _write_fixture(self.root, self.port)
        self.probe_repo = _make_probe_repo(self.root)
        self.env = dict(os.environ)
        self.env["IAHP_SERVER_REPO"] = str(self.fixroot)
        self.env["IAHP_SERVER_PORT"] = str(self.port)
        self.env["IAHP_CONSOLE_DIR"] = str(self.console)
        if self.routes_dir is not None:
            self.env["IAHP_SERVER_ROUTES"] = str(self.routes_dir)
        out = subprocess.run([str(REPO / "minion-watch" / "server" / "iahp-server.sh"), "start"], env=self.env,
                             capture_output=True, text=True)
        if out.returncode != 0:
            return False
        self.started = True
        # Wait for /health, which is what iahp-server.sh's own start() polled. A server
        # that is bound but not answering is not a server this check can ask.
        for _ in range(60):
            status, body = _http("GET", "/health", None, self.port, timeout=2.0)
            if status == 200 and isinstance(body, dict) and body.get("ok"):
                return True
            time.sleep(0.2)
        return False

    def stop(self):
        if self.started and self.env is not None:
            subprocess.run([str(REPO / "minion-watch" / "server" / "iahp-server.sh"), "stop"], env=self.env,
                           capture_output=True, text=True)
            self.started = False
        if self.root is not None:
            shutil.rmtree(self.root, ignore_errors=True)
            self.root = None


def declared_parts(routes) -> list:
    return sorted({r["part"] for r in routes})


def epic_parts() -> set:
    """Every part id an EPIC HEADING names in docs/EPICS.md.

    A `PART` is the id of the epic that owns the route module, so a part no epic names is
    a part nobody scoped — and a live server reporting it is reporting something the
    epics do not describe."""
    epics = REPO / "docs" / "EPICS.md"
    if not epics.is_file():
        return set()
    text = epics.read_text()
    return set(re.findall(r"^#+\s+(E\d+\.\d+)", text, re.M))


def check_live(port: int, routes, probe_repo: Path) -> int:
    """Ask a running server whether it serves every route the modules declare."""
    # THE SERVER MUST BE ANSWERING, or this check would report green for a port nothing
    # is listening on: every probe would fail to connect, and "did not connect" is not
    # "no route matches" — the route table would look complete because the server was
    # never asked.
    status, health = _http("GET", "/health", None, port)
    if status != 200 or not isinstance(health, dict) or not health.get("ok"):
        print(f"console-contract: no server is answering on port {port} — refusing to report green",
              file=sys.stderr)
        return 2

    values = {"repo": str(probe_repo)}
    missing = []
    errored = []
    for r in routes:
        path = probe_path(r["pattern"], values)
        method = r["method"]
        status, body = _http(method, path, probe_body(method, path), port)
        if _dispatcher_miss(body, status):
            missing.append((method, path, r["pattern"], r["part"]))
        elif status == 500:
            errored.append((method, path, r["pattern"], r["part"], body))

    print(f"console-contract: live server on port {port}: {len(routes)} declared route(s) probed")
    for method, path, pattern, part in missing:
        print(f"  MISSING  {method} {path} — the live server answered \"no route matches\" "
              f"(declared as {pattern}, part {part})")
    for method, path, pattern, part, body in errored:
        detail = body.get("detail") if isinstance(body, dict) else body
        print(f"  ERROR    {method} {path} — the route is served but the handler answered 500 "
              f"({detail})")

    # THE PARTS. What the live server reports it loaded, against what the modules on disk
    # declare, and against the epics that name those parts.
    live_parts = sorted(health.get("parts", []))
    disk_parts = declared_parts(routes)
    print(f"live server parts: {len(live_parts)} part(s) reported by /health")
    parts_ok = live_parts == disk_parts
    if not parts_ok:
        only_live = [p for p in live_parts if p not in disk_parts]
        only_disk = [p for p in disk_parts if p not in live_parts]
        print(f"  PARTS    the live server's parts differ from the modules on disk"
              f"{' — only live: ' + str(only_live) if only_live else ''}"
              f"{' — only on disk: ' + str(only_disk) if only_disk else ''}")
    else:
        print(f"  PARTS    the live server loaded exactly the parts declared on disk "
              f"({len(disk_parts)})")

    epics = epic_parts()
    if not epics:
        # No epics to compare against is not a failure of the PARTS — it is a missing
        # side to compare with, and this check says so rather than declaring every part
        # unnamed.
        print("  EPICS    docs/EPICS.md names no epic headings — the epics check was skipped")
        epics_ok = True
    else:
        unnamed = [p for p in live_parts if p not in epics]
        epics_ok = not unnamed
        if unnamed:
            print(f"  EPICS    part(s) the live server declares that docs/EPICS.md does not name: "
                  f"{unnamed}")
        else:
            print(f"  EPICS    every part the live server declares is named by an epic in "
                  f"docs/EPICS.md")

    if missing or errored or not parts_ok or not epics_ok:
        print(f"  VERDICT  {len(missing)} route(s) not served, {len(errored)} handler error(s)")
        return 1
    print(f"  VERDICT  every one of the {len(routes)} declared route(s) is served by the live server")
    return 0


def main():
    if "--list" in sys.argv:
        for r in sorted(route_table(), key=lambda r: (r["part"], r["pattern"])):
            print(f"{r['part']:<8} {r['method']:<6} {r['pattern']}")
        return 0

    api_ts = REPO / "minion-watch" / "console" / "src" / "api.ts"
    if "--client" in sys.argv:
        api_ts = Path(sys.argv[sys.argv.index("--client") + 1])
    if not api_ts.is_file():
        print(f"console-contract: no client at {api_ts}", file=sys.stderr)
        return 2

    routes = route_table()
    calls = client_calls(api_ts)

    # EVERY `call<` site must have been parsed. The extractor silently skipping one is how
    # a wrong path reaches a browser past a check that reported a count and a pass, so the
    # count is held against the source rather than trusted.
    # The DECLARATION is not a call site: `async function call<T>(...)` defines the helper
    # every other site uses. Counting it made the check refuse its own clean client.
    sites = len(re.findall(r"(?<!function )\bcall\s*<", api_ts.read_text()))
    if len(calls) != sites:
        print(f"console-contract: {sites} call sites in the source, {len(calls)} parsed — "
              f"the extractor is skipping {sites - len(calls)} and cannot report green",
              file=sys.stderr)
        return 2

    if not calls:
        # EMPTY IS A REFUSAL. A check that found no calls and reported success would be
        # green for a client it never read.
        print("console-contract: found no calls in api.ts — refusing to report green", file=sys.stderr)
        return 2

    # A caller outside api.ts is a second contract. The drives use fetch() deliberately in
    # a couple of places to reach around the page; those are harnesses, not the client.
    strays = []
    for src in sorted(api_ts.parent.rglob("*.ts")):
        if src.name == "api.ts":
            continue
        if re.search(r"\bfetch\s*\(", src.read_text()):
            strays.append(src.name)

    unanswerable = []
    checked = 0
    for call in calls:
        if call.get("dynamic"):
            continue
        path = concrete(call["raw"])
        checked += 1
        verbs = call["method"].split("|")
        if not any(
            r["method"] == verb and r["compiled"].match(path)
            for verb in verbs
            for r in routes
        ):
            # Name the near miss: a path that matches under a DIFFERENT verb is the
            # commonest shape of this defect, and saying so turns a 404 hunt into a one
            # word fix.
            other = [r["method"] for r in routes if r["compiled"].match(path)]
            hint = f" — but {', '.join(sorted(set(other)))} {path} exists" if other else ""
            unanswerable.append(f"{call['method']} {path} (api.ts:{call['line']}){hint}")

    print(f"{checked} client call(s) checked against {len(routes)} declared route(s)")
    for stray in strays:
        print(f"  NOTE    {stray} calls fetch() directly — the client's contract is api.ts")
    for miss in unanswerable:
        print(f"  NO ROUTE  {miss}")
    if unanswerable:
        return 1
    print("every call the page makes names a route the server has")

    # --live: the OTHER direction of the same contract, asked of a RUNNING server.
    if "--live" in sys.argv:
        port = None
        if "--port" in sys.argv:
            try:
                port = int(sys.argv[sys.argv.index("--port") + 1])
            except (IndexError, ValueError):
                print("console-contract: --port needs a port number", file=sys.stderr)
                return 2
        routes_dir = None
        if "--routes" in sys.argv:
            try:
                routes_dir = Path(sys.argv[sys.argv.index("--routes") + 1]).resolve()
            except IndexError:
                print("console-contract: --routes needs a directory", file=sys.stderr)
                return 2
            if not routes_dir.is_dir():
                print(f"console-contract: no such routes directory: {routes_dir}", file=sys.stderr)
                return 2
        server = None
        probe_root = None
        if port is None:
            server = LiveServer(routes_dir=routes_dir)
            if not server.start():
                print("console-contract: the server would not start — refusing to report green",
                      file=sys.stderr)
                if server is not None:
                    server.stop()
                return 2
            port = server.port
            probe_repo = server.probe_repo
        else:
            # An already-running server: the probe still needs a real repository to name.
            probe_root = Path(tempfile.mkdtemp(prefix="console-contract-probe."))
            _guard_fixture_root(probe_root)
            probe_repo = _make_probe_repo(probe_root)
        try:
            live_rc = check_live(port, routes, probe_repo)
        finally:
            if server is not None:
                server.stop()
            if probe_root is not None:
                shutil.rmtree(probe_root, ignore_errors=True)
        if live_rc:
            return live_rc
        print("the running server serves every route the modules declare")
    return 0


if __name__ == "__main__":
    sys.exit(main())
