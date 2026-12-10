#!/usr/bin/env python3
"""project_asks — the ACTING half of the `.iahp/` marker (E24.3).

WHAT THIS IS. `_shared/server_marker.py` writes the marker: it is the server's half, and it
answers "iahp is running here". This module is the agent's half. `docs/EPICS.md § E24.3`
names the failure this exists to remove — *"a skill that reads the marker and then does nothing,
because the marker's asks are prose and the skill is allowed to ignore prose"* — and prose is
exactly what an agent is allowed to ignore. So the two asks are **verbs with a body**, and a
skill's instruction is a command line rather than a paragraph somebody may or may not honour.

  brief   — read the marker and print what this project is asked to do, AS COMMANDS, with the
            other sessions' ledger blocks already read off disk. Exits 3 when there is no
            marker, because "this project is not registered" is an answer, not a failure.
  post    — post or refresh THIS session's block in the ledger the marker names. The blocks that
            existed when it wrote are printed first, because the read is half the ask and a
            writer that never read is the thing this order exists to make visible.
  daemon  — write or merge this project's `daemon.json` at the project root, and then SAY
            whether the server named by the marker will list it.
  status  — read what is on disk and ask that server what it makes of it. No writes.
  ask     — ask that server to act on this project's daemon: `restart` or `stop`, nothing
            else. Writes a request FILE into `.iahp/requests/` and prints where the answer
            will appear — the server settles it on its own loop and writes the receipt back
            into the same file, and `status` reads those receipts.

WHY IT IS NOT PROSE IN A SKILL. Baseline's own rule is that an unenforced rule something else
**relies on** is a different kind of problem from one nobody relies on, and the fix is "a
mechanism or a smaller claim". The marker is load-bearing — the operator's whole third request
is "the skills act on it" — so the mechanism is this file.

WHY `ask` DOES NOT CHECK WHICH VERBS ARE ALLOWED, and that is the point rather than an
oversight. `docs/EPICS.md § E25.3` requires the SERVER to refuse a verb an agent may not
carry, and a client-side allowlist would make that refusal unreachable: the tool would decline
to write the file, so the server would never see the request and the sentence an agent reads
would be this tool's manners rather than iahp's rules. So `--verb forget` is accepted here,
written, and refused by the server with its own reason — which is also the only way anybody can
check that the refusal is real. See `server_daemons.py § AGENT_VERBS` in the minion-watch repo (~/src/minion-watch) for the subset and
why each member is in it.

See also:
  _shared/server_marker.py  - writes the marker and names the ledger; the writer, never a reader.
  server_daemons.py (in the minion-watch repo (~/src/minion-watch)) - `discover()`: what the server looks at, the ONE gap this module
                              has to work around (see § THE GAP), `AGENT_VERBS`, and
                              `settle_requests()`, which decides what the file below means.
  server_registry.py (same repo) - a registry row's `origin`: `declared` vs `discovered`.
  skills/claim/SKILL.md § Act on the marker - the skill that runs these, and the commands it carries.
  docs/DESIGN.md § Servers (same repo) - the same rules stated as product behaviour rather than as a procedure.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

# THE MARKER'S OWN NAMES are imported, never retyped. A second copy of the string `.iahp` in
# two modules is two facts, and the day one of them moves this module reads a directory that
# nothing writes. `server_marker` is imported by path rather than by name because this file
# runs as a script from any directory in any project, while the server's modules resolve only
# when `_shared/` is on the path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import server_marker  # noqa: E402  (the path insert above is the reason)

RECIPE_BASENAME = "daemon.json"

# HOW LONG ANY HTTP CALL GETS, and why the number is small. The one call this module makes is a
# liveness question ("will the server list what I just wrote?") asked of a loopback server on
# this machine. Two seconds is longer than a local answer takes by orders of magnitude and short
# enough that a stopped server does not hang the skill that asked.
HTTP_TIMEOUT = 2.0

# ONE BLOCK PER SESSION, and the heading that delimits one. `server_marker._LEDGER_HEADER`
# promises exactly this shape to whoever reads the file by hand, so the two must agree — and a
# ledger block a second reader cannot find is the failure `post` exists to prevent.
_BLOCK_HEADING = "## "


# -- finding the marker ---------------------------------------------------------

def _git(*args, cwd) -> subprocess.CompletedProcess:
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}
    try:
        return subprocess.run(["git", *args], cwd=str(cwd), env=env,
                              capture_output=True, text=True, check=False)
    except OSError:
        return subprocess.CompletedProcess(args, 1, "", "")


def _common_dir(project: str) -> Optional[Path]:
    out = _git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=project)
    answer = out.stdout.strip() if out.returncode == 0 else ""
    return Path(answer) if answer else None


def find_marker(project: str) -> Tuple[Optional[Dict], str]:
    """The marker for this project, and where it was found.

    THE FALLBACK IS THE SECOND GAP, and it is the one that bites the operator's own words.
    A marker is written at the **registered path** — one working tree — and `git rev-parse
    --git-common-dir` means a linked worktree of that same repository resolves to the SAME
    registry key. So an agent sitting in a worktree, which is precisely the session the
    coordination ask exists for, finds no `.iahp/` of its own and learns nothing. The primary
    checkout is `<common dir>/..`, and that marker describes this same codebase and this same
    server, so it is read from there and **said to have been read from there**.

    It is not a symlink and it is not a copy: nothing is written outside the tree the marker
    already belongs to, and the project's own `git status` is untouched by reading it.
    """
    doc = server_marker.read_marker(project)
    if doc:
        return doc, "this project"
    common = _common_dir(project)
    if common is None:
        return None, "no marker here, and this is not a git repository"
    primary = common.parent
    if str(primary) == str(Path(project).resolve() if Path(project).exists() else primary):
        return None, "no marker here, and the primary checkout has none either"
    doc = server_marker.read_marker(str(primary))
    if doc:
        return doc, f"the primary checkout of this repository ({primary})"
    return None, "no marker in this worktree or in its primary checkout"


# -- asking the server ----------------------------------------------------------

def _get_json(url: str) -> Tuple[Optional[Dict], str]:
    """`GET <url>` as JSON, or `(None, why)`. NEVER raises: a stopped server is an answer
    (`unknown`), not a crash, and a skill asking "will this be listed" must get a sentence
    rather than a traceback."""
    req = urllib.request.Request(url, headers={"X-Iahp-Source": "skill", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8")), ""
    except urllib.error.HTTPError as exc:
        return None, f"the server answered {exc.code} on {url}"
    except urllib.error.URLError as exc:
        return None, f"the server at {url} did not answer ({exc.reason})"
    except (ValueError, OSError) as exc:
        return None, f"could not read {url} ({exc})"


def registry_origin(marker: Dict) -> str:
    """`declared` when a `managed` line named this repo, anything else when a scan root merely
    found it — read from the server's OWN row, never inferred from the marker's silence. The
    marker does not carry it (`server_marker.build` names key, path and asks), and guessing
    would be the same defect as storing a liveness answer in a file that outlives it."""
    url = (marker.get("server") or {}).get("url")
    key = (marker.get("project") or {}).get("key")
    if not url or not key:
        return "unknown"
    doc, why = _get_json(f"{url}/projects")
    if doc is None:
        return f"unknown ({why})"
    for row in doc.get("projects") or []:
        if row.get("key") == key:
            return row.get("origin") or "discovered"
    return "unknown (the server no longer lists this project)"


def listed_daemons(marker: Dict) -> Optional[List[Dict]]:
    """What the server would show on its Servers screen right now, or None when it did not
    answer. Read from `/daemons` — the server's own answer, which is the only thing that
    settles "the operator can see it"."""
    url = (marker.get("server") or {}).get("url")
    if not url:
        return None
    doc, _why = _get_json(f"{url}/daemons")
    return None if doc is None else list(doc.get("daemons") or [])


# -- the ledger -----------------------------------------------------------------

def ledger_of(marker: Dict) -> Optional[str]:
    ledger = marker.get("ledger")
    return ledger if isinstance(ledger, str) and ledger else None


def read_blocks(path: str) -> List[Tuple[str, List[str]]]:
    """The ledger's blocks as `(heading, lines)`, in file order. The heading text carries the
    `## ` prefix so a writer can put the block back byte-for-byte rather than reassembling it
    from parsed pieces — a ledger whose whitespace shifts on every refresh is a ledger nobody
    can diff."""
    try:
        text = Path(path).read_text()
    except OSError:
        return []
    blocks: List[Tuple[str, List[str]]] = []
    heading, lines = None, []
    for line in text.splitlines():
        if line.startswith(_BLOCK_HEADING):
            if heading is not None:
                blocks.append((heading, lines))
            heading, lines = line, []
        elif heading is not None:
            lines.append(line)
    if heading is not None:
        blocks.append((heading, lines))
    return blocks


def _session_slug(name: str) -> str:
    """A heading an agent can find again by name, and that cannot collide with the server's
    header (`# `, one hash) or with another session's block."""
    slug = re.sub(r"\s+", "-", name.strip())
    return slug or "unnamed-session"


def post_block(path: str, session: str, doing: str, touched: List[str],
               handing: Optional[str], now: Optional[int] = None) -> Tuple[bool, str]:
    """Post or refresh THIS session's block. Refresh is by exact heading, so a second post from
    the same session REPLACES its block instead of appending a second one — the ledger's own
    header promises "one block per session" and an append-only writer would break that promise
    on the second call.

    The write is `O_APPEND`, so two sessions posting at the same moment cannot lose each other's
    bytes; each rewrites only its own block, in place, when its own block already exists."""
    heading = f"{_BLOCK_HEADING}{_session_slug(session)}"
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now if now is not None else time.time()))
    body = [f"{heading}", ""]
    body.append(f"- session: `{session}`")
    body.append(f"- updated: `{stamp}`")
    body.append(f"- doing: {doing}")
    if touched:
        body.append(f"- touched: {', '.join(touched)}")
    if handing:
        body.append(f"- handing on: {handing}")
    body.append("")

    p = Path(path)
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        existing = p.read_text() if p.exists() else ""
    except OSError as exc:
        return False, f"could not read {path}: {exc}"

    lines = existing.splitlines(keepends=True)
    first = next((i for i, ln in enumerate(lines) if ln.rstrip("\n") == heading), None)
    if first is None:
        try:
            with open(p, "a") as fh:
                # A BLANK LINE BEFORE THE BLOCK, because this is a file people open. The
                # server's header is prose, and a block welded onto its last line reads as
                # part of it.
                if existing and not existing.endswith("\n"):
                    fh.write("\n")
                if existing and not existing.endswith("\n\n"):
                    fh.write("\n")
                fh.write("\n".join(body) + "\n")
        except OSError as exc:
            return False, f"could not write {path}: {exc}"
        return True, f"posted a block headed {heading} in {path}"

    # THIS SESSION'S BLOCK ONLY, AND ONLY UP TO THE NEXT ONE. The end is the FIRST heading after
    # ours, not the last: taking the last would have a refresh swallow every block a peer posted
    # after ours, which is the worst possible failure for a file whose entire purpose is that
    # peers' blocks survive.
    last = len(lines)
    for i in range(first + 1, len(lines)):
        if lines[i].startswith(_BLOCK_HEADING):
            last = i
            break
    merged = "".join(lines[:first]) + "\n".join(body) + "\n" + "".join(lines[last:])
    try:
        with open(p, "w") as fh:
            fh.write(merged)
    except OSError as exc:
        return False, f"could not write {path}: {exc}"
    return True, f"refreshed the block headed {heading} in {path}"


def print_ledger(path: Optional[str], exclude: Optional[str] = None) -> None:
    """What the OTHER sessions have said. Printed in full, not summarised: the read exists so a
    reader can see what a peer is touching, and a summary is a thing nobody can act on."""
    if not path:
        print("  (the marker names no ledger path)")
        return
    if not Path(path).exists():
        print(f"  (no ledger at {path} yet)")
        return
    blocks = read_blocks(path)
    if not blocks:
        print(f"  ({path} has no session blocks yet)")
        return
    print(f"  {path}")
    mine = _session_slug(exclude) if exclude else None
    for heading, lines in blocks:
        if mine and heading == f"{_BLOCK_HEADING}{mine}":
            continue
        print(f"    {heading}")
        for line in lines:
            if line.strip():
                print(f"      {line.strip()}")


# -- the daemon recipe ----------------------------------------------------------

RECIPE_TEMPLATE = {
    "daemons": [
        {"id": "<a short name for this daemon>",
         "command": ["<the argv, as a list of strings — {port} is replaced with a free port>"],
         "cwd": ".",
         "watch": ["<paths whose change should restart it>"]}
    ]
}


def read_recipe(path: Path) -> Tuple[Dict, Optional[str]]:
    """The recipe file, or a refusal sentence. Mirrors `_read_recipe_file`'s tolerance: a file
    that cannot be read must not be silently replaced, because the alternative is clobbering a
    recipe a human wrote and an agent will be looking for their daemon."""
    if not path.exists():
        return {"daemons": []}, None
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        return {}, f"{path} could not be read ({exc}) — fix it by hand; this command will not overwrite it"
    if not isinstance(data, dict) or not isinstance(data.get("daemons"), list):
        return {}, f"{path} has no `daemons` list — fix it by hand; this command will not overwrite it"
    return data, None


def write_recipe(project: str, daemon_id: str, command: List[str], cwd: str,
                 watch: List[str]) -> Tuple[bool, str]:
    """Write or MERGE one entry into `<project>/daemon.json`.

    Merged rather than written, because `daemon.json` is one file per project and two sessions
    in one project are the normal case, not the edge case: a writer that replaced the file would
    delete a peer's daemon, and the row it deleted is the one the peer is looking for."""
    path = Path(project) / RECIPE_BASENAME
    data, refusal = read_recipe(path)
    if refusal:
        return False, refusal
    entries = [e for e in data["daemons"]
               if not (isinstance(e, dict) and e.get("id") == daemon_id)]
    replaced = len(entries) != len(data["daemons"])
    entry = {"id": daemon_id, "command": command}
    if cwd:
        entry["cwd"] = cwd
    if watch:
        entry["watch"] = watch
    entries.append(entry)
    data["daemons"] = entries
    tmp = path.with_name(path.name + ".tmp")
    try:
        with open(tmp, "w") as fh:
            json.dump(data, fh, indent=1)
            fh.write("\n")
        os.replace(tmp, path)
    except OSError as exc:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        return False, f"could not write {path}: {exc}"
    verb = "replaced" if replaced else "added"
    return True, f"{verb} the {daemon_id!r} daemon in {path} ({len(entries)} recipe(s) in the file)"


def recipe_row(marker: Dict, project: str, daemon_id: str) -> str:
    """What the server does with what is on disk — and, when it does not, WHICH of the two
    reasons applies, because "not listed" is one sentence and the agent has two different
    things to do about it.

    **THE GAP IS CLOSED (E25.1), and this function used to be the place that admitted it.**
    `server_daemons.discover()` was fed `server.managed` and NOT the registry, so a project
    registered only because a scan root happened to contain it carried a marker whose first
    ask could not succeed: the agent wrote a correct `daemon.json`, nothing listed, and iahp
    looked broken — `T-DAEMON-DISCOVERY-MANAGED-ONLY`, the defect E25.1 fixed by feeding
    discovery `server.managed` ∪ the registry (`server_daemons.servable_projects`). So a
    recipe at the root of ANY registered project is now listed, and the origin is still read
    and still reported — because it now tells the agent something true and useful: how long
    the project survives a scan (a declared one is kept even when unreachable; a merely found
    one is not), which is the difference between "this is registered" and "this is DECLARED".
    What is left is the case the union cannot fix: a project the server no longer lists at
    all, and an agent is told to re-read after a rescan rather than handed a silent no-op."""
    key = f"{Path(project)}::{daemon_id}"
    rows = listed_daemons(marker)
    origin = registry_origin(marker)
    if rows is None:
        return ("  the server named by the marker did not answer, so whether this daemon is "
                "listed is UNKNOWN — check the Servers screen")
    hit = [r for r in rows if r.get("key") == key]
    if hit:
        state = hit[0].get("state") or "?"
        port = hit[0].get("port")
        where = f" on port {port}" if port else ""
        return (f"  the server LISTS it: {key} — state {state}{where}; the operator can "
                f"start, stop, restart and inject into it")
    if origin.startswith("unknown"):
        return (f"  the server does NOT list {key}, and it says why about this project either: "
                f"origin={origin}. Check the Servers screen before assuming the recipe is wrong.")
    return (f"  the server does NOT list {key}, though its registry row says "
            f"origin={origin!r} — so the project IS registered and a `daemon.json` at the root "
            f"is discovered. Re-read `GET /daemons` after a rescan (the page's `rescan` "
            f"button), and check the recipe parses: an `invalid` row keeps its place and says why.")


# -- a lifecycle request (E25.3) -------------------------------------------------

# What the request file is called, and the shape of what is inside it. The KIND and VERSION
# are the same two fields the marker carries and for the same reason: a reader must be able to
# tell this file from something else that happens to be a JSON object in the same directory,
# without inferring it from the fields that happen to be there today.
REQUEST_KIND = "iahp.daemon-request"
REQUEST_VERSION = 1


def _request_name(verb: str, daemon_id: str, now_ns: int) -> str:
    """A filename whose SORT ORDER is the order asks were made in, and that a human can read.

    The timestamp leads and is fixed-width, so `sorted()` is chronological — which is the only
    order `server_daemons.settle_requests` has to choose between two asks in one pass. The
    nonce covers two asks of the same verb and daemon inside the same second, which is the one
    pair that could otherwise collide; two DIFFERENT verbs or ids differ earlier in the name,
    so neither can overwrite the other."""
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now_ns / 1e9))
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", daemon_id).strip("-") or "unnamed"
    return f"{stamp}-{verb}-{slug}-{now_ns & 0xFFFF:04x}.json"


def read_request_file(path: Path) -> Tuple[Optional[Dict], str]:
    """One request file, or the sentence saying why it is not one. Never raises — a request
    this tool cannot read is a fact to report, not a reason to fail a command that only wanted
    to list them."""
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        return None, f"{path.name} could not be read ({exc})"
    if not isinstance(data, dict):
        return None, f"{path.name} is not a JSON object"
    return data, ""


def list_requests(project: str) -> List[Dict]:
    """Every request this project has asked, oldest first, each with what became of it.

    Read off disk rather than off the server, because the receipt the server writes IS in
    these files — asking `GET /daemons` for it would be asking the writer what it wrote, and a
    request that was REFUSED is one the server never acts on again, so it is also the request
    most worth being able to read without the server running."""
    directory = server_marker.request_dir(project)
    if not directory.is_dir() or directory.is_symlink():
        return []
    out = []
    for path in sorted(directory.glob("*.json")):
        doc, invalid = read_request_file(path)
        out.append({"path": str(path), "doc": doc, "invalid": invalid})
    return out


def unsettled(project: str, daemon_id: str, verb: str) -> Optional[str]:
    """The name of an earlier ask for this same daemon and verb that the server has not
    answered yet, or None.

    **THIS IS A GUARD AGAINST AN AGENT ASKING TWICE, NOT AGAINST THE SERVER ACTING TWICE** —
    the server settles each request exactly once whatever this returns (its receipt is the
    state), so a request that slipped past here would be honoured a second time, not ignored.
    What it buys is that a confused agent gets ONE refusal with a sentence instead of two acts
    on one daemon in the same second, and that a retry loop — an agent re-running its command
    because it did not see a receipt land — cannot turn one intent into a queue of them.
    """
    for entry in list_requests(project):
        doc = entry["doc"]
        if not doc or doc.get("settled"):
            continue
        if doc.get("id") == daemon_id and doc.get("verb") == verb:
            return Path(entry["path"]).name
    return None


def write_request(project: str, daemon_id: str, verb: str, why: Optional[str],
                  session: Optional[str], now_ns: Optional[int] = None) -> Tuple[bool, str, str]:
    """Write one request into `.iahp/requests/`, atomically, and report where it went.

    NO ADDRESS AND NO KEY ARE WRITTEN, and that is the shape of the mechanism rather than a
    simplification of it: the server derives the daemon from the directory it found the file in
    and the `id`, so anything else in here would be a fact the agent had to know to be able to
    ask for something it already knows — its own working directory and the id it put in
    `daemon.json`. `project` is recorded for the reader, never for attribution.

    The tmp file is `os.replace`d like every other write here, so a server ticking once a
    second can never read half a request."""
    now_ns = time.time_ns() if now_ns is None else now_ns
    directory = server_marker.request_dir(project)
    name = _request_name(verb, daemon_id, now_ns)
    path = directory / name
    doc = {
        "version": REQUEST_VERSION,
        "kind": REQUEST_KIND,
        "verb": verb,
        "id": daemon_id,
        "project": str(Path(project).resolve()),
        "requested_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_ns / 1e9)),
        "requested_at_epoch": now_ns / 1e9,
    }
    if session:
        doc["requested_by"] = session
    if why:
        doc["why"] = why
    tmp = path.with_name(path.name + ".tmp")
    try:
        directory.mkdir(parents=True, exist_ok=True)
        with open(tmp, "w") as fh:
            json.dump(doc, fh, indent=1, sort_keys=True)
            fh.write("\n")
        os.replace(tmp, path)
    except OSError as exc:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        return False, "", f"could not write {path}: {exc}"
    return True, str(path), name


def print_requests(project: str, only: Optional[str] = None) -> None:
    """What was asked of iahp on this project's behalf, and what it did about each one.

    THE RECEIPT'S OWN WORDS, because a summary here would be the second place for the server's
    refusals to drift — the same reason `project_fact` returns a bare boolean rather than a
    sentence."""
    entries = list_requests(project)
    if not entries:
        print("  (no agent has asked iahp to do anything in this project yet)")
        return
    for entry in entries:
        doc = entry["doc"]
        if doc is None:
            print(f"    {Path(entry['path']).name}: NOT A REQUEST — {entry['invalid']}")
            continue
        if only and doc.get("id") != only:
            continue
        who = f" by {doc['requested_by']}" if doc.get("requested_by") else ""
        when = doc.get("requested_at") or "(no timestamp)"
        settled = doc.get("settled") or {}
        state = settled.get("state") or "NOT ANSWERED YET"
        print(f"    {doc.get('verb')} {doc.get('id')}{who} at {when} — {state}")
        if doc.get("why"):
            print(f"      because: {doc['why']}")
        if settled.get("reason"):
            print(f"      {settled['reason']}")


# -- the verbs ------------------------------------------------------------------

def _resolve(args) -> Tuple[Optional[Dict], str, Optional[Dict]]:
    project = Path(args.project).resolve() if args.project else Path.cwd()
    if not project.is_dir():
        print(f"project_asks: {project} is not a directory", file=sys.stderr)
        return None, "", None
    marker, where = find_marker(str(project))
    return marker, where, project


def cmd_brief(args) -> int:
    marker, where, project = _resolve(args)
    if marker is None:
        print(f"project_asks: no `.iahp/` marker — {where}. Nothing to do; this project is not "
              f"registered with an iahp server.")
        return 3
    server = (marker.get("server") or {}).get("url", "?")
    ledger = ledger_of(marker)
    origin = registry_origin(marker)
    # "unknown" is NOT "not declared", and printing it as one would have an agent conclude its
    # daemon will be invisible on the strength of a server that was merely not answering.
    if origin == "declared":
        declared = ("declared — a daemon.json written here WILL be listed, and this project is "
                    "kept even when unreachable")
    elif origin.startswith("unknown"):
        declared = "could not be read from the server; see `daemon` below before believing either way"
    else:
        declared = (f"origin={origin!r} — found by a scan rather than declared, and a "
                    f"daemon.json written here WILL still be listed; only the project's "
                    f"survival across a scan differs")
    print(f"project_asks: this project carries a marker, read from {where}.")
    print(f"  server:  {server}")
    print(f"  origin:  {declared}")
    print(f"  ledger:  {ledger or '(none named)'}")
    print("\nWHAT THIS PROJECT IS ASKED TO DO — verbatim from the marker:")
    for i, ask in enumerate(marker.get("asks") or [], 1):
        print(f"  {i}. {ask}")
    print("\nWHAT THE OTHER SESSIONS HAVE SAID (the read, before you act):")
    print_ledger(ledger)
    print("\nTHE COMMANDS, in the order to run them from here:")
    print(f"  python3 {sys.argv[0]} post --session \"$NAME\" --doing \"<what you are about to do\" \\")
    print(f"      --touched \"<files or areas>\" [--handing \"<what you leave for the next session>\"]")
    print(f"  python3 {sys.argv[0]} daemon --id <name> --command '[\"<argv>\"]' [--cwd .] [--watch <path>]")
    print(f"  python3 {sys.argv[0]} ask --id <name> --verb restart|stop [--why \"<why>\"] "
          f"[--session \"$IAHP_WORKER_ID\"]")
    print(f"  python3 {sys.argv[0]} status --id <name>")
    print("\nA daemon recipe is a FILE, and this is its whole shape:")
    print(json.dumps(RECIPE_TEMPLATE, indent=2))
    print(f"  It belongs at {Path(project) / RECIPE_BASENAME} — the project ROOT. iahp re-reads "
          f"that file on every request, so nothing else has to be told to notice it.")
    print("\nAN ASK IS ALSO A FILE, and it is the only way to ask without knowing anything about "
          "the server:\n"
          f"  {{ \"verb\": \"restart\"|\"stop\", \"id\": <the same id as the recipe> }}\n"
          f"  It belongs in {server_marker.request_dir(project)}. The daemon it names is derived "
          f"from THAT DIRECTORY, so a request cannot reach another project's daemon. iahp settles "
          f"it on its own loop, writes the answer back into the same file, and `forget` and "
          f"`start` are the operator's verbs rather than an agent's — ask anyway if you were "
          f"about to, and the server will refuse you in its own words.")
    print("\nWHAT AN AGENT HAS ASKED FOR SO FAR (receipts read off disk):")
    print_requests(str(project))
    return 0


def cmd_post(args) -> int:
    marker, where, _project = _resolve(args)
    if marker is None:
        print(f"project_asks: no `.iahp/` marker — {where}. Nothing to post.")
        return 3
    ledger = ledger_of(marker)
    if not ledger:
        print(f"project_asks: the marker names no `ledger` path; refusing to invent one", file=sys.stderr)
        return 1
    # THE READ COMES FIRST, and it is printed before anything is written. A session that posts
    # without having seen its peers has not cooperated with anybody, only written.
    print("what the other sessions had already said, read before this write:")
    print_ledger(ledger, exclude=args.session)
    ok, why = post_block(ledger, args.session, args.doing, args.touched or [], args.handing)
    print(f"project_asks: {why}")
    return 0 if ok else 1


def cmd_daemon(args) -> int:
    marker, where, project = _resolve(args)
    if marker is None:
        print(f"project_asks: no `.iahp/` marker — {where}. Nothing to register.")
        return 3
    try:
        command = json.loads(args.command)
    except ValueError as exc:
        print(f"project_asks: --command must be a JSON list of strings, e.g. "
              f"'[\"npm\", \"run\", \"dev\"]' ({exc})", file=sys.stderr)
        return 1
    if not isinstance(command, list) or not command or not all(isinstance(c, str) for c in command):
        print("project_asks: --command must be a non-empty JSON list of strings", file=sys.stderr)
        return 1
    ok, why = write_recipe(str(project), args.id, command, args.cwd, args.watch or [])
    print(f"project_asks: {why}")
    if not ok:
        return 1
    print(recipe_row(marker, str(project), args.id))
    return 0


def cmd_ask(args) -> int:
    marker, where, project = _resolve(args)
    if marker is None:
        print(f"project_asks: no `.iahp/` marker — {where}. Nothing to ask; this project is not "
              f"registered with an iahp server, so no request written here would ever be read.")
        return 3
    print(f"project_asks: marker read from {where}")
    # A LOCAL WARNING, NOT A REFUSAL. The recipe on disk and the server's rows are two facts
    # about the same daemon read at two different moments, and the agent may be about to write
    # the recipe — so refusing here would pre-empt the one decider, which is the server.
    recipe, refusal = read_recipe(project / RECIPE_BASENAME)
    ids = [e.get("id") for e in recipe.get("daemons", []) if isinstance(e, dict)]
    if refusal:
        print(f"  {refusal}")
    elif args.id not in ids:
        print(f"  note: {args.id!r} is not in {project / RECIPE_BASENAME} yet "
              f"(it lists: {', '.join(str(i) for i in ids) or 'nothing'}) — the request is "
              f"written anyway, because iahp reads the recipe when it settles it")
    held = unsettled(str(project), args.id, args.verb)
    if held:
        print(f"project_asks: there is already an unanswered `{args.verb}` for {args.id!r} "
              f"({held}); iahp acts on at most one request per daemon per pass, so ask again "
              f"once that one has a receipt — `status --id {args.id}` reads it")
        return 1
    ok, path, name = write_request(str(project), args.id, args.verb, args.why, args.session)
    if not ok:
        print(f"project_asks: {name}", file=sys.stderr)
        return 1
    print(f"project_asks: asked iahp to {args.verb} {args.id!r}; the request is {path}")
    print("  iahp needs no address, no port and no key to act on it: it reads the directory this "
          "file is in, so the daemon it names is this project's. It settles the request on its "
          "own loop and writes the answer back into the same file.")
    print(f"  Read it with: python3 {sys.argv[0]} status --id {args.id}")
    return 0


def cmd_status(args) -> int:
    marker, where, project = _resolve(args)
    if marker is None:
        print(f"project_asks: no `.iahp/` marker — {where}. Nothing is registered.")
        return 3
    print(f"project_asks: marker read from {where}")
    print(f"  ledger: {ledger_of(marker) or '(none named)'}")
    print_ledger(ledger_of(marker))
    recipe = project / RECIPE_BASENAME
    data, refusal = read_recipe(recipe)
    if refusal:
        print(f"  recipe: {refusal}")
        return 1
    ids = [e.get("id") for e in data["daemons"] if isinstance(e, dict)]
    print(f"  recipe: {recipe} — {len(ids)} entr{'y' if len(ids) == 1 else 'ies'}"
          + (f": {', '.join(str(i) for i in ids)}" if ids else ""))
    for daemon_id in (args.id,) if args.id else ids:
        print(recipe_row(marker, str(project), daemon_id))
    print("\nWHAT AN AGENT ASKED iahp TO DO IN THIS PROJECT (read off disk, receipts included):")
    print_requests(str(project), args.id)
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(
        prog="project_asks.py",
        description="Do what this project's `.iahp/` marker asks of an agent working in it.")
    ap.add_argument("--project", default=None, help="the project root (default: the cwd)")
    # THE SUBCOMMAND'S DEST IS `cmd`, NOT `verb`. `dest="verb"` and the `ask` verb's own
    # `--verb` flag are the same attribute on one namespace, and argparse lets the LAST one win
    # — so `ask --verb restart` arrived here as `args.verb == "restart"` and the dispatch table
    # raised `KeyError: 'restart'`. The flag is named for what it asks the server to do; the
    # subcommand is named for what the agent is doing, and they are not the same thing.
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("brief", help="read the marker and print the asks, as commands")

    p_post = sub.add_parser("post", help="post or refresh this session's ledger block")
    p_post.add_argument("--session", required=True)
    p_post.add_argument("--doing", required=True)
    p_post.add_argument("--touched", action="append", default=[])
    p_post.add_argument("--handing", default=None)

    p_daemon = sub.add_parser("daemon", help="write or merge this project's daemon.json")
    p_daemon.add_argument("--id", required=True)
    p_daemon.add_argument("--command", required=True,
                          help='the argv as a JSON list of strings, e.g. \'["npm","run","dev"]\'')
    p_daemon.add_argument("--cwd", default=".")
    p_daemon.add_argument("--watch", action="append", default=[])

    p_status = sub.add_parser("status", help="read the recipe and ask the server what it lists")
    p_status.add_argument("--id", default=None)

    # `ask` DELIBERATELY HAS NO `--verb` CHOICES. argparse would enforce the allowlist here,
    # which is the one thing this verb must not do: the server is the decider (see the module
    # docstring), and an agent asking for a verb it may not carry has to reach the server's
    # refusal rather than a client-side one nobody can test.
    p_ask = sub.add_parser("ask", help="ask iahp to act on one of this project's daemons")
    p_ask.add_argument("--id", required=True)
    p_ask.add_argument("--verb", required=True,
                       help="restart or stop — the two an agent-request may carry. Anything else "
                            "is written anyway and refused by the server, with its reason.")
    p_ask.add_argument("--why", default=None, help="one line the operator will read on Servers")
    p_ask.add_argument("--session", default=None)

    args = ap.parse_args(argv)
    return {"brief": cmd_brief, "post": cmd_post, "daemon": cmd_daemon,
            "status": cmd_status, "ask": cmd_ask}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())