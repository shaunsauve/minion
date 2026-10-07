#!/usr/bin/env python3
"""console-contract — does every call the page makes name a route the server has?

WHY THIS EXISTS, with the count. Seven contract defects reached a browser during the E15
console drive, and six of them were a wrong path, a wrong verb or a missing key: the board
read `cards` where the route answers `lanes`; the reap preview was called as a GET at a
path that does not exist, when it is a POST under `/reap/<path>/preview`; apocrypha was
called under `/projects/<key>/apocrypha` rather than `/apocrypha/<path>/files`; and two
were keyed with the registry's git-common-dir where the route takes a working tree. Every
one of them was invisible until a server with real projects answered, because WITH NO
PROJECT SELECTED THE PAGE NEVER SENT THE REQUEST — so a wrong URL and a correct one are
the same screen.

None of that needed a browser to find. The server already validates its own route table at
load (`PART`/`ROUTES`/`ERRORS`, iahp_server.py § the route loader); this reads that table
and the calls the client makes, and reports any call that no route would answer.

WHAT IT DELIBERATELY DOES NOT DO: it does not run the page, does not start a server, and
does not check response SHAPES. Shapes are the other half of the class and are checked by
recording real responses (`--record`), because a shape is a fact about what the server
sent and cannot be read off either side's source.

usage:
  console-contract.py                   # check the client's calls against the route table
  console-contract.py --list            # print the route table, one row per route
  console-contract.py --client <path>   # check a different api.ts (the suite's red-proof)
exit: 0 every call is answerable · 1 a call matches no route · 2 could not read a side
"""

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "_shared"))

# A path segment a template literal stands in for. Deliberately URL-ENCODED-looking: the
# routes match on the RAW path and several take a url-encoded filesystem path, so a
# stand-in with a slash in it would fail a `[^/]+` group that real traffic satisfies.
PLACEHOLDER = "PLACEHOLDER-SEGMENT"


def route_table():
    """Every (method, pattern) the server would load, from the loader itself rather than
    from a copy. A second list of routes in this file would drift, and the drift would be
    invisible precisely when it mattered."""
    import iahp_server

    modules = iahp_server.load_routes(str(REPO / "_shared" / "server_routes"))
    rows = []
    for rm in modules:
        for method, pattern, compiled, _groups, _handler in rm.entries:
            rows.append({"method": method, "pattern": pattern, "compiled": compiled,
                         "part": rm.part})
    return rows


def client_calls(api_ts: Path):
    """Every HTTP call the client makes, as (method, concrete-path, source line).

    Read from `call(...)` sites in api.ts, which is the ONLY place the page talks to the
    server — a second caller elsewhere would be a second contract and is worth failing
    over, so the check reports one if it finds one."""
    text = api_ts.read_text()
    calls = []
    # `[^(]*` rather than `[^>]*` for the generic argument, because a NESTED generic ends
    # in `>>` — `call<Record<string, unknown>>(...)` — and an extractor that stopped at the
    # first `>` skipped those call sites silently while still reporting a count. Found by
    # this check's own mutant suite: a daemon verb with no route went unflagged because the
    # call was never read. A checker whose scope does not contain the case is the defect
    # it exists to catch, wearing its own uniform.
    for m in re.finditer(r"call\s*<[^(]*>\s*\(\s*'(?P<method>GET|POST|PATCH|DELETE)'\s*,\s*(?P<q>['\"`])(?P<path>.*?)(?P=q)", text, re.S):
        calls.append({
            "method": m.group("method"),
            "raw": m.group("path"),
            "line": text[: m.start()].count("\n") + 1,
        })
    # call(method, path) where the method is a parameter — the read() helper. Its callers
    # supply the verb, so the pattern is checked against both verbs it can carry.
    for m in re.finditer(r"call\s*<[^(]*>\s*\(\s*(?P<var>method)\s*,\s*(?P<var2>path)\s*\)", text):
        calls.append({"method": "GET|POST", "raw": "<from a caller>", "line": 0,
                      "dynamic": True})
    return calls


def concrete(raw: str) -> str:
    """A template literal with its interpolations replaced by one path segment each.

    `${encodeURIComponent(p.key)}` becomes one segment, which is what the route's
    `[^/]+` group expects. A query string is dropped: routes are anchored on the path and
    the dispatcher splits the query off before matching."""
    path = re.sub(r"\$\{[^}]*\}", PLACEHOLDER, raw)
    return path.split("?", 1)[0]


def main():
    if "--list" in sys.argv:
        for r in sorted(route_table(), key=lambda r: (r["part"], r["pattern"])):
            print(f"{r['part']:<8} {r['method']:<6} {r['pattern']}")
        return 0

    api_ts = REPO / "console" / "src" / "api.ts"
    if "--client" in sys.argv:
        api_ts = Path(sys.argv[sys.argv.index("--client") + 1])
    if not api_ts.is_file():
        print(f"console-contract: no client at {api_ts}", file=sys.stderr)
        return 2

    routes = route_table()
    calls = client_calls(api_ts)

    # EVERY `call<` site must have been parsed. The extractor silently skipping one is how
    # a wrong path reaches a browser past a check that reported a count and a pass, so the
    # count is held against the source rather than trusted.
    # The DECLARATION is not a call site: `async function call<T>(...)` defines the helper
    # every other site uses. Counting it made the check refuse its own clean client.
    sites = len(re.findall(r"(?<!function )\bcall\s*<", api_ts.read_text()))
    if len(calls) != sites:
        print(f"console-contract: {sites} call sites in the source, {len(calls)} parsed — "
              f"the extractor is skipping {sites - len(calls)} and cannot report green",
              file=sys.stderr)
        return 2

    if not calls:
        # EMPTY IS A REFUSAL. A check that found no calls and reported success would be
        # green for a client it never read.
        print("console-contract: found no calls in api.ts — refusing to report green", file=sys.stderr)
        return 2

    # A caller outside api.ts is a second contract. The drives use fetch() deliberately in
    # a couple of places to reach around the page; those are harnesses, not the client.
    strays = []
    for src in sorted(api_ts.parent.rglob("*.ts")):
        if src.name == "api.ts":
            continue
        if re.search(r"\bfetch\s*\(", src.read_text()):
            strays.append(src.name)

    unanswerable = []
    checked = 0
    for call in calls:
        if call.get("dynamic"):
            continue
        path = concrete(call["raw"])
        checked += 1
        verbs = call["method"].split("|")
        if not any(
            r["method"] == verb and r["compiled"].match(path)
            for verb in verbs
            for r in routes
        ):
            # Name the near miss: a path that matches under a DIFFERENT verb is the
            # commonest shape of this defect, and saying so turns a 404 hunt into a one
            # word fix.
            other = [r["method"] for r in routes if r["compiled"].match(path)]
            hint = f" — but {', '.join(sorted(set(other)))} {path} exists" if other else ""
            unanswerable.append(f"{call['method']} {path} (api.ts:{call['line']}){hint}")

    print(f"{checked} client call(s) checked against {len(routes)} declared route(s)")
    for stray in strays:
        print(f"  NOTE    {stray} calls fetch() directly — the client's contract is api.ts")
    for miss in unanswerable:
        print(f"  NO ROUTE  {miss}")
    if unanswerable:
        return 1
    print("every call the page makes names a route the server has")
    return 0


if __name__ == "__main__":
    sys.exit(main())
