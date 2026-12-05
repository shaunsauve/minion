#!/usr/bin/env python3
"""server_routes/questions.py — E15.29's open-decisions surface, over HTTP.

Thin, same posture as the other route modules: every decision lives in
minion-watch/server/server_questions.py. GET only, and that is structural rather than an omission —
this surface reports which questions are open; ANSWERING one is `POST /decisions`, the
recorder E15.10 already built. A write verb here would be a second way to record a
decision, which is how the board ended up with two parsers.

Nothing in this module or the one under it chooses or ranks. The absence check in
minion-watch/tests/test-server-decisionlog.sh enumerates every file the server loads for the model's
name and allows only four declared carriers; this module is not one, so it does not name it
— including to say it does not use it, which is how a check like that gets diluted to
nothing.
"""

import server_questions
import server_registry as sr

PART = "E15.29"
ERRORS = frozenset({"bad_request"})


def _question_view(q):
    return {
        "type": q.type,
        "subject": q.subject,
        "options": list(q.options),
        "because": q.because,
        "project": q.project,
    }


def _projects(req):
    """Registered project working-tree paths, from the registry cache the server already
    maintains. A question is asked about a project the server knows, never about a directory
    discovered here — discovery is E15.1's and this module does not grow a second copy.

    `reachable` is re-read from the machine per entry, never taken from the cached row, for
    the same reason every other liveness answer in this server is: a cached reachability is
    the amux `workers list` defect, and asking the reaper to preview a project that has since
    gone away would raise instead of simply having no questions to contribute."""
    cache = sr.load_registry_cache(req.registry_cache_path)
    out = []
    for common, entry in cache.get("entries", {}).items():
        if not isinstance(entry, dict) or not entry.get("path"):
            continue
        if sr.reachable(common):
            out.append(entry["path"])
    return out


def list_questions(req):
    """GET /questions — every open decision, computed now from the reaper's rows and tmux's
    own tables. An empty list is the correct and common answer: a clean repo with a healthy
    session has nothing to decide, and inventing something to show would be exactly the corpus
    of non-decisions docs/EPICS.md § E15.10 names as fatal."""
    managed = req.config.resolve().config.get("managed") or []
    questions = server_questions.open_questions(_projects(req), managed)
    return 200, {
        "questions": [_question_view(q) for q in questions],
        "idle_seconds": server_questions.IDLE_SECONDS,
    }


ROUTES = [
    ("GET", r"^/questions$", list_questions),
]
