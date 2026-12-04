#!/usr/bin/env python3
"""server_routes/daemons.py — E15.16's supervisor, over HTTP.

Thin on purpose: every decision lives in iahp-desktop/server/server_daemons.py, including the one that
shapes the whole part — a daemon's `state` is COMPUTED from the process table when it is
asked, never stored. This module shapes HTTP bodies and lets DaemonError become a refusal.

`restart` exists as its own verb rather than as stop-then-start by the caller, because the
two are not the same thing: a restart keeps the port and the operator's intent, and a stop
clears the intent so a parent restart leaves the daemon alone. A client composing them
would clear an intent it meant to keep.

`forget` is the fourth verb and the only one that releases a PORT. It is not a fifth spelling
of stop: `stop` is about a process and keeps the assignment, while `forget` is about a
project that has gone away and gives the assignment back. POST rather than DELETE, because
DELETE on this collection is already `POST /projects/<key>/forget`'s undo verb for a
different resource and two meanings on one method is worse than a fourth noun; and it is a
route rather than an operator editing `daemons.json` by hand, because the two refusals it
enforces (still registered, still running) are facts about the world that an operator holding
the file cannot see.

E25.2 CHANGED WHAT `list_daemons` PASSES, and why. `view()` is given
`req.registry_cache_path` so every row carries the PROJECT's own lifetime
(`server_daemons.project_fact`) — whether that project's registry row can be forgotten at
all, which is a question about the registry's `origin` and not a property of a path. The
page needs it because E25.1 made a registry row outlive the declaration that produced it, so
`forget` and `POST /projects/<key>/forget` are now two verbs with two lifetimes and an
operator meets both; a page that guessed at the second one from a row's `source` would be
inferring a fact the server holds. The watcher in `iahp_server.py § _watch_daemons` keeps
calling `view()` without it and is unaffected — it reads rows to restart daemons, never to
render one, and `project_fact` answers None there rather than guessing.

E25.3 ADDED THE THIRD FACT THIS ROUTE REPORTS: `requests`, and a per-row copy of it. An agent
asks for a lifecycle action by writing a file into its own project, and the server's answer to
"what became of it" has to reach the operator somewhere they already look — `GET /daemons`,
because that is the route the Servers screen reads on its timer, and because the receipts are
written back into the request files rather than kept in a store that could disagree with them.

See also:
  iahp-desktop/server/server_daemons.py - forget()/port_plan()/declared_ports()/view()'s gone-recipe
                               rows, AGENT_VERBS, and settle_requests()'s four decisions.
  iahp-desktop/server/server_routes/projects.py - the repo-level forget this one mirrors.
  _shared/project_asks.py - the agent's half: the `ask` verb that writes the file this reads.
"""

from server_config import ApiError

import server_daemons

from typing import Dict, List  # noqa: E402  (the grouping above is this file's, not linters')

PART = "E15.16"
ERRORS = frozenset({"bad_request", "not_found", "write_failed"})


def _managed(req):
    return req.config.resolve().config.get("managed") or []


def _project_paths(req):
    """Every project this daemon path can serve — declared ∪ registered, computed in ONE place
    (`server_daemons.servable_projects`) and asked of it here rather than re-derived, because
    a route and the watcher holding two answers about which projects exist is the defect the
    watcher's own docstring records having shipped. Before E25.1 this was the declared list
    alone, and a project registered only because a scan root contained it got a marker whose
    first ask could not succeed (`T-DAEMON-DISCOVERY-MANAGED-ONLY`)."""
    return server_daemons.servable_projects(_managed(req), req.registry_cache_path)


def _own_port(req):
    try:
        return int(req.config.resolve().config.get("port"))
    except (TypeError, ValueError):
        return None


def list_daemons(req):
    projects = _project_paths(req)
    rows = server_daemons.view(req.runtime_dir, req.server_repo_root,
                               projects, _own_port(req),
                               req.registry_cache_path)
    # THE AGENT REQUESTS ARE READ HERE AND NOT OUT OF A STORE, because the request files ARE
    # the record: the server settles each one by writing a receipt into the agent's own file,
    # so reading them back is reading the same single fact the settle pass wrote rather than a
    # second copy that could disagree. The rows carry their OWN requests as well as the domain
    # carrying all of them, because an operator reading one daemon's detail is reading about
    # that daemon and a list of everybody's requests is not where they will look.
    asks = server_daemons.read_requests(projects)
    by_key: Dict[str, List] = {}
    for ask in asks:
        if ask.get("key"):
            by_key.setdefault(ask["key"], []).append(ask)
    for row in rows:
        row["requests"] = by_key.get(row.get("key"), [])
    # The range the page prints is the range the server ALLOCATES FROM, read from the same
    # declaration — `null` when the repo declares none, which is also when every start
    # refuses. Reporting a range that is not the one in force would be the legibility gap
    # this whole read-from-config change exists to close, in the other direction.
    plan = server_daemons.declared_ports(req.server_repo_root)
    return 200, {"daemons": rows,
                 "port_range": [plan[0][0], plan[0][1]] if plan else None,
                 "requests": asks}


def get_log(req, key):
    """The daemon's own combined output, tail-first-bounded. § Servers puts the last lines
    under the detail, in monospace, and this is where they come from."""
    return 200, {"key": key, "log": server_daemons.log_tail(req.runtime_dir, key)}


def _act(req, key, verb):
    projects = _project_paths(req)
    try:
        if verb == "start":
            return server_daemons.start(req.runtime_dir, req.server_repo_root, key,
                                        projects, _own_port(req))
        if verb == "stop":
            return server_daemons.stop(req.runtime_dir, req.server_repo_root, key,
                                       projects)
        # restart: stop then start, but the intent is never cleared in between — see the
        # module docstring for why that is not the same as a client doing both.
        server_daemons.stop(req.runtime_dir, req.server_repo_root, key, projects)
        return server_daemons.start(req.runtime_dir, req.server_repo_root, key,
                                    projects, _own_port(req),
                                    reason="restarted by the operator")
    except server_daemons.DaemonError as exc:
        raise ApiError("bad_request", str(exc)) from exc


def start_daemon(req, key):
    return 200, _act(req, key, "start")


def stop_daemon(req, key):
    return 200, _act(req, key, "stop")


def restart_daemon(req, key):
    return 200, _act(req, key, "restart")


def forget_daemon(req, key):
    """Deliberately NOT through `_act`, which treats an unknown verb as restart — a verb
    that releases a port must never be reachable by a typo where a restart was meant."""
    try:
        return 200, server_daemons.forget(req.runtime_dir, req.server_repo_root, key,
                                          _project_paths(req))
    except server_daemons.DaemonError as exc:
        raise ApiError("bad_request", str(exc)) from exc


ROUTES = [
    ("GET", r"^/daemons$", list_daemons),
    ("GET", r"^/daemons/(?P<key>[^/]+)/log$", get_log),
    ("POST", r"^/daemons/(?P<key>[^/]+)/start$", start_daemon),
    ("POST", r"^/daemons/(?P<key>[^/]+)/stop$", stop_daemon),
    ("POST", r"^/daemons/(?P<key>[^/]+)/restart$", restart_daemon),
    ("POST", r"^/daemons/(?P<key>[^/]+)/forget$", forget_daemon),
]
