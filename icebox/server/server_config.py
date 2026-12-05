#!/usr/bin/env python3
"""server_config — resolve, reload and write the E15.1 server's configuration overlay,
plus the closed set of core error codes every route module reads but none may edit.

THE RULE THIS MODULE EXISTS TO ENFORCE (docs/e15-server-design.md § 3): configuration is
a file in a repo, read fresh on every request, never state the process owns in memory.
Three mechanisms carry that:

  1. resolve() re-stats both config files on every call and reloads on any mtime-ns or
     size change — a hand edit with $EDITOR takes effect with no API call at all.
  2. patch_hand_keys() writes the file, then re-reads it, and the caller renders its
     response from THAT re-read — never from the dict that was just mutated. If the
     write silently failed there is nothing to render a success body from.
  3. Writers are partitioned by file and by key: only patch_hand_keys() and
     write_forgotten() ever touch `.agents.local.json`, `.agents.json` is never written
     by this process at all, and patch_hand_keys() refuses any key outside HAND_KEYS.

See also:
  minion-watch/server/server_registry.py - the only other reader of read_forgotten()/write_forgotten();
                                consults the watermark, never re-derives this module's merge.
  minion-watch/server/server_routes/config.py - the route handlers that expose resolve()/reload()/
                                patch_hand_keys() over HTTP.
  _shared/browser-resolve.py:157-166 - the one existing reader this module's merge
                                generalises off the `browser` key (`load()`), per § 3.
  _shared/kb_edit.py - the digest/Stale/os.replace contract patch_hand_keys()'s write borrows.
  _shared/app_profiles.py:74-87 - "re-read the whole file first" precedent for
                                _atomic_update_local()'s foreign-key preservation.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
from pathlib import Path
from typing import Dict, List, NamedTuple, Optional


# The closed, declared error-code set every E15.1 endpoint may return (docs/e15-server-
# design.md § 5). Parts read this frozenset; none may add to it — a part's OWN codes are
# declared locally in its route module's ERRORS, per § 8.
#
# `not_found` and `method_not_allowed` are emitted only by the dispatcher in
# iahp_server.py, never by a route handler — no module's ERRORS needs to declare them,
# because a handler only ever runs once a route has already matched. Added rather than
# reusing `bad_request` for both: "you sent something malformed" and "that route does
# not exist" are different facts a caller must be able to route on, and § 5's own rule
# is to route on the code, never the sentence — which only holds if the code actually
# distinguishes the cases a caller needs distinguished.
CORE_ERRORS = frozenset({
    "bad_request", "stale_config", "no_such_project", "not_a_repo",
    "scan_in_progress", "write_failed", "not_found", "method_not_allowed",
})


class ApiError(Exception):
    """Carries one of CORE_ERRORS (or a part's own declared code) plus a human sentence.
    Route handlers raise it; the HTTP layer is the only place that maps it to a status
    line and a `{"error": code, "detail": sentence}` body — callers route on `.code`,
    never on `.detail` (worktree-reap.sh's REAP_CODES paid for this lesson already)."""

    def __init__(self, code: str, detail: str):
        self.code = code
        self.detail = detail
        super().__init__(f"{code}: {detail}")


class Stale(Exception):
    """The config changed under a patch_hand_keys() call — the digest the caller read no
    longer matches what is on disk. Raised inside the locked critical section, so it is
    the freshest possible answer; caught by patch_hand_keys() and turned into ApiError
    'stale_config'. Never merged, same discipline as kb_edit.py's Stale."""


# The HAND-WRITTEN half of `.agents.local.json`'s `server` key (docs/e15-server-design.md
# § 3): machine paths and knobs a human edits, which patch_hand_keys() may change. Every
# OTHER sub-key (`forgotten`) is server-written but through a different, narrower writer
# (write_forgotten()) that this function refuses on purpose — a human's edit and the
# server's own bookkeeping use different gates so a bug in one cannot silently reach the
# other's key.
HAND_KEYS = frozenset({"apocrypha", "scanRoots", "managed", "port"})


def _default_apocrypha() -> str:
    """Mirrors _shared/apocrypha.sh's own default exactly (APOCRYPHA_DIR env, else
    $HOME/src/apocrypha) — this config's job is to SUPPLY that variable to anything the
    server shells out to, not start a second, competing opinion about where apocrypha is
    (docs/e15-server-design.md § 3, 'one simplification deliberately not taken')."""
    return os.environ.get("APOCRYPHA_DIR") or str(Path.home() / "src" / "apocrypha")


def _defaults() -> Dict:
    return {
        "port": 4247,
        "staleAfterSeconds": 3600,
        "apocrypha": _default_apocrypha(),
        "scanRoots": [],
        "managed": [],
    }


class ResolvedConfig(NamedTuple):
    config: Dict          # the merged view: DEFAULTS <- .agents.json <- .agents.local.json
    sources: Dict         # same keys -> "default" | ".agents.json" | ".agents.local.json"
    paths: Dict           # {"committed": <abs>, "local": <abs>}
    digest: str           # sha256 of `config`, the token PATCH /config must echo back


def _stat_key(path: Path) -> Optional[tuple]:
    try:
        st = path.stat()
    except OSError:
        return None
    return (st.st_mtime_ns, st.st_size)


def _digest_of(config: Dict) -> str:
    blob = json.dumps(config, sort_keys=True, separators=(",", ":")).encode()
    return "sha256:" + hashlib.sha256(blob).hexdigest()


def _read_json(path: Path) -> Optional[Dict]:
    """A missing or unparseable file reads as absent, never fatal — this file is never
    written by the server (`.agents.json`) or is guarded by its own digest check before
    any write (`.agents.local.json`), so a read-side corruption here costs a fallback to
    defaults, not data loss."""
    try:
        with open(path) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


class ConfigStore:
    """One instance per repo root. The real server holds exactly one, pointed at the
    iahp library repo itself (docs/e15-server-design.md Assumption 1: the `server` key
    lives in THIS repo's own `.agents.json`/`.agents.local.json`, not in each managed
    project's) — tests construct their own pointed at a throwaway fixture directory."""

    def __init__(self, repo_root: str):
        self.repo_root = Path(repo_root)
        self.committed_path = self.repo_root / ".agents.json"
        self.local_path = self.repo_root / ".agents.local.json"
        self._cache_key = None
        self._cache_value: Optional[ResolvedConfig] = None

    # -- reading -------------------------------------------------------------

    def resolve(self, force: bool = False) -> ResolvedConfig:
        """The file is the source of truth on every call. `force=False` (the default,
        used on every ordinary request) still re-stats both files first — the cache is
        an optimisation over re-parsing JSON on every request, never a reason a hand
        edit could be missed, because the stat is what decides whether to reparse."""
        key = (_stat_key(self.committed_path), _stat_key(self.local_path))
        if not force and self._cache_value is not None and key == self._cache_key:
            return self._cache_value
        resolved = self._load()
        self._cache_key = key
        self._cache_value = resolved
        return resolved

    def reload(self):
        """POST /config/reload's primitive: force a fresh read and report which resolved
        keys actually changed versus the last-observed snapshot. Exists because every
        request already reloads on a change (resolve() above) — this is the endpoint that
        PROVES that, rather than adding new behaviour."""
        old = self._cache_value.config if self._cache_value is not None else {}
        new = self.resolve(force=True)
        changed = sorted(k for k in new.config if old.get(k) != new.config.get(k))
        return new, changed

    def _load(self) -> ResolvedConfig:
        config = _defaults()
        sources = {k: "default" for k in config}
        for path, label in ((self.committed_path, ".agents.json"),
                             (self.local_path, ".agents.local.json")):
            data = _read_json(path)
            layer = (data or {}).get("server")
            if isinstance(layer, dict):
                for k, v in layer.items():
                    if k == "forgotten":
                        continue  # never part of the public config surface (§5's example body omits it)
                    config[k] = v
                    sources[k] = label
        return ResolvedConfig(
            config=config,
            sources=sources,
            paths={"committed": str(self.committed_path), "local": str(self.local_path)},
            digest=_digest_of(config),
        )

    def config_mtime_ns(self) -> int:
        """Max mtime_ns across both config files (0 if neither exists) — GET /health's
        `config_mtime_ns`, so a caller can tell 'config changed' without diffing bodies."""
        keys = (_stat_key(self.committed_path), _stat_key(self.local_path))
        return max((k[0] for k in keys if k is not None), default=0)

    def read_forgotten(self) -> Dict:
        """The raw `server.forgotten` map, read fresh from `.agents.local.json` every
        call — deliberately NOT part of resolve()'s cached config (never exposed by
        GET /config), consulted only by server_registry's registration predicate."""
        data = _read_json(self.local_path) or {}
        forgotten = (data.get("server") or {}).get("forgotten")
        return forgotten if isinstance(forgotten, dict) else {}

    # -- writing --------------------------------------------------------------

    def _atomic_update_local(self, mutate) -> None:
        """The race-safe write primitive every writer below is built on. A SEPARATE lock
        file is used on purpose — flock follows the inode, and `os.replace` swaps the
        inode `.agents.local.json` points at out from under any lock held on the data
        file itself, which would make the lock stop protecting the file the instant the
        first writer finished. The lock file's own identity never changes, so every
        caller serialises on it correctly however many times the data file gets replaced.

        `mutate(data)` receives the FULL raw JSON dict (every top-level key, not just
        `server`) and mutates it in place; whatever it does not touch is written back
        unchanged, which is the foreign-key-preservation property app_profiles.py's
        save_profile() established and T1 is proven against.
        """
        self.repo_root.mkdir(parents=True, exist_ok=True)
        lock_path = str(self.local_path) + ".lock"
        with open(lock_path, "a+") as lockfh:
            fcntl.flock(lockfh, fcntl.LOCK_EX)
            try:
                data = _read_json(self.local_path)
                if not isinstance(data, dict):
                    data = {}
                mutate(data)
                tmp = str(self.local_path) + ".tmp"
                with open(tmp, "w") as out:
                    out.write(json.dumps(data, indent=2, sort_keys=True))
                    out.write("\n")
                os.replace(tmp, str(self.local_path))
            finally:
                fcntl.flock(lockfh, fcntl.LOCK_UN)
        self._cache_value = None  # next resolve() must re-stat, not trust the old cache

    def patch_hand_keys(self, digest: str, set_: Dict) -> ResolvedConfig:
        """PATCH /config's primitive. Refuses a key outside HAND_KEYS (400 bad_request —
        `forgotten` is the one that matters, since it has its own writer) and a
        `scanRoots` entry that is not an existing directory (400). The digest check runs
        INSIDE the lock, against a freshly forced resolve() — not the digest the caller
        read earlier in wall-clock time — so the race this closes is real: a concurrent
        write or a human's $EDITOR save between the caller's GET and this PATCH is caught
        here, not assumed absent."""
        if not isinstance(set_, dict) or not set_:
            raise ApiError("bad_request", "'set' must be a non-empty object")
        bad = sorted(set(set_) - HAND_KEYS)
        if bad:
            raise ApiError("bad_request", f"not a hand-written key: {', '.join(bad)}")
        if "scanRoots" in set_:
            roots = set_["scanRoots"]
            if not isinstance(roots, list) or not all(isinstance(r, str) for r in roots):
                raise ApiError("bad_request", "scanRoots must be a list of strings")
            for r in roots:
                # REFUSED FOR `scanRoots` AND NOT FOR `managed`, and the sentence says so,
                # because a form holding both fields answers the same question two ways
                # otherwise. A root is walked the moment the server runs; a `managed`
                # declaration may name a repo that is offline, and `unreachable` in this
                # response says which ones currently are (T-SWEEP-17).
                if not os.path.isdir(r):
                    raise ApiError(
                        "bad_request",
                        f"scanRoots entry is not an existing directory: {r} — a `managed` "
                        f"entry may be absent (a declared project can be offline), a scan "
                        f"root cannot")

        def mutate(data):
            current = self.resolve(force=True)
            if current.digest != digest:
                raise Stale(f"config changed: had {digest!r}, now {current.digest!r}")
            server = data.setdefault("server", {})
            server.update(set_)

        try:
            self._atomic_update_local(mutate)
        except Stale as e:
            raise ApiError("stale_config", str(e))
        except OSError as e:
            raise ApiError("write_failed", str(e))
        # Rendered from a FRESH read, per § 3 defence 2 — never from `set_` or from the
        # dict `mutate` just built, either of which could silently diverge from disk.
        return self.resolve(force=True)

    def write_forgotten(self, key: str, entry: Optional[Dict]) -> None:
        """entry=None deletes the floor (un-forget, or the 're-registration deletes a
        stale floor' step in docs/e15-server-design.md § 4); otherwise sets it. Uses the
        same race-safe primitive as patch_hand_keys() but with NO digest gate — forget is
        a server-computed fact about one repo's footprints at one instant, not a human
        edit two writers could collide on in the sense PATCH /config guards against."""
        def mutate(data):
            server = data.setdefault("server", {})
            forgotten = server.setdefault("forgotten", {})
            if entry is None:
                forgotten.pop(key, None)
            else:
                forgotten[key] = entry

        try:
            self._atomic_update_local(mutate)
        except OSError as e:
            raise ApiError("write_failed", str(e))
