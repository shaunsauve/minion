#!/usr/bin/env python3
"""server_routes/reap.py — E15.13's attachment for E15.6: exposes server_reap's
preview-then-apply gate over HTTP. Adds no logic of its own (docs/EPICS.md §
E15.13 — "calling the existing module and adding no logic").

RELAY, NEVER RE-DERIVE (docs/EPICS.md § E15.6). `preview_reap()` below returns
`result.raw` verbatim alongside a parsed `rows` view — both come from the SAME
server_reap.preview() call, so the parsed view cannot drift from the bytes; a
client that wants the calibrated byte-for-byte contract reads `raw`, one that
wants fields reads `rows`. Nothing here calls `git` itself.

PREVIEW BEFORE APPLY, STRUCTURALLY. server_reap.apply() refuses any token it did
not just issue to this exact repo (PreviewNotFound/RepoMismatch) and any preview
the repo has since moved under (StalePreview); this module's only job is to let
an HTTP caller reach those gates, not to reimplement them. Nothing here decides
what may be deleted.

THIS ROUTE DELETES, as of E15.15. Through E15.6 it ended in a deliberate 500 —
`apply()` raised NotImplementedError and this handler let it propagate rather
than dress it up. That boundary is now lifted by the part that was cut to carry
it, and the refusals that replaced it are narrower and louder: `stale_preview`
names what moved under the caller, and the response enumerates what was deleted
AND what was refused at delete time, because "the target is gone" is half a
proof and the half that matters is that nothing else went with it.

See also:
  iahp-desktop/server/server_reap.py - the module this file is a thin HTTP shape over;
                           owns the relay/gate contract, not repeated here.
  iahp-desktop/server/server_routes/projects.py - the <key>-is-a-url-encoded-path precedent
                           this file's <repo> segment follows.
  docs/e15-server-design.md § 8 - the route-module contract (PART/ROUTES/ERRORS).
  docs/e15-server-design.md § 10.4 - what an unauthenticated caller reaches here
                           if the tunnel in front of this server ever fails open.
"""

import server_reap as reap
from server_config import ApiError

PART = "E15.6"
ERRORS = frozenset({"bad_request", "no_preview", "repo_mismatch", "stale_preview"})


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
    """POST /reap/<repo>/apply — runs the deletion behind the gate, and relays what the
    script reports it did. `reaped` is what went; `refused` is what the script's own nets
    declined at delete time, which is a result rather than an error; `unexpected` is the
    collateral enumeration and is empty on every correct run."""
    body = req.json or {}
    token = body.get("token")
    if not isinstance(token, str) or not token:
        raise ApiError("bad_request", 'body must be {"token": "..."}')
    try:
        result = reap.apply(repo, token)
    except reap.PreviewNotFound as e:
        raise ApiError("no_preview", str(e)) from e
    except reap.RepoMismatch as e:
        raise ApiError("repo_mismatch", str(e)) from e
    except reap.StalePreview as e:
        raise ApiError("stale_preview", str(e)) from e
    return 200, {
        "repo": result.repo,
        "raw": result.raw,
        "rows": [_row_view(r) for r in result.rows],
        "reaped": [_row_view(r) for r in result.reaped],
        "refused": [_row_view(r) for r in result.refused],
        "unexpected": [_row_view(r) for r in result.unexpected],
    }


ROUTES = [
    ("POST", r"^/reap/(?P<repo>[^/]+)/preview$", preview_reap),
    ("POST", r"^/reap/(?P<repo>[^/]+)/apply$", apply_reap),
]
