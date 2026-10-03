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
  _shared/server_registry.py - rescan()/forget()/unforget()/load_registry_cache()/reachable().
  _shared/server_config.py   - ApiError, ConfigStore (req.config).
"""

import time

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
    result = sr.forget(key, req.config, req.registry_cache_path)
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
