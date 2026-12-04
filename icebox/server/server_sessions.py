#!/usr/bin/env python3
"""server_sessions — the pure-logic half of E15.4: inventory the tmux sessions that are
iahp-engaged, read their liveness fresh every time, start and rename sessions, and gate the
one destructive verb (terminate) behind the same question /reap asks.

WHAT A SESSION IS, since this module decides what exists. A session is THE TOP-LEVEL AGENT
running in its own tmux — nothing else is a session, and nothing that is a session is
anything other than that. How many background agents it orchestrates is not part of the
definition: a top-level agent that has fanned out six subagents is ONE session, because its
subagents are work it is doing, not sessions it is running. **Every agent working on a
project originates from a session**, which is the invariant the old noun hid — a
parent fanning out six subagents read as one entry and nothing said that was intended.

SO EVERY COUNT DERIVED FROM `inventory()` COUNTS TOP-LEVEL AGENTS ONLY. A caller that wants
"how many agents are running" has to ask its subagents, and nothing here will answer it.

This module was already named `Session` in code and `seat` in prose; 2026-10-15 made the
prose match the code. `seat` still means a git WORKTREE elsewhere in this library (reap, pm,
sync, park, claim) and those two never shared a sentence.

The amux lesson this module is built to not repeat (docs/EPICS.md § "The amux gate"):
`amux-rs workers list` reported empty while a worker ran, and `running: true` for a pane
that died at launch. A cached liveness bit is worse than no answer because it arrives with
authority. So every liveness-shaped read here goes to tmux (or the OS process table) on
every call — nothing in this module stores a "last known running" bit anywhere, and
inventory()/liveness()/terminate_check() each shell out to `tmux` themselves rather than
share a snapshot a caller might hold onto past its freshness.

"iahp-engaged" is defined by what is TRUE of a session, not by how it was named: a live
process whose cwd resolves, via tmux's own panes, inside one of the caller's managed
roots. `rtmux`/`tm`/`rtm` (dotfiles `shell.aliases`) are how sessions are started today; this
module inventories whatever exists, including a session nothing here ever heard of.

A finding worth recording because it is the whole reason § cwd resolution reads panes and
not sessions: tmux's own `#{session_path}` is the directory a session was CREATED in and
goes stale the moment a pane `cd`s elsewhere — measured on this machine, a session whose
every pane now sits in `.../iahp-private/.claude/worktrees/iahp-private-2` still reports
`session_path` as `/Users/user/src/iahp-private`, the directory it was born in. Only
`pane_current_path`, read per pane, is live.

A second finding, this one about `start()`: `tmux new-session -c <dir>` does NOT fail when
`<dir>` does not exist — measured on this machine, it silently falls back to `$HOME` and
reports exit 0. A `start()` that trusted that exit code would create a session that LOOKS
started and sits outside every managed root, with no error anywhere. `start_check()`
stats `cwd` itself before asking tmux for exactly this reason.

`start()` creates a bare `tmux new-session`, never by shelling into dotfiles
`shell.aliases`' `rtmux`/`tm`/`rtm`: those are interactive zsh functions (`emulate -L zsh`)
carrying SSH-host resolution, per-host tab colour memory and remote directory-memory —
convenience for a human's terminal, not session substance, and not something a stdlib-only
local server should depend on (docs/internal/E15-server-design.md § 1) or could even run
headless. docs/EPICS.md § E15.4 itself draws this line: "the server inventories them rather
than replacing that" — inventory() already treats an alias-started session and a
server-started session identically (both are just a live process whose cwd matches), so there
is no second class of session at the layer this module operates on; only the tab-colour/title
layer is missing, and nothing here needs it.

`start_command()` is the only creator that names a process. It takes one command token
and does not add that argument to `start()`, which stays the empty session.

`rename()`'s identity note, load-bearing for E15.5's ledger: a tmux session NAME is the one
thing rename() changes, which makes it the wrong handle for a durable session identity — it is
reusable the moment it is given up, and nothing ties a later session claiming the same name
back to this one. What DOES survive a rename, untouched: the pid, the cwd, and every
pane/window under it — `rename-session` touches tmux's name table only. A caller needing an
identity that survives a rename must key on the resolved cwd (or the git common dir beneath
it), never on the name — exactly why inventory()'s own matching is cwd-based, not
name-based.

See also:
  docs/EPICS.md § E15.4             - the spec: inventory, start/rename, terminate's gate,
                                       the three machine-state proofs this module satisfies.
  docs/internal/E15-server-design.md §§ 1-2 - stdlib-only / 3.9 floor, flat _shared/,
                                       underscore-vs-hyphen naming this file follows.
  _shared/park-marker.sh            - the park-marker gate terminate_check() consults.
  _shared/classify-dirty.sh         - tracked-vs-ignored-dirt classifier terminate_check()
                                       consults rather than re-deriving.
  iahp-desktop/server/server_reap.py            - the sibling pure-logic module for E15.6; same
                                       "relay/gate, never re-derive" discipline.
  iahp-desktop/tests/test-server-sessions.sh   - this module's suite.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Dict, Iterable, List, NamedTuple, Optional, Tuple, Union

# The library's scripts stay in _shared/ (docs/specs/iahp-desktop.md § 0); this module is
# in iahp-desktop/server/, so the library is two directories up, not beside it.
_SHARED_DIR = Path(__file__).resolve().parents[2] / "_shared"
_PARK_MARKER_SH = _SHARED_DIR / "park-marker.sh"
_CLASSIFY_DIRTY_SH = _SHARED_DIR / "classify-dirty.sh"

StrPath = Union[str, "os.PathLike[str]"]


class Pane(NamedTuple):
    """One pane row, read fresh from `tmux list-panes -a`. Nothing here is ever cached."""
    session: str
    window_index: str
    pane_index: str
    pid: int
    cwd: str
    dead: bool
    active: bool
    session_created: int


class Session(NamedTuple):
    """One tmux session with at least one pane inside a managed root. `cwd` is the
    representative pane's (active window's active pane, else the first); `panes` carries
    every pane so a caller can see a multi-window spread. `created` is informational only
    — never part of a liveness decision."""
    name: str
    cwd: str
    panes: Tuple[Pane, ...]
    created: int


class Liveness(NamedTuple):
    """liveness()'s answer, always freshly read. `exists` is `tmux has-session`; `pane_alive`
    is a fresh OS-level process check on the resolved pane's pid, `None` only when `exists`
    is False (no pane to ask). `reason` is prose for a human, never parsed by a caller."""
    exists: bool
    pane_alive: Optional[bool]
    reason: str


class Refusal(NamedTuple):
    """The shared gate answer for start_check()/rename_check()/terminate_check(). Never a
    bare bool — `reason` is why, `evidence` is whatever was actually read (classify-dirty.sh
    rows, a park-marker summary, a conflicting pane row) so a caller can print back exactly
    what produced the verdict rather than a re-derived guess. Most callers leave `evidence`
    empty — it is populated only by the checks that have something machine-read to show."""
    allowed: bool
    reason: str
    evidence: Tuple[str, ...] = ()


class TerminateResult(NamedTuple):
    """terminate()'s answer: what it actually did. `terminated` is False whenever
    terminate_check() refused — the reason is carried through unchanged."""
    terminated: bool
    session: str
    reason: str


class StartResult(NamedTuple):
    """start()'s answer: what it actually did. `started` is False whenever start_check()
    refused — the reason is carried through unchanged."""
    started: bool
    session: str
    reason: str


class RenameResult(NamedTuple):
    """rename()'s answer: what it actually did. `renamed` is False whenever rename_check()
    refused — the reason is carried through unchanged. `old`/`new` are echoed back rather
    than assumed, so a caller never has to re-derive which name is now live."""
    renamed: bool
    old: str
    new: str
    reason: str


class TmuxUnavailable(RuntimeError):
    """tmux itself could not be asked — binary missing, call timed out, or an unparseable
    response. Distinct from an ordinary "no such session" / "no server running" result,
    which is a normal, meaningful answer and never raises."""


# Order matters: it is the exact order _parse_pane_line splits on. One list shared by the
# format-string builder and the parser so the two can never drift apart.
_PANE_FIELDS = (
    "session_name",
    "window_index",
    "pane_index",
    "pane_pid",
    "pane_current_path",
    "pane_dead",
    "window_active",
    "pane_active",
    "session_created",
)


def _run_tmux(args: List[str], timeout: float = 5.0) -> "subprocess.CompletedProcess[str]":
    """Run one tmux subcommand and hand back the raw CompletedProcess — callers decide what
    a nonzero exit means (often "no such session", a normal answer, never raised here).
    Only a missing binary or a hang raises, because those are not answers at all."""
    try:
        return subprocess.run(
            ["tmux", *args], capture_output=True, text=True, timeout=timeout
        )
    except FileNotFoundError as exc:
        raise TmuxUnavailable(f"tmux is not on PATH: {exc}") from exc
    except subprocess.TimeoutExpired as exc:
        raise TmuxUnavailable(
            f"tmux {' '.join(args)} timed out after {timeout}s"
        ) from exc


def list_panes() -> List[Pane]:
    """Every pane on the machine, read fresh from `tmux list-panes -a`. The one place this
    module talks to tmux's pane table; every other function composes this.

    Resolving cwd here (`pane_current_path`) rather than from `#{session_path}` is the
    module's central decision — see the module docstring for the measured staleness that
    made that the wrong field."""
    fmt = "\t".join(f"#{{{f}}}" for f in _PANE_FIELDS)
    proc = _run_tmux(["list-panes", "-a", "-F", fmt])
    if proc.returncode != 0:
        stderr = (proc.stderr or "").strip().lower()
        # No tmux server running at all is a population of zero sessions, not an error —
        # a fresh machine or one between server restarts must inventory as empty, not raise.
        if "no server running" in stderr or "no such file or directory" in stderr:
            return []
        raise TmuxUnavailable(
            f"tmux list-panes -a failed: {proc.stderr.strip() or '(no stderr)'}"
        )
    panes: List[Pane] = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        fields = line.split("\t")
        if len(fields) != len(_PANE_FIELDS):
            raise TmuxUnavailable(f"unexpected tmux list-panes row shape: {line!r}")
        row: Dict[str, str] = dict(zip(_PANE_FIELDS, fields))
        panes.append(
            Pane(
                session=row["session_name"],
                window_index=row["window_index"],
                pane_index=row["pane_index"],
                pid=int(row["pane_pid"]),
                cwd=row["pane_current_path"],
                dead=row["pane_dead"] == "1",
                active=(row["window_active"] == "1" and row["pane_active"] == "1"),
                session_created=int(row["session_created"]),
            )
        )
    return panes


def _representative(panes: List[Pane]) -> Pane:
    """The pane that stands in for the whole session when one cwd must be picked: the
    active window's active pane, else whichever pane tmux listed first."""
    for p in panes:
        if p.active:
            return p
    return panes[0]


def _group_into_sessions(panes: List[Pane]) -> List[Session]:
    order: List[str] = []
    by_session: Dict[str, List[Pane]] = {}
    for p in panes:
        if p.session not in by_session:
            by_session[p.session] = []
            order.append(p.session)
        by_session[p.session].append(p)
    sessions: List[Session] = []
    for name in order:
        ps = tuple(by_session[name])
        rep = _representative(list(ps))
        sessions.append(Session(name=name, cwd=rep.cwd, panes=ps, created=rep.session_created))
    return sessions


def _is_within(path: Path, root: Path) -> bool:
    """True iff `path` is `root` or a descendant of it — never a string prefix test, which
    would let `~/src/iahp` match `~/src/iahp-private` (and in this repo's own inventory,
    `~/src/iahp` really does sit beside `~/src/iahp-private`)."""
    try:
        resolved = path.resolve()
    except OSError:
        resolved = path
    try:
        resolved.relative_to(root)
        return True
    except ValueError:
        return False


def inventory(managed_roots: Iterable[StrPath]) -> List[Session]:
    """Every live tmux session with at least one pane whose cwd is inside one of
    `managed_roots`. Resolves cwd from tmux's own panes, every call — never from a naming
    convention, and never from a list this module or a caller kept from a previous call.

    A session qualifies if ANY pane's cwd is inside ANY managed root — a multi-window session
    with one window elsewhere is still an iahp-engaged session, because each pane is its own
    live process and "a live process whose cwd is inside a managed project" (docs/EPICS.md
    § E15.4) does not require every pane to agree."""
    roots = [Path(r).resolve() for r in managed_roots]
    if not roots:
        return []
    sessions = _group_into_sessions(list_panes())
    return [
        s
        for s in sessions
        if any(_pane_is_engaged(p.cwd, roots) for p in s.panes)
    ]


def observe() -> List[Session]:
    """Every live tmux session, whether or not it is inside a managed root.

    The dashboard reads this. `inventory()` does not grow to match it: send treats
    membership in `inventory()` as permission to inject, and a session outside every
    managed root is the case that permission exists to refuse."""
    return _group_into_sessions(list_panes())


def _pane_is_engaged(cwd: str, roots: List[Path]) -> bool:
    """Is this pane inside a managed root — asking git when the answer is not a path prefix?

    E20.5, measured 2026-12-13 on a 24-repo fleet: 8 live sessions, every one inside a LINKED
    WORKTREE, and `/sessions` reported **zero**. A linked worktree's path does not start with its
    repo's — the worktree lives BESIDE the repo — so `_is_within` said no, and **the session was
    filtered out of `inventory()` before any caller could attribute it.** Everything downstream
    (`_keys_for_cwd`, Home's session count, `E20.2`'s A2) was correct about a session that had
    already been dropped.

    **So the fix belongs HERE, not in the route.** A route that attributes sessions perfectly still
    reports nothing, because this list is what it was given. `E20.2` closed the same defect one
    layer out and the fleet found the residue, which is what this comment exists to prevent being
    rediscovered a third time.

    Rule 1 is the path test, unchanged. Rule 2 asks git once per pane that fails it — the pane's
    `git rev-parse --git-common-dir`, which for a worktree resolves to its OWN repo's common
    directory, and that is inside a managed root.
    """
    if not cwd:
        return False
    for root in roots:
        if _is_within(Path(cwd), root):
            return True
    try:
        proc = subprocess.run(
            ["git", "-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"],
            capture_output=True, text=True, timeout=5,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return False
        common = Path(proc.stdout.strip())
    except Exception:
        return False
    return any(_is_within(common, root) for root in roots)


def _pid_alive(pid: int) -> bool:
    """A fresh OS-level check — the "pane's process" half of liveness(), independent of
    whatever tmux itself believes (`pane_dead`). Checked in addition to, not instead of,
    `pane_dead`: tmux's flag can be stale for a brief window right at process exit, and the
    OS table is the ground truth neither this module nor tmux gets to cache."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        # Exists, owned by someone else — still a running process.
        return True
    except OSError:
        return False
    return True


def liveness(session: str) -> Liveness:
    """Read `session`'s liveness from the machine, right now. `exists` is `tmux has-session`.
    `pane_alive` folds together tmux's own `pane_dead` flag and a fresh `kill(pid, 0)` on
    the representative pane's pid — either one saying "dead" is enough, because the amux
    failure mode this module exists to avoid was trusting a single stale-capable source.

    Never consults anything this module or its caller may have cached about `session`
    previously — every call re-runs `has-session` and re-lists panes."""
    proc = _run_tmux(["has-session", "-t", session])
    if proc.returncode != 0:
        return Liveness(exists=False, pane_alive=None, reason="tmux has-session: no such session")

    panes = [p for p in list_panes() if p.session == session]
    if not panes:
        return Liveness(
            exists=True,
            pane_alive=None,
            reason="session exists but tmux reported no panes for it",
        )
    rep = _representative(panes)
    os_alive = _pid_alive(rep.pid)
    if rep.dead or not os_alive:
        return Liveness(
            exists=True,
            pane_alive=False,
            reason=(
                f"pane pid {rep.pid} is not running "
                f"(tmux pane_dead={rep.dead}, os process alive={os_alive})"
            ),
        )
    return Liveness(exists=True, pane_alive=True, reason=f"pane pid {rep.pid} is running")


def _git_dir(path: Path) -> Optional[str]:
    """`git -C path rev-parse --git-dir`, or None when `path` is not inside a git worktree
    at all — in which case there is no tracked state for terminate_check() to protect."""
    proc = subprocess.run(
        ["git", "-C", str(path), "rev-parse", "--git-dir"],
        capture_output=True,
        text=True,
        timeout=5,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _park_marker_summary(path: Path) -> Optional[str]:
    """Shell into `_shared/park-marker.sh` and ask it, in `path`, whether this session is
    parked — never re-derives the marker format. Returns the one-line summary
    (`park_marker_summary`) when parked, else None. `park-marker.sh` is written to be
    sourced, not executed, so this sources it inside a throwaway bash -c."""
    proc = subprocess.run(
        [
            "bash",
            "-c",
            'cd "$1" && . "$2" && park_marker_present && park_marker_summary',
            "server_sessions",
            str(path),
            str(_PARK_MARKER_SH),
        ],
        capture_output=True,
        text=True,
        timeout=5,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _classify_dirty(path: Path) -> Tuple[Tuple[str, ...], bool]:
    """Shell into `_shared/classify-dirty.sh --repo path` and relay its rows verbatim —
    never re-derives "is this dirt tracked or ignored", which is exactly what that script
    exists to settle. Returns (rows, could_not_verify): `could_not_verify` is True only on
    the script's exit 3 (not a repo / no target ref); rows is every TAB-row it printed,
    regardless of its own stale/novel/unknown verdict per row, because terminate_check()'s
    question is "is there tracked dirt at all", not "is it recoverable"."""
    proc = subprocess.run(
        [str(_CLASSIFY_DIRTY_SH), "--repo", str(path)],
        capture_output=True,
        text=True,
        timeout=10,
    )
    rows = tuple(line for line in proc.stdout.splitlines() if line.strip())
    could_not_verify = proc.returncode == 3
    return rows, could_not_verify


def terminate_check(session: str) -> Refusal:
    """The gate. Refuses when `session`'s session — any of its panes' distinct cwds that
    resolve to a git worktree — carries a park marker or holds tracked, uncommitted dirt.
    Gitignored build output never counts: classify-dirty.sh's rows come from `git status
    --porcelain`, which already excludes ignored paths, so a nonempty row set is tracked
    dirt by construction, never a build artifact.

    Checks every distinct pane cwd in the session, not just the representative one — a
    multi-window session with dirty work in a second window is still a session terminate must
    not destroy. First refusal found wins; evidence carries exactly what was read."""
    proc = _run_tmux(["has-session", "-t", session])
    if proc.returncode != 0:
        return Refusal(allowed=False, reason="no such session", evidence=())

    panes = [p for p in list_panes() if p.session == session]
    if not panes:
        return Refusal(
            allowed=True,
            reason="session exists but tmux reported no panes; nothing to protect",
            evidence=(),
        )

    seen: set = set()
    cwds: List[str] = []
    for p in panes:
        if p.cwd and p.cwd not in seen:
            seen.add(p.cwd)
            cwds.append(p.cwd)

    for cwd in cwds:
        path = Path(cwd)
        if _git_dir(path) is None:
            continue  # not a git worktree: no tracked state this gate protects
        marker = _park_marker_summary(path)
        if marker is not None:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: session is parked — {marker}",
                evidence=(marker,),
            )
        rows, could_not_verify = _classify_dirty(path)
        if could_not_verify:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: could not verify git state — refusing rather than guessing",
                evidence=rows,
            )
        if rows:
            return Refusal(
                allowed=False,
                reason=f"{cwd}: {len(rows)} tracked path(s) are dirty",
                evidence=rows,
            )

    return Refusal(
        allowed=True,
        reason="no park marker and no tracked dirt in any pane's worktree",
        evidence=(),
    )


def terminate(session: str) -> TerminateResult:
    """Kill `session` only after terminate_check() passes. Never calls `tmux kill-session`
    otherwise — the check runs first, unconditionally, every time."""
    check = terminate_check(session)
    if not check.allowed:
        return TerminateResult(terminated=False, session=session, reason=check.reason)
    proc = _run_tmux(["kill-session", "-t", session])
    if proc.returncode != 0:
        return TerminateResult(
            terminated=False,
            session=session,
            reason=f"tmux kill-session failed: {proc.stderr.strip() or '(no stderr)'}",
        )
    return TerminateResult(terminated=True, session=session, reason="killed")


def start_check(name: str, cwd: StrPath) -> Refusal:
    """The gate for start(). Refuses when:
      - `cwd` is not a real, existing directory — checked here because `tmux new-session -c
        <dir>` does NOT fail on a missing directory; measured on this machine it silently
        falls back to `$HOME` and exits 0, which would otherwise create a session that looks
        started and sits outside every managed root with no error anywhere.
      - `name` already names a live session — start() creates a NEW session; it never attaches
        to or repurposes an existing one (tmux itself would refuse this too, but the refusal
        comes back structured here rather than as raw tmux stderr).
      - `cwd`, resolved, is already another live session's pane cwd — two sessions pointed at
        the exact same directory is not destructive (nothing here is lost by proceeding
        anyway), but it is a cheap, real confusion this module can catch before creating a
        second one.
    Not consulted at all: git state, park markers. Starting loses no tracked work, so this
    gate asks none of terminate_check()'s questions."""
    path = Path(cwd)
    if not path.is_dir():
        return Refusal(allowed=False, reason=f"{cwd} is not a directory", evidence=())

    proc = _run_tmux(["has-session", "-t", name])
    if proc.returncode == 0:
        return Refusal(allowed=False, reason=f"a session named {name!r} already exists", evidence=())

    target = path.resolve()
    for p in list_panes():
        try:
            same = Path(p.cwd).resolve() == target
        except OSError:
            same = p.cwd == str(target)
        if same:
            return Refusal(
                allowed=False,
                reason=f"session {p.session!r} already has a live pane in {target}",
                evidence=(f"{p.session}\t{p.cwd}",),
            )

    return Refusal(allowed=True, reason="name is free and the directory holds no live session", evidence=())


def start(name: str, cwd: StrPath) -> StartResult:
    """Create a bare tmux session named `name` in `cwd`, only after start_check() passes.
    Deliberately NOT a call into dotfiles `shell.aliases`' `rtmux`/`tm`/`rtm` — see the
    module docstring for why those are the wrong layer for a headless server to depend on.
    inventory() treats whatever this creates exactly like an alias-started session: both are
    just a live process whose cwd matches, which is the whole point of defining
    "iahp-engaged" by what is true of a session rather than how it was started."""
    check = start_check(name, cwd)
    if not check.allowed:
        return StartResult(started=False, session=name, reason=check.reason)
    proc = _run_tmux(["new-session", "-d", "-s", name, "-c", str(cwd)])
    if proc.returncode != 0:
        return StartResult(
            started=False,
            session=name,
            reason=f"tmux new-session failed: {proc.stderr.strip() or '(no stderr)'}",
        )
    return StartResult(started=True, session=name, reason="created")


# One argv token. A shell string is refused: tmux would not be the thing parsing it,
# but a space or a metacharacter is how a selected "agent" becomes more than the
# command the operator named. Leading "-" is a tmux flag, not a command.
_COMMAND_TOKEN_CHARS = frozenset(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_./:+@-"
)


def command_token_ok(command: str) -> bool:
    """True when `command` is a single executable token, never a shell line."""
    if not isinstance(command, str) or not command or len(command) > 256:
        return False
    if command.startswith("-") or command in (".", ".."):
        return False
    if any(ch not in _COMMAND_TOKEN_CHARS for ch in command):
        return False
    return ".." not in command.split("/")


def start_command(name: str, cwd: StrPath, command: str) -> StartResult:
    """Create a tmux session whose process is `command`, with cwd at `cwd`.

    The named-start inject uses when a project has no session. `start()` is unchanged
    and still creates an empty session: it takes no command, and this function does not
    call it. `command` is exec'd by tmux as one token (`--` keeps it out of tmux's
    own flags). A shell string is refused by `command_token_ok` before `start_check`.
    """
    if not command_token_ok(command):
        return StartResult(
            started=False,
            session=name,
            reason="agent must be a single command token",
        )
    check = start_check(name, cwd)
    if not check.allowed:
        return StartResult(started=False, session=name, reason=check.reason)
    proc = _run_tmux(
        ["new-session", "-d", "-s", name, "-c", str(cwd), "--", command]
    )
    if proc.returncode != 0:
        return StartResult(
            started=False,
            session=name,
            reason=f"tmux new-session failed: {proc.stderr.strip() or '(no stderr)'}",
        )
    return StartResult(started=True, session=name, reason="created")


def rename_check(old: str, new: str) -> Refusal:
    """The gate for rename(). Refuses when `old` does not exist (nothing to rename), `new`
    is the same as `old` (nothing to do), or `new` already names a live session — confirmed
    on this machine that tmux's own `rename-session` already refuses that case
    ("duplicate session: <new>", exit 1), so this gate's check is a structured answer ahead
    of tmux's, not a guess about undocumented behaviour.

    Not consulted at all: git state, park markers, pid, cwd. A rename touches none of
    them — see the module docstring's identity note for what that means for a caller that
    needs a handle surviving a rename."""
    proc = _run_tmux(["has-session", "-t", old])
    if proc.returncode != 0:
        return Refusal(allowed=False, reason=f"no such session: {old!r}", evidence=())
    if new == old:
        return Refusal(allowed=False, reason="new name is identical to the old name", evidence=())
    proc2 = _run_tmux(["has-session", "-t", new])
    if proc2.returncode == 0:
        return Refusal(allowed=False, reason=f"a session named {new!r} already exists", evidence=())
    return Refusal(allowed=True, reason="old exists and new is free", evidence=())


def rename(old: str, new: str) -> RenameResult:
    """Rename `old` to `new`, only after rename_check() passes. Touches tmux's name table
    only — the pid, cwd and every pane/window underneath are the same process, unchanged,
    immediately after this returns."""
    check = rename_check(old, new)
    if not check.allowed:
        return RenameResult(renamed=False, old=old, new=new, reason=check.reason)
    proc = _run_tmux(["rename-session", "-t", old, new])
    if proc.returncode != 0:
        return RenameResult(
            renamed=False,
            old=old,
            new=new,
            reason=f"tmux rename-session failed: {proc.stderr.strip() or '(no stderr)'}",
        )
    return RenameResult(renamed=True, old=old, new=new, reason="renamed")
