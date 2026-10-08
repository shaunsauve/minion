#!/usr/bin/env python3
"""server_send — the attributed send E15.5's ledger licenses. Text and images, to a seat.

READ `baseline/references/isolation.md` BEFORE CHANGING ANYTHING HERE. That file refuses
`tmux send-keys` into another session's pane and names the three conditions a replacement
must meet. This module is legitimate only while it meets all three, and each is a code path
below rather than a claim:

  1. DURABLE IDENTITY for the receiving seat -- `server_sendlog.resolve_seat()`, which keys
     on tmux's own immutable `session_id` plus `session_created`, never the renameable name.
     A target it cannot resolve is REFUSED: a send with no identity is the unattributed send
     the library forbids.
  2. A LEDGER ROW NAMING THE TRUE SENDER, WRITTEN FIRST -- `server_sendlog.append()`, whose
     `Peer` comes from the kernel and whose row is fsynced before delivery is attempted.
     This module never constructs a sender and has no `sender=` parameter to pass one.
  3. DELIVERY AT A TURN BOUNDARY, not into a live keystroke stream -- `boundary_state()`
     below, and `_await_boundary()` which refuses rather than forcing when the boundary
     never arrives.

WHAT MAKES THIS DIFFERENT FROM A BARE `tmux send-keys`, since it calls the same syscall:
a hand-run send-keys satisfies none of the three. The test is not which binary runs, it is
whether the three conditions are met. A wrapper around this module that skips the ledger, or
that delivers to a target it could not resolve, is doing the forbidden thing.

THE TWO SAFETY RAILS THAT ARE STRUCTURAL RATHER THAN DISCIPLINARY
----------------------------------------------------------------
A. MANAGED-ROOT MEMBERSHIP. `send_text`/`send_image` take `managed_roots` and refuse any
   target not inside one, via `server_sessions.inventory()`. This is not politeness: it is
   what makes a misaimed send impossible rather than unlikely. This machine carries 17 of
   the user's real sessions, several of them live agents that would ACT on arriving text,
   and that is not undoable. A caller that passes `~/src` as a root is choosing to reach
   every seat on the machine; a test that passes its own temp directory structurally cannot
   reach any real seat, whatever bug it contains.

B. RE-RESOLUTION IMMEDIATELY BEFORE DELIVERY. Between resolving the target and reaching the
   boundary, an arbitrary amount of time passes -- the seat can die, and a NEW session can
   take its released name. So the seat is re-resolved and its `seat_id` compared right before
   the keystrokes go out; a mismatch is a refusal. Without this, waiting for a boundary is
   itself the window in which a send lands in the wrong seat, which is exactly the failure
   keying on a durable identity was supposed to prevent.

MEASURED, AND IT IS WHY THE BOUNDARY PREDICATE IS SHAPED THE WAY IT IS (2026-10-03):
  - `#{pane_pid}` is the SHELL, not the agent: a real Claude seat shows `-zsh` with `claude`
    as its child. So "the pane's process has no children" is not an idle test.
  - An IDLE Claude seat can carry a benign long-lived child -- one measured here had
    `caffeinate`. So descendant-PRESENCE cannot mean "mid-turn" either, and rescuing it
    needs an allowlist of benign child names, which is the sort of guess that is wrong
    later. Descendant counting is therefore NOT used.
  - `#{window_activity}` is an epoch stamp of last output, and `#{pane_current_command}` is
    the foreground process group's command -- i.e. literally what would consume the
    keystrokes. Those two are the predicate.

See also:
  docs/EPICS.md § E15.5                    the spec and its proof obligation.
  baseline/references/isolation.md         the ban, and the three conditions.
  docs/e15-server-design.md § 9            the design; § 9.4 the boundary; § 9.5 images.
  _shared/server_sendlog.py                the ledger. READ-ONLY from here.
  _shared/server_sessions.py               E15.4's inventory; the one tmux pane parser.
  _shared/test-server-send.sh              this module's suite.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Iterable, List, NamedTuple, Optional, Sequence, Tuple, Union

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import server_sendlog as SL
import server_sessions as SS

StrPath = Union[str, "os.PathLike[str]"]

# Foreground commands that mean "this pane is waiting for input". A shell at its prompt is
# the exact, checkable case; a REPL is not (see DEGRADES below), which is why silence is a
# separate conjunct rather than a fallback.
IDLE_COMMANDS = frozenset({"zsh", "bash", "sh", "fish", "dash", "ksh", "-zsh", "-bash", "-sh"})

# REPLs that occupy the foreground whether or not they are mid-turn. For these the foreground
# check cannot discriminate and the predicate DEGRADES to silence alone. Named explicitly so
# that degradation is visible in the refusal reason rather than silent.
REPL_COMMANDS = frozenset({"claude", "node", "python", "python3", "grok", "codex"})

# 2.0s, not less, and the reason is measured. `#{window_activity}` carries only
# WHOLE-SECOND granularity, so a seat emitting once a second reads as "silent for 1.9s" in
# the window just before its next line -- which made a 1.5s debounce declare a boundary
# mid-turn and deliver into a running loop. Caught by `test-server-send.sh`; see
# `docs/e15-server-design.md` § 9.8. The predicate below no longer reads that field at all,
# but the debounce still has to exceed the gap between a busy seat's outputs.
DEFAULT_DEBOUNCE_S = 2.0
DEFAULT_BOUNDARY_TIMEOUT_S = 30.0


class TargetRefused(RuntimeError):
    """The send was refused before any delivery. Carries why.

    Every refusal path raises this and every one of them happens BEFORE a keystroke is sent.
    A refusal after partial delivery would be a lie, so there is no such path."""


class Boundary(NamedTuple):
    at_boundary: bool
    reason: str
    foreground: str
    silent_for: float
    degraded: bool          # True when the foreground check could not discriminate


class SendResult(NamedTuple):
    delivered: bool
    row_id: str
    seat_id: str
    reason: str
    waited_s: float
    image_path: Optional[str] = None


def _tmux(args: Sequence[str], timeout: float = 5.0) -> subprocess.CompletedProcess:
    return subprocess.run(["tmux", *args], capture_output=True, text=True, timeout=timeout)


# ---------------------------------------------------------------------------
# Condition 3: the turn boundary
# ---------------------------------------------------------------------------

def _pane_field(session: str, field: str) -> str:
    proc = _tmux(["display-message", "-p", "-t", session, "#{%s}" % field])
    return proc.stdout.strip() if proc.returncode == 0 else ""


def _capture_hash(session: str) -> str:
    """A digest of the pane's RENDERED content.

    This is the conjunct that carries the predicate, and it is used because it measures the
    actual question -- is output still appearing -- rather than a proxy for it. It works
    whether or not a client is attached, and it has no timestamp granularity to be defeated
    by. Verified 2026-10-03: three different digests across a busy loop, byte-identical
    digests once the seat was waiting on `read`."""
    proc = _tmux(["capture-pane", "-p", "-t", session])
    if proc.returncode != 0:
        return ""
    return hashlib.sha256(proc.stdout.encode()).hexdigest()


def _foreground_commands(session: str) -> List[str]:
    """The commands in the pane tty's FOREGROUND process group -- i.e. what would actually
    receive the keystrokes.

    `ps -t <tty> -o stat=,comm=` and keep the rows whose state carries `+`. This replaces
    `#{pane_current_command}`, which reported `bash` both busy and idle: a non-interactive
    script runs without job control, so it never moves a child into its own process group
    and tmux's single-command answer cannot see the `sleep`. Measured: `[bash sleep]` while
    busy, `[bash]` while waiting on `read`."""
    tty = _pane_field(session, "pane_tty")
    if not tty:
        return []
    proc = subprocess.run(["ps", "-t", tty.replace("/dev/", ""), "-o", "stat=,comm="],
                          capture_output=True, text=True, timeout=5)
    if proc.returncode != 0:
        return []
    out: List[str] = []
    for line in proc.stdout.splitlines():
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        stat, comm = parts[0], parts[1].strip()
        if "+" in stat:
            out.append(os.path.basename(comm).lstrip("-"))
    return out


def boundary_state(
    session: str,
    debounce_s: float = DEFAULT_DEBOUNCE_S,
    idle_commands: Iterable[str] = IDLE_COMMANDS,
) -> Boundary:
    """Is `session` at a turn boundary? BLOCKS for `debounce_s` -- it has to, because
    "nothing is being emitted" is a statement about an interval, not an instant.

    Two conjuncts, both read from the machine every call, nothing cached:

      1. THE FOREGROUND PROCESS GROUP HOLDS NOTHING BUT THE SHELL OR THE REPL. Anything
         else in it -- a `sleep`, a compiler, a tool subprocess -- is a process that would
         swallow the keystrokes, and its presence means a command is running.
      2. THE RENDERED PANE IS UNCHANGED ACROSS `debounce_s`. A seat mid-turn emits, so a
         stable pane is the evidence that nothing is in flight.

    DEGRADES, and reports it: for a REPL in `REPL_COMMANDS` conjunct 1 cannot discriminate
    (the REPL is foreground whether or not it is thinking), so the answer rests on conjunct
    2. `degraded=True` lets a caller lengthen the debounce or refuse. The honest limit: a
    seat thinking WITHOUT emitting for longer than the debounce reads as idle. Mitigations
    are a conservative debounce, no automatic retry, dry-run by default, and the ledger row
    existing regardless -- a misjudged boundary with a ledger is a diagnosable incident,
    without one it is a seat that mysteriously misbehaved.

    Two signals deliberately NOT used, each because it was measured and failed:
      - `#{window_activity}`: whole-second granularity, so a once-a-second emitter looks
        silent for up to 1.9s. This produced a real mid-turn delivery before the suite
        caught it.
      - `#{pane_current_command}`: reports the script's shell, not the running child,
        because a non-interactive shell uses no job control."""
    fg = _foreground_commands(session)
    if not fg:
        return Boundary(False, f"could not read the foreground process group for {session!r}",
                        "", 0.0, False)
    idle = set(idle_commands)
    repls = [c for c in fg if c in REPL_COMMANDS]
    busy = [c for c in fg if c not in idle and c not in REPL_COMMANDS]
    degraded = bool(repls)
    fg_desc = ",".join(fg)
    if busy:
        return Boundary(False, f"foreground process group is running {busy!r}, which would "
                               f"consume the keystrokes", fg_desc, 0.0, degraded)

    first = _capture_hash(session)
    time.sleep(debounce_s)
    second = _capture_hash(session)
    if not first or not second:
        return Boundary(False, f"could not capture {session!r}'s pane", fg_desc, 0.0, degraded)
    if first != second:
        return Boundary(False, f"the pane changed during {debounce_s}s -- still emitting",
                        fg_desc, 0.0, degraded)
    reason = f"foreground [{fg_desc}] idle and pane unchanged for {debounce_s}s"
    if degraded:
        reason += " (REPL: conjunct 1 cannot discriminate, resting on pane stability alone)"
    return Boundary(True, reason, fg_desc, debounce_s, degraded)


def _await_boundary(session: str, debounce_s: float, timeout_s: float) -> Tuple[Boundary, float]:
    """Re-ask until `session` is at a boundary, or give up. Never forces.

    No extra poll delay: `boundary_state()` already blocks for `debounce_s`, so the loop is
    naturally paced and adding a sleep would only lengthen the wait."""
    start = time.time()
    last = boundary_state(session, debounce_s)
    while not last.at_boundary and (time.time() - start) < timeout_s:
        last = boundary_state(session, debounce_s)
    return last, time.time() - start


# ---------------------------------------------------------------------------
# Rail A: the target must be a managed seat with a durable identity
# ---------------------------------------------------------------------------

def resolve_target(session: str, managed_roots: Iterable[StrPath]) -> SL.Seat:
    """The seat, or `TargetRefused`. Both refusals happen before anything is delivered.

    Membership is answered by `server_sessions.inventory()` -- E15.4's own definition of an
    iahp-engaged seat -- rather than re-derived here, so the send and the inventory cannot
    disagree about which seats exist."""
    roots = [str(Path(r).resolve()) for r in managed_roots]
    if not roots:
        raise TargetRefused(
            "no managed roots were supplied, so every target is out of scope -- refusing "
            "rather than defaulting to the whole machine"
        )
    try:
        seat = SL.resolve_seat(session)
    except SL.SeatUnresolvable as exc:
        raise TargetRefused(
            f"no durable identity for {session!r} ({exc}); a send without an identity is "
            f"the unattributed send isolation.md refuses"
        ) from exc
    managed = {s.name for s in SS.inventory(roots)}
    if seat.name not in managed:
        raise TargetRefused(
            f"{seat.name!r} is not inside any managed root {roots}; refusing. This is the "
            f"rail that stops a misaimed send reaching a seat doing real work"
        )
    return seat


# ---------------------------------------------------------------------------
# Delivery
# ---------------------------------------------------------------------------

def _deliver_literal(session: str, text: str) -> None:
    """Hand `text` to the pane as LITERAL characters, then a single Enter.

    `-l` matters for safety, not tidiness: without it tmux parses its argument as KEY NAMES,
    so content containing `C-c` would send an interrupt to the seat rather than the two
    characters. `--` stops a leading `-` in the content being read as a flag. The newline is
    a separate, explicit `Enter` so the submit is one deliberate act rather than something
    smuggled inside the payload."""
    proc = _tmux(["send-keys", "-t", session, "-l", "--", text])
    if proc.returncode != 0:
        raise RuntimeError(f"tmux send-keys -l failed: {proc.stderr.strip() or '(no stderr)'}")
    proc = _tmux(["send-keys", "-t", session, "Enter"])
    if proc.returncode != 0:
        raise RuntimeError(f"tmux send-keys Enter failed: {proc.stderr.strip() or '(no stderr)'}")


_ORIGINS = {
    "console": SL.peer_from_current_process,
    "scheduled_fire": SL.peer_from_scheduled_fire,
}


def _send(
    session: str,
    managed_roots: Iterable[StrPath],
    kind: str,
    content: Optional[str],
    image_path: Optional[str],
    payload_to_type: str,
    repo: Optional[str],
    dry_run: bool,
    debounce_s: float,
    timeout_s: float,
    origin: str = "console",
) -> SendResult:
    seat = resolve_target(session, managed_roots)          # rail A, before anything else
    # `origin` selects WHICH kernel-derived constructor runs, never a Peer a caller built
    # itself -- the two conditions (durable identity, ledger row first) hold identically
    # either way. See server_sendlog.py's peer_from_scheduled_fire() for why this exists.
    try:
        peer = _ORIGINS[origin]()                          # condition 2: kernel-derived
    except KeyError:
        raise ValueError(f"origin must be one of {sorted(_ORIGINS)}, got {origin!r}") from None
    row = SL.append(seat, peer, kind=kind, content=content,
                    image_path=image_path, repo=repo)      # condition 2: row FIRST, fsynced

    if dry_run:
        SL.settle(row.row_id, "refused", "dry run: nothing delivered", repo=repo)
        return SendResult(False, row.row_id, seat.seat_id, "dry run", 0.0, image_path)

    boundary, waited = _await_boundary(session, debounce_s, timeout_s)  # condition 3
    if not boundary.at_boundary:
        SL.settle(row.row_id, "abandoned",
                  f"no turn boundary within {timeout_s}s: {boundary.reason}", repo=repo)
        return SendResult(False, row.row_id, seat.seat_id,
                          f"abandoned: {boundary.reason}", waited, image_path)

    # Rail B: the seat we are about to type into must still be the seat we recorded.
    try:
        again = SL.resolve_seat(session)
    except SL.SeatUnresolvable as exc:
        SL.settle(row.row_id, "refused", f"seat vanished while waiting: {exc}", repo=repo)
        return SendResult(False, row.row_id, seat.seat_id,
                          f"refused: seat vanished while waiting ({exc})", waited, image_path)
    if again.seat_id != seat.seat_id:
        SL.settle(row.row_id, "refused",
                  f"seat identity changed while waiting ({seat.seat_id} -> {again.seat_id}); "
                  f"the name now belongs to a different seat", repo=repo)
        return SendResult(False, row.row_id, seat.seat_id,
                          "refused: seat identity changed while waiting", waited, image_path)

    try:
        _deliver_literal(session, payload_to_type)
    except Exception as exc:
        SL.settle(row.row_id, "failed", f"delivery error: {exc}", repo=repo)
        return SendResult(False, row.row_id, seat.seat_id, f"failed: {exc}", waited, image_path)

    # The foreground goes in as a FIELD as well as inside the sentence: E15.24 counts usage
    # per platform off it, and a number the epic's own survival gate depends on must not be
    # recovered by parsing prose.
    SL.settle(row.row_id, "delivered",
              f"at boundary -- {boundary.reason}; waited {waited:.2f}s", repo=repo,
              foreground=boundary.foreground)
    return SendResult(True, row.row_id, seat.seat_id, boundary.reason, waited, image_path)


def send_text(
    session: str,
    text: str,
    managed_roots: Iterable[StrPath],
    repo: Optional[str] = None,
    dry_run: bool = True,
    debounce_s: float = DEFAULT_DEBOUNCE_S,
    timeout_s: float = DEFAULT_BOUNDARY_TIMEOUT_S,
    origin: str = "console",
) -> SendResult:
    """Send `text` to `session` at its next turn boundary, recording it first.

    `dry_run` DEFAULTS TO TRUE. Every path but the keystroke runs, and the row settles
    `refused: dry run`. The default is deliberate: the boundary predicate is a heuristic over
    a REPL this library does not control (`boundary_state`), and the cost of being wrong is
    an instruction a live agent may act on. A caller asking for delivery says so explicitly.

    `origin` names WHY this call happened, not who is sending — it is still this server
    process either way. "console" (default) is an operator's own /inject. "scheduled_fire"
    is E15.18's scheduler, so the ledger can tell an unattended fire apart from a direct
    ask — see server_sendlog.peer_from_scheduled_fire()."""
    if not text:
        raise TargetRefused("refusing to send empty text")
    return _send(session, managed_roots, SL.KIND_TEXT, text, None, text,
                 repo, dry_run, debounce_s, timeout_s, origin=origin)


def send_image(
    session: str,
    image: StrPath,
    managed_roots: Iterable[StrPath],
    repo: Optional[str] = None,
    dry_run: bool = True,
    debounce_s: float = DEFAULT_DEBOUNCE_S,
    timeout_s: float = DEFAULT_BOUNDARY_TIMEOUT_S,
    retention_days: float = 7.0,
    message: Optional[str] = None,
) -> SendResult:
    """Put `image` where the seat can read it and send the PATH, never the bytes.

    "The location is the interface, not the bytes" (§ E15.5). The bytes are copied into
    `<git-common-dir>/iahp-server/outbox/<row_id><ext>` -- deliberately NOT `/tmp`, because
    an image whose lifetime is "until someone reboots" is unpredictable in both directions:
    gone before the seat reads it, or resident for a month on a machine that stays up. The
    retention rule is explicit instead, and `prune_outbox()` is called on every image send so
    it is real rather than aspirational: files are removed once they are older than
    `retention_days` AND their row has settled. The row keeps `image_sha256`, so attribution
    outlives the bytes."""
    src = Path(image)
    if not src.is_file():
        raise TargetRefused(f"no such image: {image}")

    # Resolve and gate BEFORE copying anything, so a refused send leaves no litter.
    seat = resolve_target(session, managed_roots)
    out = SL.outbox_dir(repo)
    out.mkdir(parents=True, exist_ok=True)
    # THE NAME IS CHOSEN BEFORE THE ROW IS WRITTEN, and that ordering is a bug fix rather
    # than a style. An earlier version staged the copy under a temp name, appended the row,
    # then renamed to `<row_id><ext>` -- so the row recorded the STAGING path, which no
    # longer existed. `SL.prune_outbox()` matches a file against the `image_path` its row
    # names, so nothing ever matched and every image sent would have stayed on disk forever:
    # exactly the disk leak § E15.5 warns about, arrived at by accident. Caught by
    # `test-server-send.sh` § 7. The file is named here, copied here, and the row names the
    # real path, so there is no window in which the two disagree.
    final = out / f"send-{int(time.time()*1000)}-{os.urandom(4).hex()}{src.suffix}"
    shutil.copy2(src, final)
    try:
        peer = SL.peer_from_current_process()
        row = SL.append(seat, peer, kind=SL.KIND_IMAGE, image_path=str(final), repo=repo)
    except Exception:
        final.unlink(missing_ok=True)   # a refused send leaves no litter
        raise
    payload = f"{message} {final}" if message else str(final)

    if dry_run:
        SL.settle(row.row_id, "refused", f"dry run: nothing delivered; image at {final}",
                  repo=repo)
        SL.prune_outbox(retention_days, repo=repo)
        return SendResult(False, row.row_id, seat.seat_id, "dry run", 0.0, str(final))

    boundary, waited = _await_boundary(session, debounce_s, timeout_s)
    if not boundary.at_boundary:
        SL.settle(row.row_id, "abandoned",
                  f"no turn boundary within {timeout_s}s: {boundary.reason}; image at {final}",
                  repo=repo)
        SL.prune_outbox(retention_days, repo=repo)
        return SendResult(False, row.row_id, seat.seat_id,
                          f"abandoned: {boundary.reason}", waited, str(final))
    try:
        again = SL.resolve_seat(session)
        if again.seat_id != seat.seat_id:
            raise TargetRefused("seat identity changed while waiting")
        _deliver_literal(session, payload)
    except Exception as exc:
        SL.settle(row.row_id, "refused", f"{exc}; image at {final}", repo=repo)
        SL.prune_outbox(retention_days, repo=repo)
        return SendResult(False, row.row_id, seat.seat_id, f"refused: {exc}", waited, str(final))

    SL.settle(row.row_id, "delivered",
              f"path delivered at boundary -- {boundary.reason}; image at {final}", repo=repo)
    SL.prune_outbox(retention_days, repo=repo)
    return SendResult(True, row.row_id, seat.seat_id, boundary.reason, waited, str(final))


if __name__ == "__main__":
    import argparse, json
    ap = argparse.ArgumentParser(description="attributed send to a managed seat")
    ap.add_argument("session")
    ap.add_argument("--text")
    ap.add_argument("--image")
    ap.add_argument("--root", action="append", default=[], help="a managed root (repeatable)")
    ap.add_argument("--repo")
    ap.add_argument("--deliver", action="store_true", help="actually deliver (default: dry run)")
    ap.add_argument("--boundary", action="store_true", help="just report the boundary state")
    a = ap.parse_args()
    if a.boundary:
        print(json.dumps(boundary_state(a.session)._asdict(), indent=1))
        raise SystemExit(0)
    try:
        if a.image:
            r = send_image(a.session, a.image, a.root, repo=a.repo, dry_run=not a.deliver)
        else:
            r = send_text(a.session, a.text or "", a.root, repo=a.repo, dry_run=not a.deliver)
    except TargetRefused as exc:
        print(json.dumps({"refused": str(exc)}, indent=1))
        raise SystemExit(3)
    print(json.dumps(r._asdict(), indent=1))
