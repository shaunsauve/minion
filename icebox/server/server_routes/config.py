#!/usr/bin/env python3
"""server_routes/config.py — E15.1's /config, /config/reload and PATCH /config.

Thin on purpose: every real decision (what is hand-written, the digest gate, the
atomic write) lives in minion-watch/server/server_config.py. This module only shapes HTTP bodies
and lets ApiError propagate — iahp_server.py is the only place that turns an ApiError
into a status line, so this file never duplicates that mapping.

See also:
  minion-watch/server/server_config.py - ConfigStore.resolve()/.reload()/.patch_hand_keys(), ApiError.
  docs/e15-server-design.md § 5 - the response shapes this module is reproducing exactly.
"""

import time

from server_registry import load_registry_cache, unreachable_paths

PART = "E15.1"
ERRORS = frozenset({"bad_request", "stale_config", "write_failed"})


def get_health(req):
    """Reads no registry footprint data and runs no scan, so it answers during a
    rescan (§ 5) — the only registry access is a single cheap read of `taken_at` from
    the cache file, which os.replace() makes atomic against a concurrent rescan write.

    `parts` is `req.parts` (iahp_server.py's ServerContext, fixed at startup from what
    the loader actually discovered — E15.13.a) — never recomputed or re-scanned here, so
    it costs nothing and carries no liveness claim of its own."""
    cache = load_registry_cache(req.registry_cache_path)
    return 200, {
        "ok": True,
        "pid": req.pid,
        "started_at": int(req.started_at),
        "uptime_s": int(time.time() - req.started_at),
        "config_mtime_ns": req.config.config_mtime_ns(),
        "registry_taken_at": cache.get("taken_at"),
        "parts": list(req.parts),
    }


def _config_body(resolved):
    return {
        "config": resolved.config,
        "sources": resolved.sources,
        "paths": resolved.paths,
        "digest": resolved.digest,
        # BOTH HAND KEYS, ANSWERED BY ONE RULE. `scanRoots` refuses a directory that is
        # not there with a 400; `managed` keeps it, because a declared project that is
        # merely offline is a legitimate intended state (EPICS.md E15.1, and
        # `server_registry.unreachable_paths()` says why in full). That difference is a
        # decision, so it is SHOWN here rather than left for the operator to infer from a
        # clean save — one form asking "does this path exist" of two fields and getting
        # two answers is T-SWEEP-17.
        #
        # COMPUTED ON EVERY READ, never stored, for the reason `reachable` is computed
        # live per project: a path can be unmounted between two reads, and a status field
        # the server owns would go stale (EPICS.md § The amux gate — "a status field in
        # the server's own database is the defect, not the feature").
        "unreachable": {
            "scanRoots": unreachable_paths(resolved.config.get("scanRoots")),
            "managed": unreachable_paths(resolved.config.get("managed")),
        },
    }


def get_config(req):
    return 200, _config_body(req.config.resolve())


def reload_config(req):
    resolved, changed = req.config.reload()
    return 200, {"reloaded": True, "changed": changed, "digest": resolved.digest}


def patch_config(req):
    body = req.json
    if not isinstance(body, dict) or "digest" not in body or "set" not in body:
        from server_config import ApiError
        raise ApiError("bad_request", "body must be {\"digest\": ..., \"set\": {...}}")
    resolved = req.config.patch_hand_keys(body["digest"], body["set"])
    return 200, _config_body(resolved)


ROUTES = [
    ("GET", r"^/health$", get_health),
    ("GET", r"^/config$", get_config),
    ("POST", r"^/config/reload$", reload_config),
    ("PATCH", r"^/config$", patch_config),
]
