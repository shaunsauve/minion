#!/usr/bin/env python3
"""server_reap — the pure-logic half of E15.6: relay worktree-reap.sh's porcelain rows, never
re-derive them, and gate apply behind a preview that must come first.

Why relay and not re-derive (docs/EPICS.md § E15.6): `git rev-list` counts SHAs, so a
squash-landed branch reads as "1 commit not on main" while `git cherry` marks it already landed.
worktree-reap.sh's own second opinion (the `cherry` check) exists to catch exactly that, and it is
calibrated against 45 cases in _shared/test-worktree-reap.sh. A module that recomputes a verdict
from `git` itself would not carry that calibration and would report landed work as stranded — so
every function below is a view over that script's own stdout, never a second computation.

What this module deliberately does NOT do: implement a delete. `apply()` only proves the
preview-then-apply gate (docs/EPICS.md § E15.6 — "do NOT implement an apply that actually deletes
anything in this part"); wiring it to `worktree-reap.sh --apply` is a later part's job.

See also:
  _shared/worktree-reap.sh - owns the porcelain contract (--porcelain) and every safety net
                             (unlanded/dirty/locked/occupied/quarantine/... ) this module relays.
  reap/SKILL.md            - owns the verdict/code vocabulary and the bucket each code belongs
                             to; this module keeps no second copy of that table.
  _shared/test-server-reap.sh - this module's suite; builds throwaway fixture repos and diffs
                             this module's output against the script's own, byte for byte.
"""

from __future__ import annotations

import secrets
import subprocess
import threading
from pathlib import Path
from typing import Dict, List, NamedTuple, NoReturn

_SHARED_DIR = Path(__file__).resolve().parent
_WORKTREE_REAP = _SHARED_DIR / "worktree-reap.sh"


class Row(NamedTuple):
    """One porcelain row from worktree-reap.sh, split into fields and otherwise untouched.
    Field names and order match the script's own contract exactly:
    `<repo>\\t<verdict>\\t<branch>\\t<code>\\t<reason>`."""
    repo: str
    verdict: str
    branch: str
    code: str
    reason: str


class PreviewResult(NamedTuple):
    """What preview() hands back. `raw` and `rows` carry every candidate, including every `keep`
    — nothing is filtered for display, per docs/EPICS.md § E15.6 ("the server shows the preview
    rows for a chosen project verbatim, including every keep with its reason"). `token` is what
    apply() requires next, in the same logical request. `needing_adjudication` is a SEPARATE,
    additive view flagging the quarantine subset — it is not a filtered replacement for `rows`;
    every quarantine row still appears there too."""
    repo: str
    token: str
    raw: str
    rows: List[Row]
    needing_adjudication: List[Row]


class PreviewNotFound(LookupError):
    """apply() was called with a token that preview() never issued, or that an earlier apply()
    call already consumed (tokens are one-time — same as the HTTP request pair they stand in
    for). Either way this request has no preview behind it, and that is refused before anything
    else about it is examined."""


class RepoMismatch(ValueError):
    """apply()'s repo does not match the repo preview() issued the token for. A token is a
    promise about ONE preview; honouring it against a different repo would let a preview of
    repo A authorize an apply against repo B."""


# code emitted by worktree-reap.sh for a `wip/quarantine/*` branch (its REAP_CODES vocabulary,
# declared once at that script's own top). Checked by equality only — this is not a second copy
# of the REAP_CODES table; reap/SKILL.md § Quarantine branches owns what every OTHER code means.
QUARANTINE_CODE = "quarantine"

# token -> repo it was issued for. One process-wide gate: a real HTTP server is threaded
# (docs/internal/E15-server-design.md § 1 — ThreadingHTTPServer), so two preview/apply pairs can
# race here; the lock makes "pop and check" one atomic step rather than two racing on the dict.
_tokens: Dict[str, str] = {}
_tokens_lock = threading.Lock()


def raw(repo: str) -> str:
    """The exact stdout of `worktree-reap.sh <repo> --porcelain` — same bytes, same order, same
    trailing newline (or its absence). This is what "byte-identical relay" in docs/EPICS.md §
    E15.6 is measured against. Every other function in this module is a view OVER this text,
    never a second source that could drift from it.

    worktree-reap.sh's own header guarantees "Exit is always 0", so a non-zero return here means
    the script itself could not run (missing, not executable, wrong interpreter) rather than
    "nothing to reap" (which is exit 0 with empty stdout) — that distinction is raised, not
    swallowed into an empty result that would look identical to a clean repo.
    """
    proc = subprocess.run(
        [str(_WORKTREE_REAP), repo, "--porcelain"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"worktree-reap.sh exited {proc.returncode} for {repo!r} (expected 0 always): "
            f"{proc.stderr.strip()}"
        )
    return proc.stdout


def rows(repo: str) -> List[Row]:
    """raw(repo) split into Row tuples for a caller that needs fields — same rows, same order,
    nothing filtered. Round-tripped through to_porcelain() this reproduces raw(repo) exactly; the
    suite proves that equality rather than asserting this function merely "looks right"."""
    text = raw(repo)
    if not text:
        return []
    return [_parse(line) for line in text.splitlines()]


def _parse(line: str) -> Row:
    fields = line.split("\t")
    if len(fields) != 5:
        raise ValueError(
            f"malformed porcelain row from worktree-reap.sh (want 5 tab-separated fields, "
            f"got {len(fields)}): {line!r}"
        )
    return Row(*fields)


def to_porcelain(parsed: List[Row]) -> str:
    """Inverse of rows(): reconstructs the TAB/newline text. Exists only so the suite can prove
    rows() lost nothing on the way in — production code wanting the exact bytes should call
    raw(repo) directly rather than parse-then-reassemble for no reason."""
    return "".join(f"{r.repo}\t{r.verdict}\t{r.branch}\t{r.code}\t{r.reason}\n" for r in parsed)


def needs_adjudication(row: Row) -> bool:
    """True iff row.code is the literal 'quarantine' worktree-reap.sh emits for a
    `wip/quarantine/*` branch — a claim to adjudicate, never ordinary stranded work
    (reap/SKILL.md § Quarantine branches). This is an equality check against the script's own
    vocabulary, not a recomputation of what the code means."""
    return row.code == QUARANTINE_CODE


def preview(repo: str) -> PreviewResult:
    """Capture worktree-reap.sh's porcelain rows for repo once, issue a one-time token bound to
    that repo, and return both together. The token is what apply() will require next — "preview
    before apply, in the same request, always" (docs/EPICS.md § E15.6) is enforced by apply()
    refusing any token this function did not just hand out."""
    text = raw(repo)
    parsed = [] if not text else [_parse(line) for line in text.splitlines()]
    token = secrets.token_hex(16)
    with _tokens_lock:
        _tokens[token] = repo
    return PreviewResult(
        repo=repo,
        token=token,
        raw=text,
        rows=parsed,
        needing_adjudication=[r for r in parsed if needs_adjudication(r)],
    )


def apply(repo: str, token: str) -> NoReturn:
    """The gate, not the deletion. Refuses unless `token` is one preview(repo) just issued and
    has not already been consumed; passing the gate still raises NotImplementedError, because
    E15.6's scope stops at proving the gate (docs/EPICS.md § E15.6 — "do NOT implement an apply
    that actually deletes anything in this part"). A later part wires the post-gate branch to
    `worktree-reap.sh --apply` instead of this raise.

    Raises:
      PreviewNotFound: no preview() issued `token`, or it was already consumed by a prior
        apply() call — tokens are one-time.
      RepoMismatch: `token` was issued by a preview() of a different repo.
      NotImplementedError: the gate passed; there is no delete behind it yet.
    """
    with _tokens_lock:
        try:
            issued_repo = _tokens.pop(token)
        except KeyError:
            raise PreviewNotFound(
                f"no preview issued token {token!r} (or it was already used)"
            ) from None
    if issued_repo != repo:
        raise RepoMismatch(
            f"token was issued for preview({issued_repo!r}), not {repo!r}"
        )
    raise NotImplementedError(
        "E15.6 implements only the preview-then-apply gate; deletion is a later part's work"
    )
