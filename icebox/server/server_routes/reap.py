#!/usr/bin/env python3
"""server_routes/reap.py — E15.13's attachment for E15.6: exposes server_reap's
preview-then-apply gate over HTTP. Adds no logic of its own (docs/EPICS.md §
E15.13 — "calling the existing module and adding no logic").

RELAY, NEVER RE-DERIVE (docs/EPICS.md § E15.6). `preview_reap()` below returns
`result.raw` verbatim alongside a parsed `rows` view — both come from the SAME
server_reap.preview() call, so the parsed view cannot drift from the bytes; a
client that wants the calibrated byte-for-byte contract reads `raw`, one that
wants fields reads `rows`. Nothing here calls `git` itself.

PREVIEW BEFORE APPLY, STRUCTURALLY. server_reap.apply() already refuses any
token it did not just issue to this exact repo (PreviewNotFound/RepoMismatch);
this module's only job is to let an HTTP caller reach that gate, not to
reimplement it. A valid (repo, token) pair still only proves the gate — it
hits `apply()`'s own `NotImplementedError`, which this handler deliberately
does NOT catch and convert. docs/EPICS.md § E15.6: "do NOT implement an apply
that actually deletes anything in this part" — catching the NotImplementedError
and giving it a friendlier shape would be the first step toward quietly
papering over that boundary. It is left to propagate to iahp_server.py's
generic handler, which answers 500 write_failed naming the exception — an
honest "this capability does not exist yet", not a 2xx.

See also:
  _shared/server_reap.py - the module this file is a thin HTTP shape over;
                           owns the relay/gate contract, not repeated here.
  _shared/server_routes/projects.py - the <key>-is-a-url-encoded-path precedent
                           this file's <repo> segment follows.
  docs/e15-server-design.md § 8 - the route-module contract (PART/ROUTES/ERRORS).
  docs/e15-server-design.md § 10.4 - what an unauthenticated caller reaches here
                           if the tunnel in front of this server ever fails open.
"""

import server_reap as reap
from server_config import ApiError

PART = "E15.6"
# "not_implemented" deliberately absent: apply()'s NotImplementedError is left
# uncaught (see module docstring) rather than reshaped into a declared code.
ERRORS = frozenset({"bad_request", "no_preview", "repo_mismatch"})


def _row_view(row):
    return {
        "repo": row.repo,
        "verdict": row.verdict,
        "branch": row.branch,
        "code": row.code,
        "reason": row.reason,
    }


def preview_reap(req, repo):
    """POST /reap/<repo>/preview — worktree-reap.sh --porcelain for `repo`, relayed
    verbatim (`raw`) plus a parsed view (`rows`) of the SAME capture, and the
    quarantine subset flagged separately for adjudication (never filtered out of
    `rows` — every quarantine row still appears there too, per server_reap.py's
    PreviewResult contract). Issues the one-time token apply() requires next."""
    result = reap.preview(repo)
    return 200, {
        "repo": result.repo,
        "token": result.token,
        "raw": result.raw,
        "rows": [_row_view(r) for r in result.rows],
        "needing_adjudication": [_row_view(r) for r in result.needing_adjudication],
    }


def apply_reap(req, repo):
    """POST /reap/<repo>/apply — the gate only; see module docstring for why a
    passed gate still ends in a 500, by design, rather than a deletion."""
    body = req.json or {}
    token = body.get("token")
    if not isinstance(token, str) or not token:
        raise ApiError("bad_request", 'body must be {"token": "..."}')
    try:
        reap.apply(repo, token)
    except reap.PreviewNotFound as e:
        raise ApiError("no_preview", str(e)) from e
    except reap.RepoMismatch as e:
        raise ApiError("repo_mismatch", str(e)) from e
    # reap.apply() always raises (NotImplementedError on a passed gate) — there is
    # no success return to shape a 200 body for.


ROUTES = [
    ("POST", r"^/reap/(?P<repo>[^/]+)/preview$", preview_reap),
    ("POST", r"^/reap/(?P<repo>[^/]+)/apply$", apply_reap),
]
