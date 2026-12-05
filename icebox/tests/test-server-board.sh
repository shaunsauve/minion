#!/usr/bin/env bash
# test-server-board — prove the pure-logic half of E15.2 holds: the HTTP-less
# board module reports the SAME lane for every card the plain-text render does (never a
# second layout implementation), each of the five mutations lands in the
# markdown file and is visible through `git diff` -- a different path than
# the one that wrote it -- a stale write is REFUSED rather than clobbered,
# and the claim store is never written.
#
# Mutation fixtures are THROWAWAY repos built under a mktemp dir -- docs/
# TODO.md and docs/EPICS.md are LIVE in this repo (this epic's own text, and
# the shared backlog), so no mutation test may ever point a write at them.
# The lane-agreement check is the one place the real repo is read, and only
# read.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp server-board test-server-board)" || exit $?; trap 'rm -rf "$TMP"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# --- fixture: a throwaway repo with its own TODO.md/EPICS.md and a claim ---
FIX="$TMP/fixture"; mkdir -p "$FIX/docs"
git init -q -b main "$FIX"
git -C "$FIX" config user.email t@t; git -C "$FIX" config user.name t

cat > "$FIX/docs/TODO.md" <<'EOF'
# TODO

## Queued Work

- [ ] **T-ALPHA — the first backlog task.**
- [ ] **T-BETA — held by a worker, so it shows in DOING.**
- [x] **T-GAMMA — already finished.**
- [ ] **T-DELTA — a task that will be removed.**
EOF

cat > "$FIX/docs/EPICS.md" <<'EOF'
# Epics

### E1 — a part with a priority field

**Priority:** 3

Some descriptive text for the part.
EOF

git -C "$FIX" add -A; git -C "$FIX" commit -qm seed

# A SECOND fixture, so the duplicate-id check cannot perturb the five mutations above by
# adding rows to the repo they write into. Its own throwaway repo, same rules.
DUP="$TMP/dup"; mkdir -p "$DUP/docs"
git init -q -b main "$DUP"
git -C "$DUP" config user.email t@t; git -C "$DUP" config user.name t
cat > "$DUP/docs/TODO.md" <<'EOF'
# TODO

## Queued Work

- [ ] T001: the first card carrying this id.
- [ ] T002: a card whose id nothing else carries.
- [ ] T001: the second card carrying the same id.
EOF
cat > "$DUP/docs/EPICS.md" <<'EOF'
# Epics
EOF
git -C "$DUP" add -A; git -C "$DUP" commit -qm seed

# T-BETA "held" means a live claim -- <common-dir>/iahp-claims/<id>/meta with
# status=in_progress, exactly the shape kb_board.py's claims() reads.
COMMON="$(git -C "$FIX" rev-parse --git-common-dir)"
[[ "$COMMON" = /* ]] || COMMON="$FIX/$COMMON"
mkdir -p "$COMMON/iahp-claims/T-BETA"
cat > "$COMMON/iahp-claims/T-BETA/meta" <<EOF
status=in_progress
worker=test-worker
claimed_at=$(date +%s)
EOF

export PYTHONPATH="$HERE/../server${PYTHONPATH:+:$PYTHONPATH}"
export TEST_REPO_ROOT="$REPO_ROOT" TEST_FIXTURE="$FIX" TEST_DUP="$DUP" TEST_TMP="$TMP"

python3 - <<'PY'
import os, re, subprocess, sys

pass_n = 0
fail_n = 0


def ok(name):
    global pass_n
    pass_n += 1
    print(f"  ok   {name}")


def bad(name, expected, actual):
    global fail_n
    fail_n += 1
    print(f"  FAIL {name}\n    expected: {expected}\n    actual:   {actual}")


def is_(name, expected, actual):
    ok(name) if expected == actual else bad(name, expected, actual)


def case(name, fn):
    try:
        fn()
    except NotImplementedError:
        bad(name, "implemented", "NotImplementedError (stub)")
    except Exception as e:  # noqa: BLE001 - a test case, not production code
        bad(name, "no exception", f"{type(e).__name__}: {e}")


import server_board as S

REAL_REPO = os.environ["TEST_REPO_ROOT"]
FIX = os.environ["TEST_FIXTURE"]
DUP = os.environ["TEST_DUP"]


def git_diff(repo, path):
    return subprocess.run(
        ["git", "-C", repo, "diff", "--", path],
        capture_output=True, text=True,
    ).stdout


def claim_store_snapshot(repo):
    common = subprocess.run(
        ["git", "-C", repo, "rev-parse", "--git-common-dir"],
        capture_output=True, text=True,
    ).stdout.strip()
    common = common if os.path.isabs(common) else os.path.join(repo, common)
    store = os.path.join(common, "iahp-claims")
    out = {}
    for dirpath, _dirnames, filenames in os.walk(store):
        for name in filenames:
            p = os.path.join(dirpath, name)
            out[p] = (os.path.getmtime(p), open(p, "rb").read())
    return out


print("lane agreement against this repo's real files (read-only)")


def _lane_agreement():
    # Ground truth: the core's OWN visible()/badges()/layout(), called directly --
    # the same functions render() composes, so agreement is structural
    # unless render() itself diverges in how it reads card.lane/.cid.
    abs_repo, tasks, parts, held, unparsed = S.B.load(REAL_REPO)
    cards = S.K.visible("combined", tasks, parts)
    truth = {c.cid: c.lane for c in cards if c.cid}

    board = S.render(REAL_REPO)
    got = {}
    total = 0
    for lane, cs in board["lanes"].items():
        for c in cs:
            total += 1
            if c["id"]:
                got[c["id"]] = lane

    is_("every id-bearing card's lane matches the core's own visible()/layout()",
        truth, got)

    # Cross-process proof: a SEPARATE PROCESS running the core's own `show()`, a
    # different process than the one that just computed `truth` above — so the parse,
    # the badge pass and the lane decision all happen twice, independently.
    #
    # IT CALLS THE LIBRARY RATHER THAN A SCRIPT PATH. This used to run `kb.py --show`,
    # which meant the check silently depended on the terminal CLI existing; when `kb/`
    # was retired the proof outlived its instrument. What this asserts is that two
    # independent parses of one repo agree on every lane, and the library is a TRUER
    # subject for that than a wrapper around it was.
    show_src = (
        "import sys; sys.path.insert(0, {shared!r}); "
        "import kb_board as B, kb_core as K; "
        "_r, _t, _p, _h, _u = B.load({repo!r}); "
        "sys.stdout.write(K.show(K.visible('combined', _t, _p)))"
    ).format(shared=os.path.abspath(S._SHARED_DIR), repo=REAL_REPO)  # kb_* stay in _shared/
    cli = subprocess.run(
        [sys.executable, "-c", show_src],
        capture_output=True, text=True, cwd=REAL_REPO,
    ).stdout
    cli_counts = {m.group(1).lower(): int(m.group(2))
                  for m in re.finditer(r"^(BACKLOG|DOING|DONE)\s+\((\d+)\)", cli, re.M)}
    render_counts = {lane: len(cs) for lane, cs in board["lanes"].items()}
    is_("render()'s per-lane counts match the core's own show(), in another process",
        cli_counts, render_counts)
    print(f"    compared {total} cards ({len(got)} id-bearing) across "
          f"backlog={render_counts.get('backlog')} doing={render_counts.get('doing')} "
          f"done={render_counts.get('done')}")


case("server_board reports the same lane the core's show() does, for every card", _lane_agreement)

print("five mutations, each proven by git diff")


def _priority_edit():
    msg = S.set_priority(FIX, "E1", "7")
    if msg.startswith("REFUSED"):
        bad("priority edit lands", "applied", msg)
        return
    diff = git_diff(FIX, "docs/EPICS.md")
    if "+**Priority:** 7" in diff and "-**Priority:** 3" in diff:
        ok("priority edit lands and is visible in git diff")
    else:
        bad("priority edit lands and is visible in git diff",
            "a +**Priority:** 7 / -**Priority:** 3 hunk", diff)


case("priority edit", _priority_edit)


def _text_edit():
    # The bold **T-ID — ...** markup IS the id parser's input (board.py's
    # ID_BOLD). set_text() refuses a body that drops that id, so this call
    # keeps the wrapper. The refusal itself is the next case.
    msg = S.set_text(FIX, "T-ALPHA", "**T-ALPHA — retitled by the test.**")
    if msg.startswith("REFUSED"):
        bad("text edit lands", "applied", msg)
        return
    diff = git_diff(FIX, "docs/TODO.md")
    if "+- [ ] **T-ALPHA — retitled by the test.**" in diff:
        ok("text edit lands and is visible in git diff")
    else:
        bad("text edit lands and is visible in git diff",
            "a +- [ ] **T-ALPHA — retitled... hunk", diff)


case("text edit", _text_edit)


def _text_drops_id():
    msg = S.set_text(FIX, "T-ALPHA", "plain text with no wrapper")
    if not msg.startswith("REFUSED"):
        bad("dropping the id wrapper is refused", "a REFUSED message", msg)
        return
    text = open(os.path.join(FIX, "docs/TODO.md"), encoding="utf-8").read()
    if "**T-ALPHA — retitled by the test.**" in text and "plain text with no wrapper" not in text:
        ok("dropping the id wrapper is refused and the line is unchanged")
    else:
        bad("dropping the id wrapper is refused and the line is unchanged",
            "the retitled line still present", text)


case("text edit refuses a dropped id", _text_drops_id)


def _removal():
    msg = S.remove(FIX, "T-DELTA")
    if msg.startswith("REFUSED"):
        bad("removal lands", "applied", msg)
        return
    diff = git_diff(FIX, "docs/TODO.md")
    if "-- [ ] **T-DELTA" in diff:
        ok("removal lands and is visible in git diff")
    else:
        bad("removal lands and is visible in git diff", "a -T-DELTA hunk", diff)


case("removal", _removal)


def _completion():
    msg = S.complete(FIX, "T-ALPHA")
    if msg.startswith("REFUSED"):
        bad("completion lands", "applied", msg)
        return
    diff = git_diff(FIX, "docs/TODO.md")
    if "+- [x]" in diff and "T-ALPHA" in diff:
        ok("completion lands and is visible in git diff")
    else:
        bad("completion lands and is visible in git diff", "a +[x] T-ALPHA hunk", diff)


case("completion", _completion)


def _reorder():
    # T-BETA is 2nd in file order; move it up so it swaps with T-ALPHA (or
    # whatever now sits above it after the text/completion edits above).
    before = open(os.path.join(FIX, "docs/TODO.md")).read().split("\n")
    msg = S.reorder(FIX, "T-BETA", "up")
    if msg.startswith("REFUSED") or not msg.startswith("moved"):
        bad("reorder lands", "moved ...", msg)
        return
    diff = git_diff(FIX, "docs/TODO.md")
    after = open(os.path.join(FIX, "docs/TODO.md")).read().split("\n")
    if diff.strip() and before != after:
        ok("reorder lands and is visible in git diff")
    else:
        bad("reorder lands and is visible in git diff", "a non-empty diff", diff or "(empty)")


case("reorder", _reorder)

# Commit the five mutations so the next test's digests start from a clean
# tree -- otherwise the stale-write test below would be racing leftover
# uncommitted diffs from this block, not a staged concurrent edit.
subprocess.run(["git", "-C", FIX, "add", "-A"], check=True)
subprocess.run(["git", "-C", FIX, "commit", "-qm", "five mutations"], check=True)

print("stale write refused, not clobbered")


def _concurrent_edit():
    path = os.path.join(FIX, "docs/TODO.md")
    before = open(path, encoding="utf-8").read()

    # Resolve the card the OUTER caller sees...
    abs_repo, card, seen = S._resolve(FIX, "T-GAMMA")
    # ...then a "concurrent edit made in a terminal" lands between that read
    # and the write: someone else's $EDITOR save.
    with open(path, "a", encoding="utf-8") as fh:
        fh.write("\n<!-- a concurrent edit from a terminal -->\n")

    msg = S.K.act(abs_repo, card, "text", "T-GAMMA — clobber attempt.", seen)
    after = open(path, encoding="utf-8").read()

    if not msg.startswith("REFUSED"):
        bad("a concurrent edit is refused rather than overwritten",
            "a REFUSED message", msg)
        return
    if "a concurrent edit from a terminal" not in after:
        bad("a concurrent edit is refused rather than overwritten",
            "the concurrent edit's content preserved on disk",
            "concurrent edit lost despite the refusal")
        return
    ok("a concurrent edit is refused rather than overwritten")


case("concurrent edit refusal", _concurrent_edit)

print("the claim store is never written")


def _claim_store_untouched():
    before = claim_store_snapshot(FIX)
    msg = S.set_text(FIX, "T-BETA", "**T-BETA — edited without touching the claim store.**")
    if msg.startswith("REFUSED"):
        bad("a text edit lands so the claim-store check is not vacuous", "applied", msg)
        return
    after = claim_store_snapshot(FIX)
    is_("iahp-claims is byte-for-byte unchanged by a mutation", before, after)

    # Static check, same shape as skills/claim/test-claim-ledger.sh's "one task
    # store" sweep: the module's own SOURCE never references the claim
    # store directly (kb_board.py's claims() is the only reader, and it is
    # read-only there too).
    src = open(os.path.join(os.environ["TEST_REPO_ROOT"], "minion-watch", "server", "server_board.py")).read()
    if re.search(r"^[^\n#]*iahp-claims", src, re.M):
        bad("server_board.py's own source names no claim-store path",
            "no match", "a reference to iahp-claims found")
    else:
        ok("server_board.py's own source names no claim-store path")


case("claim store untouched", _claim_store_untouched)

print("a duplicate id is VISIBLE in what the panel is given (T-SWEEP-13)")


def _duplicate_visibility():
    board = S.render(DUP)
    cards = [c for lane in board["lanes"].values() for c in lane]
    dup = [c for c in cards if c["id"].startswith("T001@")]
    if len(dup) != 2:
        bad("a duplicate id is visible in the data the panel receives",
            "2 cards carrying a minted T001 id", f"{len(dup)}: {[c['id'] for c in cards]}")
        return
    # THE POINT OF THE FIX, asserted on the DATA rather than on a refusal: a write being
    # refused is a different fact from the board saying which ids collide, and only the
    # second one reaches a panel nobody has clicked anything on yet.
    if (sorted(dup[0]["collides_with"]) != [dup[1]["id"]]
            or sorted(dup[1]["collides_with"]) != [dup[0]["id"]]):
        bad("each colliding card names the OTHER one in collides_with",
            f"{[dup[1]['id']]} and {[dup[0]['id']]}",
            f"{dup[0]['collides_with']} and {dup[1]['collides_with']}")
        return
    ok("each colliding card names the OTHER one, so the panel can mark the collision")
    is_("…and both name the WRITTEN id, not just the positional one",
         ["T001", "T001"], [dup[0]["raw_id"], dup[1]["raw_id"]])
    uniq = [c for c in cards if c["id"] == "T002"]
    is_("…and a card whose id is unique carries an EMPTY list, so a panel can branch on it "
         "rather than on 'is this id positional'",
        [[]], [c["collides_with"] for c in uniq])

    # THE WRITE REFUSAL STILL HOLDS, which is the half the positional fix was not allowed
    # to cost: two cards carry `T001`, so a write naming the raw id is ambiguous and must
    # not pick one.
    try:
        S.complete(DUP, "T001")
        bad("a write naming the RAW duplicate id is still refused", "a ValueError", "accepted")
    except ValueError as exc:
        is_("a write naming the RAW duplicate id is still refused, and says how many",
             True, "appears 2 times" in str(exc))
    # …while the positional identity still reaches exactly the card it names, which is
    # the console's own path and the reason the row has to carry the collision.
    msg = S.complete(DUP, dup[0]["id"])
    if msg.startswith("REFUSED"):
        bad("the positional id still resolves to its own card", "toggled", msg)
        return
    done = [c for c in cards if c["id"] == dup[0]["id"]][0]["id"]
    ok(f"the positional id still resolves to its own card ({done}) — only the RAW id is refused")


case("duplicate id is visible, and the raw-id refusal still holds", _duplicate_visibility)

print("perceptual rung")


def _perceptual_rung():
    """The perceptual rung is DECLARED, with a probe — not improvised per harness.

    This check used to assert the opposite: that `.agents.json` carried no `harness` key, which
    was the finding at the time ("routed to /visual-tester, not substituted with a DOM
    assertion"). The block now exists, so the thing worth holding is that it still names a
    rung for pixels and a command that says whether that rung is there — a declaration with no
    probe is a standing `available: true` nobody re-checks, which is the trap
    `skills/baseline/SKILL.md § Harness Defaults` calls worse than a `false`.
    """
    import json
    cfg_path = os.path.join(os.environ["TEST_REPO_ROOT"], ".agents.json")
    cfg = json.load(open(cfg_path))
    harness = cfg.get("harness")
    if not isinstance(harness, dict):
        bad("a perceptual rung is declared in .agents.json", "a harness block",
            f"keys={sorted(cfg.keys())}")
        return
    tiers = harness.get("engineTiers") or []
    rung = next((t for t in tiers if isinstance(t, dict) and t.get("id") == "console-l0"), None)
    if rung is None:
        bad("a perceptual rung is declared in .agents.json", "an engineTiers entry id=console-l0",
            f"ids={[t.get('id') for t in tiers if isinstance(t, dict)]}")
    elif not rung.get("probe"):
        bad("and the perceptual rung carries a probe", "a probe command",
            "the rung declares none, so `available` could only be trusted from the file")
    else:
        ok("a perceptual rung is declared, with a probe — the route is read, not retyped")


case("perceptual rung declared", _perceptual_rung)

print(f"\n{pass_n} passed, {fail_n} failed")
sys.exit(0 if fail_n == 0 else 1)
PY
exit $?
