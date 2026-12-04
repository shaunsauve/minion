#!/usr/bin/env python3
"""server_routes/candidates.py — E24.1's GET /candidates: what a directory HOLDS, before
anything is registered from it.

THE ROUTE THIN BY CONSTRUCTION. It asks `server_registry.discover_candidates([path])` and
formats what it returns. It does not glob, it does not walk, and it does not shell out to
git itself: the reason a submodule's working tree is found at all is that
`discover_candidates` resolves each hit through `git rev-parse --git-common-dir` rather
than trusting a `.git` glob (a submodule holds a `.git` FILE, so `*/.git` never matches it
and a naive re-implementation in this file would silently lose it). A second
candidate-finder here would be the exact defect this route exists to avoid — the third
place that decides what a repository is, disagreeing with the two already in the tree.

READING IS NOT REGISTERING, and the response is shaped so the difference is visible. This
route writes nothing: no config, no registry cache, no `forgotten` entry. It answers "what
could I pick from here", and `PATCH /config` is still the only route that registers
anything. That is what lets the Setup page offer a picker without offering a second way
into the digest-gated write.

See also:
  iahp-desktop/server/server_registry.py - discover_candidates(), git_common_dir(), the ONLY finder.
  iahp-desktop/server/server_routes/config.py - PATCH /config, the only route that registers a path.
  iahp-desktop/server/server_routes/projects.py - GET /projects, where a registered candidate appears.
  console/src/panels/setup.ts   - the picker that calls this, and stages what it ticks.
"""

import os
import time
from pathlib import Path

import server_registry as sr
from server_config import ApiError

PART = "E24.1"
ERRORS = frozenset({"bad_request"})


def _declared_commons(managed_paths):
    """`managed` path -> git common dir, for every declaration that resolves RIGHT NOW.

    WHY THIS REPEATS rescan()'s LOOP AND NOT rescan() ITSELF. rescan() also writes the
    cache and reads `forgotten`; a picker scan is a read and must stay one. The loop is
    copied rather than extracted because the alternative — calling rescan() to learn what
    is declared — registers every candidate it walks past, which is the one thing this
    route must never do.

    THE IDENTITY IS THE COMMON DIR, not the string, and that is the whole point of asking
    this question at all. A declaration is stored VERBATIM (`/tmp/x`) while a candidate is
    reported as a RESOLVED realpath (`/private/tmp/x` on macOS), so a `path in managed`
    test answers "not declared" for a project that is declared — and would report a
    duplicate line in the picker's own staging. Git common dir is the one identity both
    sides already agree on (`iahp-desktop/server/server_registry.py § identity`).

    A declaration that resolves to nothing is SKIPPED, not refused: `managed` is a
    declaration and a declared project on an unmounted volume is a legitimate state
    (E15.1). It simply cannot be the same repo as a candidate that does exist, so there is
    nothing here it could answer."""
    declared = {}
    for p in managed_paths or []:
        try:
            declared[sr.git_common_dir(p)] = p
        except ApiError:
            continue
    return declared


def list_candidates(req):
    """`GET /candidates?path=<dir>` — the candidate repositories one level under `path`,
    plus every submodule of those, exactly as `discover_candidates` resolves them.

    A PATH THAT IS NOT A DIRECTORY IS REFUSED, with the same code and the same reasoning
    `PATCH /config` refuses a `scanRoots` entry with. A scan root is walked the instant
    the server runs and a picker scan reads a directory's immediate children, so a path
    that is not there is dead input under either reading — and answering "0 candidates" for
    a path that does not exist is a sentence that says "there is nothing in there", which
    is a different fact from "there is no there". The operator's typed text stays in their
    field either way: a refusal is a sentence about a control, not a reformat of what they
    wrote.

    `managed` and `registered` are per-candidate STATE, not per-candidate identity, and
    both are read live (the config file and the cache file) rather than stored: they go
    stale the instant a save lands, and a status field the server owns is the defect
    docs/EPICS.md § The amux gate names. `registered` reads the cache only — this route
    never triggers the scan that would refresh it."""
    raw = (req.query.get("path") or "").strip()
    if not raw:
        raise ApiError("bad_request",
                       "'path' is required: name the directory whose projects you want to see")
    path = os.path.expanduser(raw)
    if not os.path.isdir(path):
        raise ApiError(
            "bad_request",
            f"not an existing directory: {raw} — the picker reads one directory's immediate "
            f"children, and a path that is not there has none to read")

    started = time.time()
    declared = _declared_commons(req.config.resolve().config.get("managed"))
    entries = sr.load_registry_cache(req.registry_cache_path).get("entries", {})
    found = sr.discover_candidates([path])

    candidates = [
        {
            # The registry's PRIMARY key, the same string `/projects` uses, so a client can
            # join a candidate to a project without inventing a second identity.
            "key": c["common_dir"],
            "path": c["path"],
            "name": Path(c["path"]).name,
            "managed": c["common_dir"] in declared,
            "declared_as": declared.get(c["common_dir"]),
            "registered": c["common_dir"] in entries,
        }
        for c in found
    ]
    return 200, {
        "root": raw,
        "resolved_root": os.path.realpath(path),
        "count": len(candidates),
        "duration_ms": int((time.time() - started) * 1000),
        "candidates": candidates,
    }


ROUTES = [
    ("GET", r"^/candidates$", list_candidates),
]