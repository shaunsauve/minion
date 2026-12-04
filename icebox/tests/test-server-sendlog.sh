#!/usr/bin/env bash
# test-server-sendlog — the properties E15.5's ledger has to have before any send exists.
#
# THE FOUR THINGS THIS PROVES, in the order the part's licence depends on them:
#   1. a row is on disk BEFORE delivery, and `intended` is a real state read back from the file
#   2. the sender CANNOT be forged by the caller  (red: forged is rejected / green: derived works)
#   3. the session's durable identity survives a RENAME, which a session name does not
#   4. a pid recycled under a Peer is caught rather than attributed to the newcomer
#
# tmux discipline: this suite creates its own sessions with a distinctive prefix and kills
# only those. It never issues a mutating tmux command against a session it did not create --
# the machine carries ~10 of the user's real sessions.
#
# git discipline: one `git init` inside a mktemp directory, to give `git_common_dir()`
# something to resolve. No git command here touches the repo under test.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pass=0; fail=0; skip=0
ok(){   pass=$((pass+1)); printf '  ok   %s\n' "$1"; }
bad(){  fail=$((fail+1)); printf '  FAIL %s\n    expected: %s\n    actual:   %s\n' "$1" "$2" "$3"; }
is(){   [[ "$2" == "$3" ]] && ok "$1" || bad "$1" "$2" "$3"; }
skipm(){ skip=$((skip+1)); printf '  skip %s (%s)\n' "$1" "$2"; }

# fixture-root.sh: refuse a fixture root that is, or is inside, a real checkout
. "$HERE/fixture-root.sh"
TMP="$(fixture_mktemp test-server-sendlog test-server-sendlog)" || exit $?
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
SESS="sendlog-test-$$"
cleanup(){
  # Only ever our own session name. Never a pattern, never another session.
  tmux has-session -t "$SESS" 2>/dev/null && tmux kill-session -t "$SESS" 2>/dev/null
  tmux has-session -t "${SESS}-renamed" 2>/dev/null && tmux kill-session -t "${SESS}-renamed" 2>/dev/null
  tmux has-session -t "${SESS}-b" 2>/dev/null && tmux kill-session -t "${SESS}-b" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT

R="$TMP/repo"; mkdir -p "$R"; git init -q -b main "$R" >/dev/null 2>&1
LEDGER="$R/.git/iahp-sendlog.jsonl"

py(){ PYTHONPATH="$HERE/../server" python3 "$@"; }

echo "1. the row is written before delivery, and read back from the FILE"
py - "$R" <<'PY'
import sys, json, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
repo = sys.argv[1]
session = S.Session(session_id=S.session_id_of("h", 1, "$9", 123), host="h", tmux_server_pid=1,
              tmux_session_id="$9", session_created=123, name="whatever", cwd="/tmp", common_dir="/tmp/.git")
peer = S.peer_from_current_process()
row = S.append(session, peer, kind="text", content="hello session", repo=repo)
# Read the file directly, not the return value: a row the function remembers is not a row
# on disk, and "written before delivery" is a claim about the disk.
path = S.ledger_path(repo)
lines = [json.loads(l) for l in open(path).read().splitlines() if l.strip()]
assert len(lines) == 1, lines
r = lines[0]
print("OUTCOME", r["outcome"])
print("CONTENT", r["content"])
print("SENDER_PID", r["sender"]["pid"], os.getpid())
print("NO_TOKEN", "token" not in r["sender"])
print("ROWID", row.row_id)
print("INDETERMINATE", len(S.indeterminate(repo)))
PY
out=$(py - "$R" <<'PY'
import sys, os, json
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
rows = S.read_rows(sys.argv[1])
print(rows[0]["outcome"])
PY
)
is "outcome on disk is 'intended' before anything is delivered" "intended" "$out"
grep -q '"outcome":"intended"' "$LEDGER" && ok "the literal file contains the pre-delivery row" \
  || bad "pre-delivery row missing from file" "a row" "$(cat "$LEDGER" 2>&1)"
grep -q '"token"' "$LEDGER" && bad "the derivation token must never be serialised" "absent" "present" \
  || ok "the derivation token is not written to disk"

echo
echo "2. the sender cannot be forged — RED then GREEN"
red=$(py - "$R" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
session = S.Session(session_id="x"*16, host="h", tmux_server_pid=1, tmux_session_id="$9",
              session_created=123, name="n", cwd="/tmp", common_dir="/tmp/.git")
# The forgery the give-up condition is about: a caller naming whoever it likes.
forged = S.Peer(pid=1, uid=0, user="root", start_time="whenever",
                argv0="innocent", host="h", via="unix_socket")
try:
    S.append(session, forged, kind="text", content="I am root", repo=sys.argv[1])
    print("ACCEPTED")
except S.ForgedSender as e:
    print("REJECTED")
PY
)
is "a hand-built Peer claiming root is REJECTED" "REJECTED" "$red"
is "the forged attempt wrote no row" "1" "$(wc -l < "$LEDGER" | tr -d ' ')"

green=$(py - "$R" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
session = S.Session(session_id="y"*16, host="h", tmux_server_pid=1, tmux_session_id="$9",
              session_created=123, name="n", cwd="/tmp", common_dir="/tmp/.git")
row = S.append(session, S.peer_from_current_process(), kind="text",
               content="derived", repo=sys.argv[1])
rows = S.read_rows(sys.argv[1])
me = [r for r in rows if r.get("row_id") == row.row_id][0]
print("OK" if me["sender"]["pid"] == os.getpid() and me["sender"]["uid"] == os.getuid() else "MISMATCH")
PY
)
is "the same call with a DERIVED Peer is accepted and records the real pid/uid" "OK" "$green"

sock=$(py - <<'PY'
import os, sys, socket, tempfile, threading
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
d = tempfile.mkdtemp(); p = os.path.join(d, "s")
srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); srv.bind(p); srv.listen(1)
threading.Thread(target=lambda: (lambda c: (c.connect(p), c.recv(1), c.close()))(
    socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)), daemon=True).start()
conn, _ = srv.accept()
peer = S.peer_from_unix_socket(conn)
# The kernel reported our own pid because the client IS this process (a thread of it).
print("OK" if peer.pid == os.getpid() and peer.via == "unix_socket" else f"BAD {peer}")
conn.send(b"x")
PY
)
is "peer_from_unix_socket reads the pid the KERNEL reports, not one passed in" "OK" "$sock"

echo
echo "3. the durable session identity survives a rename"
if ! command -v tmux >/dev/null 2>&1; then
  skipm "rename test" "tmux not on PATH"
else
  tmux new-session -d -s "$SESS" -c "$TMP" 2>/dev/null
  if ! tmux has-session -t "$SESS" 2>/dev/null; then
    skipm "rename test" "could not create our own tmux session"
  else
    before=$(py - "$SESS" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
s = S.resolve_session(sys.argv[1]); print(f"{s.session_id} {s.tmux_session_id} {s.name}")
PY
)
    tmux rename-session -t "$SESS" "${SESS}-renamed" 2>/dev/null
    after=$(py - "${SESS}-renamed" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
s = S.resolve_session(sys.argv[1]); print(f"{s.session_id} {s.tmux_session_id} {s.name}")
PY
)
    is "session_id is unchanged by a rename" "$(echo "$before" | cut -d' ' -f1)" "$(echo "$after" | cut -d' ' -f1)"
    is "tmux_session_id is unchanged by a rename"  "$(echo "$before" | cut -d' ' -f2)" "$(echo "$after" | cut -d' ' -f2)"
    bn=$(echo "$before" | cut -d' ' -f3); an=$(echo "$after" | cut -d' ' -f3)
    [[ "$bn" != "$an" ]] && ok "the NAME did change ($bn -> $an), so the test is not vacuous" \
                         || bad "rename did not take effect; test proves nothing" "different names" "$bn == $an"
    # The name must not be the key: resolving the old name must now fail outright.
    gone=$(py - "$SESS" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
try:
    S.resolve_session(sys.argv[1]); print("STILL_RESOLVES")
except S.SessionUnresolvable:
    print("GONE")
PY
)
    is "the old name no longer resolves, which is why it cannot be the identity" "GONE" "$gone"
  fi
fi

echo
echo "4. a recycled pid is caught, not attributed to the newcomer"
recycled=$(py - "$R" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
real = S.peer_from_current_process()
# Same pid and token, but the start time we measured no longer matches the process.
stale = real._replace(start_time="Thu  1 Jan 00:00:00 1970")
session = S.Session(session_id="z"*16, host="h", tmux_server_pid=1, tmux_session_id="$9",
              session_created=123, name="n", cwd="/tmp", common_dir="/tmp/.git")
try:
    S.append(session, stale, kind="text", content="stale", repo=sys.argv[1])
    print("ACCEPTED")
except S.ForgedSender:
    print("REJECTED")
PY
)
is "a Peer whose pid no longer names the measured process is REJECTED" "REJECTED" "$recycled"

echo
echo "5. settlement is append-only, and an unsettled row stays indeterminate"
settle=$(py - "$R" <<'PY'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
repo = sys.argv[1]
before = len(S.indeterminate(repo))
row = S.append(S.Session(session_id="w"*16, host="h", tmux_server_pid=1, tmux_session_id="$9",
                      session_created=1, name="n", cwd="/tmp", common_dir="/tmp/.git"),
               S.peer_from_current_process(), kind="text", content="x", repo=repo)
mid = len(S.indeterminate(repo))
S.settle(row.row_id, "delivered", "landed at the boundary", repo=repo)
after = len(S.indeterminate(repo))
folded = [r for r in S.read_rows(repo) if r.get("row_id") == row.row_id][0]
print(f"{before} {mid} {after} {folded['outcome']} {folded['detail']}")
PY
)
read -r b m a oc det <<<"$settle"
[[ "$m" -eq $((b+1)) ]] && ok "an appended row is immediately indeterminate" \
  || bad "indeterminate count did not rise" "$((b+1))" "$m"
[[ "$a" -eq "$b" ]] && ok "settling removes it from indeterminate" || bad "still indeterminate" "$b" "$a"
is "the folded outcome is the settlement" "delivered" "$oc"
grep -q '"settlement_for"' "$LEDGER" && ok "the settlement is a NEW line, the original is untouched" \
  || bad "settlement did not append" "a settlement line" "none"
orig=$(grep -c '"outcome":"intended"' "$LEDGER")
[[ "$orig" -ge 1 ]] && ok "the original 'intended' line survives in the file ($orig present)" \
  || bad "the original row was rewritten" ">=1 intended lines" "$orig"

echo
echo "6. this module contains no send — asserted by AST, not by grep"
# grep cannot tell this module's prose about send-keys from a call to it, and the docstring
# discusses the ban at length. `kb/test-kb.sh` sets the precedent: assert the property on the
# parsed tree, where a string inside a docstring is structurally distinct from an argument.
nosend=$(py - "$HERE/../server/server_sendlog.py" <<'AST'
import ast, sys
tree = ast.parse(open(sys.argv[1]).read())
docstrings = set()
for node in ast.walk(tree):
    if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
        d = ast.get_docstring(node, clean=False)
        if d is not None:
            docstrings.add(d)
banned = ("send-keys", "paste-buffer", "load-buffer", "send-prefix")
offenders = []
for node in ast.walk(tree):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        if node.value in docstrings:
            continue
        low = node.value.lower()
        for b in banned:
            if b in low:
                offenders.append((node.lineno, b))
for node in ast.walk(tree):
    if isinstance(node, ast.Call):
        src = ast.dump(node).lower().replace("_", "")
        if "sendkeys" in src or "pastebuffer" in src:
            offenders.append((getattr(node, "lineno", 0), "call"))
print("CLEAN" if not offenders else "OFFENDERS %s" % (offenders,))
AST
)
is "no send-keys/paste-buffer outside the docstring, and no delivery call" "CLEAN" "$nosend"
echo
echo "7. two sessions in the SAME directory are distinguishable — why cwd is a join, not a key"
# The directive this answers: key the ledger on the resolved cwd / git common dir. Measured
# on this machine, the common dir collapses four live sessions (infra, infra1, infra2, infra3)
# onto one value. This reproduces the collision deliberately with two of OUR OWN sessions in
# one directory, and asserts the composite still tells them apart.
if ! command -v tmux >/dev/null 2>&1; then
  skipm "same-directory collision test" "tmux not on PATH"
else
  tmux new-session -d -s "${SESS}-b" -c "$R" 2>/dev/null
  tmux new-session -d -s "${SESS}" -c "$R" 2>/dev/null
  if ! tmux has-session -t "${SESS}-b" 2>/dev/null || ! tmux has-session -t "${SESS}" 2>/dev/null; then
    skipm "same-directory collision test" "could not create two of our own sessions"
  else
    coll=$(py - "${SESS}" "${SESS}-b" <<'COLL'
import sys, os
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
a = S.resolve_session(sys.argv[1]); b = S.resolve_session(sys.argv[2])
print(f"{a.common_dir == b.common_dir} {a.cwd == b.cwd} {a.session_id != b.session_id} {a.tmux_session_id != b.tmux_session_id}")
COLL
)
    read -r same_common same_cwd diff_id diff_sid <<<"$coll"
    is "both sessions DO share one git common dir (the collision, reproduced)" "True" "$same_common"
    is "both sessions DO share one cwd" "True" "$same_cwd"
    is "yet session_id distinguishes them — so cwd cannot be the key" "True" "$diff_id"
    is "because tmux_session_id differs, which is what carries the identity" "True" "$diff_sid"
    # And the recorded join field is still present and correct.
    joined=$(py - "${SESS}" "$R" <<'JOIN'
import sys, os, json
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
session = S.resolve_session(sys.argv[1])
row = S.append(session, S.peer_from_current_process(), kind="text", content="j", repo=sys.argv[2])
got = [r for r in S.read_rows(sys.argv[2]) if r.get("row_id") == row.row_id][0]
print("OK" if got["session"]["common_dir"] == session.common_dir and got["session"]["common_dir"] else f"BAD {got['session']}")
JOIN
)
    is "the row records common_dir so a send can be joined to its project" "OK" "$joined"
    # Prove the cwd is PANE-sourced, not session-sourced, WITHOUT delivering anything to a
    # pane: add a second window in a different directory and make it active. session_path
    # stays the directory the session was born in; the resolved cwd must follow the pane.
    # Nothing is ever delivered to a pane here -- E15.5 forbids a send, and that includes
    # inside its own suite.
    mkdir -p "$TMP/elsewhere"
    tmux new-window -t "${SESS}" -c "$TMP/elsewhere" 2>/dev/null
    paned=$(py - "${SESS}" "$TMP/elsewhere" <<'PANED'
import sys, os, subprocess
sys.path.insert(0, os.environ["PYTHONPATH"])
import server_sendlog as S
session = S.resolve_session(sys.argv[1])
want = os.path.realpath(sys.argv[2])
sp = subprocess.run(["tmux", "display-message", "-p", "-t", sys.argv[1], "#{session_path}"],
                    capture_output=True, text=True).stdout.strip()
print(f"{os.path.realpath(session.cwd) == want} {os.path.realpath(sp) != want}")
PANED
)
    read -r follows_pane sp_differs <<<"$paned"
    is "the resolved cwd FOLLOWS the active pane into a new window" "True" "$follows_pane"
    is "while session_path does not — the staleness, reproduced" "True" "$sp_differs"
  fi
fi

echo
printf 'pass=%d fail=%d skip=%d\n' "$pass" "$fail" "$skip"
[[ "$fail" -eq 0 ]] || exit 1
[[ "$pass" -gt 0 ]] || { echo "refusing to report green having asserted nothing" >&2; exit 2; }
