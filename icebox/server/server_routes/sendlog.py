#!/usr/bin/env python3
"""server_routes/sendlog.py — the send ledger, readable.

WHY THIS EXISTS AND WHY IT IS E15.26'S. The ledger has been written since E15.5 and
nothing could read it back over HTTP, so `POST /inject`'s own response was the only place
a row ever appeared. A page built on that shows the ledger line for the inject you just
performed and nothing for a session you merely selected — which is page state wearing a
ledger's name. docs/DESIGN.md § Sessions asks for "the ledger line the server RECORDED",
and a recorded line has to survive a selection change, a reload, and a different operator.
Found 2026-10-07 by the L0 judge for E15.26, which noticed the block was absent on a session
that had received a payload one step earlier.

CONTENT IS IN THESE ROWS, deliberately. A ledger row carries the text that was sent, and
that is the point of it — "who sent what, into which session, at what boundary" is unreadable
with the what removed. This is the same localhost surface that can already start sessions
and inject into them; it is not apocrypha, whose listing route structurally cannot carry
content because the material there is private by construction.

The rows are relayed as `server_sendlog.read_rows` produces them, settlements folded in,
including a row it could not parse (kept as `{"unparseable": ...}`). Filtering those out
here would make a corrupted ledger read clean, which is the defect that module's own
docstring exists to prevent.
"""

import server_sendlog
from server_config import ApiError

PART = "E15.26"
ERRORS = frozenset({"bad_request"})

# A detail panel shows the latest rows for one session, not a history. The cap is here so a
# ledger that has grown for months cannot turn one panel render into a multi-megabyte
# response; `limit` lowers it and nothing raises it.
MAX_ROWS = 50


def get_sendlog(req, repo):
    session = req.query.get("session")
    raw_limit = req.query.get("limit")
    limit = MAX_ROWS
    if raw_limit is not None:
        try:
            limit = max(1, min(MAX_ROWS, int(raw_limit)))
        except ValueError:
            raise ApiError("bad_request", f"limit must be an integer, got {raw_limit!r}")

    rows = server_sendlog.read_rows(repo)
    if session is not None:
        # `name_at_send` rather than the session's current name: the ledger records what the
        # session was CALLED when the text went in, and a rename afterwards must not detach a
        # row from the send it describes.
        rows = [r for r in rows if r.get("session", {}).get("name_at_send") == session]
    # Newest first — a detail panel reads the top row, and oldest-first would make the one
    # row anybody wants the hardest to reach.
    rows = list(reversed(rows))[:limit]
    return 200, {"repo": repo, "session": session, "rows": rows, "truncated_at": limit}


ROUTES = [
    ("GET", r"^/sendlog/(?P<repo>[^/]+)$", get_sendlog),
]
