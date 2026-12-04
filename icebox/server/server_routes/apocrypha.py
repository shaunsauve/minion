#!/usr/bin/env python3
"""server_routes/apocrypha.py — E15.13's attachment for E15.7: exposes
server_apocrypha's list/read/write over HTTP. Adds no logic of its own
(docs/EPICS.md § E15.13 — "calling the existing module and adding no logic").

PRIVACY BY DEMONSTRATED ABSENCE, EXTENDED TO THE WIRE. server_apocrypha's own
`is_private_path()` predicate and population sweep (test-server-apocrypha.sh)
were scoped to the module's six functions, pending endpoints to widen to —
docs/EPICS.md § E15.7: "that is now". This module exposes exactly the three
functions that touch content (list/read/write) and nothing that would let
apocrypha material ride along inside an unrelated response:

  - list_private()  -> filenames only, never content. An explicit request for
                        "what is in this repo's apocrypha", not for a file's bytes.
  - read_private()  -> the ONLY handler below whose response body may contain
                        file content, and only because its whole path
                        (/apocrypha/<repo>/files/<relpath>) names that one file.
  - write_private() -> echoes back a digest, never the content it was given or
                        already held — same shape server_apocrypha.py's own
                        population sweep already proves for the bare function.

iahp-desktop/tests/test-server-routes-apocrypha.sh re-runs that same sweep methodology one
layer up: against the running HTTP server rather than the bare module, and
widens the enumerated population to these three routes plus a cross-check that
GET /health, GET /config and GET /projects (other parts' routes, read-only
probed) never carry apocrypha content either.

See also:
  iahp-desktop/server/server_apocrypha.py - owns path derivation, confinement and the
                           digest-gated write; this file adds no logic over it.
  iahp-desktop/server/server_routes/projects.py - the <key>-is-a-url-encoded-path precedent
                           this file's <repo> and <relpath> segments follow.
  docs/e15-server-design.md § 8 - the route-module contract (PART/ROUTES/ERRORS).
  docs/e15-server-design.md § 10.4 - what an unauthenticated caller reaches here
                           if the tunnel in front of this server ever fails open:
                           the user's real private notes, read AND write.
"""

import server_apocrypha as apo
from server_config import ApiError

PART = "E15.7"
ERRORS = frozenset({"bad_request", "not_found", "stale_apocrypha"})


def list_apocrypha(req, repo):
    """GET /apocrypha/<repo>/files — filenames only (see module docstring);
    structurally cannot carry file content.

    `apocrypha_key` is included so a CALLER can tell "no key" apart from "key exists,
    zero files" — docs/DESIGN.md § Apocrypha: "A project with no `apocrypha_key` says
    'this project has no apocrypha key'". Without this field the two states are the
    same empty list, and E15.21's whole DONE clause is distinguishing them."""
    return 200, {"files": apo.list_private(repo), "apocrypha_key": apo.apocrypha_repo_key(repo)}


def read_apocrypha(req, repo, relpath):
    """GET /apocrypha/<repo>/files/<relpath> — the one explicit ask for content.
    `relpath` is URL-encoded the same way <key> is in server_routes/projects.py,
    so a relative path with slashes survives as one route-dispatch segment."""
    try:
        content, digest = apo.read_private(repo, relpath)
    except apo.NoApocryphaKey as e:
        raise ApiError("not_found", str(e)) from e
    except PermissionError as e:
        raise ApiError("bad_request", str(e)) from e
    except FileNotFoundError as e:
        raise ApiError("not_found", str(e)) from e
    return 200, {"content": content, "digest": digest}


def write_apocrypha(req, repo, relpath):
    """POST /apocrypha/<repo>/files/<relpath> — digest-gated write; the response
    carries the new digest only, never the content (see module docstring).

    POST, not PUT — and the reason has changed, so read this as history plus a
    live constraint. Originally: KNOWN_METHODS accepted PUT at route-load time
    while Handler defined no do_PUT, so a PUT route loaded clean and then 501'd
    on every request. Found by hitting it here rather than by reading the
    loader, reported as T-SERVER-PUT-DEAD, and FIXED in 0111f72 by removing PUT
    from KNOWN_METHODS — a PUT route is now refused at startup naming the
    method, and an assertion holds KNOWN_METHODS to Handler's do_* set.

    So POST is no longer a workaround; it is the only admitted non-idempotent
    verb, alongside /rescan and /config/reload. PUT cannot be used here unless
    do_PUT is added in the same change that re-admits it."""
    body = req.json
    if not isinstance(body, dict) or "content" not in body or "expect_digest" not in body:
        raise ApiError("bad_request", 'body must be {"content": ..., "expect_digest": ...}')
    content = body["content"]
    expect_digest = body["expect_digest"]
    if not isinstance(content, str) or not isinstance(expect_digest, str):
        raise ApiError("bad_request", '"content" and "expect_digest" must both be strings')
    try:
        digest = apo.write_private(repo, relpath, content, expect_digest)
    except apo.NoApocryphaKey as e:
        raise ApiError("not_found", str(e)) from e
    except PermissionError as e:
        raise ApiError("bad_request", str(e)) from e
    except apo.WriteConflict as e:
        raise ApiError("stale_apocrypha", str(e)) from e
    return 200, {"digest": digest}


ROUTES = [
    ("GET", r"^/apocrypha/(?P<repo>[^/]+)/files$", list_apocrypha),
    ("GET", r"^/apocrypha/(?P<repo>[^/]+)/files/(?P<relpath>[^/]+)$", read_apocrypha),
    ("POST", r"^/apocrypha/(?P<repo>[^/]+)/files/(?P<relpath>[^/]+)$", write_apocrypha),
]
