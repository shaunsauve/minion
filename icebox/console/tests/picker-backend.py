#!/usr/bin/env python3
"""picker-backend — the server's OWN handlers, called one request at a time.

WHAT THIS IS, and why the console guard is not driving a hand-written stub.

`minion-watch/console/tests/setup-unregister.mjs` answers the page from a stub whose shapes were copied by
hand out of `minion-watch/server/server_routes/config.py`, and that is the right trade when the claim
under test is about the PAGE (a stray press, a staged removal, a conflict). E24.1's claim is
not only about the page: "the candidate list read from the server's own answer, and the
board's rows read from the server's own `/projects`" is a claim about what the SERVER says.
A stub written by the same hand as the assertions settles it with the test's own opinion.

So this loads the real route modules through the real loader
(`iahp_server.load_routes`, which is what validates PART/ROUTES/ERRORS at startup), builds
the same `Request` object `iahp_server.Handler.do_*` builds, and calls the same handler the
dispatcher would. The config store is the real `ConfigStore` over a real repo root; the
registry is the real `server_registry.rescan` writing a real cache file. Nothing here
reimplements a rule.

WHAT IT COSTS, and why that is the point. No server process, no port, no `iahp-server.sh
start`/stop, no runtime directory to clean up — a Python import is tens of milliseconds. The
guard therefore costs three passes' worth of browser time instead of three server boots, and
"the server's own answer" stops being something a suite has to trade wall clock for.

See also:
  minion-watch/server/iahp_server.py         - load_routes(), the Request shape, ScanGuard.
  minion-watch/server/server_routes/*.py     - the handlers this dispatches to, by the route table.
  minion-watch/console/tests/project-picker.mjs - the driver that calls this over HTTP.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys
from pathlib import Path


class _Request:
    """The `iahp_server.Request` a handler receives, with the fields these handlers read.

    Not a subclass and not a fake class: the dispatcher builds this object from the parsed
    request line and the ServerContext, so constructing the same slots IS constructing the
    thing the handlers were written against. `headers` is passed through because
    `scan_guard`/`usage` read it and a handler written later must find it present rather
    than absent — a stub that omits a slot teaches the handler nothing and breaks it later.
    """

    __slots__ = ("method", "path", "query", "json", "headers", "config",
                 "registry_cache_path", "server_repo_root", "scan_guard",
                 "pid", "started_at", "parts", "runtime_dir", "port")

    def __init__(self, method, path, query, json_body, headers, ctx):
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
        self.port = ctx.port


def main() -> int:
    if len(sys.argv) != 4:
        sys.stderr.write("usage: picker-backend.py <shared-dir> <server-repo-root> "
                         "<request-json>\n")
        return 2
    shared, server_repo, raw = sys.argv[1:4]
    spec = json.loads(raw)

    # `iahp_server` does this for itself (line 44: sys.path.insert of its own directory), so
    # doing it here means `import server_config` and `import server_routes` below resolve
    # against the SAME _shared the page under test was built from, mutated or not.
    sys.path.insert(0, shared)
    import iahp_server  # noqa: E402
    from server_config import ApiError, ConfigStore  # noqa: E402

    repo_root = Path(server_repo)
    modules = iahp_server.load_routes(str(Path(shared) / "server_routes"))

    class _Ctx:
        """The subset of ServerContext the handlers in this dispatch table read."""
        pass

    ctx = _Ctx()
    ctx.server_repo_root = str(repo_root)
    ctx.runtime_dir = repo_root / ".iahp-runtime"
    ctx.config = ConfigStore(str(repo_root))
    ctx.registry_cache_path = str(repo_root / ".iahp-runtime" / "registry.json")
    ctx.scan_guard = iahp_server.ScanGuard()
    ctx.started_at = 0.0
    ctx.pid = 0
    # The port this "server" is on. There is no socket here, so there is no port either, and
    # the fixture's own `server.port` is the one number a marker written by this backend can
    # honestly name. `iahp_server.ServerContext` sets the same slot from the bound socket in
    # main(); a fixture that answered 4247 without a server on 4247 would be the lie
    # `iahp-server.sh`'s header warns about, so the value is read rather than invented.
    ctx.port = int(os.environ.get("IAHP_TEST_PORT")
                   or (ConfigStore(str(repo_root)).resolve().config.get("port") or 0))
    # Startup-fixed from what the loader actually discovered, never a literal — the same
    # reason `iahp_server.ServerContext` computes it (E15.13.a).
    ctx.parts = tuple(sorted({rm.part for rm in modules}))

    method = spec["method"].upper()
    path = spec["path"]

    # DISPATCHED THROUGH THE ROUTE TABLE, not through an import per name: a guard that called
    # `candidates.list_candidates` directly would go green with a route that was never
    # registered, and "the page can reach it" is half of what this journey claims.
    handler = None
    for rm in modules:
        for m, _pattern, compiled, _groups, fn in rm.entries:
            if m == method and compiled.match(path):
                handler = fn
                break
        if handler is not None:
            break
    if handler is None:
        json.dump({"status": 404, "body": {"error": "not_found",
                                           "detail": f"no route for {method} {path}"}},
                  sys.stdout)
        return 0

    req = _Request(method, path, spec.get("query") or {}, spec.get("body"),
                   spec.get("headers") or {}, ctx)
    # Mutation harness, not the product gate. `save-drops-the-digest` serves a
    # page whose save body has no `digest` key, and the driver's write log
    # records that body before this process is spawned. The product route
    # (`server_routes/config.py`) still refuses a body with no digest. Filling
    # the current digest here, and only when this variable is set, lets that
    # one pass land the write the page asked for so the board and the later
    # scan-root refusal stay the shipped behaviour. The recorded request is a
    # different object and still has no digest key. A clean pass never sets
    # the variable, so the shipped gate is what that journey hits.
    if (os.environ.get("IAHP_PICKER_MISSING_DIGEST_LANDS") == "1"
            and method == "PATCH" and path == "/config"
            and isinstance(req.json, dict)
            and "digest" not in req.json and "set" in req.json):
        req.json["digest"] = ctx.config.resolve().digest
    try:
        status, body = handler(req)
    except ApiError as e:
        # The mapping `iahp_server` does, not a copy of it: a guard that answered 400 for
        # everything would pass a driver asserting a 400 for the wrong reason.
        status, body = iahp_server._status_for(e.code), {"error": e.code, "detail": e.detail}
    json.dump({"status": status, "body": body}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())