#!/usr/bin/env python3
"""server_routes/board.py — E15.2's /projects/<key>/board and its five mutations
(priority, text, delete, complete, reorder, add).

THIN ON PURPOSE (docs/EPICS.md § E15.13): every real decision — which lane a card is
in, how a mutation is written, the stale-write refusal — lives in server_board.py (and,
beneath it, kb/board.py / kb/kb.py / kb/edit.py, reused unchanged). This file only
resolves a project key to a repo path the same way server_routes/projects.py already
does, shapes the HTTP body, and lets server_board's own message strings pass straight
through — including a `REFUSED ...` prefix, never re-wrapped in a second convention.

A mutation never raises on a stale write or a bad direction — server_board / kb.act()
return a plain string either way (see server_board.py's module docstring). The one
exception is an unknown card id: kb.find_card() raises ValueError, uncaught inside
server_board._resolve(), so it reaches this module and is turned into `bad_request`
here — a request naming a card that does not exist is a malformed request, not a 500.

FINDING, NOT PATCHED HERE (per docs/EPICS.md § E15.13: "if a module cannot be exposed
without changing it, that is a finding about its interface, reported rather than
patched"): kb/edit.py's write_lines()/read_lines() assume a single writer — true for
the TUI, one keystroke at a time. iahp_server.py's ThreadingHTTPServer does not hold
that assumption, and ten concurrent mutations against the SAME card, driven over real
HTTP, reproduced an uncaught `FileNotFoundError` from inside kb/edit.py on 2 of 10
requests — not kb.act()'s own `E.Stale`/`ValueError`, so it was reaching the generic
500 in iahp_server.py. `_MUTATION_LOCK` below serialises this module's OWN calls into
server_board so two HTTP requests can never race each other's read/replace of the
same file; it touches no line of server_board.py or kb/edit.py.

WHAT THE LOCK COVERS AND WHAT IT DOES NOT, stated explicitly because the two
mechanisms look similar and are not: `_MUTATION_LOCK` is an in-process `threading.Lock`
— it serialises only THIS process's own worker threads against each other, and does
nothing at all about a second writer outside this process: the TUI editing the same
docs/TODO.md or docs/EPICS.md by hand, or a second `iahp_server.py` instance pointed
at the same repo. Those cases are kb/edit.py's digest guard to catch, unchanged — it
refuses a write whose digest has gone stale, regardless of who moved it. The lock
closes the HTTP-concurrency race this module introduces; the digest guard closes
every OTHER race. Either alone is a false sense of safety; relying on only the lock
here would silently stop protecting the file the moment a second process touched it.

See also:
  _shared/server_board.py          - render()/set_priority()/set_text()/remove()/
                                      complete()/reorder(), unchanged by this file.
  _shared/server_routes/projects.py - the project-key -> repo path lookup this module
                                      copies rather than re-deriving a second way to fail.
  _shared/server_registry.py       - load_registry_cache(), read here, never written.
  docs/e15-server-design.md § 8    - the route contract (PART/ROUTES/ERRORS) this
                                      module satisfies.
"""

import threading

import server_board
import server_registry as sr
from server_config import ApiError

PART = "E15.2"
ERRORS = frozenset({"no_such_project", "bad_request"})

# Serialises this module's own calls into server_board — see the module docstring's
# FINDING. One global lock, not per-repo: a kanban board edited by a handful of people
# has no contention worth the bookkeeping of a lock-per-path table.
_MUTATION_LOCK = threading.Lock()


def _resolve_repo(req, key):
    """The same lookup get_project() in projects.py already performs: the registry
    cache is the one source of project-key -> repo-path truth, read fresh, never a
    second registry this module keeps for itself."""
    cache = sr.load_registry_cache(req.registry_cache_path)
    entry = cache.get("entries", {}).get(key)
    if entry is None:
        raise ApiError("no_such_project", f"no such project: {key}")
    return entry["path"]


def get_board(req, key):
    repo = _resolve_repo(req, key)
    view = req.query.get("view", "combined")
    return 200, server_board.render(repo, view)


def set_priority(req, key, cid):
    repo = _resolve_repo(req, key)
    body = req.json or {}
    if not isinstance(body, dict) or "value" not in body:
        raise ApiError("bad_request", 'body must be {"value": ...}')
    try:
        with _MUTATION_LOCK:
            message = server_board.set_priority(repo, cid, body["value"])
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


def set_text(req, key, cid):
    repo = _resolve_repo(req, key)
    body = req.json or {}
    if not isinstance(body, dict) or "value" not in body:
        raise ApiError("bad_request", 'body must be {"value": ...}')
    try:
        with _MUTATION_LOCK:
            message = server_board.set_text(repo, cid, body["value"])
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


def remove_card(req, key, cid):
    repo = _resolve_repo(req, key)
    try:
        with _MUTATION_LOCK:
            message = server_board.remove(repo, cid)
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


def complete_card(req, key, cid):
    repo = _resolve_repo(req, key)
    try:
        with _MUTATION_LOCK:
            message = server_board.complete(repo, cid)
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


def reorder_card(req, key, cid):
    repo = _resolve_repo(req, key)
    body = req.json or {}
    if not isinstance(body, dict) or "direction" not in body:
        raise ApiError("bad_request", 'body must be {"direction": "up"|"down"}')
    view = body.get("view", "combined")
    try:
        with _MUTATION_LOCK:
            message = server_board.reorder(repo, cid, body["direction"], view)
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


def add_card(req, key):
    """POST /projects/<key>/board/cards — a new task line.

    The ONLY board route with no `<cid>` in its path, because the id does not exist until
    this call creates it, and it is the caller's to supply inside `text` (kb never invents
    one -- `claim.sh` reads the id out of the line, so a made-up id is a card nobody can
    claim by name). Collection-scoped as `/board/cards` rather than POSTing to `/board`,
    which is the GET that renders the whole thing.
    """
    repo = _resolve_repo(req, key)
    body = req.json or {}
    if not isinstance(body, dict) or "text" not in body:
        raise ApiError("bad_request", 'body must be {"text": ...}')
    text = body["text"]
    if not isinstance(text, str) or not text.strip():
        raise ApiError("bad_request", '"text" must be a non-empty string')
    try:
        with _MUTATION_LOCK:
            message = server_board.add(repo, text.strip())
    except ValueError as e:
        raise ApiError("bad_request", str(e))
    return 200, {"message": message}


ROUTES = [
    ("GET",    r"^/projects/(?P<key>[^/]+)/board$",                           get_board),
    ("POST",   r"^/projects/(?P<key>[^/]+)/board/cards$",                      add_card),
    ("POST",   r"^/projects/(?P<key>[^/]+)/board/(?P<cid>[^/]+)/priority$",   set_priority),
    ("POST",   r"^/projects/(?P<key>[^/]+)/board/(?P<cid>[^/]+)/text$",       set_text),
    ("DELETE", r"^/projects/(?P<key>[^/]+)/board/(?P<cid>[^/]+)$",            remove_card),
    ("POST",   r"^/projects/(?P<key>[^/]+)/board/(?P<cid>[^/]+)/complete$",   complete_card),
    ("POST",   r"^/projects/(?P<key>[^/]+)/board/(?P<cid>[^/]+)/reorder$",    reorder_card),
]
