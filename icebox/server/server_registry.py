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
  iahp-desktop/server/server_config.py   - owns .agents.local.json's `server.forgotten` writer/reader;
                                this module only calls read_forgotten()/write_forgotten().
  iahp-desktop/server/atomic_state.py    - the sibling-lock discipline every shared state file uses;
                                update_registry_cache() is this module's only sanctioned
                                read-modify-write, and it is built on that.
  _shared/apocrypha.sh       - apocrypha_repo_key(), called via subprocess, never re-derived
                                (two repos must never disagree about what one repo is).
  _shared/worktree-reap.sh   - the GIT_OPTIONAL_LOCKS=0 / no-git-status precedent this
                                module's scan follows.
  skills/claim/claim.sh:90-93       - <common>/iahp-claims, the first durable footprint.
  skills/pm/SKILL.md:106            - <common>/iahp-pm-coord.md, the second durable footprint.
  _shared/park-marker.sh     - <worktree-gitdir>/iahp-parked, a transient watermark input.
  _shared/land-from-worktree.sh:421 - <common>/iahp-land-lock/pid, a transient watermark input.
"""

from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path
from typing import Dict, List, Optional

import atomic_state
from server_config import ApiError

# The library's scripts stay in _shared/ (docs/specs/iahp-desktop.md § 0); this module is
# in iahp-desktop/server/, so the library is two directories up, not beside it.
_SHARED_DIR = Path(__file__).resolve().parents[2] / "_shared"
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
    taken_at=None and an empty inventory, and the fix is one rescan.

    A READ needs no lock. Every writer ends in `os.replace`, so the file on disk is
    always a COMPLETE file — this reader sees the old one or the new one, never half of
    one. A reader that wanted the lock would only be buying staleness: it would still be
    reading a snapshot, just a snapshot taken a moment later."""
    try:
        with open(path) as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {"taken_at": None, "entries": {}}
    if not isinstance(data, dict) or not isinstance(data.get("entries"), dict):
        return {"taken_at": None, "entries": {}}
    return data


def _write_registry_cache(path, data: Dict) -> None:
    """The atomic write: a temp file beside the target, then `os.replace`. The bytes are
    exactly what the cache has always been — `indent=2`, `sort_keys=True`, one trailing
    newline — because the format is not what was wrong here."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = str(p) + ".tmp"
    with open(tmp, "w") as out:
        json.dump(data, out, indent=2, sort_keys=True)
        out.write("\n")
    os.replace(tmp, str(p))


def update_registry_cache(path: str, mutate) -> object:
    """THE ONLY WAY TO READ-MODIFY-WRITE THE REGISTRY CACHE, and the reason it exists.

    A lock held only for the WRITE does not make a read-modify-write safe, and that is
    exactly what this file used to do: `rescan()` read the cache, built a union merge on
    top of it, and wrote the result — with the lock taken only around the write. Two
    servers rescan at once and both read the same base; both merge; both write; the second
    write discards whatever the first one added. The union merge protects a repository
    that is OFFLINE or UNMOUNTED from being dropped by a rescan; it does NOT protect
    against a concurrent writer, because the "existing" it merges into is a STALE SNAPSHOT.

    That was unreachable while the server's singleton lock was one per REPOSITORY. It is
    per-PORT now (two servers on two ports coexist, deliberately, so a fixture cannot kill
    the operator's server), so concurrent writers are a supported state and the write path
    has to be correct under concurrency.

    `mutate` receives the cache as it is ON DISK AT THIS INSTANT — the read happens UNDER
    the lock, not before it — and changes it in place. Whatever it does not touch is
    written back, which is what keeps one rescan's union from dropping another rescan's
    row.

    The lock is the SAME sibling `<path>.lock` `save_registry_cache` has always used: one
    lock per data file, never two. `iahp-desktop/server/atomic_state.py` owns it, so no caller can
    re-implement the discipline and get it subtly wrong."""
    return atomic_state.update_json(path, mutate,
                                    read=load_registry_cache,
                                    write=_write_registry_cache)


def save_registry_cache(path: str, data: Dict) -> None:
    """Write the cache wholesale, for a caller that only WRITES.

    It is a read-modify-write underneath — the file on disk is read, so that the write
    lands under the same lock every other writer of this file uses — and a caller that
    NEEDS the value it read must use `update_registry_cache()` instead. Two writers of the
    same file, one using this and one using that, would still be serialised, because both
    take the same sibling lock; what this cannot do is hand the caller a base it read
    BEFORE the lock was held, and that is why the helper above exists.

    The content written is exactly `data` — the read below is what the disk holds now, and
    the mutate replaces all of it."""
    def replace(current: Dict) -> None:
        current.clear()
        current.update(data)

    update_registry_cache(path, replace)


# -- the two mutating operations: rescan and forget --------------------------

def rescan(scan_roots: List[str], managed_paths: List[str], config_store,
           cache_path: str) -> Dict:
    """POST /rescan's whole body. A UNION merge, never a replace (§ 7): `entries` starts
    as a copy of what is already cached, so a repo not rediscovered this pass (offline,
    unmounted, a dead scan root) is retained untouched rather than dropped — the
    'retained_unreachable' met-when. Declared (`managed`) paths are candidates even when
    outside every scan root, because a hand declaration must never depend on the scan
    finding it.

    **THE MERGE AND THE WRITE ARE ONE CRITICAL SECTION, AND THE EXPENSIVE PART IS NOT.**
    The scan — the glob, the git calls, the footprint arithmetic — happens OUTSIDE the
    cache lock, because holding an exclusive lock for a second and a half would make a
    second server wait for the whole scan to finish. What happens INSIDE the lock is the
    merge and the write, and the merge reads the cache FRESH: the base it merges into is
    the file as it is at that instant, not as it was when the scan started.

    That distinction is the whole fix. A union merge into a STALE base is a lost update
    wearing a union's clothes: two servers rescanning at once used to both read the same
    base, both merge, both write, and the second write dropped whatever the first one
    added. A union merge into a FRESH base cannot do that, because the second writer's
    base already contains the first writer's rows.
    """
    forgotten = config_store.read_forgotten()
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
    # THE FACTS THAT DO NOT DEPEND ON THE CACHE, gathered OUTSIDE the lock. `first_seen`
    # is the only field that does depend on it, and it is computed inside the merge,
    # against the fresh entries.
    prepared: Dict[str, Dict] = {}

    for common, cand in candidates.items():
        declared = common in declared_commons
        f_entry = forgotten.get(common)
        if not should_register(common, declared, f_entry):
            skipped_forgotten.append(common)
            continue
        if f_entry is not None:
            # "on re-registration: delete forgotten[key] — a stale floor must not
            # re-suppress later" (§ 4). BEFORE the cache write, as it always was: the
            # floor is what stops the next rescan re-adding the row, so it has to be
            # gone before the row is back.
            config_store.write_forgotten(common, None)

        origin = "declared" if declared else (
            "footprint" if has_durable_footprint(common) else "discovered")
        n_checkouts = checkout_count(common)
        checkouts_counted += n_checkouts
        prepared[common] = {
            "key": common,
            "path": cand["path"],
            "name": Path(cand["path"]).name,
            "apocrypha_key": apocrypha_key(cand["path"]),
            "origin": origin,
            "last_seen": taken_at,
            "footprint_newest_ns": footprint_newest_ns(common),
            "checkouts": n_checkouts,
        }
        registered.append(common)

    def merge(current: Dict) -> Dict:
        """The union, over the FRESH cache. `current` is what is on disk right now — read
        under the lock, by `update_registry_cache()` — so a row another writer added while
        this scan was running is IN the base and survives the merge."""
        entries: Dict[str, Dict] = dict(current.get("entries") or {})
        for common, row in prepared.items():
            prior = entries.get(common)
            row = dict(row)
            row["first_seen"] = (prior.get("first_seen")
                                 if isinstance(prior, dict) and prior.get("first_seen") is not None
                                 else taken_at)
            entries[common] = row
        # A declaration the operator removed from `managed` is no longer declared.
        # The row stays — a rescan is a union, so an offline project is not dropped —
        # but `origin` has to stop saying `declared`. Otherwise `forget` keeps refusing
        # with "edit config.managed" after that edit has already been saved, and a
        # project no scan root will rediscover can never leave the list. A path that
        # is still in `managed`, including one git could not resolve this pass, is
        # left declared.
        managed_real = set()
        for raw in managed_paths:
            try:
                managed_real.add(os.path.realpath(raw))
            except OSError:
                managed_real.add(raw)
        for common, entry in list(entries.items()):
            if common in prepared or not isinstance(entry, dict):
                continue
            if entry.get("origin") != "declared" or common in declared_commons:
                continue
            path = entry.get("path") or ""
            try:
                real = os.path.realpath(path) if path else ""
            except OSError:
                real = path
            if path in managed_paths or real in managed_real:
                continue
            entry = dict(entry)
            entry["origin"] = ("footprint" if has_durable_footprint(common) else "discovered")
            entries[common] = entry
        current.clear()
        current.update({"taken_at": taken_at, "entries": entries})
        return entries

    entries = update_registry_cache(cache_path, merge)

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
    crashing on a None comparison.

    **THE CHECK AND THE REMOVAL ARE ONE CRITICAL SECTION.** The row has to be FOUND to
    be refused (`no_such_project`), and a row that is `declared` has to be refused too —
    and both of those have to be true of the row that is actually removed, or a rescan
    landing in between would remove a row nobody was allowed to remove. So the lookup, the
    refusals, the removal and the floor are one atomic step over the cache, taken under
    the same sibling lock every other writer of this file uses."""
    watermark = footprint_newest_ns(common_dir) if reachable(common_dir) else None

    def mutate(current: Dict) -> None:
        entries = current.get("entries") or {}
        entry = entries.get(common_dir)
        if entry is None:
            raise ApiError("no_such_project", f"no such project: {common_dir}")
        if entry.get("origin") == "declared":
            raise ApiError("bad_request",
                            "a declared project cannot be forgotten this way; edit config.managed")
        del entries[common_dir]
        current["entries"] = entries
        # The floor goes down inside the same critical section, and BEFORE the cache is
        # written — so a crash between the two leaves the row gone and the floor set,
        # which is the honest half of a forget rather than a row nobody can account for.
        config_store.write_forgotten(common_dir, {"at": int(time.time()), "watermark": watermark})

    update_registry_cache(cache_path, mutate)
    return {"forgotten": True, "key": common_dir, "watermark_ns": watermark}


def unforget(common_dir: str, config_store) -> Dict:
    """DELETE /projects/<key>/forget — clears the floor only. It does not re-add the
    project to the cache itself (§ 5/§ 7: GET /projects never scans, POST /rescan is the
    only trigger); the next rescan will re-include it because should_register() now sees
    no forgotten entry at all."""
    config_store.write_forgotten(common_dir, None)
    return {"forgotten": False, "key": common_dir}
