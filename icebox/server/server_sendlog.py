#!/usr/bin/env python3
"""server_sendlog — the LEDGER half of E15.5. It records sends; it does not send.

THIS MODULE DELIBERATELY CONTAINS NO DELIVERY. No `tmux send-keys`, no pane write, no
subprocess that could type into a session. `docs/EPICS.md` § E15.5 orders it that way --
"Build the record first and the send second. A send that works before the ledger does is
the forbidden thing with a nicer interface, and it will be kept." The ledger is not a
feature of that part, it is its LICENCE: `skills/baseline/references/isolation.md` refuses
`tmux send-keys` into another session's pane precisely because the channel cannot say who
typed, and names the three things a replacement must provide -- a durable identity for the
receiving session, delivery at a turn boundary, and a ledger row recording the TRUE sender.
This module is the third, and it carries the first. The second is specified in
`docs/e15-server-design.md` § 9 and implemented by nobody yet.

THE TWO DECISIONS THAT MAKE THIS A LICENCE RATHER THAN LOGGING
--------------------------------------------------------------

1. THE SENDER IS DERIVED FROM THE KERNEL, NEVER ACCEPTED AS AN ARGUMENT. A `sender=`
   parameter a caller fills in is not attribution, it is a parameter -- a peer wanting to
   blame someone else simply passes a different string. So `append()` takes a `Peer`, and a
   `Peer` can only be produced by `peer_from_unix_socket()` (which asks the OS who is on the
   other end of the socket) or `peer_from_current_process()`. Hand-constructing one raises
   `ForgedSender`.

   Confirmed on macOS, which is why the transport decision follows from it:
   on a UNIX domain socket macOS answers `getsockopt(SOL_LOCAL, LOCAL_PEERPID)` with the
   connecting process's pid and `LOCAL_PEERCRED` with its uid, both filled in by the kernel
   and unsettable by the client. **Loopback TCP offers no equivalent**, so the send endpoint
   must be served over a UNIX socket -- an amendment to `docs/e15-server-design.md` § 5,
   which specified TCP for everything. A ledger on a TCP transport could only record the
   sender the caller claimed, which is the give-up condition of E15.5 in a different dress.

2. THE ROW IS WRITTEN AND FSYNCED BEFORE DELIVERY, AND SETTLED AFTERWARDS. `append()`
   returns a row whose outcome is `intended`; the deliverer later calls `settle()`. A record
   written after the fact cannot attribute a send that crashed half way, and an unsynced
   record can be lost by the same crash that delivered the keystrokes -- so `append()`
   fsyncs before returning, and a row left `intended` at startup is reported INDETERMINATE
   rather than quietly resolved either way.

WHERE THE LEDGER LIVES, and why not beside the server's cache:
`<git-common-dir>/iahp-sendlog.jsonl`, a sibling of `iahp-claims` and `iahp-pm-coord.md`
rather than a file inside `<common>/iahp-server/`. The claim store is the precedent -- a
durable, attributed, append-only record in the git common dir, worktree-shared and never
committed. It is deliberately OUTSIDE the server's runtime directory because
`docs/e15-server-design.md` § 7 documents `registry.json` there as a cache that is safe to
delete; a ledger that can be destroyed by a documented cache-invalidation step is not a
ledger. Deleting this file destroys attribution and nothing rebuilds it.

See also:
  docs/EPICS.md § E15.5                     the spec, and the ban it has to earn past.
  skills/baseline/references/isolation.md          the refusal, and the three conditions.
  docs/e15-server-design.md § 9             the channel design; § 3/§ 4 for the state rules.
  minion-watch/server/server_sessions.py                E15.4's inventory; session resolution reads tmux
                                            the same way, and never caches liveness.
  minion-watch/tests/test-server-sendlog.sh            this module's suite.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import socket
import struct
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

from server_config import ApiError

# Flat import, the convention `kb_edit.py` (`import kb_board as B`) and `_shared/native_ax.py`
# (`import supervisor`) already follow in this repo. E15.4's module is the ONE parser of
# tmux's pane table; this module asks it rather than running `list-panes` itself, because a
# second parser of the same output is how two components come to disagree about what a session
# is -- the defect `docs/e15-server-design.md` § 7 avoids for repo identity by calling
# `apocrypha_repo_key()` instead of re-deriving it.
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import server_sessions as SS

# macOS <sys/un.h>: SOL_LOCAL is 0, LOCAL_PEERCRED 0x001, LOCAL_PEERPID 0x002. Python
# defines no constants for these, so they are spelled out with the header they came from.
# Verified against darwin 25.5.0 / Python 3.14.3.
_SOL_LOCAL = 0
_LOCAL_PEERCRED = 0x001
_LOCAL_PEERPID = 0x002

LEDGER_BASENAME = "iahp-sendlog.jsonl"
OUTBOX_DIRNAME = "outbox"
SCHEMA = 1

# The `sender.via` vocabulary, declared in the ONE place that writes it. `peer_from_*()`
# below selects from it and `server_usage.fire_counts()` reads it, so the name a fire is
# counted under is a value this module owns rather than a string two modules each spell
# out — which is the drift that left Usage reporting `fires 0` beside a send-log that held
# the fire. T-SWEEP-4.
VIA_SCHEDULED_FIRE = "scheduled_fire"

# The only outcomes a row may settle to. Declared as a closed set for the same reason
# `_shared/worktree-reap.sh` declares REAP_CODES: a consumer routes on the value, so an
# undeclared one is a silent new branch in somebody else's logic.
OUTCOME_INTENDED = "intended"
OUTCOMES = frozenset({
    OUTCOME_INTENDED,     # written, not yet delivered. The pre-delivery state.
    "delivered",          # keystrokes/path handed to the session at a turn boundary.
    "refused",            # a gate said no (session gone, not at a boundary in time, policy).
    "failed",             # delivery was attempted and errored.
    "abandoned",          # never attempted; the boundary never arrived before the timeout.
})
_SETTLED = OUTCOMES - {OUTCOME_INTENDED}

KIND_TEXT = "text"
KIND_IMAGE = "image"
KINDS = frozenset({KIND_TEXT, KIND_IMAGE})


class ForgedSender(RuntimeError):
    """A `Peer` reached `append()` without having been derived from the OS.

    This is the module's central refusal. It fires when a Peer was constructed directly
    instead of through `peer_from_unix_socket()` / `peer_from_current_process()`, or when
    the pid it names no longer matches the process that was actually measured -- i.e. the
    credential has been swapped or has gone stale. Either way the sender is a claim rather
    than a fact, and a claim must not reach the ledger."""


class SessionUnresolvable(RuntimeError):
    """The target session's durable identity could not be read from tmux right now."""


# ---------------------------------------------------------------------------
# Durable session identity
# ---------------------------------------------------------------------------

class Session(NamedTuple):
    """A session's DURABLE identity, plus the mutable context it had when resolved.

    `session_id` is the identity. `name` and `cwd` are evidence for a human reading the
    ledger and are explicitly NOT identity: a tmux session name is renameable with
    `tmux rename-session` and reusable after the session dies, so keying on it means a
    later audit can point at a different session than the one that was written about --
    which is the attribution failure this whole part exists to close.

    The four components are stored alongside the digest so a row can be VERIFIED rather
    than merely trusted: anyone can recompute `session_id` from them. A bare hash would be
    unauditable.

    This is why `cwd` and `common_dir` are join fields rather than the key: on a machine
    running 17 live sessions, the git common dir collapses FOUR distinct sessions onto one
    value (`infra`, `infra1`, `infra2`, `infra3` all resolve to `infrastructure-as-code/.git`)
    and two more onto another (`iahp`, `iahp2`). Six of seventeen sessions would be
    unaddressable, and a ledger row could not say which of four received a send -- the same
    attribution failure as keying on the name, reached by a different door. Exact pane cwd
    happens to be unique in that sample (0 collisions), but only incidentally: it is mutable
    (a `cd` moves it) and one session already reports two distinct pane cwds, so "the" cwd
    of a session is not even well defined.

    Both fields are still recorded, because joining a send to a PROJECT is a real need --
    just not the identity question."""
    session_id: str
    host: str
    tmux_server_pid: int
    # tmux's own handle for the session, `#{session_id}` ("$112"). RENAMED from `session_id`
    # to `tmux_session_id`: `session_id` became `session_id`, and two fields in one row cannot
    # answer to one name. Nothing is lost — both are recorded — and `#{session_id}` inside a
    # tmux format string is still tmux's word.
    tmux_session_id: str     # immutable per the session's life
    session_created: int     # tmux `#{session_created}`, epoch seconds
    name: str                # at resolve time only. NOT identity.
    cwd: str                 # at resolve time only. NOT identity -- see MEASURED below.
    common_dir: str          # the session's repo, for joining. NOT identity -- see MEASURED.


def _tmux(args: List[str], timeout: float = 5.0) -> subprocess.CompletedProcess:
    return subprocess.run(["tmux", *args], capture_output=True, text=True, timeout=timeout)


def _tmux_server_pid() -> int:
    proc = _tmux(["display-message", "-p", "#{pid}"])
    if proc.returncode != 0 or not proc.stdout.strip():
        raise SessionUnresolvable("no tmux server is running")
    return int(proc.stdout.strip())


def resolve_session(session: str) -> Session:
    """Read `session`'s durable identity from tmux, right now.

    Reads it fresh on every call and caches nothing, for the reason
    `minion-watch/server/server_sessions.py` documents at length: `amux-rs workers list` reported
    `running: true` for a pane that died at launch, so any answer about a live thing must
    come from the thing. A stored session-id-to-name map would be exactly that cached answer,
    and would additionally inherit the name's mutability -- which is what makes it a worse
    identity than this derivation rather than a convenience on top of it."""
    fmt = "#{session_id}\t#{session_name}\t#{session_created}"
    proc = _tmux(["list-sessions", "-F", fmt])
    if proc.returncode != 0:
        raise SessionUnresolvable(
            f"tmux list-sessions failed: {proc.stderr.strip() or '(no stderr)'}"
        )
    server_pid = _tmux_server_pid()
    host = socket.gethostname()
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) != 3:
            raise SessionUnresolvable(f"unexpected tmux list-sessions row: {line!r}")
        sid, name, created = parts[0], parts[1], int(parts[2])
        if name != session and sid != session:
            continue
        cwd, common_dir = _session_paths(name)
        return Session(
            session_id=session_id_of(host, server_pid, sid, created),
            host=host,
            tmux_server_pid=server_pid,
            tmux_session_id=sid,
            session_created=created,
            name=name,
            cwd=cwd,
            common_dir=common_dir,
        )
    raise SessionUnresolvable(f"no tmux session matches {session!r}")


def session_id_of(host: str, server_pid: int, session_id: str, session_created: int) -> str:
    """The durable identity, as a pure function of four things tmux and the OS report.

    Why these four and not fewer:
      - `session_id` ("$112") is immutable for the session's life and survives a rename,
        which `session_name` does not. It is tmux's own handle, not a convention.
      - `session_created` disambiguates across tmux SERVER restarts, after which ids
        restart from `$0` and `$7` may name a different session than it did yesterday.
      - `tmux_server_pid` separates two tmux servers alive at once (different sockets),
        where ids collide by construction.
      - `host` because a ledger synced through apocrypha reaches a second machine, and two
        machines mint the same ids independently.
    Truncated to 16 hex characters: this is a collision-resistance problem over a handful
    of sessions on one machine, not an adversarial one, and the four components travel in the
    row anyway so the digest is a join key rather than the evidence."""
    material = "\0".join([host, str(server_pid), session_id, str(session_created)])
    return hashlib.sha256(material.encode()).hexdigest()[:16]


def _session_paths(session: str) -> Tuple[str, str]:
    """(representative pane cwd, that cwd's git common dir) for `session`.

    Reads panes through `server_sessions.list_panes()` rather than shelling out to tmux
    here. Two reasons, and the second is the one that matters: E15.4 already owns the
    pane-table parse, and `#{session_path}` is STALE -- it reports the directory a session
    was created in, not where it is (measured: a session reporting `/Users/user` while every
    live pane sat inside a worktree). Only `pane_current_path` is live, and `Pane.cwd` is
    already that field. Keying a session through `session_path` would attribute it to the wrong
    project, or to none.

    The representative pane is the active window's active pane, else the first listed --
    `Pane.active` already encodes exactly that conjunction, so this does not re-derive it."""
    panes = [p for p in SS.list_panes() if p.session == session]
    if not panes:
        return "", ""
    rep = next((p for p in panes if p.active), panes[0])
    cwd = rep.cwd or ""
    if not cwd:
        return "", ""
    proc = subprocess.run(["git", "-C", cwd, "rev-parse", "--git-common-dir"],
                          capture_output=True, text=True, timeout=5)
    if proc.returncode != 0:
        return cwd, ""
    raw = proc.stdout.strip()
    common = raw if os.path.isabs(raw) else os.path.join(cwd, raw)
    return cwd, os.path.realpath(common)


# ---------------------------------------------------------------------------
# The true sender
# ---------------------------------------------------------------------------

# A process-lifetime secret. A Peer carries it to prove it came from a constructor in this
# module; nothing outside this process can guess it, so `Peer(...)` built by hand cannot
# carry it and is rejected at `append()`. This is a guard against the ACCIDENT of a caller
# filling in a sender -- the shape the give-up condition is about -- and is honest about
# its limit: code running inside this interpreter can read the module global. The
# unforgeable part is not this token, it is that `pid`, `uid` and `start_time` come from
# the kernel and are re-verified below.
_DERIVATION_TOKEN = os.urandom(16).hex()


class Peer(NamedTuple):
    """The TRUE sender of an intended send, as the OS reports it.

    Never construct this directly -- `append()` rejects a Peer that does not carry the
    derivation token with `ForgedSender`. Use `peer_from_unix_socket()` for a request that
    arrived over a socket, or `peer_from_current_process()` for an in-process caller."""
    pid: int
    uid: int
    user: str
    start_time: str          # from `ps -o lstart=`; makes (pid, start_time) non-reusable
    argv0: str
    host: str
    via: str                 # "unix_socket" | "current_process"
    token: str = ""


def _ps_field(pid: int, fmt: str) -> str:
    proc = subprocess.run(["ps", "-p", str(pid), "-o", fmt], capture_output=True,
                          text=True, timeout=5)
    if proc.returncode != 0:
        return ""
    lines = [l.strip() for l in proc.stdout.splitlines() if l.strip()]
    return lines[0] if lines else ""


def _process_start_time(pid: int) -> str:
    """`ps -o lstart=` -- the process's start wall-clock time.

    Paired with the pid this is the standard durable process identity: pids are recycled,
    (pid, start_time) is not. It is what `_verify_peer()` re-checks, so a Peer whose pid
    has since been reused by a different process is caught rather than attributed to the
    newcomer."""
    return _ps_field(pid, "lstart=")


def _process_argv0(pid: int) -> str:
    return _ps_field(pid, "comm=")


def _user_of_uid(uid: int) -> str:
    try:
        import pwd
        return pwd.getpwuid(uid).pw_name
    except Exception:
        return str(uid)


def peer_from_unix_socket(conn: socket.socket) -> Peer:
    """Who is on the other end of `conn`, according to the kernel.

    `LOCAL_PEERPID` and `LOCAL_PEERCRED` are filled in by the kernel at connect time from
    the connecting process's own credentials. The client chooses neither and cannot
    override either, which is the whole reason the send endpoint belongs on a UNIX socket
    instead of the loopback TCP port the rest of the API uses -- TCP has no equivalent, so
    on TCP the best a ledger could do is record a claim."""
    try:
        raw_pid = conn.getsockopt(_SOL_LOCAL, _LOCAL_PEERPID, 4)
        pid = struct.unpack("i", raw_pid[:4])[0]
    except OSError as exc:
        raise ForgedSender(
            f"could not read LOCAL_PEERPID from the socket, so the sender would be a "
            f"claim rather than a fact: {exc}"
        ) from exc
    try:
        raw_cred = conn.getsockopt(_SOL_LOCAL, _LOCAL_PEERCRED, 64)
        _version, uid, _ngroups = struct.unpack("iii", raw_cred[:12])
    except OSError:
        uid = -1
    return Peer(
        pid=pid,
        uid=uid,
        user=_user_of_uid(uid) if uid >= 0 else "unknown",
        start_time=_process_start_time(pid),
        argv0=_process_argv0(pid),
        host=socket.gethostname(),
        via="unix_socket",
        token=_DERIVATION_TOKEN,
    )


def peer_from_current_process() -> Peer:
    """This process as the sender, for a send originating inside the server itself —
    an operator's own /inject request, delivered synchronously within the request that
    asked for it."""
    pid = os.getpid()
    uid = os.getuid()
    return Peer(
        pid=pid,
        uid=uid,
        user=_user_of_uid(uid),
        start_time=_process_start_time(pid),
        argv0=_process_argv0(pid),
        host=socket.gethostname(),
        via="current_process",
        token=_DERIVATION_TOKEN,
    )


def peer_from_scheduled_fire() -> Peer:
    """This process as the sender, same as `peer_from_current_process()` in every
    kernel-derived field (pid, uid, start_time, argv0, host) — it is still this server
    process typing. Only `via` differs, and that is the whole point: E15.18's own text
    (docs/EPICS.md) names the gap this closes — "every row reads `via current_process`
    with the console server's own pid, because the console IS the only sender. That is
    the correct answer for one sender and it stops being correct the moment a fire sends
    on nobody's behalf." Once a schedule's fire ALSO calls send_text() in-process, an
    operator's direct inject and an unattended fire become indistinguishable rows unless
    something here says which this was. This does not weaken attribution — the sender is
    exactly as true as `peer_from_current_process()`'s, verified the identical way by
    `_verify_peer()` below — it only names which internal caller asked for the send."""
    pid = os.getpid()
    uid = os.getuid()
    return Peer(
        pid=pid,
        uid=uid,
        user=_user_of_uid(uid),
        start_time=_process_start_time(pid),
        argv0=_process_argv0(pid),
        host=socket.gethostname(),
        via=VIA_SCHEDULED_FIRE,
        token=_DERIVATION_TOKEN,
    )


def _verify_peer(peer: Peer) -> None:
    """Two checks, and they fail for different reasons.

    The token catches a Peer that was never derived -- the accident of a caller filling in
    a sender field. The start-time re-read catches a Peer whose pid no longer belongs to
    the process that was measured, which is what a recycled pid looks like. Neither is
    recoverable, because in both cases the sender is a claim."""
    if not isinstance(peer, Peer):
        raise ForgedSender(f"sender must be a Peer derived from the OS, got {type(peer).__name__}")
    if peer.token != _DERIVATION_TOKEN:
        raise ForgedSender(
            "sender was not derived from the OS -- construct it with "
            "peer_from_unix_socket() or peer_from_current_process(); a caller-supplied "
            "sender is a parameter, not attribution"
        )
    now = _process_start_time(peer.pid)
    if now and peer.start_time and now != peer.start_time:
        raise ForgedSender(
            f"pid {peer.pid} no longer names the process that was measured "
            f"(start time was {peer.start_time!r}, now {now!r}) -- pid reuse, "
            f"so attribution would name the wrong process"
        )


# ---------------------------------------------------------------------------
# The ledger
# ---------------------------------------------------------------------------

def git_common_dir(start: Optional[str] = None) -> Path:
    proc = subprocess.run(["git", "-C", str(start or "."), "rev-parse", "--git-common-dir"],
                          capture_output=True, text=True, timeout=5)
    if proc.returncode != 0:
        # A TYPED ERROR, NOT A BARE RuntimeError. The dispatcher maps ApiError to a
        # status line; a bare RuntimeError escapes unmapped and the route answers 500
        # write_failed for what is plainly a bad request -- a path that is not a
        # repository. The sibling resolver `server_registry.git_common_dir` raises
        # ApiError('not_a_repo') and the SAME server answers 400 for the same input.
        # This route's own declared ERRORS set is {"bad_request"}, so the 500 was
        # outside its contract as well as wrong.
        raise ApiError("bad_request", "not inside a git repository, so there is no common dir to log in")
    common = Path(proc.stdout.strip())
    if not common.is_absolute():
        common = (Path(start or ".") / common)
    return common.resolve()


def ledger_path(repo: Optional[str] = None) -> Path:
    return git_common_dir(repo) / LEDGER_BASENAME


def outbox_dir(repo: Optional[str] = None) -> Path:
    """Where an image's BYTES go. Inside the server's runtime dir, not beside the ledger:
    the bytes are payload with bounded retention, the ledger is the attribution and has
    none. See § 9 for the retention decision."""
    return git_common_dir(repo) / "iahp-server" / OUTBOX_DIRNAME


class Row(NamedTuple):
    row_id: str
    at: float
    outcome: str
    kind: str
    session: Session
    peer: Peer
    content: Optional[str]
    image_path: Optional[str]
    image_sha256: Optional[str]
    settled_at: Optional[float]
    detail: str
    # What this send was delivered into, as measured. None on a row written before the
    # field existed, and on one that never reached a boundary.
    foreground: Optional[str] = None


def _row_to_json(row: Row) -> Dict[str, Any]:
    return {
        "schema": SCHEMA,
        "row_id": row.row_id,
        "at": row.at,
        "outcome": row.outcome,
        "kind": row.kind,
        "session": {
            "session_id": row.session.session_id,
            "host": row.session.host,
            "tmux_server_pid": row.session.tmux_server_pid,
            "tmux_session_id": row.session.tmux_session_id,
            "session_created": row.session.session_created,
            "name_at_send": row.session.name,
            "cwd_at_send": row.session.cwd,
            "common_dir": row.session.common_dir,
        },
        # The sender's measured credentials. `token` is deliberately NOT serialised: it is
        # a process-lifetime guard, not evidence, and writing it down would both leak it
        # and invite a reader to believe it means something after the process exits.
        "sender": {
            "pid": row.peer.pid,
            "uid": row.peer.uid,
            "user": row.peer.user,
            "start_time": row.peer.start_time,
            "argv0": row.peer.argv0,
            "host": row.peer.host,
            "via": row.peer.via,
        },
        "content": row.content,
        "image_path": row.image_path,
        "image_sha256": row.image_sha256,
        "settled_at": row.settled_at,
        "detail": row.detail,
        "foreground": row.foreground,
    }


def _append_line(path: Path, obj: Dict[str, Any]) -> None:
    """Append one JSON line, locked and FSYNCED before returning.

    The fsync is the point, not hygiene. "The record is written before delivery" is only
    true if the record is DURABLE before delivery -- otherwise the crash that interrupts a
    send can take the row with it, and an undetectable unattributed send is precisely what
    the ban exists to prevent. `flock` serialises two writers; `O_APPEND` keeps each line
    whole."""
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(obj, sort_keys=True, separators=(",", ":")) + "\n"
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        os.write(fd, line.encode())
        os.fsync(fd)
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)


def append(
    session: Session,
    peer: Peer,
    kind: str = KIND_TEXT,
    content: Optional[str] = None,
    image_path: Optional[str] = None,
    repo: Optional[str] = None,
) -> Row:
    """Record an INTENDED send. Returns the row; delivers nothing.

    Call this BEFORE any delivery is attempted, then `settle()` with what happened. The
    returned row's outcome is `intended`, which is a real state meaning "we said we would
    and we do not yet know" -- not a placeholder.

    There is no `sender=` string parameter and there will not be one: `peer` must be a
    `Peer` derived from the OS, and `_verify_peer()` raises `ForgedSender` otherwise."""
    _verify_peer(peer)
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {sorted(KINDS)}, got {kind!r}")
    if kind == KIND_TEXT:
        if not content:
            raise ValueError("a text send needs content")
        if image_path:
            raise ValueError("a text send must not carry an image_path")
    else:
        if not image_path:
            raise ValueError("an image send needs image_path -- the location IS the interface")
        if content:
            raise ValueError("an image send must not carry content")

    digest = None
    if kind == KIND_IMAGE:
        p = Path(image_path)
        if not p.is_file():
            raise ValueError(f"image_path does not exist: {image_path}")
        # The bytes' digest outlives the bytes. Retention on the outbox is bounded (§ 9);
        # retention on the attribution is not, so the row must still say WHICH image was
        # sent after the file has been pruned.
        h = hashlib.sha256()
        with open(p, "rb") as fh:
            for chunk in iter(lambda: fh.read(65536), b""):
                h.update(chunk)
        digest = h.hexdigest()

    now = time.time()
    row = Row(
        row_id=hashlib.sha256(
            f"{now}\0{session.session_id}\0{peer.pid}\0{os.urandom(8).hex()}".encode()
        ).hexdigest()[:16],
        at=now,
        outcome=OUTCOME_INTENDED,
        kind=kind,
        session=session,
        peer=peer,
        content=content,
        image_path=str(image_path) if image_path else None,
        image_sha256=digest,
        settled_at=None,
        detail="recorded before delivery",
    )
    _append_line(ledger_path(repo), _row_to_json(row))
    return row


def settle(row_id: str, outcome: str, detail: str = "", repo: Optional[str] = None,
           foreground: Optional[str] = None) -> None:
    """Record what became of an intended send, as a NEW append-only line.

    The earlier `intended` line is never rewritten. An audit trail whose rows can be
    edited in place is one where the interesting row is the one that was overwritten, so
    `read_rows()` folds the latest settlement over the original instead.

    `foreground` is the command this send was delivered INTO, as the boundary check
    measured it -- `claude`, `grok`, `bash`. It is a field rather than a sentence because
    E15.24 counts usage per platform off it, and a number a survival gate depends on must
    not be recovered by parsing prose: the detail string's wording is free to change and
    would take the count with it, silently. Rows written before this field existed have
    none, and the reader says `unattributed` rather than guessing (server_usage.py)."""
    if outcome not in _SETTLED:
        raise ValueError(f"outcome must be one of {sorted(_SETTLED)}, got {outcome!r}")
    line = {
        "schema": SCHEMA,
        "settlement_for": row_id,
        "outcome": outcome,
        "settled_at": time.time(),
        "detail": detail,
    }
    if foreground is not None:
        line["foreground"] = foreground
    _append_line(ledger_path(repo), line)


def read_rows(repo: Optional[str] = None) -> List[Dict[str, Any]]:
    """Every row, settlements folded in, oldest first.

    A malformed line is kept as `{"unparseable": <raw>}` rather than skipped. A ledger that
    silently drops what it cannot read is a ledger that reports a clean history for a
    corrupted one -- the same class as a plugin loader that skips a broken module
    (`docs/e15-server-design.md` § 8)."""
    path = ledger_path(repo)
    if not path.is_file():
        return []
    rows: List[Dict[str, Any]] = []
    index: Dict[str, int] = {}
    settlements: List[Dict[str, Any]] = []
    for raw in path.read_text(errors="replace").splitlines():
        if not raw.strip():
            continue
        try:
            obj = json.loads(raw)
        except json.JSONDecodeError:
            rows.append({"unparseable": raw})
            continue
        if "settlement_for" in obj:
            settlements.append(obj)
            continue
        index[obj.get("row_id", "")] = len(rows)
        rows.append(obj)
    for s in settlements:
        i = index.get(s.get("settlement_for", ""))
        if i is None:
            rows.append({"orphan_settlement": s})
            continue
        rows[i]["outcome"] = s["outcome"]
        rows[i]["settled_at"] = s["settled_at"]
        rows[i]["detail"] = s.get("detail", "")
        # Absent on a settlement written before this field existed; the folded row then
        # keeps whatever it had, which is None, and the usage reader says `unattributed`.
        if "foreground" in s:
            rows[i]["foreground"] = s["foreground"]
    return rows


def indeterminate(repo: Optional[str] = None) -> List[Dict[str, Any]]:
    """Rows still `intended`: we said we would send and never recorded an outcome.

    These are reported, never resolved. At startup each one means a send that may or may
    not have landed, and guessing either way is worse than saying so -- "delivered" would
    invent an event and "abandoned" would erase one."""
    return [r for r in read_rows(repo)
            if r.get("outcome") == OUTCOME_INTENDED and "unparseable" not in r]


def prune_outbox(retention_days: float = 7.0, repo: Optional[str] = None) -> List[str]:
    """Delete outbox images older than `retention_days` whose row has SETTLED.

    Two conditions, not one: an unsettled row's image is still live payload, so age alone
    must not remove it. Returns what it deleted. Never touches the ledger."""
    out = outbox_dir(repo)
    if not out.is_dir():
        return []
    settled_paths = {
        r.get("image_path") for r in read_rows(repo)
        if r.get("outcome") in _SETTLED and r.get("image_path")
    }
    cutoff = time.time() - retention_days * 86400
    removed: List[str] = []
    for child in sorted(out.iterdir()):
        if not child.is_file():
            continue
        if str(child) not in settled_paths:
            continue
        if child.stat().st_mtime >= cutoff:
            continue
        child.unlink()
        removed.append(str(child))
    return removed


if __name__ == "__main__":
    import sys
    if "--indeterminate" in sys.argv:
        for r in indeterminate():
            print(json.dumps(r, sort_keys=True))
    elif "--rows" in sys.argv:
        for r in read_rows():
            print(json.dumps(r, sort_keys=True))
    elif "--ledger-path" in sys.argv:
        print(ledger_path())
    else:
        print(__doc__.strip().splitlines()[0])
        print(f"ledger: {ledger_path()}")
        print(f"rows: {len(read_rows())}  indeterminate: {len(indeterminate())}")
