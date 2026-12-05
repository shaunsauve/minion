#!/usr/bin/env bash
# test-mutation-anchor — the red-proof for the mutation mechanism itself.
#
# THE DEFECT THIS EXISTS TO FIX. `minion-watch/tests/test-console-daemon-forget.sh` proves its guards by
# mutating a COPY of `minion-watch/server/server_daemons.py`. Its mutations used to replace a literal run
# of source text, and a commit rewrote that file — 233 lines changed — and moved the text, so
# two of the three mutations stopped applying and the suite refused to report a mutation it
# had not applied ("the mutation text appears 0 times"). The suite was right to refuse; the
# TARGET was wrong.
#
# WHY A LITERAL RUN OF PROSE IS THE WRONG ANCHOR. It pins three things at once: the exact
# indentation, the exact wording and the exact position of that wording. A refactor changes
# at least one of them, and a red-proof that has quietly stopped mutating is worse than no
# red-proof, because it still looks healthy.
#
# WHAT THIS FILE PROVES, IN FIVE MOVES.
#
#   1. The engine applies each of the three mutations to the REAL module, each one changes
#      the behaviour it names, and the mutated file still parses.
#   2. The engine REFUSES, loudly and specifically, when its anchor is not there — exit 2,
#      never a quiet success. A mutation that cannot be applied proves nothing.
#   3. The engine REFUSES an ambiguous anchor: two candidates cannot be addressed as one.
#   4. The engine REFUSES a mutation that would not parse, and REFUSES a second application
#      of a mutation whose anchor is gone.
#   5. THE REFACTOR PROOF — the one the old anchor failed. Take the real module, nest its
#      body one level deeper so that EVERY line is reindented by four spaces, and show that
#      the OLD literal finds nothing there (0 occurrences: exactly the reported failure)
#      while the NEW anchor finds all three mutations and applies them.
#
# EXIT CODES: 0 every check held · 1 a check failed · 2 the engine could not run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="${PYTHON_UNDER_TEST:-python3}"
ENGINE="$HERE/mutation-anchor.py"
# The subject is the desktop's server module, not the library's (docs/specs/minion-watch.md
# § 0). A library-only checkout has no subject, which is a skip; so does one whose server has
# been iceboxed at minion-watch/icebox/server.
MODULE="$HERE/../minion-watch/server/server_daemons.py"
if [[ ! -f "$MODULE" ]]; then
  echo "test-mutation-anchor: skip — no server in this checkout (iceboxed at minion-watch/icebox/server), so no server_daemons.py to mutate"
  exit 0
fi

pass=0; fail=0
ok(){  pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){ fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }
is(){  [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "$2" "$3"; }
has(){ [[ "$3" == *"$2"* ]] && ok "$1" || bad "$1" "…$2…" "$3"; }

[[ -f "$ENGINE" ]] || { echo "test-mutation-anchor: no engine at $ENGINE" >&2; exit 2; }
[[ -f "$MODULE" ]] || { echo "test-mutation-anchor: no module at $MODULE" >&2; exit 2; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/test-mutation-anchor.XXXXXX")" || exit 2
cleanup(){ rm -rf "$TMP"; }
trap cleanup EXIT

echo "1. the engine applies each mutation to the REAL module, and each one bites"
for m in forget-keeps-record forget-ignores-running gone-rows-hidden; do
  cp "$MODULE" "$TMP/$m.py"
  out="$("$PY" "$ENGINE" "$TMP/$m.py" "$m" 2>&1)"; rc=$?
  if [[ "$rc" -ne 0 ]]; then
    bad "the $m mutation applies to the real module" "exit 0" "exit $rc: $out"
    continue
  fi
  ok "the $m mutation applies to the real module — $out"
  if "$PY" -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" "$TMP/$m.py" 2>/dev/null; then
    ok "…and the mutated file still parses"
  else
    bad "the mutated file still parses" "a parseable module" "a syntax error"
  fi
  if cmp -s "$MODULE" "$TMP/$m.py"; then
    bad "…and it CHANGED the module" "a different file" "byte-identical"
  else
    ok "…and it CHANGED the module"
  fi
done
cp "$MODULE" "$TMP/server_daemons.py"
# THE BEHAVIOUR, NOT THE TEXT: each mutation must have removed the behaviour it names —
# INSIDE THE FUNCTION IT NAMES, because the module has other `if _pid_alive(...)` branches
# in `start()` and `stop()` that the mutation is not and must not touch.
"$PY" - "$TMP" <<'PY' > "$TMP/behaviour.txt"
import ast, sys, pathlib
root = pathlib.Path(sys.argv[1])

def function(tree, name):
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return node
    raise SystemExit("no function " + name)

def has_delete_of_daemons(tree):
    for node in ast.walk(function(tree, "forget")):
        if isinstance(node, ast.Delete):
            for sub in ast.walk(node):
                if (isinstance(sub, ast.Subscript) and isinstance(sub.slice, ast.Constant)
                        and sub.slice.value == "daemons"):
                    return True
    return False

def has_pid_alive_if(tree):
    for node in ast.walk(function(tree, "forget")):
        if isinstance(node, ast.If):
            for sub in ast.walk(node.test):
                if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) \
                        and sub.func.id == "_pid_alive":
                    return True
    return False

def has_orphan_loop(tree):
    for node in ast.walk(function(tree, "view")):
        if isinstance(node, ast.For):
            for sub in ast.walk(node):
                if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) \
                        and sub.func.id == "_orphan_row":
                    return True
    return False

def other_pid_alive_branches(tree):
    """The same branch in OTHER functions: a different behaviour, and not ours to touch."""
    total = 0
    for name in ("start", "stop", "restore"):
        for node in ast.walk(function(tree, name)):
            if isinstance(node, ast.If):
                for sub in ast.walk(node.test):
                    if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name) \
                            and sub.func.id == "_pid_alive":
                        total += 1
    return total

print("keeps-record-delete-still-there", has_delete_of_daemons(ast.parse((root / "forget-keeps-record.py").read_text())))
print("ignores-running-if-still-there", has_pid_alive_if(ast.parse((root / "forget-ignores-running.py").read_text())))
print("gone-rows-loop-still-there", has_orphan_loop(ast.parse((root / "gone-rows-hidden.py").read_text())))
print("other-pid-alive-branches-left", other_pid_alive_branches(ast.parse((root / "forget-ignores-running.py").read_text())))
print("other-pid-alive-branches-before", other_pid_alive_branches(ast.parse((root / "server_daemons.py").read_text())))
PY
has "the keep-record mutation removed the deletion of the daemon record" "keeps-record-delete-still-there False" "$(cat "$TMP/behaviour.txt")"
has "the ignores-running mutation removed the liveness refusal" "ignores-running-if-still-there False" "$(cat "$TMP/behaviour.txt")"
has "the gone-rows mutation removed the orphan row" "gone-rows-loop-still-there False" "$(cat "$TMP/behaviour.txt")"
# AND THE MUTATION DID NOT REACH THE OTHER FUNCTIONS: the same `_pid_alive` branch in
# `start()`, `stop()` and `restore()` is a different behaviour, and the mutation must not
# touch it. A mutation that takes more than it names is a mutation that proves less.
is "the ignores-running mutation left the OTHER liveness branches alone" \
  "$(sed -n 's/^other-pid-alive-branches-before //p' "$TMP/behaviour.txt")" \
  "$(sed -n 's/^other-pid-alive-branches-left //p' "$TMP/behaviour.txt")"

echo
echo "2. an anchor that is not there is REFUSED, loudly"
cat > "$TMP/empty-forget.py" <<'PY'
def forget(runtime_dir, repo_root, key, project_paths=None):
    """A forget that does not touch the record at all."""
    return {"forgotten": False, "key": key}
PY
out="$("$PY" "$ENGINE" "$TMP/empty-forget.py" forget-keeps-record 2>&1)"; rc=$?
is "a mutation whose anchor is absent exits 2" "2" "$rc"
has "…and the refusal names the mutation and says why" "could not be applied" "$out"
has "…and it says the behaviour has moved" "has moved" "$out"
out="$("$PY" "$ENGINE" "$TMP/empty-forget.py" gone-rows-hidden 2>&1)"; rc=$?
is "a mutation whose FUNCTION is absent exits 2" "2" "$rc"
has "…and the refusal names the function" "is not in this module" "$out"
out="$("$PY" "$ENGINE" "$TMP/empty-forget.py" no-such-mutation 2>&1)"; rc=$?
is "an unknown mutation name exits 2" "2" "$rc"

echo
echo "3. an AMBIGUOUS anchor is refused: two candidates cannot be addressed as one"
cat > "$TMP/two-deletes.py" <<'PY'
def forget(runtime_dir, repo_root, key, project_paths=None):
    def mutate(data):
        del data["daemons"][key]
        del data["daemons"][key]
        return {"forgotten": True}
    return mutate({"daemons": {}})
PY
out="$("$PY" "$ENGINE" "$TMP/two-deletes.py" forget-keeps-record 2>&1)"; rc=$?
is "an anchor that matches twice exits 2" "2" "$rc"
has "…and the refusal says how many it matched" "matches 2 nodes" "$out"

echo
echo "4. a mutation that would not parse is refused, and a second application is refused"
cat > "$TMP/multiline-condition.py" <<'PY'
def forget(runtime_dir, repo_root, key, project_paths=None):
    def mutate(data):
        if _pid_alive(
                record.get("pid")):
            raise DaemonError("running")
        return {"forgotten": True}
    return mutate({"daemons": {}})
PY
out="$("$PY" "$ENGINE" "$TMP/multiline-condition.py" forget-ignores-running 2>&1)"; rc=$?
is "a condition that spans two lines exits 2" "2" "$rc"
has "…and the refusal says the target must be re-aimed" "re-aimed" "$out"
cp "$MODULE" "$TMP/twice.py"
"$PY" "$ENGINE" "$TMP/twice.py" forget-keeps-record >/dev/null 2>&1
out="$("$PY" "$ENGINE" "$TMP/twice.py" forget-keeps-record 2>&1)"; rc=$?
is "applying the same mutation a second time exits 2 — its anchor is gone" "2" "$rc"

echo
echo "5. THE REFACTOR PROOF: reindented by four spaces, the OLD anchor finds nothing"
"$PY" - "$MODULE" "$TMP/refactored.py" <<'PY'
import ast, sys
src = open(sys.argv[1], encoding="utf-8").read()
tree = ast.parse(src)
# NEST THE WHOLE MODULE BODY ONE LEVEL DEEPER. Every line of every function moves four
# spaces to the right — which is exactly the class of change that broke the old literal
# anchors, and the class of change a refactor makes all the time.
wrapper = ast.FunctionDef(
    name="_refactored_module_body", args=ast.arguments(
        posonlyargs=[], args=[], kwonlyargs=[], kw_defaults=[], defaults=[]),
    body=tree.body, decorator_list=[], returns=None, type_comment=None)
new = ast.Module(body=[wrapper], type_ignores=[])
ast.fix_missing_locations(new)
open(sys.argv[2], "w", encoding="utf-8").write(ast.unparse(new) + "\n")
PY
is "the refactored copy really is reindented" "1" \
  "$("$PY" - "$TMP/refactored.py" <<'PY'
import ast, sys
tree = ast.parse(open(sys.argv[1], encoding="utf-8").read())
for node in ast.walk(tree):
    if isinstance(node, ast.Delete):
        for sub in ast.walk(node):
            if isinstance(sub, ast.Subscript) and isinstance(sub.slice, ast.Constant) \
                    and sub.slice.value == "daemons":
                print(1 if node.col_offset >= 12 else 0)
                raise SystemExit
print(0)
PY
)"
# THE OLD ANCHOR, on the same file: the exact failure the suite reported.
OLD_FOUND="$("$PY" - "$TMP/refactored.py" <<'PY'
import sys
old = ('    del data["daemons"][key]\n    _write_state(runtime_dir, data)\n')
text = open(sys.argv[1], encoding="utf-8").read()
print(text.count(old))
PY
)"
is "the OLD literal anchor finds 0 occurrences in the refactored copy" "0" "$OLD_FOUND"
# AND THE NEW ANCHOR, on the same file: all three, applied.
for m in forget-keeps-record forget-ignores-running gone-rows-hidden; do
  cp "$TMP/refactored.py" "$TMP/refactored-$m.py"
  out="$("$PY" "$ENGINE" "$TMP/refactored-$m.py" "$m" 2>&1)"; rc=$?
  if [[ "$rc" -ne 0 ]]; then
    bad "the NEW anchor applies the $m mutation to the refactored copy" "exit 0" "exit $rc: $out"
  else
    ok "the NEW anchor applies the $m mutation to the refactored copy"
  fi
done

echo
printf 'pass=%d fail=%d\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
