#!/usr/bin/env python3
"""route-backend — the server's OWN handlers, called one request at a time, WITH the route
table's captured groups.

WHY THIS EXISTS, and why it is not a third way of doing what `picker-backend.py` does.

`minion-watch/console/tests/picker-backend.py` is the mechanism the browser tests already use to ask the
server a question without binding a socket: it loads `minion-watch/server/server_routes/*.py` through
`iahp_server.load_routes` (the real loader, which validates PART/ROUTES/ERRORS at startup),
builds the same `Request` object `iahp_server.Handler.do_*` builds, and calls the same
handler the dispatcher would. It answers a route with NO captured group — `/candidates`,
`/config`, `/rescan`, `/projects` — and it calls `handler(req)` with no keyword arguments at
all, so a route whose pattern captures a group (`/schedule/<repo>`, `/projects/<key>/board`)
cannot be dispatched by it at all: the handler would be called without its argument.

`GET /schedule/<repo>` and `POST /schedule/<repo>` are exactly such routes, and they are
exactly the ones that were only ever answered by a STUB inside `minion-watch/console/tests/
console-says-what-happened.mjs` — so the browser's own fetch never reached the server's
route. This file is `picker-backend.py` with the missing half: the route table's captured
groups are unquoted and handed to the handler, the way `iahp_server.Handler._dispatch`
does it.

THE DISPATCH IS THE SERVER'S, NOT A COPY OF IT:

  * the path is matched RAW (still percent-encoded), because a project path is an absolute
    path like `/Users/me/src/foo` and unquoting the whole path before matching would put
    literal `/` characters back into it and break every `[^/]+` capture group — the same
    reason `iahp_server._dispatch` matches the raw path;
  * only the CAPTURED group values are unquoted, after matching;
  * `ApiError` is mapped to a status by `iahp_server._status_for` — the server's own
    mapping, not a copy of it, so a guard that expected a 400 for the wrong reason would
    still see a 400;
  * any other exception answers 500 `write_failed`, which is what the real dispatcher does,
    so a route that raises a bare `RuntimeError` is seen here exactly as it is seen there;
  * a path that matches another method answers 405, and a path that matches nothing answers
    404 — the server's own two refusals.

See also:
  minion-watch/server/iahp_server.py         - load_routes(), the Request shape, _status_for().
  minion-watch/server/server_routes/*.py     - the handlers this dispatches to, by the route table.
  minion-watch/console/tests/picker-backend.py - the same idea, for the routes with no captured group.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit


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


class _Ctx:
    """The subset of ServerContext the handlers in this dispatch table read."""

    pass


def main() -> int:
    if len(sys.argv) != 4:
        sys.stderr.write("usage: route-backend.py <shared-dir> <server-repo-root> "
                         "<request-json>\n")
        return 2
    shared, server_repo, raw = sys.argv[1:4]
    spec = json.loads(raw)

    # `iahp_server` does this for itself (it inserts its own directory on sys.path), so
    # doing it here means `import server_config` and `import server_routes` below resolve
    # against the SAME _shared the page under test was built from.
    sys.path.insert(0, shared)
    import iahp_server  # noqa: E402
    from server_config import ApiError, ConfigStore  # noqa: E402

    repo_root = Path(server_repo)
    modules = iahp_server.load_routes(str(Path(shared) / "server_routes"))

    ctx = _Ctx()
    ctx.server_repo_root = str(repo_root)
    # THE RUNTIME DIR IS MACHINE-LOCAL STATE, and it is where the connectors' registry
    # lives (`minion-watch/server/server_connectors.py`: the secret and the browser profile live in the
    # machine-local server config, never in a project file). A fixture that wants the
    # registry somewhere particular says so; otherwise it sits beside the server repo, the
    # same place `picker-backend.py` puts it.
    ctx.runtime_dir = Path(os.environ.get("IAHP_TEST_RUNTIME_DIR")
                           or str(repo_root / ".iahp-runtime"))
    ctx.config = ConfigStore(str(repo_root))
    ctx.registry_cache_path = str(ctx.runtime_dir / "registry.json")
    ctx.scan_guard = iahp_server.ScanGuard()
    ctx.started_at = 0.0
    ctx.pid = 0
    # The port this "server" is on. There is no socket here, so there is no port either, and
    # the fixture's own `server.port` is the one number a marker written by this backend can
    # honestly name.
    ctx.port = int(os.environ.get("IAHP_TEST_PORT")
                   or (ConfigStore(str(repo_root)).resolve().config.get("port") or 0))
    # Startup-fixed from what the loader actually discovered, never a literal — the same
    # reason `iahp_server.ServerContext` computes it.
    ctx.parts = tuple(sorted({rm.part for rm in modules}))

    method = spec["method"].upper()
    # THE PATH IS TAKEN APART THE WAY THE SERVER TAKES IT APART, so the same URL means the
    # same thing here and there: the path stays percent-encoded for matching, the query is
    # parsed into a flat dict, and the display path (for error messages) is the unquoted one.
    split = urlsplit(spec["path"])
    raw_path = split.path
    display_path = unquote(raw_path)
    query = {k: v[0] for k, v in parse_qs(split.query).items()}
    # A caller that carries the query apart from the path (the way the browser tests do —
    # the path is the route, the query is its arguments) gets it merged in, so the handler
    # reads the same arguments the URL names.
    query.update(spec.get("query") or {})

    # DISPATCHED THROUGH THE ROUTE TABLE, not through an import per name: a guard that called
    # `schedule.list_schedules` directly would go green with a route that was never
    # registered, and "the page can reach it" is half of what a journey claims.
    matched_other_method = False
    for rm in modules:
        for m, _pattern, compiled, _groups, fn in rm.entries:
            hit = compiled.match(raw_path)
            if hit is None:
                continue
            if m != method:
                matched_other_method = True
                continue
            groups = {k: unquote(v) for k, v in hit.groupdict().items()}
            req = _Request(method, display_path, query, spec.get("body"),
                           spec.get("headers") or {}, ctx)
            try:
                status, body = fn(req, **groups)
            except ApiError as e:
                # The mapping `iahp_server` does, not a copy of it.
                status, body = iahp_server._status_for(e.code), {"error": e.code, "detail": e.detail}
            except Exception as e:  # noqa: BLE001 - the dispatcher does the same
                status, body = 500, {"error": "write_failed", "detail": f"unhandled: {e!r}"}
            json.dump({"status": status, "body": body}, sys.stdout)
            return 0

    # The server's own two refusals, in its own words.
    if matched_other_method:
        json.dump({"status": 405, "body": {"error": "method_not_allowed",
                                           "detail": f"{method} not allowed on {display_path}"}},
                  sys.stdout)
        return 0
    json.dump({"status": 404, "body": {"error": "not_found",
                                       "detail": f"no route matches {method} {display_path}"}},
              sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
