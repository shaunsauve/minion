#!/usr/bin/env python3
"""server_routes/projects.py — E15.1's /projects, /projects/<key>, /projects/<key>/forget
and /rescan.

GET /projects NEVER SCANS. That is the single rule this file exists to hold the line on
(docs/e15-server-design.md § 7: "a scan that walks everything on every request is a scan
that gets disabled"). Every handler here reads server_registry's cache file; only
do_rescan() calls server_registry.rescan(), and only behind req.scan_guard so two
concurrent scans cannot race each other's write to registry.json.

`reachable` is computed LIVE, per project, on every GET — never stored (docs/EPICS.md §
The amux gate: "a status field in the server's own database is the defect, not the
feature"). `apocrypha_key_shared_with` is computed in-memory from the cache for the same
reason § 7 recommends it: the server is the first thing on this machine that CAN detect
two repos colliding on one apocrypha key, because it holds the common-dir rows apocrypha
itself does not.

See also:
  minion-watch/server/server_registry.py - rescan()/forget()/unforget()/load_registry_cache()/reachable().
  minion-watch/server/server_config.py   - ApiError, ConfigStore (req.config).
  _shared/server_marker.py   - the `.iahp/` marker, written after a rescan and removed after
                               a forget; the port it needs is `req.port`.
"""

import time

import server_marker
import server_registry as sr
from server_config import ApiError

PART = "E15.1"
ERRORS = frozenset({"no_such_project", "bad_request", "not_a_repo", "scan_in_progress"})


def _shared_apocrypha_keys(entries):
    """key -> [other common-dirs sharing it], only for keys shared by more than one
    entry. Reported, never fixed here (§ 7: 'fixing apocrypha.sh stays out of scope')."""
    by_key = {}
    for common, entry in entries.items():
        k = entry.get("apocrypha_key")
        if k:
            by_key.setdefault(k, []).append(common)
    shared = {k: v for k, v in by_key.items() if len(v) > 1}
    out = {}
    for common, entry in entries.items():
        k = entry.get("apocrypha_key")
        if k in shared:
            out[common] = [c for c in shared[k] if c != common]
    return out


def _project_view(common, entry):
    view = dict(entry)
    view["reachable"] = sr.reachable(common)  # live, never from the cache (§7, amux gate)
    return view


def list_projects(req):
    cache = sr.load_registry_cache(req.registry_cache_path)
    entries = cache.get("entries", {})
    shared_with = _shared_apocrypha_keys(entries)
    taken_at = cache.get("taken_at")
    stale_after = req.config.resolve().config["staleAfterSeconds"]
    stale = taken_at is None or (time.time() - taken_at) > stale_after
    projects = []
    for common, entry in entries.items():
        view = _project_view(common, entry)
        if common in shared_with:
            view["apocrypha_key_shared_with"] = shared_with[common]
        projects.append(view)
    return 200, {"taken_at": taken_at, "stale": stale, "projects": projects}


def get_project(req, key):
    cache = sr.load_registry_cache(req.registry_cache_path)
    entry = cache.get("entries", {}).get(key)
    if entry is None:
        raise ApiError("no_such_project", f"no such project: {key}")
    return 200, _project_view(key, entry)


def forget_project(req, key):
    # THE ROW IS READ BEFORE THE FORGET, not after. `sr.forget()` pops it, and the marker
    # cannot be taken away from a project whose working tree it no longer knows — which is not
    # a hypothetical: `server_marker.remove_for_key()` did its own lookup and always missed,
    # because the row it was looking for had just been deleted by the line above it. Read it
    # here, where it still exists, and hand the working tree over.
    row = (sr.load_registry_cache(req.registry_cache_path).get("entries") or {}).get(key) or {}
    result = sr.forget(key, req.config, req.registry_cache_path)
    # THE MARKER GOES WHEN THE ROW DOES, and the row is gone by the line above. Taking the
    # marker away on a DIFFERENT trigger (the path leaving `managed`, say) is what would leave
    # an agent believing something that had stopped being true, because `rescan()` is a union
    # merge and a path removed from `managed` keeps its row. The argument is in full at
    # `_shared/server_marker.py` § decision 3.
    result["marker"] = server_marker.remove_marker(key, row.get("path"))
    return 200, result


def unforget_project(req, key):
    result = sr.unforget(key, req.config)
    return 200, result


def do_rescan(req):
    body = req.json or {}
    roots = body.get("roots")
    if roots is not None and not isinstance(roots, list):
        raise ApiError("bad_request", "'roots' must be a list of directories")
    cfg = req.config.resolve().config
    scan_roots = roots if roots is not None else cfg["scanRoots"]

    req.scan_guard.start()
    started = time.time()
    try:
        result = sr.rescan(scan_roots, cfg["managed"], req.config, req.registry_cache_path)
        # THE MARKERS, AFTER THE REGISTRY AND INSIDE THE GUARD, and this is the only writer of
        # them. A rescan is the one moment a project becomes registered, so it is the one
        # moment a marker should be written — and doing it here, over the whole cache rather
        # than over `result["registered"]`, is what refreshes an address that moved when the
        # server restarted on another port. It cannot fail the rescan: `server_marker` reports
        # a refusal instead of raising, because the registry is the fact and the marker is the
        # notice, and a notice that could not be delivered must not lose the fact.
        # The cache is read HERE, not inside `server_marker`: the marker module is the library's
        # and may not import the registry (docs/specs/minion-watch.md § 0).
        result["markers"] = server_marker.sync_registered(
            sr.load_registry_cache(req.registry_cache_path).get("entries", {}),
            server_marker.server_url(req.port))
    finally:
        req.scan_guard.finish()
    result["duration_ms"] = int((time.time() - started) * 1000)
    return 200, result


ROUTES = [
    ("GET", r"^/projects$", list_projects),
    ("GET", r"^/projects/(?P<key>[^/]+)$", get_project),
    ("POST", r"^/projects/(?P<key>[^/]+)/forget$", forget_project),
    ("DELETE", r"^/projects/(?P<key>[^/]+)/forget$", unforget_project),
    ("POST", r"^/rescan$", do_rescan),
]
