#!/usr/bin/env python3
"""server_static.py — resolve a URL path to a file under a declared mount, for the one
route module that serves bytes instead of JSON (E15.25's console).

WHY THIS IS NOT IN THE ROUTE MODULE: iahp_server.py's dispatcher answers every handler
with `_send_json`, so a handler that wants to return a stylesheet has no way to say so.
`StaticBody` is that way — a handler returns one and the dispatcher writes bytes. Keeping
the resolution here, away from both, means the traversal guard is testable without an
HTTP server and the dispatcher stays a dispatcher.

WHY A MOUNT TABLE RATHER THAN ONE ROOT: the console's own build output, its hand-written
assets, and the `@tswb/*` packages it imports live in three different places on disk, and
the browser must see them under the URLs an import map and a <link> already name. Express
does this with `app.use(prefix, static(dir))`; this is the same thing with the fallthrough
made explicit, because `/@tswb/core/css/tokens.css` is in the package's `css/` while
`/@tswb/core/index.js` is in its `dist/` (wikinaut's server.js hit this first and solved
it by mount order).
"""

import os
from pathlib import Path

try:
    import server_config as sc
except ImportError:  # pragma: no cover - only when imported outside the server's sys.path
    sc = None


# A filename extension this server will name a type for. Anything else is refused rather
# than served as octet-stream: an unknown type in a console mount means a build dropped a
# file nobody declared, and guessing hides that.
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".map": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}


class StaticBody:
    """What a handler returns in place of a dict. The dispatcher writes `data` with
    `content_type` and no JSON wrapper."""

    __slots__ = ("data", "content_type", "path")

    def __init__(self, data: bytes, content_type: str, path: str):
        self.data = data
        self.content_type = content_type
        self.path = path


class Mount:
    """One URL prefix and the directories it reads, in order. The first directory that
    holds the file wins; an empty list of candidates is a 404, never a guess."""

    __slots__ = ("prefix", "dirs")

    def __init__(self, prefix: str, dirs):
        self.prefix = prefix
        self.dirs = [Path(d) for d in dirs]


def _api_error(code: str, detail: str):
    if sc is None:
        raise RuntimeError(f"{code}: {detail}")
    raise sc.ApiError(code, detail)


def content_type_for(rel: str) -> str:
    ext = os.path.splitext(rel)[1].lower()
    ct = CONTENT_TYPES.get(ext)
    if ct is None:
        _api_error("not_found", f"no content type is declared for {ext or 'a file with no extension'}")
    return ct


def resolve(mount: Mount, rel: str) -> StaticBody:
    """Read `rel` from the first of `mount.dirs` that holds it.

    The guard is realpath containment, not string inspection: `..` is the obvious attack
    and the one a prefix check catches, but a symlink out of the tree is the one it does
    not, and these mounts point at `node_modules/@tswb/core`, which used to be a symlink
    into a sibling checkout. So each candidate is resolved and then required to sit under the
    resolved mount directory — which is also why the mount directory is resolved once per
    call rather than cached: a rebuilt dependency can replace the link underneath us.
    """
    if rel.startswith("/") or "\x00" in rel:
        _api_error("bad_request", f"{rel!r} is not a relative path")
    content_type = content_type_for(rel)
    for d in mount.dirs:
        try:
            base = d.resolve(strict=True)
        except OSError:
            continue
        candidate = (base / rel).resolve()
        if base != candidate and base not in candidate.parents:
            _api_error("bad_request", f"{rel!r} leaves {mount.prefix}")
        if not candidate.is_file():
            continue
        return StaticBody(candidate.read_bytes(), content_type, str(candidate))
    _api_error("not_found", f"{mount.prefix}{rel} is not a file this server serves")
