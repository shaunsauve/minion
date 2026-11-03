#!/usr/bin/env python3
"""The browser bridge: pairing, the pane channel, and the grant.

Decisions that do not need a socket live in this module so a test can call them
directly. tmux attach and HTTP stay at the edge (this file, and
server_routes/browser.py). The extension is the only thing that reads a tab.
This process holds the second tmux client on the server's own port.

The pairing token is written once, mode 0600, and is never placed in a response.
A control request without it is refused. list-tabs and read-page also require
it, and they answer only for the session the panel currently holds.
"""

from __future__ import annotations

import fcntl
import hmac
import os
import pty
import secrets
import select
import struct
import subprocess
import termios
import threading
import time
from pathlib import Path
from typing import Dict, List, Optional

import server_connectors
import server_send
import server_sessions

PAIR_BASENAME = "browser-pair"
UNPAIRED_SENTENCE = "browser bridge requires the pairing token"
LOSS_SENTENCE = "browser tools are refused"
LOGIN_IN_PANE = "the login happens in the pane"
HELD_SENTENCE = "this session is already held by another panel"
LIST_TABS_PATH = "/browser/tabs"
READ_PAGE_PATH = "/browser/page"

_lock = threading.Lock()
_grants: Dict[str, str] = {}          # session name -> claim id
_channels: Dict[str, "Channel"] = {}  # session name -> second tmux client
_observed: Dict[str, Dict] = {}       # session name -> {tabs, text}


def grant_sentence(server_url: str, session: str, pair_file: str) -> str:
    """The notice injected into the pane. Pure. The url is the project's marker.

    The pairing token is not in this sentence. The pane is told the header name
    and the mode-0600 file to read, which is how that session presents the token.
    """
    return (
        "browser tools are on: list tabs (POST /browser/tabs) and read page (POST /browser/page). "
        "They work only while this panel holds the session. "
        f"The server address is {server_url}. "
        f"The session name is {session}. "
        "Send header X-Iahp-Pair with the contents of the mode-0600 file. "
        f"The pairing file is {pair_file}."
    )


def loss_sentence(server_url: str) -> str:
    """The disconnect notice. Same facts as the grant, and the tools are refused.

    The token is not in this sentence. The address is the project's marker.
    """
    return (
        "browser tools are refused: list tabs (POST /browser/tabs) and read page "
        "(POST /browser/page). They work only while this panel holds the session. "
        f"The server address is {server_url}."
    )


def pair_path(runtime_dir) -> Path:
    return Path(runtime_dir) / PAIR_BASENAME


def ensure_pair(runtime_dir) -> None:
    """Create the token file if it is absent. Never returns the token."""
    path = pair_path(runtime_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        os.chmod(path, 0o600)
        return
    token = secrets.token_urlsafe(32)
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(fd, (token + "\n").encode())
    finally:
        os.close(fd)
    os.chmod(path, 0o600)


def _read_token(runtime_dir) -> str:
    ensure_pair(runtime_dir)
    return pair_path(runtime_dir).read_text().strip()


def pair_ok(runtime_dir, presented: Optional[str]) -> bool:
    if not presented:
        return False
    return hmac.compare_digest(_read_token(runtime_dir), presented.strip())


def choice_payload(managed, session_names: List[str], connectors: List[Dict]) -> Dict:
    """The panel's two lists. Reads nothing mutable and starts nothing."""
    projects = []
    for raw in managed or []:
        path = Path(str(raw))
        if path.is_dir():
            projects.append({"path": str(path.resolve()), "name": path.name})
    public = []
    for row in connectors or []:
        public.append({
            "id": row.get("id"),
            "label": row.get("label"),
            "state": row.get("state"),
        })
    return {
        "sessions": list(session_names),
        "projects": projects,
        "connectors": public,
    }


def is_holder(session: str) -> bool:
    with _lock:
        return session in _grants


def holder(session: str) -> Optional[str]:
    with _lock:
        return _grants.get(session)


def _set_holder(session: str, claim: str) -> None:
    with _lock:
        _grants[session] = claim


def _drop_holder(session: str) -> None:
    with _lock:
        _grants.pop(session, None)


def address_for(project: str, port: int) -> str:
    """The server url the project's marker names, else the loopback address for `port`.

    The marker lives at the project root. A session cwd may be a directory inside
    that root, so walk parents until a marker appears.
    """
    import json
    import server_marker

    current = Path(project).resolve()
    for candidate in [current, *current.parents]:
        marker = candidate / ".iahp" / "marker.json"
        if not marker.is_file():
            continue
        try:
            data = json.loads(marker.read_text())
        except (OSError, ValueError):
            break
        url = (data.get("server") or {}).get("url") if isinstance(data, dict) else None
        if isinstance(url, str) and url:
            return url
        break
    return server_marker.server_url(port)


def _in_managed(path: Path, managed) -> bool:
    resolved = path.resolve()
    for root in managed or []:
        try:
            root_path = Path(root).resolve()
        except OSError:
            continue
        try:
            resolved.relative_to(root_path)
            return True
        except ValueError:
            continue
    return False


def public_connector(runtime_dir, connector_id: Optional[str]) -> Optional[Dict]:
    """Label and state only. Never calls resolve_for_use."""
    if not connector_id:
        return None
    for row in server_connectors.list_connectors(runtime_dir):
        if row.get("id") == connector_id:
            return {"id": row.get("id"), "label": row.get("label"), "state": row.get("state")}
    return None


def attended_start(name: str, project: str, command: Optional[str], connector: Optional[Dict],
                   managed) -> Dict:
    """Start a session from the panel. A rejected token starts nothing.

    A connector that is missing or not ready still starts: a person is at the
    pane. The secret is not read and is not returned.
    """
    path = Path(project)
    if not path.is_dir() or not _in_managed(path, managed):
        return {"started": False, "session": name, "reason": f"{project} is not a managed project"}
    cwd = str(path.resolve())
    token = command if isinstance(command, str) else ""
    if token == "":
        result = server_sessions.start(name, cwd)
    elif not server_sessions.command_token_ok(token):
        return {
            "started": False,
            "session": name,
            "reason": "agent must be a single command token",
        }
    else:
        result = server_sessions.start_command(name, cwd, token)
    if not result.started:
        return {"started": False, "session": name, "reason": result.reason}
    ready = bool(connector) and connector.get("state") == "ready"
    return {
        "started": True,
        "session": name,
        "reason": result.reason,
        "cwd": cwd,
        "login": "already on disk" if ready else LOGIN_IN_PANE,
    }


def capture(session: str) -> str:
    proc = subprocess.run(
        ["tmux", "capture-pane", "-p", "-J", "-S", "-80", "-t", session],
        capture_output=True, text=True, check=False,
    )
    if proc.returncode != 0:
        return ""
    return proc.stdout


def pane_pid(session: str) -> Optional[int]:
    for pane in server_sessions.list_panes():
        if pane.session == session and pane.pid:
            return pane.pid
    return None


class Channel:
    """One `tmux attach-session` client. Closing it does not kill the session."""

    def __init__(self, session: str):
        self.session = session
        self.master, slave = pty.openpty()
        self.tty = os.ttyname(slave)
        # The pty is a new terminal. Inheriting TERM=dumb (or a tmux terminfo
        # entry) makes attach exit with "terminal does not support clear".
        # Wide enough that the grant sentence stays on one row. A wrapped
        # capture drops the character in the last column, so the pane text
        # no longer contains the sentence the server sent.
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 800, 0, 0))
        env = os.environ.copy()
        env.pop("TMUX", None)
        env["TERM"] = "xterm-256color"
        self.proc = subprocess.Popen(
            ["tmux", "attach-session", "-t", session],
            stdin=slave, stdout=slave, stderr=slave,
            env=env, start_new_session=False,
        )
        os.close(slave)
        self._stop = False
        self._thread = threading.Thread(target=self._drain, name=f"bridge-{session}", daemon=True)
        self._thread.start()

    def _drain(self) -> None:
        while not self._stop:
            try:
                ready, _, _ = select.select([self.master], [], [], 0.2)
            except (OSError, ValueError):
                return
            if not ready:
                continue
            try:
                if not os.read(self.master, 4096):
                    return
            except OSError:
                return

    def alive(self) -> bool:
        return self.proc.poll() is None

    def keys(self, text: str) -> None:
        os.write(self.master, text.encode())

    def close(self) -> None:
        self._stop = True
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        try:
            os.close(self.master)
        except OSError:
            pass


def _wait_client(session: str, tty: str, timeout: float = 2.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        proc = subprocess.run(
            ["tmux", "list-clients", "-t", session, "-F", "#{client_tty}"],
            capture_output=True, text=True, check=False,
        )
        if tty in proc.stdout.split():
            return True
        time.sleep(0.05)
    return False


def _wait_inventoried(session: str, project: str, timeout: float = 2.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        names = {s.name for s in server_sessions.inventory([project])}
        if session in names:
            return True
        time.sleep(0.05)
    return False


def _inject(session: str, text: str, project: str) -> Dict:
    try:
        sent = server_send.send_text(
            session, text, [project], repo=project, dry_run=False, debounce_s=0.4,
            timeout_s=8.0, origin="console",
        )
    except server_send.TargetRefused as exc:
        return {"delivered": False, "reason": str(exc)}
    return {"delivered": bool(sent.delivered), "reason": sent.reason, "row_id": sent.row_id}


def open_channel(session: str, project: str, claim: str, port: int, pair_file: str) -> Dict:
    """Attach as another tmux client and tell the pane the tools are on.

    A second claim is refused and does not inject the loss sentence.
    """
    if not any(p.session == session for p in server_sessions.list_panes()):
        return {"attached": False, "reason": f"no session {session!r}"}
    with _lock:
        current = _grants.get(session)
        if current is not None and current != claim:
            return {"attached": False, "reason": HELD_SENTENCE, "holder": current}
    existing = _channels.get(session)
    if existing is not None and existing.alive() and holder(session) == claim:
        return {
            "attached": True,
            "session": session,
            "client_tty": existing.tty,
            "screen": capture(session),
            "already": True,
        }
    channel = Channel(session)
    if not _wait_client(session, channel.tty):
        channel.close()
        return {"attached": False, "reason": "the second tmux client did not attach"}
    _channels[session] = channel
    notice = grant_sentence(address_for(project, port), session, pair_file)
    delivered = _inject(session, notice, project)
    if not delivered["delivered"]:
        channel.close()
        _channels.pop(session, None)
        return {"attached": False, "reason": delivered["reason"], "grant": delivered}
    _set_holder(session, claim)
    return {
        "attached": True,
        "session": session,
        "client_tty": channel.tty,
        "screen": capture(session),
        "grant_delivered": True,
    }


def type_keys(session: str, claim: str, text: str) -> Dict:
    """Keystrokes go to the attach pty. This is not POST /inject."""
    if holder(session) != claim:
        return {"typed": False, "reason": HELD_SENTENCE if holder(session) else LOSS_SENTENCE}
    channel = _channels.get(session)
    if channel is None or not channel.alive():
        return {"typed": False, "reason": "no pane channel"}
    channel.keys(text)
    return {"typed": True, "via": "pty", "session": session}


def screen_of(session: str) -> Dict:
    return {"session": session, "screen": capture(session)}


def close_channel(session: str, claim: str, project: str, port: int) -> Dict:
    """Drop the grant first, then tell the pane the tools are refused.

    The grant is cleared before the loss inject is attempted. A failed inject
    does not put the grant back. The tmux session is not killed.
    """
    if holder(session) not in (None, claim):
        return {"closed": False, "reason": HELD_SENTENCE}
    _drop_holder(session)
    absent = holder(session) is None
    channel = _channels.pop(session, None)
    if channel is not None:
        channel.close()
    delivered = _inject(session, loss_sentence(address_for(project, port)), project)
    return {
        "closed": True,
        "session": session,
        "grant_absent_before_loss": absent,
        "loss_delivered": delivered["delivered"],
        "reason": delivered["reason"],
    }


def remember(session: str, tabs, page_text: str) -> Dict:
    """Store the extension's report, stripped to id, title, url, and visible text."""
    clean_tabs = []
    for tab in tabs or []:
        if not isinstance(tab, dict):
            continue
        clean_tabs.append({
            "id": tab.get("id"),
            "title": tab.get("title"),
            "url": tab.get("url"),
        })
    text = page_text if isinstance(page_text, str) else ""
    _observed[session] = {"tabs": clean_tabs, "text": text}
    return {"remembered": True, "session": session, "tabs": len(clean_tabs)}


def tabs_for(session: str) -> Dict:
    if not is_holder(session):
        return {"ok": False, "detail": LOSS_SENTENCE}
    return {"ok": True, "tabs": list(_observed.get(session, {}).get("tabs") or [])}


def page_for(session: str) -> Dict:
    if not is_holder(session):
        return {"ok": False, "detail": LOSS_SENTENCE}
    return {"ok": True, "text": _observed.get(session, {}).get("text") or ""}


def bridge_start(name: str, project: str, command: Optional[str], connector: Optional[Dict],
                 managed, claim: str, port: int, pair_file: str) -> Dict:
    """Attended start, then the same channel and grant an attach uses."""
    result = attended_start(name, project, command, connector, managed)
    if not result.get("started"):
        return result
    if not _wait_inventoried(name, result["cwd"]):
        return {"started": False, "session": name, "reason": "started but never inventoried"}
    opened = open_channel(name, result["cwd"], claim, port, pair_file)
    result["attached"] = bool(opened.get("attached"))
    result["client_tty"] = opened.get("client_tty")
    result["grant_delivered"] = opened.get("grant_delivered", False)
    if not opened.get("attached"):
        result["channel_reason"] = opened.get("reason")
    return result


def project_for_session(session: str, managed) -> Optional[str]:
    for item in server_sessions.inventory(managed or []):
        if item.name == session and item.cwd:
            return item.cwd
    return None
