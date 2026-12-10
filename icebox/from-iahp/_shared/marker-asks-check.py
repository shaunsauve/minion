#!/usr/bin/env python3
"""marker-asks-check — E24.3: a skill running in a registered project really does the two things
its `.iahp/marker.json` asks.

WHAT IT SETTLES, AND WITH WHICH INSTRUMENT. Every assertion below is settled from OUTSIDE the
console, by a named instrument, and the two layers are kept visibly apart because they prove
different things:

  * `structural/*` — reads the library's entry point and the skill. This is a check over
    **source text**, and `baseline § A Guard You Cannot Demonstrate Failing Is Not a Guard` says
    plainly that such a check is not a guard. It is here as the cheap always-running layer and
    it is labelled `structural` because that is all it is: it proves the line is in the
    document, and it proves nothing about any agent obeying it.
  * everything else — runs the command `skills/claim/SKILL.md § Act on the marker` gives, in a project
    the fixture server really registered, and settles the result against the SERVER'S OWN
    ANSWER (`GET /daemons`, `/projects` — the `server-http` rung), the file on disk, `git status`
    in the project, and a SEPARATE PROCESS reading the ledger cold. That is the behavioural
    layer, and it is the only one that bears the claim "the agent was reminded, and acted".

**THE COMMANDS ARE NOT RETYPED HERE.** The `brief`, `post` and `daemon` invocations are read out
of `skills/claim/SKILL.md`'s own fenced example and run from there, so a skill that stops carrying the
act cannot be papered over by a test that still calls the tool. That extraction is assertion
`structural/skill-carries-the-act`, and its failure is what makes the rest honest.

**WHAT IS NOT PROVEN, named rather than approximated.** No language model runs anywhere in this
file, because none of `harness.engineTiers` in `.agents.json` can start one (see the wrapper's
header). So "a real agent, told the marker's asks, does them" is exercised as *the exact
instructions, executed by the mechanism they name* — which catches a skill that reads and does
nothing, a tool that writes where the server cannot see, and a marker whose asks do not survive
into an artefact. What it cannot catch is a model that reads these instructions and declines to
follow them, which needs a configured agent rung and is reported, not claimed.

usage: _shared/marker-asks-check.py --url URL --project DIR --unmanaged DIR --repo DIR
                                    --session NAME [--daemon-id ID] [--out DIR]
exit:  0 every assertion held · 1 at least one failed · 2 the check could not run
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional

TIMEOUT = 10.0
DOING = "posting a ledger block so a second reader can find it"
TOUCHED = ["skills/claim/SKILL.md", "skills/AGENTS.md"]
HANDING = "the marker is acted on by a command, not by prose"
DAEMON_COMMAND = [sys.executable, "-u", "e243_echo.py", "--port", "{port}"]
DAEMON_WATCH = ["payload.txt"]

RESULTS: List[Dict] = []
TOOL: Optional[Path] = None


def record(ident: str, ok: bool, detail: str) -> bool:
    RESULTS.append({"id": ident, "ok": bool(ok), "detail": detail})
    print(f"  {'ok  ' if ok else 'FAIL'}  {ident} — {detail}")
    return bool(ok)


def get_json(url: str) -> Dict:
    req = urllib.request.Request(url, headers={"X-Iahp-Source": "harness",
                                               "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, ValueError, OSError) as exc:
        raise RuntimeError(f"the fixture server did not answer {url}: {exc}")


# -- reading the library's own documents ---------------------------------------

def section(text: str, heading: str) -> str:
    """One `## ` section of a markdown file, by heading PREFIX, to the next `## `.

    Prefix rather than equality, because a heading is allowed its own trailing clause —
    `## Act on the marker — one call, before the worker loop` is still that section — and a
    matcher demanding an exact heading silently reads zero characters of a section that is
    plainly there."""
    start = re.search(rf"^## {re.escape(heading)}\b[^\n]*$", text, re.M)
    if not start:
        return ""
    rest = text[start.end():]
    nxt = re.search(r"^## ", rest, re.M)
    return rest[:nxt.start()] if nxt else rest


def the_do_now(text: str) -> str:
    return section(text, "What to do now")


def act_section(text: str) -> str:
    return section(text, "Act on the marker")


def tool_from_the_skill(skill_text: str) -> Optional[Path]:
    """The tool path the skill's OWN example invokes, resolved against the repo root.

    Read out of the first fenced ```bash block under the section, and taken from the first
    line that mentions `project_asks.py`. A path is accepted whether the skill spells it in
    full (`/lib/_shared/project_asks.py`) or elided (`…/_shared/project_asks.py`), because the
    elision is what the skill has to use — the library is not always at `../..`."""
    body = act_section(skill_text)
    block = re.search(r"```bash\n(.*?)```", body, re.S)
    if not block:
        return None
    for line in block.group(1).splitlines():
        if "project_asks.py" not in line:
            continue
        m = re.search(r"([^\s\"']*project_asks\.py)", line)
        if not m:
            continue
        raw = m.group(1)
        tail = raw[raw.rfind("_shared/"):] if "_shared/" in raw else Path(raw).name
        return Path(tail)
    return None


# -- running what the skill says ----------------------------------------------

def run_verb(verb: List[str], cwd: Path) -> subprocess.CompletedProcess:
    """Run one of the skill's commands. `TOOL` is a module global set by `check`, so a skill that
    names no tool produces a 127 here rather than an exception — and every assertion that
    depends on the command still RUNS and still fails, rather than being skipped out of the
    tally. Skipping is how a broken skill reads as a partial pass."""
    if TOOL is None:
        return subprocess.CompletedProcess([], 127, "", "the skill names no runnable tool")
    return subprocess.run([sys.executable, str(TOOL), *verb], cwd=str(cwd),
                          env={**os.environ}, capture_output=True, text=True, timeout=60)


def cold_reader(marker_path: Path, session: str, needle: str) -> subprocess.CompletedProcess:
    """A SEPARATE PROCESS that opens the ledger the marker names and looks for one block.

    Not a function in this file and not the writer's own return value: the writer already said
    it wrote, so the only question worth asking is whether a reader who has never met the writer
    finds the block. It takes the ledger path out of the MARKER rather than being handed it, so
    a marker naming the wrong ledger is caught here."""
    script = r'''
import json, sys
marker_path, session, needle = sys.argv[1:4]
try:
    doc = json.load(open(marker_path))
except Exception as exc:
    print("MARKER-UNREADABLE %s" % exc); raise SystemExit(2)
ledger = (doc or {}).get("ledger") or ""
if not ledger:
    print("MARKER-NAMES-NO-LEDGER"); raise SystemExit(2)
try:
    text = open(ledger).read()
except Exception as exc:
    print("LEDGER-UNREADABLE %s" % exc); raise SystemExit(2)
heading = "## " + session
blocks, cur = {}, None
for line in text.splitlines():
    if line.startswith("## "):
        cur = line; blocks[cur] = []
    elif cur:
        blocks[cur].append(line)
mine = blocks.get(heading)
if mine is None:
    print("NO-BLOCK-FOR %s; the ledger holds: %s" % (heading, ", ".join(blocks) or "(no blocks)"))
    raise SystemExit(1)
body = "\n".join(mine)
if needle not in body:
    print("BLOCK-PRESENT-BUT-SAYS-NOTHING-ABOUT %r" % needle); raise SystemExit(1)
print("FOUND %s in %s\n%s" % (heading, ledger, body.strip()))
raise SystemExit(0)
'''
    return subprocess.run([sys.executable, "-c", script, str(marker_path), session, needle],
                          capture_output=True, text=True, timeout=30)


# -- the assertions --------------------------------------------------------------

def check(repo: Path, url: str, project: Path, unmanaged: Path, session: str,
          daemon_id: str) -> bool:
    global TOOL
    ok = True

    agents_md = (repo / "skills" / "AGENTS.md")
    skill_md = repo / "skills" / "claim" / "SKILL.md"
    for f in (agents_md, skill_md):
        if not f.is_file():
            record("structural/entry-point-carries-the-line", False, f"{f} is not there")
            return False
    agents_text = agents_md.read_text()
    skill_text = skill_md.read_text()

    # 1 — STRUCTURAL. One line in the canonical place, naming the marker path and the timing.
    now = the_do_now(agents_text)
    line = [ln for ln in now.splitlines()
            if ".iahp/marker.json" in ln and "read it" in ln]
    ok &= record("structural/entry-point-carries-the-line",
                 bool(line) and "before planning work" in (line[0] if line else ""),
                 f"skills/AGENTS.md § What to do now carries {len(line)} line(s) naming `.iahp/marker.json` "
                 f"and saying to read it before planning work"
                 + (f": “{line[0].strip()[:90]}…”" if line else
                    " — the entry point does not carry the line at all"))

    # 2 — STRUCTURAL, and the wiring the behavioural leg then runs through.
    body = act_section(skill_text)
    tool = tool_from_the_skill(skill_text)
    tool_path = (repo / tool) if tool else None
    TOOL = tool_path if (tool_path is not None and tool_path.is_file()) else None
    ok &= record("structural/skill-carries-the-act",
                 bool(body) and tool is not None and tool_path is not None
                 and tool_path.is_file() and "post" in body and "daemon" in body,
                 f"skills/claim/SKILL.md § Act on the marker is {len(body)} chars; the tool it names "
                 f"resolves to {tool_path} "
                 + ("" if tool_path and tool_path.is_file() else "— which is not there"))

    # 3 — the marker itself, read off disk rather than out of a response body.
    marker_path = project / ".iahp" / "marker.json"
    try:
        marker = json.loads(marker_path.read_text())
    except Exception as exc:
        record("marker/read-off-disk", False, f"{marker_path}: {exc}")
        return False
    ledger = marker.get("ledger") or ""
    ok &= record("marker/read-off-disk",
                 (marker.get("server") or {}).get("url") == url and bool(ledger)
                 and Path(ledger).is_file(),
                 f"{marker_path} names server {(marker.get('server') or {}).get('url')} and ledger "
                 f"{ledger} ({'present' if Path(ledger).is_file() else 'ABSENT'})")

    # 4 — BEHAVIOURAL. The skill's own first command, run in the project.
    r = run_verb(["brief"], cwd=project)
    out = r.stdout + r.stderr
    ok &= record("brief/reads-the-marker-and-prints-the-asks",
                 r.returncode == 0 and ledger in out and out.count("Register this project")
                 and out.count("Cooperate through the coordination ledger"),
                 f"brief exited {r.returncode}; it printed the ledger path "
                 f"{'yes' if ledger in out else 'NO'} and "
                 f"{out.count('Register this project') + out.count('Cooperate through the coordination ledger')}"
                 f"/2 of the marker's own asks")

    # 5 — BEHAVIOURAL, and the read is by somebody else.
    r = run_verb(["post", "--session", session, "--doing", DOING,
                  "--touched", TOUCHED[0], "--touched", TOUCHED[1],
                  "--handing", HANDING], cwd=project)
    cold = cold_reader(marker_path, session, DOING)
    ok &= record("ledger/a-second-reader-finds-the-block",
                 r.returncode == 0 and cold.returncode == 0,
                 f"post exited {r.returncode}; a separate process reading the marker named ledger "
                 f"answered rc={cold.returncode}: "
                 f"{(cold.stdout or cold.stderr).strip().splitlines()[0] if (cold.stdout or cold.stderr).strip() else '(said nothing)'}")

    # 6 — BEHAVIOURAL. The recipe on disk, and then the SERVER'S OWN ANSWER about it.
    recipe = project / "daemon.json"
    r = run_verb(["daemon", "--id", daemon_id,
                 "--command", json.dumps(DAEMON_COMMAND),
                 "--cwd", ".", "--watch", DAEMON_WATCH[0]], cwd=project)
    shape = None
    if recipe.is_file():
        try:
            doc = json.loads(recipe.read_text())
            shape = next((e for e in doc.get("daemons", [])
                          if isinstance(e, dict) and e.get("id") == daemon_id), None)
        except Exception:
            shape = None
    try:
        listed = get_json(f"{url}/daemons").get("daemons") or []
        keys = [d.get("key") for d in listed]
    except RuntimeError as exc:
        keys = []
        ok &= record("daemon/the-server-discovers-it", False, str(exc))
    key = f"{recipe.parent}::{daemon_id}"
    ok &= record("daemon/the-server-discovers-it",
                 r.returncode == 0 and isinstance(shape, dict)
                 and shape.get("command") == DAEMON_COMMAND and key in keys,
                 f"daemon exited {r.returncode}; {recipe} holds the recipe ({'yes' if isinstance(shape, dict) else 'NO'}); "
                 f"GET /daemons on {url} {'names' if key in keys else 'does NOT name'} {key} "
                 f"among {len(keys)} row(s)")

    # 7 — the project is not dirtied by being acted on. Scoped to `.iahp/` on purpose: a
    # `daemon.json` is a real project file and `?? daemon.json` is the operator's to decide.
    st = subprocess.run(["git", "-C", str(project), "status", "--porcelain"],
                        capture_output=True, text=True)
    dirty = [ln for ln in st.stdout.splitlines() if ".iahp" in ln]
    ok &= record("project/git-status-stays-clean", not dirty,
                 f"git status in {project} reports {len(dirty)} line(s) touching .iahp "
                 f"(of {len(st.stdout.splitlines())} total)")

    # 8 — THE MARKER'S ASK IS NOW HONOURABLE FROM A SCANNED-ONLY PROJECT. This assertion was
    # the other way round until E25.1, and it is the first thing to read in this file when
    # asking why: it asserted that a project registered only because a scan root contained it
    # got a marker AND a `daemon.json` that could NEVER be listed, and it PASSED — because
    # `server_daemons.discover()` was fed `server.managed` alone
    # (`T-DAEMON-DISCOVERY-MANAGED-ONLY`). Discovery is now fed `server.managed` ∪ the
    # registry (`server_daemons.servable_projects`), so the same command that was told "your
    # daemon stays invisible however correctly you write it" is told — and IS — "the
    # server LISTS it".
    #
    # BOTH HALVES ARE READ: the tool's own mouth, and the server's own answer. A tool that
    # reported success against a server that lists nothing is the defect E24.3 exists to
    # catch, so neither half is inferred from the other.
    um_marker = unmanaged / ".iahp" / "marker.json"
    r = run_verb(["daemon", "--id", daemon_id,
                  "--command", json.dumps(DAEMON_COMMAND)], cwd=unmanaged)
    out = r.stdout + r.stderr
    um_key = f"{unmanaged}::{daemon_id}"
    um_rows = [d for d in (get_json(f"{url}/daemons").get("daemons") or [])
               if d.get("key") == um_key]
    told = ("the server LISTS it" in out) or "UNKNOWN" in out
    last = out.strip().splitlines()[-1].strip()[:150] if out.strip() else "(said nothing)"
    ok &= record("honest/a-scanned-only-projects-daemon-ask-is-kept",
                 bool(um_marker.is_file()) and r.returncode == 0 and told and bool(um_rows),
                 f"{unmanaged} carries a marker; the command exited {r.returncode} and "
                 + (f"reported the daemon listed" if told
                    else f"did NOT report it listed — it said: {last}")
                 + (f"; GET /daemons carries the row as {um_rows[0].get('state')!r}" if um_rows
                    else "; and GET /daemons carries NO row for it — the marker in that project "
                         "asks for a daemon this server will not list"))
    return bool(ok)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--project", required=True)
    ap.add_argument("--unmanaged", required=True)
    ap.add_argument("--repo", required=True)
    ap.add_argument("--session", required=True)
    ap.add_argument("--daemon-id", default="e243-echo")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    try:
        ok = check(Path(args.repo).resolve(), args.url.rstrip("/"),
                   Path(args.project).resolve(), Path(args.unmanaged).resolve(),
                   args.session, args.daemon_id)
    except Exception as exc:                       # a check that died is not a check that failed
        print(f"marker-asks-check: could not run — {exc}")
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        json.dump({"guard": "could-not-run", "error": str(exc), "results": RESULTS},
                  open(out / "marker-asks.json", "w"), indent=1)
        return 2

    passed = sum(1 for r in RESULTS if r["ok"])
    failed = [r for r in RESULTS if not r["ok"]]
    print(f"{passed} passed, {len(failed)} failed")
    Path(args.out).mkdir(parents=True, exist_ok=True)
    json.dump({"guard": "marker-asks", "passed": passed, "failed": len(failed),
               "results": RESULTS},
              open(Path(args.out) / "marker-asks.json", "w"), indent=1)
    return 0 if ok and not failed else 1


if __name__ == "__main__":
    sys.exit(main())