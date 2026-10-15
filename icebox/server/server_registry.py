#!/usr/bin/env python3
"""server_registry — discovery, footprints, the forget watermark, and the registry.json
inventory cache (docs/e15-server-design.md § 4, § 7).

THE BET THIS MODULE MUST NOT LOSE: a forgotten repo must survive repeated rescans over
the SAME footprints, and come back only when a NEW footprint actually appears. The epic
calls the naive version ("forget, then the next scan sees the same old claim store and
re-adds it") theatre, and it is theatre precisely when this file's watermark arithmetic
is wrong — so every function here is small and named for one piece of docs/e15-server-
design.md § 4's formula, rather than one big "scan()" that hides which piece failed.

What this module deliberately does NOT do: read `git status` (opportunistically rewrites
the index — _shared/worktree-reap.sh's own header names this defect: "inspecting a
worktree updated its mtime... first run reapable, second run kept, forever." Every git
call here sets GIT_OPTIONAL_LOCKS=0 for the same reason worktree-reap.sh does), and never
stores a liveness answer (`reachable` is computed live by the route layer, never cached
here — docs/EPICS.md § The amux gate: "a status field in the server's own database is
the defect, not the feature").

See also:
  _shared/server_config.py   - owns .agents.local.json's `server.forgotten` writer/reader;
                                this module only calls read_forgotten()/write_forgotten().
  _shared/apocrypha.sh       - apocrypha_repo_key(), called via subprocess, never re-derived
                                (two repos must never disagree about what one repo is).
  _shared/worktree-reap.sh   - the GIT_OPTIONAL_LOCKS=0 / no-git-status precedent this
                                module's scan follows.
  claim/claim.sh:90-93       - <common>/iahp-claims, the first durable footprint.
  pm/SKILL.md:106            - <common>/iahp-pm-coord.md, the second durable footprint.
  _shared/park-marker.sh     - <worktree-gitdir>/iahp-parked, a transient watermark input.
  _shared/land-from-worktree.sh:421 - <common>/iahp-land-lock/pid, a transient watermark input.
"""

from __future__ import annotations

import fcntl
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Dict, List, Optional

from server_config import ApiError

_SHARED_DIR = Path(__file__).resolve().parent
_APOCRYPHA_SH = _SHARED_DIR / "apocrypha.sh"

_GIT_ENV = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}


def _git(*args, cwd=None) -> subprocess.CompletedProcess:
    """A `cwd` that has vanished from disk (an unmounted volume, a repo that moved) is
    the ordinary 'unreachable' case this whole design exists to keep listed — not an
    exception a route handler has to remember to catch. subprocess.run raises OSError
    before it can even exec git when `cwd` does not exist, so that is caught here, once,
    and turned into the same shape as git refusing: a failed, empty CompletedProcess."""
    try:
        return subprocess.run(["git", *args], cwd=cwd, env=_GIT_ENV,
                               capture_output=True, text=True, check=False)
    except OSError:
        return subprocess.CompletedProcess(args, 1, "", "")


# -- identity: one function, two fields (§ 7) --------------------------------

def git_common_dir(path: str) -> str:
    """The resolved absolute git common dir for `path` — the registry's PRIMARY key,
    because apocrypha_repo_key() alone is basename-derived and not unique (~/src/foo and
    ~/work/foo both key as 'foo'). Raises ApiError('not_a_repo', ...) rather than
    returning None, because every caller needs the distinction between 'not a repo' and
    'a repo with no footprints' and a bare None erases it."""
    out = _git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=path)
    if out.returncode != 0 or not out.stdout.strip():
        raise ApiError("not_a_repo", f"not a git repository: {path}")
    return out.stdout.strip()


def apocrypha_key(path: str) -> Optional[str]:
    """The JOIN key E15.7 uses — apocrypha.sh's own apocrypha_repo_key(), called via a
    subshell and never re-derived (docs/e15-server-design.md § 7: 'two repos must never
    disagree about what one repo is'). None if the function itself cannot resolve one
    (path is not a repo)."""
    try:
        out = subprocess.run(
            ["bash", "-c", f". {str(_APOCRYPHA_SH)!r} && apocrypha_repo_key"],
            cwd=path, env=_GIT_ENV, capture_output=True, text=True, check=False,
        )
    except OSError:
        return None  # `path` vanished from disk -- same "unreachable, not fatal" case as _git()
    key = out.stdout.strip()
    return key if out.returncode == 0 and key else None


def reachable(path_or_common_dir: str) -> bool:
    """Live, per-request only — never stored (§ 7, § The amux gate). A path is reachable
    iff git can resolve a common dir for it RIGHT NOW."""
    out = _git("rev-parse", "--git-common-dir", cwd=path_or_common_dir)
    return out.returncode == 0


def unreachable_paths(paths) -> List[str]:
    """The entries of `paths` that are not an existing directory RIGHT NOW — ONE rule, for
    BOTH hand keys, because one form asking the same question of two fields and getting
    two answers is the defect (T-SWEEP-17).

    WHY `scanRoots` REFUSES SUCH AN ENTRY AND `managed` KEEPS IT, which is a decision and
    not an oversight. A scan root is walked the instant the server runs, so a root that is
    not there is a dead input with no reading under which it helps. `managed` is a
    DECLARATION — DESIGN.md § Setup labels it "Managed, even if a scan would miss them" —
    and a declared project on an unmounted volume, or one not cloned yet, is a legitimate
    intended state: EPICS.md E15.1 asks that "regenerating it must never drop a managed
    project that is merely offline", and this whole module's union-merge and its
    `retained_unreachable` bucket exist to hold exactly that. Refusing would make those
    repos unmanageable.

    What was NOT legitimate is that the acceptance arrived as a clean save, so this
    function exists to make it visible rather than to stop it.
    """
    return [p for p in (paths or []) if not os.path.isdir(p)]


# -- footprints and the watermark (§ 4) --------------------------------------

def _mtime_ns(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


def has_durable_footprint(common_dir: str) -> bool:
    """The registration TEST (§ 4): the durable pair only. The transient pair
    (iahp-parked, iahp-land-lock) is a watermark input never a registration signal —
    checking presence here would answer 'no' for a repo worked in yesterday, since both
    are held only for the seconds or hours an operation is in flight."""
    common = Path(common_dir)
    return (common / "iahp-claims").exists() or (common / "iahp-pm-coord.md").exists()


def _worktree_gitdirs(common_dir: str) -> List[str]:
    """Every worktree's own --git-dir, the primary checkout included (whose --git-dir
    IS the common dir, so a park marker on the primary is found too)."""
    out = _git("--git-dir", common_dir, "worktree", "list", "--porcelain")
    paths = [ln[len("worktree "):] for ln in out.stdout.splitlines() if ln.startswith("worktree ")]
    dirs = []
    for p in paths:
        r = _git("-C", p, "rev-parse", "--path-format=absolute", "--git-dir")
        if r.returncode == 0:
            dirs.append(r.stdout.strip())
    return dirs


def _parked_at_ns(marker: Path) -> Optional[int]:
    """Read from the marker's CONTENTS (`parked_at=<epoch>`), never its mtime —
    park_marker_write() overwrites the file wholesale on a second park, so the content
    is the authority park-marker.sh already publishes (§ 4)."""
    try:
        text = marker.read_text(errors="replace")
    except OSError:
        return None
    for line in text.splitlines():
        if line.startswith("parked_at="):
            try:
                return int(line.split("=", 1)[1]) * 1_000_000_000
            except ValueError:
                return None
    return None


def footprint_newest_ns(common_dir: str) -> int:
    """newest(project) from docs/e15-server-design.md § 4 — the max, in nanoseconds,
    over every footprint, durable and transient alike. A missing input contributes
    nothing (max() with 0 as the floor), which is what makes it safe for the transient
    pair to participate here even though their ABSENCE must never gate registration."""
    common = Path(common_dir)
    newest = 0

    claims = common / "iahp-claims"
    if claims.is_dir():
        newest = max(newest, _mtime_ns(claims))
        try:
            entries = list(claims.iterdir())
        except OSError:
            entries = []
        for entry in entries:
            newest = max(newest, _mtime_ns(entry))
            meta = entry / "meta"
            if meta.exists():
                newest = max(newest, _mtime_ns(meta))  # write_meta rewrites this on every heartbeat

    coord = common / "iahp-pm-coord.md"
    if coord.exists():
        newest = max(newest, _mtime_ns(coord))

    for wt_gitdir in _worktree_gitdirs(common_dir):
        marker = Path(wt_gitdir) / "iahp-parked"
        if marker.exists():
            at_ns = _parked_at_ns(marker)
            if at_ns is not None:
                newest = max(newest, at_ns)

    lock_pid = common / "iahp-land-lock" / "pid"
    if lock_pid.exists():
        newest = max(newest, _mtime_ns(lock_pid))

    return newest


def should_register(common_dir: str, declared: bool, forgotten_entry: Optional[Dict]) -> bool:
    """docs/e15-server-design.md § 4's predicate, verbatim:

        register iff declared
                   or key not in forgotten
                   or forgotten[key].watermark is null
                   or newest(project) > forgotten[key].watermark

    A hand declaration outranks a forget unconditionally — the precedence rule in § 7:
    'the declaration wins, in both directions.'"""
    if declared:
        return True
    if forgotten_entry is None:
        return True
    watermark = forgotten_entry.get("watermark")
    if watermark is None:
        return True
    return footprint_newest_ns(common_dir) > watermark


# -- discovery (§ 7: bounded, two-level, submodule-aware) --------------------

def _submodule_paths(repo_path: str) -> List[str]:
    out = _git("submodule", "status", cwd=repo_path)
    if out.returncode != 0 or not out.stdout.strip():
        return []
    paths = []
    for line in out.stdout.splitlines():
        parts = line.strip().split(None, 2)
        if len(parts) >= 2:
            paths.append(str(Path(repo_path) / parts[1]))
    return paths


def discover_candidates(scan_roots: List[str]) -> List[Dict]:
    """One level of globbing per scan root, then every submodule of what that finds —
    never a recursive walk (§ 7's cost argument: the git half of a full scan is ~1.24s
    over 68 repos because it is bounded by repo count, not tree size). Resolved through
    `git -C <dir> rev-parse --git-common-dir` rather than trusted from the glob, because
    a submodule's working tree holds a `.git` FILE and a naive `*/.git` glob never finds
    it at all."""
    seen = set()
    out = []

    def add(path: str):
        try:
            common = git_common_dir(path)
        except ApiError:
            return
        if common in seen:
            return
        seen.add(common)
        # RESOLVED, and this is a join requirement rather than tidiness. A session's cwd
        # comes from tmux, which always reports a resolved path; a scan root typed as
        # `/tmp/x` or `/var/folders/...` is a symlink on macOS. Reporting the unresolved
        # form here would make /projects say `/var/...` and /sessions say
        # `/private/var/...` about the same directory, so no client could tell which sessions
        # belonged to which project — and the client cannot fix that, because only one of
        # the two strings is a filesystem fact. The apocrypha key is unaffected: it is
        # computed by running a function with cwd set to this directory, which resolves
        # the same either way.
        out.append({"path": os.path.realpath(path), "common_dir": common})
        for sub in _submodule_paths(path):
            if os.path.isdir(sub):
                add(sub)

    for root in scan_roots:
        root_p = Path(root)
        if not root_p.is_dir():
            continue
        for child in sorted(root_p.iterdir()):
            if child.is_dir() and (child / ".git").exists():
                add(str(child))
    return out


def checkout_count(common_dir: str) -> int:
    out = _git("--git-dir", common_dir, "worktree", "list", "--porcelain")
    return sum(1 for ln in out.stdout.splitlines() if ln.startswith("worktree "))


# -- the registry.json cache (§ 7 'Where the cache lives') -------------------

def load_registry_cache(path: str) -> Dict:
    """Corrupt or missing is ABSENT, never fatal (§ 7): the server starts, callers see
    taken_at=None and an empty inventory, and the fix is one rescan."""
    try:
        with open(path) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {"taken_at": None, "entries": {}}
    if not isinstance(data, dict) or not isinstance(data.get("entries"), dict):
        return {"taken_at": None, "entries": {}}
    return data


def save_registry_cache(path: str, data: Dict) -> None:
    """flock + atomic os.replace (§ 7's write discipline). The lock is a sibling file,
    same reasoning as server_config's _atomic_update_local: a lock on the data file's
    own inode stops protecting anything the moment that inode gets replaced."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    lock_path = str(p) + ".lock"
    with open(lock_path, "a+") as lockfh:
        fcntl.flock(lockfh, fcntl.LOCK_EX)
        try:
            tmp = str(p) + ".tmp"
            with open(tmp, "w") as out:
                json.dump(data, out, indent=2, sort_keys=True)
                out.write("\n")
            os.replace(tmp, str(p))
        finally:
            fcntl.flock(lockfh, fcntl.LOCK_UN)


# -- the two mutating operations: rescan and forget --------------------------

def rescan(scan_roots: List[str], managed_paths: List[str], config_store,
           cache_path: str) -> Dict:
    """POST /rescan's whole body. A UNION merge, never a replace (§ 7): `entries` starts
    as a copy of what is already cached, so a repo not rediscovered this pass (offline,
    unmounted, a dead scan root) is retained untouched rather than dropped — the
    'retained_unreachable' met-when. Declared (`managed`) paths are candidates even when
    outside every scan root, because a hand declaration must never depend on the scan
    finding it.
    """
    forgotten = config_store.read_forgotten()
    existing = load_registry_cache(cache_path)
    entries: Dict[str, Dict] = dict(existing.get("entries", {}))
    taken_at = int(time.time())

    declared_commons: Dict[str, str] = {}
    declared_unreachable: List[str] = []
    for p in managed_paths:
        try:
            declared_commons[git_common_dir(p)] = p
        except ApiError:
            # NOT FATAL, and never was — `managed` is a declaration, and a declared
            # project that is offline is the case the union-merge above exists for. What
            # WAS missing is that the skip was SILENT, so a declaration that reached no
            # repository read as a rescan that found everything it was told to find
            # (T-SWEEP-17). The skip stays; the path is now named in the result.
            declared_unreachable.append(p)

    candidates = {c["common_dir"]: c for c in discover_candidates(scan_roots)}
    for common, path in declared_commons.items():
        candidates.setdefault(common, {"path": path, "common_dir": common})

    registered, skipped_forgotten = [], []
    checkouts_counted = 0

    for common, cand in candidates.items():
        declared = common in declared_commons
        f_entry = forgotten.get(common)
        if not should_register(common, declared, f_entry):
            skipped_forgotten.append(common)
            continue
        if f_entry is not None:
            # "on re-registration: delete forgotten[key] — a stale floor must not
            # re-suppress later" (§ 4).
            config_store.write_forgotten(common, None)

        origin = "declared" if declared else (
            "footprint" if has_durable_footprint(common) else "discovered")
        prior = entries.get(common)
        first_seen = prior["first_seen"] if prior else taken_at
        n_checkouts = checkout_count(common)
        checkouts_counted += n_checkouts
        entries[common] = {
            "key": common,
            "path": cand["path"],
            "name": Path(cand["path"]).name,
            "apocrypha_key": apocrypha_key(cand["path"]),
            "origin": origin,
            "first_seen": first_seen,
            "last_seen": taken_at,
            "footprint_newest_ns": footprint_newest_ns(common),
            "checkouts": n_checkouts,
        }
        registered.append(common)

    save_registry_cache(cache_path, {"taken_at": taken_at, "entries": entries})

    retained_unreachable = [c for c in entries if c not in candidates]
    return {
        "taken_at": taken_at,
        "duration_ms": None,  # filled in by the route handler, which times the whole call
        "roots": list(scan_roots),
        "counted": {"repos": len(entries), "checkouts": checkouts_counted},
        "registered": registered,
        "retained_unreachable": retained_unreachable,
        # A DECLARATION THAT REACHED NOTHING, which is a different failure from the line
        # above: `retained_unreachable` is an entry the cache is keeping alive across a
        # rescan that did not find it, and this is a path the operator typed that never
        # resolved at all. Both are honest states, and reporting only the first made the
        # second read as a clean save (T-SWEEP-17).
        "declared_unreachable": declared_unreachable,
        "skipped_forgotten": skipped_forgotten,
    }


def forget(common_dir: str, config_store, cache_path: str) -> Dict:
    """POST /projects/<key>/forget. The watermark is computed LIVE from the repo's
    footprints at this instant — never read from the cache, so a forget is correct even
    against a stale inventory (§ 5). An unreachable repo gets watermark=null, meaning
    're-register on any footprint, because no floor could be computed' (§ 4) rather than
    crashing on a None comparison."""
    cache = load_registry_cache(cache_path)
    entry = cache.get("entries", {}).get(common_dir)
    if entry is None:
        raise ApiError("no_such_project", f"no such project: {common_dir}")
    if entry.get("origin") == "declared":
        raise ApiError("bad_request",
                        "a declared project cannot be forgotten this way; edit config.managed")

    watermark = footprint_newest_ns(common_dir) if reachable(common_dir) else None
    config_store.write_forgotten(common_dir, {"at": int(time.time()), "watermark": watermark})
    cache["entries"].pop(common_dir, None)
    save_registry_cache(cache_path, cache)
    return {"forgotten": True, "key": common_dir, "watermark_ns": watermark}


def unforget(common_dir: str, config_store) -> Dict:
    """DELETE /projects/<key>/forget — clears the floor only. It does not re-add the
    project to the cache itself (§ 5/§ 7: GET /projects never scans, POST /rescan is the
    only trigger); the next rescan will re-include it because should_register() now sees
    no forgotten entry at all."""
    config_store.write_forgotten(common_dir, None)
    return {"forgotten": False, "key": common_dir}
