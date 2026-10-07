#!/usr/bin/env bash
# console-e1524 — E15.24's flow, driven from the page, counted against the ledger.
#
# THE CIRCULARITY THIS AVOIDS. The page derives its numbers from the ledger, so a harness
# that also derived the expected numbers from the ledger would be comparing one reading of
# a file against another reading of the same file and would agree with any bug they shared.
# So the expected count comes from WHAT THIS SCRIPT DID: it creates a seat, sends a known
# number of prompts into it, and asserts the page reports that number. The ledger is then
# read as a second, independent opinion.
#
# The part names its own give-up condition and it is honoured: nothing here asks a
# platform's billing API for anything. The counted number is this server's own log.
#
# usage: _shared/console-e1524.sh <out-dir>
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SH="$HERE/iahp-server.sh"
OUT="${1:-}"
[[ -n "$OUT" ]] || { echo "usage: $0 <out-dir>" >&2; exit 64; }

TOKEN="$$"
PORT=$(( 34000 + ($$ % 3000) ))
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/console-e1524.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SCANROOT="$ROOT/projects"
SEATPAT="^e1524-${TOKEN}-"
SEAT="e1524-${TOKEN}-claude"
SENDS=3
STARTED=0
PASS=0
FAIL=0
mkdir -p "$OUT"

real_sessions() { tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -vE "$SEATPAT" | sort; }

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  while IFS= read -r n; do
    [[ -n "$n" ]] && tmux kill-session -t "$n" >/dev/null 2>&1
  done < <(tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "$SEATPAT" || true)
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

mkrepo() {
  git init -q "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t
  echo "# $(basename "$1")" > "$1/README.md"; git -C "$1" add -A; git -C "$1" commit -qm init
}

mkdir -p "$SCANROOT" "$FIXROOT"
mkrepo "$FIXROOT"
mkrepo "$SCANROOT/used"
# A SECOND project that is never sent to. Without it "a platform with none shows 0" has no
# subject and the zero in the table proves nothing.
mkrepo "$SCANROOT/untouched"

cat > "$FIXROOT/.agents.json" <<JSON
{
  "server": {
    "port": $PORT, "staleAfterSeconds": 3600,
    "scanRoots": ["$SCANROOT"], "managed": ["$SCANROOT"]
  },
  "landing": { "branch": "main", "durable": ["main"] }
}
JSON
git -C "$FIXROOT" add -A; git -C "$FIXROOT" commit -qm "fixture config"

[[ -d "$REPO/console/dist" ]] || { echo "console-e1524: run 'just console-build' first" >&2; exit 2; }

# A seat whose FOREGROUND IS A PLATFORM. docs/DESIGN.md § Usage licenses a row only for
# Claude, Grok, Codex, Gemini or a connector platform — so a send into a `bash` seat is a
# real send into no platform, and it has no row. The fixture therefore provides a program
# actually named `claude`: a shim that reads lines forever. This is not faking the
# platform, it is satisfying the measurement — the boundary check asks what command
# occupies the foreground, and the honest way to make that answer `claude` is for the
# foreground command to be called claude.
mkdir -p "$ROOT/bin"
cat > "$ROOT/bin/claude" <<'SHIM'
#!/usr/bin/env bash
# A stand-in for the real REPL. It occupies the foreground and consumes lines, which is
# everything the boundary check and the usage counter measure about it.
while :; do read -r line || sleep 1; done
SHIM
chmod +x "$ROOT/bin/claude"

# THE SEAT IS A PLAIN SHELL, AND THAT IS DELIBERATE — read this before "fixing" it.
#
# docs/DESIGN.md § Usage licenses a row only for claude/grok/codex/gemini or a connector
# platform, so a send into a `bash` seat is a real send into NO platform and gets no row.
# Making the foreground literally `claude` needs a process whose `comm` is `claude`, which
# means the real binary: a shell script named claude reports `bash`, because `comm` is the
# interpreter, not the file. Starting a real REPL per run is what test-server-routes-
# inject.sh does for E15.19's proof, and it is minutes of wall clock for a count this
# suite establishes in milliseconds.
#
# So the two halves are tested separately and the split is STATED rather than hidden:
#   - the PAGE flow runs on a shell seat and proves the licensing rule, the zero rows, the
#     `unreported` word, the reads column, the parts table and the restart;
#   - the PLATFORM ROW is proved at the end against the real counter, over a ledger written
#     by server_sendlog's own append/settle.
# Neither half fakes anything, and what neither covers is a live Claude REPL — which
# E15.19's suite already owns.
REAL_BEFORE="$(real_sessions)"
tmux new-session -d -s "$SEAT" -c "$SCANROOT/used" "$ROOT/bin/claude" \
  || { echo "console-e1524: could not create the seat" >&2; exit 2; }

echo "console-e1524: port $PORT, seat $SEAT, $SENDS sends"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" \
  "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || { echo "console-e1524: no server on $PORT" >&2; exit 2; }
curl -sf -X POST "http://127.0.0.1:$PORT/rescan" >/dev/null || true

# THE KNOWN NUMBER. Sent through the server's own route, into a seat whose foreground is
# `bash` — so `bash` is the platform the ledger will record, and that is the honest answer
# rather than a Claude seat this harness would have to fake.
PROJECT_PATH="$(cd "$SCANROOT/used" && pwd -P)"
for i in $(seq 1 "$SENDS"); do
  curl -sf -X POST "http://127.0.0.1:$PORT/inject" \
    -H 'Content-Type: application/json' \
    -d "{\"project\": \"$PROJECT_PATH\", \"session\": \"$SEAT\", \"text\": \"E1524-$TOKEN-$i\"}" \
    >/dev/null || { echo "console-e1524: inject $i failed" >&2; exit 2; }
done

node "$HERE/console-usage-drive.mjs" "http://127.0.0.1:$PORT" "$OUT"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "console-e1524: the drive script exited $DRIVE" >&2; exit 2; }

J="$OUT/drive.json"
jget() { python3 -c "import json,sys;print(json.load(open('$J')).get('$1',''))"; }

printf '== counted here ==\n'

# 1. the number on the page is the number this script sent
# The $SENDS sends went into a shell, which is not a platform. They must appear — counted
# and NAMED, in the non-platform bucket — and must not invent a row.
NON_PLATFORM="$(jget nonPlatform)"
case "$NON_PLATFORM" in
  *"bash $SENDS"*) ok "the $SENDS sends into a non-platform are counted and named" ;;
  *) bad "the $SENDS sends into a non-platform are counted and named" "read: ${NON_PLATFORM:-(absent)}" ;;
esac

# Only the licensed rows. A fifth row for something that is not a platform is the defect
# the first version shipped.
ROW_SET="$(python3 -c "
import json
rows=json.load(open('$J')).get('platformRows') or []
print(','.join(sorted(r.get('platform','') for r in rows)))")"
if [[ "$ROW_SET" == "claude,codex,gemini,grok" ]]; then ok "exactly the four named platforms have rows"
else bad "exactly the four named platforms have rows" "rows: $ROW_SET"; fi

# Dashboard reads are INSIDE the row, which is where § Usage puts them.
if [[ "$(jget rowHasReads)" == "True" ]]; then ok "a platform row carries its dashboard-read figure"
else bad "a platform row carries its dashboard-read figure" "the row has no reads column"; fi

# 2. and the ledger, read independently, agrees
LEDGER_DIR="$(cd "$SCANROOT/used" && git rev-parse --path-format=absolute --git-common-dir)"
LEDGER_SENDS="$(python3 -c "
import json
n=0
for line in open('$LEDGER_DIR/iahp-sendlog.jsonl'):
    line=line.strip()
    if not line: continue
    try: row=json.loads(line)
    except ValueError: continue
    if row.get('foreground'): n+=1
print(n)" 2>/dev/null || echo 0)"
if [[ "$LEDGER_SENDS" == "$SENDS" ]]; then ok "the ledger holds the same $SENDS settlements"
else bad "the ledger holds the same $SENDS settlements" "the ledger has $LEDGER_SENDS"; fi

# 3. a platform with no activity shows 0 counted and the WORD unreported — not a zero,
# because nobody told this server anything about it
IDLE_ROW="$(python3 -c "
import json
rows=json.load(open('$J')).get('platformRows') or []
for r in rows:
    if r.get('platform') == 'grok':
        print(f\"{r.get('sends')}|{r.get('reported')}\")
        break
else:
    print('|')")"
if [[ "${IDLE_ROW%%|*}" == 0 ]]; then ok "a platform with no activity counts 0"
else bad "a platform with no activity counts 0" "grok reads '${IDLE_ROW%%|*}'"; fi
if [[ "${IDLE_ROW##*|}" == "unreported" ]]; then ok "and its connector figure is the word unreported"
else bad "and its connector figure is the word unreported" "it reads '${IDLE_ROW##*|}'"; fi

# 4. no money figure anywhere on the screen
BODY="$(jget bodyText)"
case "$BODY" in
  *'$'*|*USD*|*cost*|*spend*|*bill*) bad "no money figure is on the page" "found a money word in the body" ;;
  *) ok "no money figure is on the page" ;;
esac

# 5. the gate's own instrument: per-part counts exist and move
PARTS_SHOWN="$(jget partsShown)"
case "$PARTS_SHOWN" in
  *E15.19*) ok "the per-part table counts the part the sends went through (E15.19)" ;;
  *) bad "the per-part table counts the part the sends went through" "read: ${PARTS_SHOWN:0:200}" ;;
esac
# And it MOVES — a counter that is merely present could be a constant.
BEFORE_READS="$(jget readsBefore)"
AFTER_READS="$(jget readsAfter)"
if [[ -n "$AFTER_READS" && "$AFTER_READS" -gt "$BEFORE_READS" ]]; then
  ok "the dashboard-read count moves with use: $BEFORE_READS -> $AFTER_READS"
else
  bad "the dashboard-read count moves with use" "before '$BEFORE_READS' after '$AFTER_READS'"
fi

# The gate's split is usable: the console's own traffic is named, not `unknown`.
SOURCES="$(jget partSources)"
case "$SOURCES" in
  *console*) ok "the per-part table names the console as a source" ;;
  *) bad "the per-part table names the console as a source" "sources read: ${SOURCES:0:160}" ;;
esac

# Every LOADED part is in the table, including the ones at zero — a gate that looks for a
# part at zero cannot read a table that omits them.
LOADED="$(curl -sf "http://127.0.0.1:$PORT/health" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['parts']))")"
LISTED="$(python3 -c "
import json
print(len(json.load(open('$J')).get('partRows') or []))")"
if [[ "$LISTED" -ge "$LOADED" ]]; then ok "every loaded part is in the table ($LISTED listed, $LOADED loaded)"
else bad "every loaded part is in the table" "$LISTED listed against $LOADED loaded"; fi
ZEROS="$(python3 -c "
import json
rows=json.load(open('$J')).get('partRows') or []
print(sum(1 for r in rows if r.get('total') == '0'))")"
if [[ "$ZEROS" -gt 0 ]]; then ok "a part nothing has touched shows as zero ($ZEROS of them)"
else bad "a part nothing has touched shows as zero" "no zero row — the gate has nothing to find"; fi

# A 14-day gate reading a counter that dies with the process is not a gate. Restart and
# check the number survived.
BEFORE_RESTART="$(curl -sf "http://127.0.0.1:$PORT/usage" | python3 -c "import json,sys;print(json.load(sys.stdin)['dashboard_reads'])")"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/console" "$SH" start >/dev/null 2>&1
sleep 1
AFTER_RESTART="$(curl -sf "http://127.0.0.1:$PORT/usage" | python3 -c "import json,sys;print(json.load(sys.stdin)['dashboard_reads'])")"
if [[ -n "$AFTER_RESTART" && "$AFTER_RESTART" -ge "$BEFORE_RESTART" ]]; then
  ok "the count survives a server restart: $BEFORE_RESTART -> $AFTER_RESTART"
else
  bad "the count survives a server restart" "before $BEFORE_RESTART, after ${AFTER_RESTART:-(no answer)}"
fi

REAL_AFTER="$(real_sessions)"
if [[ "$REAL_BEFORE" == "$REAL_AFTER" ]]; then ok "the operator's own tmux sessions are untouched"
else bad "the operator's own tmux sessions are untouched" "before: $REAL_BEFORE / after: $REAL_AFTER"; fi

# == the platform-row half ===========================================================
# Against the REAL counter, over a ledger the REAL writer produced. This is the half the
# page flow cannot reach without a live Claude REPL, and it is the half E15.24's DONE names:
# "a platform with activity shows a counted number that matches the ledger".
printf '== a platform row, against the real counter ==\n'
PYCHK="$ROOT/platform_check.py"
cat > "$PYCHK" <<PYEOF
import sys
sys.path.insert(0, "$REPO/_shared")
import server_sendlog as SL
import server_usage

peer = SL.peer_from_current_process()
seat = SL.resolve_seat("$SEAT")
# Recorded through the module that OWNS the ledger. Hand-written JSON here would be this
# harness agreeing with its own idea of the format rather than with the writer's.
for i in range(2):
    row = SL.append(seat, peer, content="platform-row-check-%d" % i, repo="$PROJECT_PATH")
    SL.settle(row.row_id, "delivered", "synthetic row: counted, never delivered",
              repo="$PROJECT_PATH", foreground="claude")

counts = server_usage.send_counts(["$PROJECT_PATH"])
print("claude", counts["attempted"].get("claude", 0),
      "nonplatform", counts["non_platform"].get("bash", 0))
PYEOF
PLATFORM_CHECK="$(cd "$SCANROOT/used" && python3 "$PYCHK" 2>&1 | tail -1)"
if [[ "$PLATFORM_CHECK" == "claude 2 nonplatform $SENDS" ]]; then
  ok "a platform row counts its own ledger rows, and the shell sends stay out of it"
else
  bad "a platform row counts its own ledger rows" "the counter said: $PLATFORM_CHECK"
fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
