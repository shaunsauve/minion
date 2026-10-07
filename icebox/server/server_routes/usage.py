#!/usr/bin/env python3
"""server_routes/usage.py — E15.24. What this server did, per platform and per part.

Two tables, because the epic needs two different counts and only one of them is named in
this part's own text:

  `platforms` is E15.24's — sends counted from the ledger's measured `foreground`, fires
  at zero with the reason named, and a connector figure that is `null` meaning unreported
  rather than `0` meaning none.

  `parts` is the amux gate's. docs/EPICS.md § E15 says every part is removed fourteen days
  after it lands if the actions taken through it are zero, and until now NOTHING counted
  those. A per-platform total cannot answer it: every send on this machine is a Claude
  send, which says nothing about whether E15.6's preview was ever opened.

No money, anywhere, by this part's own instruction — and nothing here scrapes a platform
that has no connector, because there is nothing to scrape it with.

Reading this route is itself a dashboard read and is counted, which is correct and worth
saying out loud: a server observing itself is traffic, and the gate's rule is that such
traffic counts as ZERO toward a part's survival. This module therefore reports the source
split rather than filtering it — judging it is the reader's job, and a counter that
silently discounted its own traffic is one nobody could check.
"""

import server_registry as sr
import server_usage

PART = "E15.24"
ERRORS = frozenset()


def _repos(req):
    """Every ledger this server can see: the registered projects, plus its own repo.

    The send ledger is per repo by design, so a per-SERVER count has to enumerate them.
    Taken from the registry CACHE rather than by scanning — a read of the usage page must
    not trigger a filesystem sweep, and the cache is what every other read here uses."""
    cache = sr.load_registry_cache(req.registry_cache_path)
    repos = [e.get("path") for e in cache.get("entries", {}).values() if e.get("path")]
    if req.server_repo_root not in repos:
        repos.append(req.server_repo_root)
    return repos


def get_usage(req):
    body = server_usage.platform_rows(req.runtime_dir, repos=_repos(req))
    body["parts"] = server_usage.part_counts(req.runtime_dir)["parts"]
    return 200, body


ROUTES = [
    ("GET", r"^/usage$", get_usage),
]
