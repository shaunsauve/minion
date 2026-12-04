#!/usr/bin/env python3
"""server_routes/sessions.py — E15.4's /sessions inventory and lifecycle (start,
rename, terminate).

THIN ON PURPOSE (docs/EPICS.md § E15.13): every real decision — what counts as
iahp-engaged, how liveness is read, whether terminate is safe — lives in
server_sessions.py, read fresh from tmux and the OS on every call, never cached here.
This file only shapes HTTP bodies.

TERMINATE IS THE ONE DESTRUCTIVE VERB. `do_terminate` calls server_sessions.terminate(),
which runs terminate_check()'s gate internally and returns a TerminateResult —
`terminated=False` with its `reason` whenever the session is parked or dirty. That result
is returned as an ordinary 200 body, exactly as server_board.py passes through a
`REFUSED ...` message: a refusal is a normal, structured answer, not an exception, and
turning it into one here would be the thing that risks losing the reason to the
generic-exception 500 one layer up. Nothing in this module calls `tmux kill-session`,
`new-session` or `rename-session` directly — only server_sessions' own gated functions.

WHY EVERY SESSION CARRIES ITS `projects`. The page cannot work this out for itself, and
getting it wrong is a count that lies (docs/EPICS.md § E20.1 FINDING 1): a session holding a
LINKED WORKTREE of a registered repo has a cwd that does not start with the repo's path —
the worktree lives BESIDE the repo, which is the entire point of `git worktree add` — so a
prefix match reports zero sessions over a live one. The page cannot ask git anything, and the
facts it does hold cannot answer it: `/reap/<repo>/preview` rows carry `branch`, `verdict`,
`code`, `reason` and the `repo` the preview was issued FOR, which is the same string on every
row and never a worktree path. So the answer is computed here, once, and carried, and every
consumer of `/sessions` (Home's count and Sessions' per-project list) reads the same carried
keys rather than re-deriving the rule in two places that can disagree with each other.

THE COST, STATED. One `git rev-parse --git-common-dir` per session whose cwd is not inside a
registered project's working tree, on a route the page polls. That is paid only by the sessions
this whole field exists for; the ordinary case — a session in the project's own working tree —
is answered by a string comparison against the registry cache, with no subprocess at all.

See also:
  iahp-desktop/server/server_sessions.py       - inventory()/liveness()/terminate()/start()/
                                      rename() and their *_check() gates, unchanged.
  iahp-desktop/server/server_agentstate.py      - E19.3a's per-agent fields, read fresh from the
                                      machine on every call, like everything else here.
  iahp-desktop/server/server_routes/config.py  - req.config, the shared ConfigStore read here for
                                      the `managed` roots inventory() is scoped to.
  iahp-desktop/server/server_registry.py       - git_common_dir(), the one resolver for which repo a
                                      path belongs to, read here rather than re-derived.
  docs/e15-server-design.md § 8    - the route contract this module satisfies.
"""

import os
import server_sessions
import server_agentstate
import server_browser
import server_registry as sr
from server_config import ApiError
from typing import Dict, List, Optional, Tuple

PART = "E15.4"
ERRORS = frozenset({"bad_request"})


def _pane_dict(p):
    return {
        "session": p.session,
        "window_index": p.window_index,
        "pane_index": p.pane_index,
        "pid": p.pid,
        "cwd": p.cwd,
        "dead": p.dead,
        "active": p.active,
        "session_created": p.session_created,
    }


def _session_dict(s):
    return {
        "name": s.name,
        "cwd": s.cwd,
        "created": s.created,
        "panes": [_pane_dict(p) for p in s.panes],
    }


def _keys_for_cwd(cwd: str, entries: Dict[str, Dict]) -> List[str]:
    """The registry keys `cwd` belongs to, in two rules, cheap one first.

    Rule 1 answers every session sitting in a project's own working tree: a cwd that IS, or is
    inside, a registered project's `path` belongs to that project, matched on a path BOUNDARY
    so `/src/alpha-two` is never counted inside `/src/alpha`. No subprocess — the registry
    cache is already in hand.

    THE LONGEST MATCH WINS, not the first: a registry can hold a repo and a vendored or
    submodule repo INSIDE it, and a session in the inner one is inside the outer one's path too.
    Whichever the dict happened to yield first would then decide what the count says, which is
    the same defect one level down.

    Rule 2 is the one this function exists for: a LINKED WORKTREE's path does not start with
    its repo's, because the worktree lives beside the repo. Nothing about the two paths says
    they are the same checkout, so git is asked — once, for this cwd, rather than once per
    registered project. `server_registry.git_common_dir` is that resolver and is read here
    rather than re-derived, for the same reason every other route relays instead of
    re-implementing (docs/e15-server-design.md § 7).

    A cwd that is neither — not a repo at all, or a repo nobody registered — answers with no
    keys, which is a fact and not a failure: the session is real, and it belongs to nothing this
    server knows about."""
    # E20.5: RESOLVE BOTH SIDES BEFORE COMPARING, or the comparison is a symlink test.
    # `server_registry` stores `os.path.realpath(...)` for every registered path, and a pane's
    # cwd arrives as tmux reports it — which on macOS is the unresolved form. `/var` is a
    # symlink to `/private/var`, so `mktemp`'s `/var/folders/...` NEVER string-matched the
    # stored `/private/var/folders/...`, and rule 1 fell through to rule 2 on every session.
    # Measured 2026-12-13 on a 24-repo fleet: 8 live sessions, every one invisible to Sessions.
    # This is not the worktree problem rule 2 exists for — the two paths differ only by a
    # symlink prefix — and it is invisible to any fixture built outside /private.
    rcwd = os.path.realpath(cwd) if cwd else cwd
    best: Optional[Tuple[str, int]] = None
    for key, entry in entries.items():
        base = os.path.realpath(str(entry.get("path") or "")).rstrip("/")
        if base and (rcwd == base or rcwd.startswith(base + "/")):
            if best is None or len(base) > best[1]:
                best = (key, len(base))
    if best is not None:
        return [best[0]]
    try:
        common = sr.git_common_dir(cwd)
    except ApiError:
        return []
    # The same resolution rule as rule 1, for the same reason: `git_common_dir` answers with a
    # resolved path and the registry keys are resolved paths, so this one is only safe because
    # both sides already agree. It is checked explicitly rather than assumed, because an entry
    # whose key was written unresolved would otherwise be a silent miss — the exact defect rule 1
    # just had.
    if common in entries:
        return [common]
    rc = os.path.realpath(common)
    for key in entries:
        if os.path.realpath(key) == rc:
            return [key]
    return []


def _session_view(s, entries: Dict[str, Dict]) -> dict:
    """One session, with the registry keys it belongs to.

    EVERY PANE, not the representative one: `inventory()` already admits a session because
    ANY pane is inside a managed root, so a two-window session with one window in each of two
    projects belongs to both, and a single-project filter over the representative pane would
    hide a session from one of them."""
    keys = set()
    for p in s.panes:
        if p.cwd:
            keys.update(_keys_for_cwd(p.cwd, entries))
    view = _session_dict(s)
    view["projects"] = sorted(keys)
    view["browser_holder"] = server_browser.is_holder(s.name)
    return view


def list_sessions(req):
    managed = req.config.resolve().config["managed"]
    sessions = server_sessions.inventory(managed)
    # THE REGISTRY CACHE, read exactly as server_routes/projects.py reads it — GET /projects
    # never scans either, and a second way to enumerate projects is a second thing to keep
    # correct.
    entries = sr.load_registry_cache(req.registry_cache_path).get("entries", {})
    # `sessions` stays the steer allow-list. `observed` is the dashboard: every live
    # session, attributed when a registry entry matches and still present when none does.
    # One function must not be both, because send treats `inventory()` membership as permission.
    observed = server_sessions.observe()
    return 200, {
        "sessions": [_session_view(s, entries) for s in sessions],
        "observed": [_session_view(s, entries) for s in observed],
    }


def get_liveness(req, name):
    return 200, server_sessions.liveness(name)._asdict()


def do_start(req):
    body = req.json or {}
    if not isinstance(body, dict) or "name" not in body or "cwd" not in body:
        raise ApiError("bad_request", 'body must be {"name": ..., "cwd": ...}')
    result = server_sessions.start(body["name"], body["cwd"])
    return 200, result._asdict()


def do_rename(req, name):
    body = req.json or {}
    if not isinstance(body, dict) or "new" not in body:
        raise ApiError("bad_request", 'body must be {"new": ...}')
    result = server_sessions.rename(name, body["new"])
    return 200, result._asdict()


def do_terminate(req, name):
    result = server_sessions.terminate(name)
    return 200, result._asdict()


def _prompt_index(req):
    """The prompt selector, `?prompt=<n>`: 0 is the session's FIRST typed prompt, -1 its
    last. A selector rather than "the first user record" because a session's first user
    record is often a system blob, which is not a prompt (E19.3a)."""
    raw = req.query.get("prompt")
    if raw in (None, ""):
        return 0
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ApiError("bad_request", f"prompt must be an integer, got {raw!r}")


def get_agent(req, name):
    """E19.3a's per-agent surface for one session. Thin like everything else here: every
    decision — which transcript belongs to this session, whether it is too stale to serve,
    which field is absent and why — is server_agentstate's, read from the machine fresh on
    every call. A refusal is an ordinary 200 body for the same reason terminate()'s is: a
    session with no attributable transcript is a structured answer, not an exception, and
    turning it into one would lose the named absence to the generic 500 one layer up."""
    return 200, server_agentstate.from_session(
        name, prompt_index=_prompt_index(req)).as_payload()


ROUTES = [
    ("GET",  r"^/sessions$",                                list_sessions),
    ("POST", r"^/sessions$",                                do_start),
    ("GET",  r"^/sessions/(?P<name>[^/]+)/liveness$",       get_liveness),
    ("POST", r"^/sessions/(?P<name>[^/]+)/rename$",         do_rename),
    ("POST", r"^/sessions/(?P<name>[^/]+)/terminate$",      do_terminate),
    ("GET",  r"^/sessions/(?P<name>[^/]+)/agent$",          get_agent),
]
