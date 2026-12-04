#!/usr/bin/env python3
"""server_reap — the pure-logic half of E15.6: relay worktree-reap.sh's porcelain rows, never
re-derive them, and gate apply behind a preview that must come first.

Why relay and not re-derive (docs/EPICS.md § E15.6): `git rev-list` counts SHAs, so a
squash-landed branch reads as "1 commit not on main" while `git cherry` marks it already landed.
worktree-reap.sh's own second opinion (the `cherry` check) exists to catch exactly that, and it is
calibrated against 45 cases in _shared/test-worktree-reap.sh. A module that recomputes a verdict
from `git` itself would not carry that calibration and would report landed work as stranded — so
every function below is a view over that script's own stdout, never a second computation.

**This module DELETES, as of E15.15, and only through four gates in a fixed order** (see
`apply()`): a one-time token preview() issued, bound to this repo, a fresh dry-run that still
matches the bytes preview captured, and only then `worktree-reap.sh --apply`. Through E15.6 this
file deliberately stopped at the gate and raised NotImplementedError; E15.15 is the part that
carries the deletion, and it is the only verb here that removes anything.

**The staleness gate is the part that is not obvious, and it is why a token alone was never
enough.** A token proves a preview was ISSUED. It does not prove the preview is still TRUE —
between the two calls a branch gains a commit, a worktree goes dirty, a session takes a
checkout, a peer lands something. An apply that trusts a stale preview is the one shape that
turns a safety net into a delete command, so a difference of any size is refused and
re-previewed rather than reconciled.

See also:
  _shared/worktree-reap.sh - owns the porcelain contract (--porcelain) and every safety net
                             (unlanded/dirty/locked/occupied/quarantine/... ) this module relays.
  skills/reap/SKILL.md            - owns the verdict/code vocabulary and the bucket each code belongs
                             to; this module keeps no second copy of that table.
  iahp-desktop/tests/test-server-reap.sh - this module's suite; builds throwaway fixture repos and diffs
                             this module's output against the script's own, byte for byte.
"""

from __future__ import annotations

import secrets
import subprocess
import threading
from pathlib import Path
from typing import Dict, List, NamedTuple

# The library's scripts stay in _shared/ (docs/specs/iahp-desktop.md § 0); this module is
# in iahp-desktop/server/, so the library is two directories up, not beside it.
_SHARED_DIR = Path(__file__).resolve().parents[2] / "_shared"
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


class ApplyResult(NamedTuple):
    """What apply() hands back once a deletion actually ran. `raw` is the apply run's own
    porcelain, relayed like every other view in this module. `reaped` are the rows the script
    reports it deleted; `refused` are rows it declined at delete time (a worktree remove that
    failed, a `git branch -d` that refused) — those are NOT errors here, they are the script's
    own nets holding, and they are reported rather than retried. `unexpected` is the collateral
    enumeration docs/EPICS.md § E15.15 requires: any branch reaped that the authorizing preview
    did not list as reapable. It is empty on every correct run, and a non-empty one is the
    finding, not a detail."""
    repo: str
    raw: str
    rows: List[Row]
    reaped: List[Row]
    refused: List[Row]
    unexpected: List[Row]


class PreviewNotFound(LookupError):
    """apply() was called with a token that preview() never issued, or that an earlier apply()
    call already consumed (tokens are one-time — same as the HTTP request pair they stand in
    for). Either way this request has no preview behind it, and that is refused before anything
    else about it is examined."""


class RepoMismatch(ValueError):
    """apply()'s repo does not match the repo preview() issued the token for. A token is a
    promise about ONE preview; honouring it against a different repo would let a preview of
    repo A authorize an apply against repo B."""


class StalePreview(RuntimeError):
    """The repo moved between preview() and apply(). A token proves a preview was ISSUED; it
    does not prove that preview is still TRUE (docs/EPICS.md § E15.15). Between the two a branch
    can gain a commit, a worktree can go dirty, a session can take a checkout, a peer can land
    something — and an apply that trusts a stale preview is the one shape that turns a safety net
    into a delete command.

    So apply() re-runs the dry-run porcelain and refuses on ANY difference, rather than
    reconciling the two ("prefer refusing and re-previewing over reconciling"). The token is
    consumed by the refusal: a surviving token could be retried in a loop until the repo happened
    to settle, which is the same defect wearing patience."""


# code emitted by worktree-reap.sh for a `wip/quarantine/*` branch (its REAP_CODES vocabulary,
# declared once at that script's own top). Checked by equality only — this is not a second copy
# of the REAP_CODES table; skills/reap/SKILL.md § Quarantine branches owns what every OTHER code means.
QUARANTINE_CODE = "quarantine"

# token -> (repo it was issued for, the exact porcelain that preview captured). One process-wide
# gate: a real HTTP server is threaded (docs/internal/E15-server-design.md § 1 —
# ThreadingHTTPServer), so two preview/apply pairs can race here; the lock makes "pop and check"
# one atomic step rather than two racing on the dict.
#
# THE PORCELAIN IS STORED, NOT JUST THE REPO, and that is what makes the staleness check
# possible at all: apply() compares a FRESH dry-run against these exact bytes. Storing a
# summary, a count or a branch list instead would be a second derivation of the verdict, which
# is the defect this whole module is built to avoid — and it would miss precisely the changes
# (a reason that now reads differently, a code that moved from `spent` to `unlanded`) that mean
# the operator approved something other than what is about to happen.
_tokens: Dict[str, "tuple[str, str]"] = {}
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
    (skills/reap/SKILL.md § Quarantine branches). This is an equality check against the script's own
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
        _tokens[token] = (repo, text)
    return PreviewResult(
        repo=repo,
        token=token,
        raw=text,
        rows=parsed,
        needing_adjudication=[r for r in parsed if needs_adjudication(r)],
    )


def raw_apply(repo: str) -> str:
    """The exact stdout of `worktree-reap.sh <repo> --apply --porcelain` — the DELETING call.
    Same relay discipline as raw(): this module runs the script and reads its rows; it does not
    decide what may go. Every net (unlanded, dirty, locked, occupied, submodule, quarantine, the
    `git branch -d` refusal that is itself a net) lives in that script and is calibrated against
    45 cases in _shared/test-worktree-reap.sh.

    Not called directly by anything but apply() — the gate and the staleness check are what make
    running this legitimate, and a caller reaching past them would be running an unapproved
    deletion. It is a module-level function rather than an inline call only so the suite can
    exercise the relay separately from the gate."""
    proc = subprocess.run(
        [str(_WORKTREE_REAP), repo, "--apply", "--porcelain"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"worktree-reap.sh --apply exited {proc.returncode} for {repo!r} (expected 0 "
            f"always): {proc.stderr.strip()}"
        )
    return proc.stdout


def apply(repo: str, token: str) -> ApplyResult:
    """Delete exactly what the preview behind `token` named, or refuse. Four gates in order, and
    the order is the design (docs/EPICS.md § E15.15):

    1. **The token was issued, and not yet used.** One-time, popped under the lock.
    2. **The token is for THIS repo.** A preview of repo A never authorizes an apply on repo B.
    3. **The preview is still TRUE.** A fresh dry-run porcelain is captured and compared against
       the bytes preview() stored. Any difference at all — a new commit on a candidate, a
       worktree gone dirty, a session taking a checkout, a peer landing something — is
       StalePreview, refused rather than reconciled. This is the gate the token cannot provide:
       a token proves a preview happened, never that it still holds.
    4. **Only then, the script deletes.** `--apply --porcelain`, relayed, with its own nets
       intact. A `quarantine` row cannot be deleted by this path and that is structural rather
       than re-checked here: worktree-reap.sh sets a non-empty `keep` for every quarantine
       branch and `continue`s past its delete block entirely, so there is no path from this call
       to deleting one. Re-asserting it here would be a second copy of a verdict that script
       owns — the exact defect § E15.6 exists to prevent.

    After the delete, every reaped branch is checked back against the authorizing preview's
    reapable set. Anything reaped that the preview did not name is `unexpected` — the collateral
    enumeration, reported rather than inferred, because "the target is gone" is only half a
    proof and the half that matters is that nothing else went with it.

    Raises:
      PreviewNotFound: no preview() issued `token`, or a prior apply() consumed it.
      RepoMismatch: `token` was issued by a preview() of a different repo.
      StalePreview: the repo moved between preview and apply. The token is consumed.
    """
    with _tokens_lock:
        try:
            issued_repo, issued_raw = _tokens.pop(token)
        except KeyError:
            raise PreviewNotFound(
                f"no preview issued token {token!r} (or it was already used)"
            ) from None
    if issued_repo != repo:
        raise RepoMismatch(
            f"token was issued for preview({issued_repo!r}), not {repo!r}"
        )

    current_raw = raw(repo)
    if current_raw != issued_raw:
        raise StalePreview(
            f"{repo} changed between preview and apply, so the preview that authorized this "
            f"no longer describes the repo — re-preview and re-approve. "
            f"{_describe_drift(issued_raw, current_raw)}"
        )

    text = raw_apply(repo)
    parsed = [] if not text else [_parse(line) for line in text.splitlines()]
    approved = {r.branch for r in (
        [] if not issued_raw else [_parse(line) for line in issued_raw.splitlines()]
    ) if r.verdict == "reapable"}
    reaped = [r for r in parsed if r.verdict == "reaped"]
    return ApplyResult(
        repo=repo,
        raw=text,
        rows=parsed,
        reaped=reaped,
        refused=[r for r in parsed if r.verdict == "keep" and r.code == "refused"],
        unexpected=[r for r in reaped if r.branch not in approved],
    )


def _describe_drift(before: str, after: str) -> str:
    """One sentence naming WHAT moved, for the refusal message. A refusal that says only "stale"
    sends the operator to re-preview without telling them what changed under them, and the
    difference between "a branch you approved is gone" and "a new branch appeared" decides
    whether they should look harder before approving again."""
    old = {r.branch: r for r in ([] if not before else [_parse(l) for l in before.splitlines()])}
    new = {r.branch: r for r in ([] if not after else [_parse(l) for l in after.splitlines()])}
    gone = sorted(set(old) - set(new))
    added = sorted(set(new) - set(old))
    changed = sorted(b for b in set(old) & set(new) if old[b] != new[b])
    parts = []
    if gone:
        parts.append(f"no longer listed: {', '.join(gone)}")
    if added:
        parts.append(f"newly listed: {', '.join(added)}")
    if changed:
        parts.append(
            "verdict changed: "
            + ", ".join(f"{b} ({old[b].verdict}/{old[b].code} -> {new[b].verdict}/{new[b].code})"
                        for b in changed)
        )
    return "; ".join(parts) if parts else "the rows differ byte-for-byte"
