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
SEAT="e1524-${TOKEN}-bash"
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

REAL_BEFORE="$(real_sessions)"
tmux new-session -d -s "$SEAT" -c "$SCANROOT/used" "bash -c 'while :; do read -r l || sleep 1; done'" \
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
PAGE_BASH="$(python3 -c "
import json
rows=json.load(open('$J')).get('platformRows') or []
for r in rows:
    if r.get('platform') == 'bash':
        print(r.get('sends', ''))
        break
else:
    print('')")"
if [[ "$PAGE_BASH" == "$SENDS" ]]; then ok "the page counts the $SENDS sends this run made"
else bad "the page counts the $SENDS sends this run made" "the page says '$PAGE_BASH'"; fi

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

REAL_AFTER="$(real_sessions)"
if [[ "$REAL_BEFORE" == "$REAL_AFTER" ]]; then ok "the operator's own tmux sessions are untouched"
else bad "the operator's own tmux sessions are untouched" "before: $REAL_BEFORE / after: $REAL_AFTER"; fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
