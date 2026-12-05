#!/usr/bin/env python3
"""server_routes/console.py — E15.25's shell: the operator's page, served as static files
by this process.

The page is the only client this server has. It is plain ES modules plus an import map,
compiled by `tsc` and never bundled, which is the pattern the one other `@tswb/core` host
on this machine already uses (wikinaut's server.js § WHERE @tswb/core IS SERVED FROM). So
the browser asks for three different trees under three URL prefixes and this module is the
mount table:

  /                      console/index.html
  /console/<path>        console/public/<path>        hand-written css and the mark
  /app/<path>            console/dist/<path>          tsc output, imports are relative
  /@tswb/core/<path>     the package's dist/, then its css/
  /@tswb/runtime/<path>  the package's dist/

WHY NOT A BUNDLER: the epic's console note says Vite. The pinned `@tswb/*` packages ship
ESM with relative internal imports and are consumed through an import map by the only
other host, so a bundler buys nothing here and costs a build dependency plus a second way
to be wrong about which tree is live. Recorded in docs/EPICS.md § E15.25.

WHY THE PACKAGES ARE RESOLVED THROUGH node_modules RATHER THAN A SIBLING PATH: the
dependency is a tarball (`console/pin-tswb.sh` packs `@tswb/core`; npm extracts a copy).
A `file:` directory is a symlink, which is how one repo compiled against another's
mid-edit dist. Reading the sibling directly would walk around the copy.

A missing tree is a 404 with its own sentence, not a stack trace: the console's build
output is gitignored, so a fresh clone that has not run `just console-build` asks for
`/app/ConsoleRuntime.js` and must be told that, not handed an empty page.
"""

import os
from pathlib import Path

from server_static import Mount, resolve

PART = "E15.25"
ERRORS = frozenset({"bad_request", "not_found"})

# Every request this module serves with no declared source is a browser fetching the
# console's own document, script or stylesheet. That is not an operator doing work through
# E15.25 — it is the page loading itself, which the 14-day gate counts as ZERO. Recording
# it as `unknown` was more ignorant than this server is: nothing else serves these routes,
# so the label is a fact about the module rather than a guess about the caller.
DEFAULT_SOURCE = "page load"


def _repo(req) -> Path:
    return Path(req.server_repo_root)


def _console_dir(req) -> Path:
    """`IAHP_CONSOLE_DIR` exists for the same reason `IAHP_SERVER_ROUTES` does: a test or a
    capture needs this server's REAL page against a DIFFERENT registry and config, and those
    two things are both resolved from the repo root. Without the override the only way to
    photograph a populated console is to point the server at the operator's own machine
    state, or to copy a linked dependency tree per run."""
    override = os.environ.get("IAHP_CONSOLE_DIR")
    if override:
        return Path(override)
    return _repo(req) / "minion-watch" / "console"


def _mount(req, prefix: str) -> Mount:
    console = _console_dir(req)
    node_modules = console / "node_modules"
    table = {
        "/console/": [console / "public"],
        "/app/": [console / "dist"],
        # dist first, css second: `/@tswb/core/index.js` is in dist, `/@tswb/core/css/
        # tokens.css` is in css, and the package's own `exports` map splits them the same
        # way. Order IS the rule; there is no path inspection.
        "/@tswb/core/": [node_modules / "@tswb/core/dist", node_modules / "@tswb/core"],
        "/@tswb/runtime/": [node_modules / "@tswb/runtime/dist", node_modules / "@tswb/runtime"],
    }
    return Mount(prefix, table[prefix])


def get_index(req):
    """`/` is the console. Served from the console directory itself rather than from a
    mount, because index.html is the one file whose URL carries no name to resolve."""
    return 200, resolve(Mount("/", [_console_dir(req)]), "index.html")


def get_asset(req, rest):
    return 200, resolve(_mount(req, "/console/"), rest)


def get_app(req, rest):
    return 200, resolve(_mount(req, "/app/"), rest)


def get_tswb_core(req, rest):
    return 200, resolve(_mount(req, "/@tswb/core/"), rest)


def get_tswb_runtime(req, rest):
    return 200, resolve(_mount(req, "/@tswb/runtime/"), rest)


ROUTES = [
    ("GET", r"^/$", get_index),
    ("GET", r"^/console/(?P<rest>.+)$", get_asset),
    ("GET", r"^/app/(?P<rest>.+)$", get_app),
    ("GET", r"^/@tswb/core/(?P<rest>.+)$", get_tswb_core),
    ("GET", r"^/@tswb/runtime/(?P<rest>.+)$", get_tswb_runtime),
]
