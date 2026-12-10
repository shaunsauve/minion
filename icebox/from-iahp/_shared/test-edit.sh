#!/usr/bin/env bash
# test-edit — E12.2's gates. The two that matter: a reorder must change what
# `claim.sh next` hands out (otherwise the board's "priority" is decorative), and a
# concurrent edit must be REFUSED rather than merged or clobbered.
set -uo pipefail
LIB="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0; fail=0
ok(){ pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){ fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$LIB/_shared/fixture-root.sh"
TMP="$(fixture_mktemp test-edit test-edit)" || exit $?; trap 'rm -rf "$TMP"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
R="$TMP/repo"; mkdir -p "$R/docs"; cd "$R"
git init -q -b main .; git config user.email t@t; git config user.name t
cat > docs/TODO.md <<'EOF'
# TODO

## Queued Work

- [ ] **T-ALPHA — first task.**
  a continuation line that must travel with it
  and another

- [ ] **T-BETA — second task.**
  beta's own body

- [ ] **T-GAMMA — third task.**

## Notes

untouched prose that must never be reformatted
EOF
cat > docs/EPICS.md <<'EOF'
# EPICS

### E1 — an epic part
**Priority:** 3 · **Stream:** `x`

body of E1

### E2 — another part

body of E2
EOF
git add -A; git commit -qm seed

echo "move preserves the whole block"
python3 - "$LIB" <<'PY'
import sys, os; sys.path.insert(0, os.path.join(sys.argv[1],'_shared'))
import kb_edit as edit, kb_board as board
L = edit.read_lines('docs/TODO.md')
out, _ = edit.move(L, next(i for i,l in enumerate(L) if 'T-BETA' in l), 'up', 'task')
open('docs/TODO.md','w').write('\n'.join(out))
PY
order=$(grep -oE 'T-[A-Z]+' docs/TODO.md | tr '\n' ' ')
[ "$order" = "T-BETA T-ALPHA T-GAMMA " ] && ok "T-BETA moved above T-ALPHA ($order)" \
  || bad "move order" "T-BETA T-ALPHA T-GAMMA" "$order"
grep -A1 'T-ALPHA' docs/TODO.md | grep -q 'continuation line' \
  && ok "T-ALPHA kept its continuation lines" || bad "block split" "body follows its heading" "orphaned"
grep -q 'untouched prose that must never be reformatted' docs/TODO.md \
  && ok "unrelated prose untouched" || bad "prose lost" "present" "gone"

echo "a reorder changes what claim.sh next hands out"
git add -A; git commit -qm move
first=$(IAHP_WORKER_ID=w1 bash "$LIB/skills/claim/claim.sh" next docs/TODO.md 2>/dev/null | cut -f1)
[ "$first" = "T-BETA" ] && ok "claim.sh next now returns the moved-up task ($first)" \
  || bad "claim.sh does not honour the new order" "T-BETA" "$first"

# PIN IS THE SAME CLAIM, AND IT USED TO BE CHECKED THROUGH THE CLI. `docs/REQUIREMENTS.md`
# F47 names this as its check — "pinning a task makes `claim.sh next` return it, and
# `grep -ci pinned docs/TODO.md` stays 0" — and the suite that carried it was
# `_shared/test-cli.sh`, which went with the `kb` CLI on 2026-10-15. Retiring a front end
# must not retire the property it happened to be standing next to, so it is asserted here
# against `kb_edit.pin()` itself, which is the function the console and the HTTP route call.
#
# THE POINT IS THAT A PIN IS A POSITION, NOT A MARKER. A `**PINNED**` field would be a
# second representation of priority that claim.sh ignores: the task would sit visibly pinned
# and be handed out last, which is a mechanism that reports success and does nothing. Both
# halves are asserted — the order claim.sh reads, and the absence of a new field.
python3 - "$LIB" <<'PY'
import sys, os; sys.path.insert(0, os.path.join(sys.argv[1],'_shared'))
import kb_edit as edit
L = edit.read_lines('docs/TODO.md')
out, _ = edit.pin(L, next(i for i, l in enumerate(L) if 'T-GAMMA' in l), 'task')
open('docs/TODO.md', 'w').write('\n'.join(out))
PY
pinned=$(IAHP_WORKER_ID=w1 bash "$LIB/skills/claim/claim.sh" next docs/TODO.md 2>/dev/null | cut -f1)
[ "$pinned" = "T-GAMMA" ] && ok "after pinning T-GAMMA, claim.sh next returns it ($pinned)" \
  || bad "claim.sh does not honour a pin" "T-GAMMA" "$pinned"
[ "$(grep -ci pinned docs/TODO.md || true)" = "0" ] \
  && ok "no PINNED marker was written — the position IS the priority" \
  || bad "a PINNED marker was written" "0" "$(grep -ci pinned docs/TODO.md)"
# Idempotent, because pinning a pinned item is a request that is already satisfied rather
# than an error, and because `pin()` re-parses on every bubble.
python3 - "$LIB" <<'PY' && ok "pinning an already-pinned card is a no-op, not an error" \
  || bad "pin is not idempotent" "unchanged lines" "see above"
import sys, os; sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_edit as edit
L = edit.read_lines('docs/TODO.md')
i = next(i for i, l in enumerate(L) if 'T-GAMMA' in l)
sys.exit(0 if edit.pin(list(L), i, 'task')[0] == L else 1)
PY
git add -A; git commit -qm pin

echo "epic priority"
python3 - "$LIB" <<'PY'
import sys, os; sys.path.insert(0, os.path.join(sys.argv[1],'_shared'))
import kb_edit as edit
L = edit.read_lines('docs/EPICS.md')
L,_ = edit.set_priority(L, next(i for i,l in enumerate(L) if l.startswith('### E1')), '1 (pre-empts E2)')
L,_ = edit.set_priority(L, next(i for i,l in enumerate(L) if l.startswith('### E2')), '4')
open('docs/EPICS.md','w').write('\n'.join(L))
PY
grep -q '^\*\*Priority:\*\* 1 (pre-empts E2) · \*\*Stream:\*\* `x`' docs/EPICS.md \
  && ok "existing Priority updated, relational form kept, rest of the line intact" \
  || bad "priority rewrite" "1 (pre-empts E2) + stream preserved" "$(grep -m1 Priority docs/EPICS.md)"
grep -A1 '^### E2' docs/EPICS.md | grep -q '^\*\*Priority:\*\* 4' \
  && ok "missing Priority inserted into the right block" || bad "insert" "E2 gets Priority 4" "missing"
n=$(grep -c '^\*\*Priority:\*\*' docs/EPICS.md); [ "$n" = 2 ] && ok "exactly 2 Priority lines" || bad "count" 2 "$n"

echo "a stale write is REFUSED"
out=$(python3 - "$LIB" <<'PY'
import sys, os; sys.path.insert(0, os.path.join(sys.argv[1],'_shared'))
import kb_edit as edit
d = edit.digest('docs/TODO.md')
L = edit.read_lines('docs/TODO.md')
L = edit.delete(L, next(i for i,l in enumerate(L) if 'T-GAMMA' in l), 'task')
# another worktree writes while the board is open
open('docs/TODO.md','a').write('\n- [ ] **T-DELTA — a peer added this.**\n')
try:
    edit.write_lines('docs/TODO.md', L, d); print('WROTE')
except edit.Stale as e: print('REFUSED', e)
PY
)
case "$out" in REFUSED*) ok "refused: ${out#REFUSED }" ;; *) bad "must refuse a stale write" "REFUSED" "$out" ;; esac
grep -q 'T-DELTA' docs/TODO.md && ok "the peer's line survived — no clobber" || bad "clobbered the peer" "T-DELTA present" "gone"
grep -q 'T-GAMMA' docs/TODO.md && ok "our own delete did not land either — all or nothing" || bad "partial write" "T-GAMMA still present" "deleted"

echo "no claim-store writes, by AST"
if python3 - "$LIB" <<'PY'
import ast, sys, pathlib
ALWAYS={'mkdir','makedirs','rmdir','unlink','rmtree','symlink'}
bad=[]
# THE THREE CORE MODULES BY NAME, not a glob: this used to be `kb/*.py`, and `kb/` was
# the board's whole directory. `_shared/*.py` is the SERVER, and globbing it would
# assert the board's prohibition over twenty unrelated modules.
for f in [pathlib.Path(sys.argv[1],'_shared',n) for n in ('kb_board.py','kb_edit.py','kb_core.py')]:
    for n in ast.walk(ast.parse(f.read_text())):
        if isinstance(n, ast.Call):
            fn=n.func; name=fn.attr if isinstance(fn, ast.Attribute) else getattr(fn,'id','')
            if name in ALWAYS: bad.append(f'{f.name}:{n.lineno} {name}()')
print('; '.join(bad)); sys.exit(1 if bad else 0)
PY
then ok "no directory-creating call in any of the three board core modules — cannot claim"
else bad "the board core can create a directory" "none" "see above"; fi

echo "a task never gets a Priority field, and the guard is in the WRITER"
# The guard lived in both CALLERS and not in set_priority, so it was correct twice by
# coincidence. Called with a task line the function took block_bounds against the part
# predicate, found no **Priority:**, INSERTED one into the task list, and returned
# normally -- so act() reported "priority applied". Reported by the peer worktree
# 2026-10-03 as T-KB-ACT-PRIO-GUARD; red reproduced before the fix.
if python3 - "$LIB" <<'PY'
import sys, os, tempfile
sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_board as B, kb_edit as E
d = tempfile.mkdtemp(); os.makedirs(os.path.join(d, 'docs'))
todo = os.path.join(d, 'docs/TODO.md')
open(todo, 'w').write('# TODO\n\n## Queued Work\n\n- [ ] **T-ONE - first**\n')
card = [c for c in B.parse_tasks(todo, {}) if c.cid == 'T-ONE'][0]
lines = E.read_lines(todo)
try:
    E.set_priority(lines, card.line, '7')
except ValueError:
    # and the file is untouched, which is the half that matters
    sys.exit(0 if '**Priority:**' not in open(todo).read() else 1)
sys.exit(1)   # returned normally == the defect
PY
then ok "set_priority REFUSES a task line, and writes nothing"
else bad "task gets a Priority field" "ValueError, file untouched" "wrote it"; fi

# And the part case still works -- a guard that refuses everything is not a guard.
if python3 - "$LIB" <<'PY'
import sys, os, tempfile
sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_board as B, kb_edit as E
d = tempfile.mkdtemp(); os.makedirs(os.path.join(d, 'docs'))
ep = os.path.join(d, 'docs/EPICS.md')
open(ep, 'w').write('# Epics\n\n### E90.1 - a part\n\n**Priority:** 2\n\nbody\n')
card = [c for c in B.parse_parts(ep, {}) if c.cid == 'E90.1'][0]
lines = E.read_lines(ep)
out, _ = E.set_priority(lines, card.line, '9')
sys.exit(0 if any(l.startswith('**Priority:** 9') for l in out) else 1)
PY
then ok "and still sets it on an epic part"
else bad "epic part priority" "**Priority:** 9" "unchanged"; fi

echo "set_text refuses a body that drops a task id"
# Before the guard, set_text('plain') rewrote the line without the id and
# returned normally. The id is how claim.sh and the board find the card.
if python3 - "$LIB" <<'PY'
import sys, os
sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_edit as E
lines = ['- [ ] **T-ONE — first**\n']
try:
    E.set_text(lines, 0, 'plain text', 'task')
except ValueError:
    sys.exit(0 if '**T-ONE' in lines[0] else 1)
sys.exit(1)
PY
then ok "set_text REFUSES plain text, and the id stays on the line"
else bad "set_text drops an id" "ValueError, id kept" "wrote the line"; fi

if python3 - "$LIB" <<'PY'
import sys, os
sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_edit as E
lines = ['- [ ] **T-ONE — first**\n']
out = E.set_text(lines, 0, '**T-ONE — retitled**', 'task')
sys.exit(0 if out[0].startswith('- [ ] **T-ONE — retitled**') else 1)
PY
then ok "set_text still accepts a body that keeps the id"
else bad "wrapper rewrite" "**T-ONE — retitled**" "rejected or altered"; fi

# THE WRAPPER COMES BACK IN THE STYLE THE LINE ALREADY USED, and the bracket case is the one
# worth a standing check: the prompt shows a body with `**` stripped, so BARE is what the user
# types, and the re-wrap has to put back whichever wrapper that line carried. Getting the
# bracket branch wrong is silent and total -- `[T4] rest` edited to the bare `T4 rest` is
# ACCEPTED (the id is present) and, written without its brackets, parses as neither shape, so
# the card stops being findable or claimable. No tracked file holds a bracket task today, which
# is exactly why nothing would notice; `skills/todo/SKILL.md` still documents that form for new ones.
if python3 - "$LIB" <<'INKIND'
import sys, os
sys.path.insert(0, os.path.join(sys.argv[1], '_shared'))
import kb_edit as E, kb_board as B
ok = True
lines = ['- [ ] [T4] old text\n']
E.set_text(lines, 0, 'T4 new text', 'task')
ok &= lines[0].startswith('- [ ] [T4] new text')
ok &= B.task_id(lines[0].split('] ', 1)[1]) == 'T4'
lines = ['- [ ] **T-ONE \u2014 first**\n']
E.set_text(lines, 0, 'T-ONE \u2014 retitled', 'task')
ok &= lines[0].startswith('- [ ] **T-ONE \u2014 retitled**')
ok &= B.task_id(lines[0].split('] ', 1)[1]) == 'T-ONE'
lines = ['- [ ] **T-ONE \u2014 first**\n']
E.set_text(lines, 0, 'T-ONE \u2014 see footnote*', 'task')
ok &= 'see footnote*' in lines[0]
sys.exit(0 if ok else 1)
INKIND
then ok "a bare id is re-wrapped in the line's OWN style, and still parses as that id"
else bad "re-wrap in kind" "[T4] and **T-ONE** restored, trailing * kept" "see above"; fi

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
