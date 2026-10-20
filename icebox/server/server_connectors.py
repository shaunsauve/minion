#!/usr/bin/env python3
"""server_connectors.py — E15.20. The server as the registry of authenticated sessions.

docs/DESIGN.md § Connectors: "The server is the registry of authenticated sessions. A row
is one login: platform, a label the operator chose (`work`, `personal`), and state
(`ready`, `expired`, `unknown`). A platform may appear on several rows. Two Facebook
accounts are two rows." So `establish()` always mints a NEW id — it is never derived from
platform+label, which is exactly the collision that would make two accounts on the same
platform indistinguishable.

THE SECRET NEVER CROSSES INTO AN HTTP RESPONSE. Every read in this module (`list_connectors`,
`detail`) returns through `_public()`, which drops `secret` and `browser_profile` before the
caller ever sees the dict — there is exactly one place a leak could start, and exactly one
place to check it. The one function that returns the full row, `resolve_for_use()`, is an
in-process call for whatever actually sets up a session's browser session (E15.18's schedule
fire is the intended caller) and is deliberately NOT wired to any route — serializing its
return value over HTTP is the bug this module exists to make impossible by construction,
not by discipline.

Storage is this server's own machine-local runtime dir (same `<git-common-dir>/iahp-server/`
every other machine-local state here uses), never a project file — DESIGN.md: "The secret
and the browser profile live in the machine-local server config, never in a project file."
"""

import json
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional

import atomic_state

STATE_BASENAME = "connectors.json"
RECENT_USES_KEPT = 5


class ConnectorError(RuntimeError):
    pass


def state_path(runtime_dir) -> Path:
    return Path(runtime_dir) / STATE_BASENAME


def _read_state(runtime_dir) -> Dict:
    try:
        data = json.loads(state_path(runtime_dir).read_text())
    except (OSError, ValueError):
        return {"connectors": {}}
    if not isinstance(data, dict) or not isinstance(data.get("connectors"), dict):
        return {"connectors": {}}
    return data


def _write_state(runtime_dir, data: Dict) -> None:
    path = state_path(runtime_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = tempfile.NamedTemporaryFile("w", dir=str(path.parent), delete=False)
    try:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    finally:
        tmp.close()
    os.replace(tmp.name, path)


def _update_state(runtime_dir, mutate):
    """THE ONLY way to read-modify-write the connector store, and the reason it exists.

    THE STORE IS SHARED: it lives in the server's runtime directory, which is
    `<git-common-dir>/iahp-server/` — one directory for every server that serves this
    repository, whatever port it is on. Two servers on two ports in one repo is a
    SUPPORTED state (the singleton lock is per-PORT now, so a fixture can run its own
    server without killing the operator's), and this file was written with no lock at
    all: read the whole file, add a row, write the whole file back. Two servers
    establishing two different logins at once meant the second write dropped the first
    one's row — and a login the operator can no longer see is a secret they cannot
    replace, because `establish()` always mints a NEW id and there is no other handle on
    the row that was lost.

    `mutate` receives the file as it is ON DISK AT THIS INSTANT, read UNDER the lock."""
    return atomic_state.update_json(
        state_path(runtime_dir), mutate,
        read=lambda path: _read_state(Path(path).parent),
        write=lambda path, data: _write_state(Path(path).parent, data),
    )


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _public(row: Dict) -> Dict:
    """Every field except `secret` and `browser_profile` — the only view that ever reaches
    HTTP. See the module docstring."""
    return {k: v for k, v in row.items() if k not in ("secret", "browser_profile")}


def list_connectors(runtime_dir) -> List[Dict]:
    state = _read_state(runtime_dir)
    return [_public(row) for row in state["connectors"].values()]


def detail(runtime_dir, connector_id: str) -> Optional[Dict]:
    state = _read_state(runtime_dir)
    row = state["connectors"].get(connector_id)
    return _public(row) if row is not None else None


def establish(runtime_dir, platform: str, label: str, secret: str,
              browser_profile: Optional[str] = None, state_value: str = "ready") -> Dict:
    """A NEW row — this is the operator's "set up a login" action, done once at the
    browser. `state_value` defaults to `ready`; a caller proving the display states
    (`expired`, `unknown`) passes one explicitly, which is the fixture path the epic's own
    PROVEN BY calls for ("a fixture session, not a live account") rather than this module
    growing a live verifier it cannot exercise outside a real browser.
    """
    if not platform or not label:
        raise ConnectorError("platform and label are both required")
    if not secret:
        raise ConnectorError("establish needs a secret")

    def mutate(data: Dict) -> Dict:
        cid = uuid.uuid4().hex[:12]
        row = {
            "id": cid,
            "platform": platform,
            "label": label,
            "state": state_value,
            "secret": secret,
            "browser_profile": browser_profile,
            "last_accepted": _now(),
            "recent_uses": [],
        }
        data["connectors"][cid] = row
        return row

    return _public(_update_state(runtime_dir, mutate))


def replace(runtime_dir, connector_id: str, secret: str,
            browser_profile: Optional[str] = None, state_value: str = "ready") -> Dict:
    """Re-authenticate an EXISTING row: same id, same platform and label, a fresh secret.
    The operator reaches for this once a login has expired; a brand-new login is
    `establish()`, which mints its own id instead of overwriting one."""

    def mutate(data: Dict) -> Dict:
        row = data["connectors"].get(connector_id)
        if row is None:
            raise ConnectorError(f"no connector {connector_id!r} to replace")
        if not secret:
            raise ConnectorError("replace needs a secret")
        row["secret"] = secret
        if browser_profile is not None:
            row["browser_profile"] = browser_profile
        row["state"] = state_value
        row["last_accepted"] = _now()
        return row

    return _public(_update_state(runtime_dir, mutate))


def resolve_for_use(runtime_dir, connector_id: str, used_by: Optional[str] = None) -> Dict:
    """The full row — secret included — for whatever sets up a session's browser session.
    In-process only: there is no route that calls this and returns its result, because a
    caller that did would be handing the secret back over HTTP, which is exactly what
    DESIGN.md's "a prompt does not carry the password" forbids. Records `used_by` (a
    schedule or agent name) in a short recent-uses log for the detail page; never logs the
    secret itself.
    """
    def mutate(data: Dict) -> Dict:
        row = data["connectors"].get(connector_id)
        if row is None:
            raise ConnectorError(f"no connector {connector_id!r}")
        if used_by:
            row.setdefault("recent_uses", []).insert(0, {"by": used_by, "at": _now()})
            row["recent_uses"] = row["recent_uses"][:RECENT_USES_KEPT]
        return row

    return dict(_update_state(runtime_dir, mutate))
