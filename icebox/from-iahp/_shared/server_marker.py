#!/usr/bin/env python3
"""server_marker — the `.iahp/` marker iahp leaves in every REGISTERED project (E24.2).

WHAT THIS IS. `server_registry` answers "which repositories does this server know about".
This module is the other half of that same sentence: it tells the repository's OWN agents
that iahp is running on this machine, how to reach it, and the two things it is asked to do
— register a daemon config, and use the coordination ledger. The registry is a fact about
the server; the marker is a fact about the project, and an agent working in the project is
the only reader who was never told the server exists.

THE FIVE DECISIONS, and where each one lives in the code, so a later reader can move one
without re-deriving it:

  1. **FORMAT — JSON, in `.iahp/marker.json`.** The repo's own convention for machine-read
     state is JSON (`.agents.json`, `daemon.json`, `registry.json`) and every consumer of this
     file is a script or an agent, not a person skimming. JSON also forces each of the six
     things the marker must carry to have a NAME, which is what lets a reworded ask be a data
     change rather than a parse break; the asks are sentence-valued fields, so a human still
     reads them as sentences. A markdown file would have needed the address and the key parsed
     out of prose, and a second file holding the same content is a second thing to go stale.
     **Not** a single dotfile: `docs/EPICS.md § E24` already settled that the marker is a
     DIRECTORY, because it will grow.

  2. **WHO WRITES IT, AND WHEN — the server, on registration, and only when the content would
     actually change.** The rescan is the only writer of the registry cache, so it is the only
     moment a project becomes registered. `written_at` is the time the marker's CONTENT last
     materially changed, never the time of the last scan, and the comparison that decides
     "materially" excludes exactly that field (`_VOLATILE`). A rescan where the address, the
     key, the path and the asks all still say what they said writes NOTHING — not the marker,
     not its mtime, not the ledger, not the exclude line. Churn in a project directory is the
     litter this design exists to avoid, and a server that rewrote 60 markers every time an
     operator pressed "rescan" would be the litter.

  3. **WHEN THE MARKER GOES — when the ROW LEAVES THE REGISTRY**, which in this server is
     `POST /projects/<key>/forget` and nothing else. It is NOT "when the declaration ends":
     `rescan()` is a UNION merge, so a path removed from `managed` keeps its row as
     `retained_unreachable`, and a path that was merely `discovered` by a scan root never had
     a declaration at all — keying removal to the declaration would leave markers behind for
     projects nobody declared, and would flap on every edit that transiently dropped a line.
     The row is the only thing whose existence means "iahp manages this project", so the
     marker's lifetime is the row's lifetime and the two cannot disagree: a forget the next
     rescan reverses brings the row back and the marker comes back with it. That is the
     argument for trusting it — an agent that finds a marker can trust that iahp currently
     lists this project, and a marker that outlived its truth would be worse than none.
     **E25.3 EXTENDED THIS TO THE REQUESTS BESIDE IT, for the same reason.** An agent's
     lifecycle requests live in `.iahp/requests/`, and a request whose project is no longer in
     the registry can never be acted on by anybody — so they are taken with the row
     (`remove_marker`, `with_requests=True`), which is also what keeps `.iahp/` emptyable. A
     refused marker WRITE does NOT take them: that path has a different lifetime, because the
     requests outlive one failed write and the marker coming back does not invalidate them.

  4. **AN UNREACHABLE PROJECT GETS NO MARKER, AND LOSES NO MARKER.** There is no working
     tree to write into when the path is not a directory, and `reachable` is computed LIVE and
     never stored (docs/EPICS.md § The amux gate), so writing "unreachable: true" would be a
     liveness answer in a file that outlives the answer. More to the point, a volume that
     sleeps is not a retraction: `retained_unreachable` exists precisely so an offline project
     stays registered, so deleting and recreating the marker on every mount/unmount would flap
     on a fact that says nothing about whether iahp still manages the project.

  5. **YES, THE SERVER CREATES THE LEDGER — once, and only when it is absent.** The marker
     points at a path, and "the first agent to post a block needs it to be writable" is
     answered at the one moment the server can answer it: registration. It is created with
     `O_CREAT|O_EXCL`, so it is idempotent BY CONSTRUCTION rather than by a discipline of
     "only create it if missing" that a future edit could break, and an agent that got there
     first is never clobbered. It is never touched again — which is load-bearing rather than
     tidy: `server_registry.footprint_newest_ns()` counts the ledger's mtime as a durable
     footprint, so a server that re-touched it on every rescan would move the watermark and
     RESURRECT every forgotten project on the next scan. If the repository's common dir is not
     writable, the ledger is reported `refused` and THE MARKER IS STILL WRITTEN: a repo with an
     unwritable `.git` is exactly where the marker is worth most, and the path it names is
     still the path the file belongs at.

THE ONE REFUSAL THAT BLOCKS, and why it is the only one. Writing the marker requires the
project's `git status` to stay clean, and the exclusion is what makes that true, so the
exclusion is written FIRST and a failure to write it STOPS the marker. A marker that cannot
be excluded would dirty a repository the operator never asked to have anything written in it,
which is a defect even when the file is useful — so the order is exclusion, ledger, marker,
and no path through this module leaves a marker behind that `git status` would report.
Everything else (the ledger, the ledger's writability, the marker itself) is advisory: a
refusal is reported in the summary and never raised, because a marker that could not be
written must not fail a rescan — the registry is the fact and the marker is the notice.

See also:
  server_registry.py (in the minion-watch repo (~/src/minion-watch)) - the rows the caller reads and hands in; `has_durable_footprint()` is why the
                                ledger is created once and never re-touched.
  server_routes/projects.py (same repo) - the only caller: `do_rescan()` and `forget_project()`.
  server_config.py (same repo) - ApiError; this module raises nothing at all (see above).
  skills/claim/claim.sh:90-93        - <common>/iahp-claims, the sibling durable footprint.
  skills/pm/SKILL.md:108             - <common>/iahp-pm-coord.md, the ledger the second ask names.
  console/tests/project-marker.mjs (same repo) - the guard: reads every field back off disk and runs
                                `git status` in the project, never trusting a response body.
"""

from __future__ import annotations

import datetime
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

# THE MARKER'S OWN NAMES. Three constants rather than three literals scattered through the
# write, because the exclusion line, the removal and the removal's matcher must agree exactly
# and a literal retyped in each place is how they stop agreeing.
MARKER_DIRNAME = ".iahp"
MARKER_FILENAME = "marker.json"
LEDGER_FILENAME = "iahp-pm-coord.md"
MARKER_VERSION = 1

# WHERE AN AGENT'S LIFECYCLE REQUEST LANDS (E25.3), and why it is HERE rather than beside the
# repository. It is a directory INSIDE `.iahp/` for three reasons, each of which is a cost the
# other two homes charge:
#   - the exclusion is already written for the DIRECTORY, so a request cannot dirty `git status`
#     — which is the one refusal in this module that blocks, and a request that dirtied a
#     repository nobody asked to have anything written in it would be a defect even when it
#     works (E24.2's decision, restated here because this is the second writer under it);
#   - an agent already knows this directory: `skills/AGENTS.md § What to do now` names the marker, so
#     "put the request next to the marker" is one fact the agent already holds;
#   - it is INSIDE the marker's own directory, so the requests and the notice that told the
#     agent about them share one lifetime, and `remove_marker` can take them together below.
# The project's git COMMON dir (where the ledger lives) was the other candidate and was
# rejected: it is not the agent's working directory, so an agent would have to derive a path it
# was never told, and a request nobody can find in its own project is a request nobody writes.
REQUESTS_DIRNAME = "requests"

# THE EXCLUSION PATTERN, AND THE COMMENT THAT MARKS IT AS OURS — ON ITS OWN LINE.
#
# THE COMMENT MUST NOT TRAIL THE PATTERN. Git's ignore syntax reads `#` as a comment only at
# the START of a line, so `.iahp/  # iahp` is one pattern that happens to end in the word
# "iahp": it does not exclude `.iahp/`, and nothing anywhere says so. Measured here before it
# was fixed — the marker was written, the line was in the exclude file, `cat` showed it, and
# `git status` in the worktree still answered `?? .iahp/`. So the comment gets its own line
# above the pattern, where it is a comment and the pattern stays a pattern.
EXCLUDE_COMMENT = "# iahp: this project's marker — added by the iahp server, safe to delete."
EXCLUDE_ENTRY = ".iahp/"

# The two asks, as the operator worded them. They are DATA, not a prompt: the library's entry
# point reads this file and obeys it, so what is asked for can change without an edit to any
# skill (docs/EPICS.md § E24.2 done-means 1 and E24.3 done-means 1).
ASKS: Tuple[str, ...] = (
    "Register this project's daemon with iahp: write a `daemon.json` at the project root and "
    "iahp will list it on its Servers screen, where the operator can start, stop, restart and "
    "inject into it.",
    "Cooperate through the coordination ledger: read the `ledger` path in this file before you "
    "act on this repository, and post or refresh your own block there, so every other worktree "
    "or session on the same codebase can see what you are doing.",
)

# WHY A HUMAN CAN STILL READ IT, since JSON is chosen for machines. One sentence, at the top of
# the file's meaning rather than its bytes: whoever opens this by hand and does not know what
# iahp is gets told what it is and why it is not in git.
NOTE = ("Machine-local. The iahp server writes this because the project is registered with a "
        "local iahp server; it describes that one machine's server on that one port and is not "
        "meant to be committed.")

# THE FIELDS THAT MAY DIFFER WITHOUT A REWRITE. `written_at` says when this CONTENT last
# changed, so it is the one field that must be excluded from the comparison that decides
# whether to write — otherwise every rescan would see a different value and rewrite every
# marker, which is the churn decision 2 exists to prevent.
_VOLATILE = ("written_at", "written_at_epoch")

# `<common dir> -> <absolute path of the exclude file git reads>`. Populated by asking git,
# once per repository, and cached for the process's life.
#
# WHY CACHED, and why that is not a shortcut past git. `git rev-parse --git-path info/exclude`
# costs ~7ms, which over 68 registered projects is half a second added to EVERY rescan to
# re-derive a path that is a property of the common dir — and the common dir IS the registry
# key, so a repository whose answer could differ is a repository with a DIFFERENT KEY and
# therefore a different cache entry. The first rescan asks git for real; the checks after that
# still READ the file every time, so a hand-deleted exclusion line is noticed and repaired on
# the very next rescan rather than being assumed away.
_EXCLUDE_CACHE: Dict[str, Optional[str]] = {}

_GIT_ENV = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}


def _git(*args, cwd=None) -> subprocess.CompletedProcess:
    """A vanished `cwd` is the ordinary unreachable case, never an exception — the same shape
    `server_registry._git` turns it into, so this module never grows a try/except at a call
    site for a fact the registry already models."""
    try:
        return subprocess.run(["git", *args], cwd=cwd, env=_GIT_ENV,
                              capture_output=True, text=True, check=False)
    except OSError:
        return subprocess.CompletedProcess(args, 1, "", "")


# -- what the marker says ----------------------------------------------------

def server_url(port) -> str:
    """The address the marker carries. Loopback, because the server binds loopback only
    (`iahp_server.main()`), so a marker that named anything else would name an address no
    agent on this machine can reach."""
    return f"http://127.0.0.1:{int(port)}"


def ledger_path(common_dir: str) -> str:
    """THE PATH THE MARKER NAMES, and the reason it is the COMMON dir and not the working
    tree. Every worktree of one codebase reads and writes this one file, which is what makes
    it a coordination point rather than a per-seat note — and `skills/pm/SKILL.md:108` already
    resolves it the same way, so the marker and pm cannot name two different ledgers."""
    return str(Path(common_dir) / LEDGER_FILENAME)


def build(server_url_: str, key: str, project_path: str, now: Optional[int] = None) -> Dict:
    """The marker's whole content, as a dict. Pure: it touches no disk, so a reader can see
    every field the marker carries by reading this function and nothing else."""
    ts = int(time.time()) if now is None else int(now)
    stamp = datetime.datetime.fromtimestamp(ts, tz=datetime.timezone.utc)
    return {
        "version": MARKER_VERSION,
        "kind": "iahp.project-marker",
        "written_at": stamp.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "written_at_epoch": ts,
        "server": {
            "url": server_url_,
            "host": "127.0.0.1",
            "port": int(server_url_.rsplit(":", 1)[-1]),
        },
        "project": {
            # The registry's PRIMARY key — the git common dir, the same string `/projects`
            # uses — and the working tree the operator sees. Both are named because they are
            # not interchangeable: routes keyed by `key` 404 on a `path` and vice versa.
            "key": key,
            "path": project_path,
            "name": Path(project_path).name,
        },
        "ledger": ledger_path(key),
        "asks": list(ASKS),
        "note": NOTE,
    }


def _material(doc: Dict) -> Dict:
    return {k: v for k, v in doc.items() if k not in _VOLATILE}


def material_equal(existing: Optional[Dict], proposed: Dict) -> bool:
    """The whole of decision 2, in one comparison. An unreadable or non-JSON marker is NOT
    equal to anything, so a corrupted file is rewritten rather than trusted."""
    if not isinstance(existing, dict):
        return False
    return _material(existing) == _material(proposed)


# -- reading and writing the file --------------------------------------------

def marker_dir(project_path: str) -> Path:
    return Path(project_path) / MARKER_DIRNAME


def marker_file(project_path: str) -> Path:
    return marker_dir(project_path) / MARKER_FILENAME


def request_dir(project_path: str) -> Path:
    """Where this project's agent-written lifecycle requests live. See `REQUESTS_DIRNAME`."""
    return marker_dir(project_path) / REQUESTS_DIRNAME


def read_marker(project_path: str) -> Optional[Dict]:
    try:
        with open(marker_file(project_path)) as fh:
            doc = json.load(fh)
    except (OSError, ValueError):
        return None
    return doc if isinstance(doc, dict) else None


def _write_json_atomic(path: Path, doc: Dict) -> Tuple[bool, str]:
    """tmp in the SAME directory, then os.replace — so a reader never sees a half-written
    marker, and so the temporary file never appears in the project root (a marker that
    flickers a `.iahp/marker.json.tmp` into an operator's `ls` is the litter this design
    exists to avoid)."""
    tmp = path.with_name(path.name + ".tmp")
    payload = json.dumps(doc, indent=1, sort_keys=True) + "\n"
    try:
        with open(tmp, "w") as fh:
            fh.write(payload)
        os.replace(tmp, path)
    except OSError as exc:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        return False, f"could not write {path}: {exc}"
    return True, "written"


# -- the exclusion: written FIRST, and a failure here stops the marker --------

def exclude_path(common_dir: str, project_path: str) -> Optional[str]:
    """`git rev-parse --git-path info/exclude`, resolved to an absolute path.

    ASK GIT RATHER THAN CONSTRUCT `<common>/info/exclude`, even though the construction is
    almost certainly right. This is the resolution the task names, it is what a linked
    worktree gets (its `.git` is a FILE, and the answer is still the COMMON dir's exclude —
    verified by `git rev-parse --path-format=absolute --git-path info/exclude` in both a
    primary checkout and a linked worktree), and asking is how a repository that puts its
    git dir somewhere else stays correct without a second implementation of where that is.
    `--path-format=absolute` is what makes ONE form work in both cases: without it a primary
    checkout answers a path relative to the cwd and the two callers would need two rules.
    """
    if common_dir in _EXCLUDE_CACHE:
        return _EXCLUDE_CACHE[common_dir]
    out = _git("rev-parse", "--path-format=absolute", "--git-path", "info/exclude", cwd=project_path)
    answer = out.stdout.strip() if out.returncode == 0 and out.stdout.strip() else None
    _EXCLUDE_CACHE[common_dir] = answer
    return answer


def _excluded_lines(text: str) -> bool:
    return any(ln.strip() == EXCLUDE_ENTRY for ln in text.splitlines())


def ensure_excluded(common_dir: str, project_path: str) -> Tuple[bool, str]:
    """Add our line to the exclude file git actually reads, if it is not already there.

    **The project's tracked `.gitignore` is never touched, and never asked to be.** A line in
    `.gitignore` is a change to a file the operator reviews, commits and shares with their
    team; `info/exclude` is per-machine, per-clone bookkeeping that git itself created and
    nobody diffs. That asymmetry is the whole reason the exclusion goes where it goes.

    A symlinked exclude file is REFUSED rather than followed: the point of writing there is
    that it affects only this clone, and a symlink is a way for that to quietly not be true.
    """
    excl = exclude_path(common_dir, project_path)
    if excl is None:
        return False, "git would not name an exclude file for this path"
    p = Path(excl)
    if p.is_symlink():
        return False, f"{excl} is a symlink; refusing to follow it out of this clone"
    try:
        text = p.read_text() if p.exists() else ""
    except OSError as exc:
        return False, f"could not read {excl}: {exc}"
    if _excluded_lines(text):
        return True, "already excluded"
    sep = "" if (text == "" or text.endswith("\n")) else "\n"
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, "a") as fh:
            fh.write(f"{sep}{EXCLUDE_COMMENT}\n{EXCLUDE_ENTRY}\n")
    except OSError as exc:
        return False, f"could not write {excl}: {exc}"
    return True, "exclusion added"


def unexclude(common_dir: str, project_path: str) -> Tuple[bool, str]:
    """Remove OUR line and nothing else. Byte-identical match on OUR two strings, so a
    hand-written `.iahp/` pattern in the same file and every other line in it survive — this
    deletes what the server wrote and nothing a person owns."""
    excl = exclude_path(common_dir, project_path)
    if excl is None:
        return False, "git would not name an exclude file for this path"
    p = Path(excl)
    if p.is_symlink() or not p.exists():
        return False, "no exclude file to edit"
    try:
        lines = p.read_text().splitlines(keepends=True)
    except OSError as exc:
        return False, f"could not read {excl}: {exc}"
    kept = [ln for ln in lines
            if ln.strip() not in (EXCLUDE_ENTRY, EXCLUDE_COMMENT)]
    if len(kept) == len(lines):
        return True, "our line was not there"
    try:
        with open(p, "w") as fh:
            fh.writelines(kept)
    except OSError as exc:
        return False, f"could not write {excl}: {exc}"
    return True, "exclusion removed"


# -- the ledger: created ONCE, never touched again ---------------------------

_LEDGER_HEADER = f"""# iahp coordination ledger

One file per repository, at `{LEDGER_FILENAME}` in the git COMMON dir, so every worktree and
every session on this codebase reads and writes the same one.

Read the blocks below before you act on this repository, and post or refresh your own block
when you start, change or finish something another session would need to know about. One
block per session: a heading naming the session, then what it is doing, what it has touched
and what it is handing on.

This file is written once by the iahp server, when the project is registered. Nothing in
iahp rewrites it after that.
"""


def ensure_ledger(common_dir: str) -> Tuple[str, str]:
    """`created`, `exists` or `refused`, plus a reason.

    `O_CREAT|O_EXCL` IS THE IDEMPOTENCE. The alternative — stat, then create — is two steps
    where the second can race, and a marker writer that re-created the ledger on every rescan
    would move its mtime, which `server_registry.footprint_newest_ns()` counts as a durable
    footprint, so every forgotten project would come back on the next scan. With O_EXCL the
    file is created at most once by anyone, ever, and a ledger an agent or pm got to first is
    never clobbered.

    It also makes the symlink question moot in the right direction: O_EXCL fails when the path
    exists AT ALL, dangling link or not, so there is no branch here that can write through one.
    """
    p = Path(common_dir) / LEDGER_FILENAME
    try:
        fd = os.open(str(p), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
    except FileExistsError:
        return "exists", "the ledger is already there"
    except OSError as exc:
        return "refused", f"could not create {p}: {exc}"
    try:
        with os.fdopen(fd, "w") as fh:
            fh.write(_LEDGER_HEADER)
    except OSError as exc:
        return "refused", f"could not write {p}: {exc}"
    return "created", str(p)


# -- the marker itself -------------------------------------------------------

def _requests_are_ours(requests: Path) -> bool:
    """Whether `requests/` holds nothing but request files — the test before deleting it.

    **STOP AT THE DOOR, STILL.** A symlink is refused rather than followed, a nested directory
    is refused rather than recursed into, and anything that is not a `.json` file is somebody
    else's and is left where it is. Those are the same three refusals `_remove_marker_files`
    applies to the marker itself, for the same reason: this function deletes what iahp wrote and
    nothing a person owns."""
    if requests.is_symlink() or not requests.is_dir():
        return False
    try:
        entries = list(requests.iterdir())
    except OSError:
        return False
    return all(e.is_file() and not e.is_symlink() and e.suffix == ".json" for e in entries)


def _remove_marker_files(project_path: str, with_requests: bool = False) -> Tuple[bool, str]:
    """Delete `marker.json` and the directory we made, never anything else. `rmdir` rather
    than `rmtree`: a `.iahp/` that holds anything we did not put there belongs to somebody,
    and we stop at the door rather than empty it.

    `with_requests` is set by exactly one caller — `remove_marker`, the project forget — and it
    is a separate step rather than a `rmtree` because the two have DIFFERENT LIFETIMES. A
    refused marker write must not destroy an agent's requests: the requests outlive the write
    that failed, and the marker coming back does not invalidate them. A forgotten project's
    requests are the opposite: the row that justified them is gone, so nothing can ever act on
    one again, and leaving them behind would leave a `.iahp/` that could never be emptied —
    which is the exact defect E24.2's decision 3 exists to prevent, in a directory the marker
    itself owns."""
    f = marker_file(project_path)
    d = marker_dir(project_path)
    try:
        if f.is_symlink():
            return False, f"{f} is a symlink; refusing to follow it"
        if f.exists():
            f.unlink()
        if with_requests:
            reqs = request_dir(project_path)
            if reqs.exists() and _requests_are_ours(reqs):
                for entry in sorted(reqs.iterdir()):
                    entry.unlink()
                reqs.rmdir()
        if d.is_symlink():
            return False, f"{d} is a symlink; refusing to follow it"
        if d.exists():
            try:
                d.rmdir()          # fails when non-empty, which is the answer we want
            except OSError as exc:
                return False, f"left {d} in place ({exc})"
    except OSError as exc:
        return False, f"could not remove the marker under {project_path}: {exc}"
    return True, "removed"


def _write_one(common_dir: str, project_path: str, url: str) -> Dict:
    """One project's whole sync. Returns a row for the summary; never raises.

    THE ORDER IS THE CONSTRAINT. exclusion → ledger → marker. The exclusion is the only step
    whose failure stops the next one, because the marker exists to be noticed, not to be
    tidy, and a notice that dirties the repository it is delivered into is a defect.
    """
    row = {"key": common_dir, "path": project_path}
    proposed = build(url, common_dir, project_path)
    d = marker_dir(project_path)

    # A `.iahp/` that is a symlink is a way out of the project, and a `.iahp/` that is a plain
    # file is somebody's file. Both are refused, before anything is opened.
    if d.is_symlink():
        row.update(state="refused", reason=f"{d} is a symlink; refusing to follow it")
        return row
    if d.exists() and not d.is_dir():
        row.update(state="refused", reason=f"{d} exists and is not a directory")
        return row
    if marker_file(project_path).is_symlink():
        row.update(state="refused", reason=f"{marker_file(project_path)} is a symlink")
        return row

    existing = read_marker(project_path)

    if material_equal(existing, proposed):
        # Nothing changed, so the marker is not rewritten and its mtime does not move. The
        # exclusion is still CHECKED every pass — an assumption that a line we wrote once is
        # still there is exactly the assumption that lets a repository go dirty without
        # anybody deciding to dirty it.
        ok, reason = ensure_excluded(common_dir, project_path)
        if ok:
            row.update(state="unchanged")
            return row
        _remove_marker_files(project_path)   # would have dirtied git status; do not leave it
        row.update(state="refused", reason=f"{reason} — and the marker it was keeping clean was removed")
        return row

    ok, reason = ensure_excluded(common_dir, project_path)
    if not ok:
        row.update(state="refused", reason=f"{reason} — not writing a marker that would dirty git status")
        return row

    ledger_state, ledger_reason = ensure_ledger(common_dir)
    try:
        d.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        unexclude(common_dir, project_path)     # leave no exclude line for a marker that never landed
        row.update(state="refused", reason=f"could not create {d}: {exc}", ledger=ledger_state)
        return row

    ok, write_reason = _write_json_atomic(marker_file(project_path), proposed)
    if not ok:
        _remove_marker_files(project_path)
        unexclude(common_dir, project_path)
        row.update(state="refused", reason=write_reason, ledger=ledger_state)
        return row

    row.update(state="written", ledger=ledger_state, ledger_reason=ledger_reason)
    return row


# -- the two entry points the routes call ------------------------------------

def sync_registered(entries: Dict, url: str) -> Dict:
    """Every REACHABLE row in the registry cache gets a marker current with this server.

    `entries` IS THE CACHE'S `entries` MAPPING, read by the caller. This module is the
    library's and the registry is the desktop's, and the library may not import the desktop
    (its spec, in the minion-watch repo (~/src/minion-watch)) — so the one read that needs `server_registry` happens in
    `server_routes/projects.py` there, and this function only writes markers.

    One pass over the whole registry rather than only over `result["registered"]`, and that is
    a decision: `registered` is what THIS scan added, while the refresh a restart needs is
    every row whose address has moved since the last server. A row that was already in the
    cache and whose content is unchanged costs one small file read and one JSON parse and
    writes nothing, so the whole pass is cheap even at the operator's 68 projects.

    NEVER RAISES. A refused marker is a row in the summary; a rescan that failed because a
    project directory is read-only would be the registry losing a fact because a notice
    could not be delivered.
    """
    written, unchanged, unreachable, refused = [], [], [], []
    for common in sorted(entries):
        entry = entries[common] or {}
        path = entry.get("path")
        if not path or not os.path.isdir(path):
            # Decision 4. No marker, and no removal: a project that is merely offline is
            # still registered, and its existing marker is still true.
            unreachable.append({"key": common, "path": path})
            continue
        row = _write_one(common, path, url)
        # An unknown state would be a bug in _write_one, not a state to swallow: name it.
        bucket = {"written": written, "unchanged": unchanged, "refused": refused}.get(row["state"])
        if bucket is None:
            refused.append({"key": common, "path": path, "reason": f"unknown state {row['state']!r}"})
        else:
            bucket.append(row)
    return {"written": written, "unchanged": unchanged,
            "unreachable": unreachable, "refused": refused}


def remove_marker(key: str, project_path: Optional[str]) -> Dict:
    """Take the marker away when the ROW leaves the registry — `POST /projects/<key>/forget`.

    `project_path` IS PASSED IN rather than read from the registry, and the reason is a
    measured bug: this originally took `(cache_path, key)` and looked the row up itself, which
    is correct exactly as long as the row is still there — and by the time a forget calls it,
    `server_registry.forget()` has already popped it. So the lookup always missed, every
    removal returned "not removed", and the marker outlived the row that justified it — the
    exact defect `docs/EPICS.md § E24.2` done-means 3 calls worse than no marker. The caller
    therefore reads the row BEFORE forgetting and hands the working tree over; a function whose
    input it cannot verify is a function whose caller has to.

    A path that is not there is not an error: there is no working tree to clean, and the row is
    gone either way.
    """
    if not project_path or not os.path.isdir(project_path):
        return {"key": key, "removed": False,
                "reason": "the working tree is not there; nothing on disk to take back"}
    if marker_dir(project_path).exists() or marker_file(project_path).exists():
        ok, reason = _remove_marker_files(project_path, with_requests=True)
        if not ok:
            return {"key": key, "removed": False, "reason": reason}
    unexclude(key, project_path)
    return {"key": key, "removed": True, "reason": "the marker and its exclusion are gone"}