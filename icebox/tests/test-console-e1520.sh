#!/usr/bin/env bash
# test-console-e1520 — E15.20's flow: two logins for one platform established through the real
# form, each resolved by its own id, and the secret never on the page, in an HTTP response,
# or in the project tree.
#
# usage: iahp-desktop/tests/test-console-e1520.sh [out-dir]
# exit:  0 every check passes · 1 a check failed · 2 the harness could not run
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SH="$HERE/../server/iahp-server.sh"
# THE OUT-DIRECTORY IS OPTIONAL, and `run-suites.sh` runs every suite with NO arguments.
# A suite that needs one is a suite nobody runs, which is the state this whole rename
# exists to end. A bare invocation gets a fresh directory under `docs/captures/`, where
# git carries it, and the receipt names it so the frames can be read afterwards.
# shellcheck source=/dev/null
. "$HERE/../console/drivers/console-out.sh"
OUT="$(console_out test-console-e1520 "${1:-}")" || exit 2
PY="${PYTHON_UNDER_TEST:-python3}"

# THE PORT IS DECLARED, NOT GUESSED: `harness.agentPortRange` in `.agents.json`, proved free
# before it is returned, and never one of `harness.reservedPorts` — which is where the
# operator's own server lives. Twenty-three scripts each had their own base and span, every one
# commented "far from 4247", and one of them overflowed past 65535.
# shellcheck source=/dev/null
source "$HERE/harness-rung.sh"
PORT="$(harness_port)" || exit 2
ROOT="$(mktemp -d "${TMPDIR:-/tmp}/test-console-e1520.XXXXXX")"
FIXROOT="$ROOT/server-repo"
SECRET_A="supersecretA-$$"
SECRET_B="supersecretB-$$"
PASS=0; FAIL=0; STARTED=0
mkdir -p "$OUT" "$FIXROOT"

cleanup() {
  if [[ "$STARTED" == 1 ]]; then
    IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" "$SH" stop >/dev/null 2>&1 || true
  fi
  rm -rf "$ROOT"
}
trap cleanup EXIT

ok()  { PASS=$((PASS+1)); printf '  ok    %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL  %s — %s\n' "$1" "$2"; }
jget() { "$PY" -c "import json,sys;d=json.load(open('$OUT/drive.json'));print(d.get('$1',''))"; }

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

git init -q "$FIXROOT"; git -C "$FIXROOT" config user.email t@t; git -C "$FIXROOT" config user.name t
cat > "$FIXROOT/.agents.json" <<JSON
{"server":{"port":$PORT,"staleAfterSeconds":3600,"scanRoots":[],"managed":[]},
 "landing":{"branch":"main","durable":["main"]}}
JSON
git -C "$FIXROOT" add -A
git -C "$FIXROOT" commit -qm init

bash "$HERE/../console/drivers/console-dist-current.sh" "$REPO" test-console-e1520 "$OUT" || exit 2

echo "test-console-e1520: port $PORT"
IAHP_SERVER_REPO="$FIXROOT" IAHP_SERVER_PORT="$PORT" IAHP_CONSOLE_DIR="$REPO/iahp-desktop/console" "$SH" start >/dev/null 2>&1
STARTED=1
curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/health" >/dev/null \
  || { echo "test-console-e1520: no server on $PORT" >&2; exit 2; }

node "$HERE/../console/drivers/console-connectors-drive.mjs" "http://127.0.0.1:$PORT" "$OUT" "$SECRET_A" "$SECRET_B"
DRIVE=$?
[[ "$DRIVE" == 0 ]] || { echo "test-console-e1520: the drive script exited $DRIVE" >&2; exit 2; }

printf '== page vs server ==\n'

# 1. Two rows, two labels, one platform.
ROW_COUNT="$(jget rowCount)"
[[ "$ROW_COUNT" == "2" ]] && ok "two rows after two establishes" \
  || bad "two rows after two establishes" "read: $ROW_COUNT"

LABELS="$(jget labels)"
case "$LABELS" in
  *"work"*"personal"*|*"personal"*"work"*) ok "both labels appear: $LABELS" ;;
  *) bad "both labels appear" "read: $LABELS" ;;
esac

PLATFORMS="$(jget platforms)"
case "$PLATFORMS" in
  *"facebook"*"facebook"*) ok "both rows are the same platform, as two accounts of it: $PLATFORMS" ;;
  *) bad "both rows are the same platform" "read: $PLATFORMS" ;;
esac

STATES="$(jget states)"
case "$STATES" in
  *"ready"*"ready"*) ok "both rows show a state: $STATES" ;;
  *) bad "both rows show a state" "read: $STATES" ;;
esac

# 2. The secret is on neither the list screen nor the detail screen, before or after replace.
PAGE_TEXT="$(jget pageText)"
PAGE_TEXT_AFTER="$(jget pageTextAfterReplace)"
LEAKED=""
case "$PAGE_TEXT$PAGE_TEXT_AFTER" in *"$SECRET_A"*) LEAKED="${LEAKED}secretA " ;; esac
case "$PAGE_TEXT$PAGE_TEXT_AFTER" in *"$SECRET_B"*) LEAKED="${LEAKED}secretB " ;; esac
[[ -z "$LEAKED" ]] && ok "neither secret is ever on the page" \
  || bad "neither secret is ever on the page" "leaked: $LEAKED"

DETAIL_BEFORE="$(jget detailBeforeReplace)"
case "$DETAIL_BEFORE" in
  *"facebook"*"work"*) ok "the opened detail names its own platform and label" ;;
  *) bad "the opened detail names its own platform and label" "read: $DETAIL_BEFORE" ;;
esac

# 3. Resolving by id distinguishes the two rows — the live server, asked directly, not
# through the page, so this check does not depend on the console reading its own answer
# back correctly.
LIST_JSON="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/connectors")"
ID_WORK="$("$PY" -c "import json,sys;d=json.load(sys.stdin);print(next((c['id'] for c in d['connectors'] if c['label']=='work'),''))" <<<"$LIST_JSON")"
ID_PERSONAL="$("$PY" -c "import json,sys;d=json.load(sys.stdin);print(next((c['id'] for c in d['connectors'] if c['label']=='personal'),''))" <<<"$LIST_JSON")"
if [[ -n "$ID_WORK" && -n "$ID_PERSONAL" && "$ID_WORK" != "$ID_PERSONAL" ]]; then
  RESOLVED_WORK="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/connectors/$ID_WORK")"
  RESOLVED_PERSONAL="$(curl -sf -H 'X-Iahp-Source: harness' "http://127.0.0.1:$PORT/connectors/$ID_PERSONAL")"
  case "$RESOLVED_WORK" in
    *'"label": "work"'*)
      case "$RESOLVED_PERSONAL" in
        *'"label": "personal"'*) ok "resolving each id returns that id's own row, not the other's" ;;
        *) bad "resolving each id returns that id's own row" "personal resolved to: $RESOLVED_PERSONAL" ;;
      esac
      ;;
    *) bad "resolving each id returns that id's own row" "work resolved to: $RESOLVED_WORK" ;;
  esac
else
  bad "resolving each id returns that id's own row" "could not find two distinct ids — work=$ID_WORK personal=$ID_PERSONAL"
fi

# 4. The HTTP response itself — list and both details — never carries either secret.
HTTP_LEAK=""
for body in "$LIST_JSON" "$RESOLVED_WORK" "$RESOLVED_PERSONAL"; do
  case "$body" in *"$SECRET_A"*|*"${SECRET_A}-REPLACED"*) HTTP_LEAK="${HTTP_LEAK}A " ;; esac
  case "$body" in *"$SECRET_B"*) HTTP_LEAK="${HTTP_LEAK}B " ;; esac
done
[[ -z "$HTTP_LEAK" ]] && ok "the HTTP response never carries either secret" \
  || bad "the HTTP response never carries either secret" "leaked: $HTTP_LEAK"

# 5. The project tree — the git working copy the operator actually commits — never carries
# either secret either. The machine-local runtime dir (FIXROOT/.git/iahp-server) is
# EXCLUDED on purpose: that is where DESIGN.md says the secret is allowed to live.
# --exclude-dir must come BEFORE the `--` that ends option parsing — after it, grep takes
# "--exclude-dir=.git" as a literal file argument instead of an option, .git is never
# actually excluded, and the check "finds" the secret in its own correct machine-local
# home (.git/iahp-server/connectors.json) and misreports that as a project-tree leak.
TREE_LEAK=""
if grep -r --exclude-dir=.git -- "$SECRET_A" "$FIXROOT" >/dev/null 2>&1; then TREE_LEAK="${TREE_LEAK}A "; fi
if grep -r --exclude-dir=.git -- "$SECRET_B" "$FIXROOT" >/dev/null 2>&1; then TREE_LEAK="${TREE_LEAK}B "; fi
[[ -z "$TREE_LEAK" ]] && ok "the project tree never carries either secret" \
  || bad "the project tree never carries either secret" "leaked: $TREE_LEAK"

# 6. Sanity: the secret DID get stored somewhere, machine-local — otherwise checks 2/4/5
# would pass vacuously because establish silently did nothing.
RUNTIME_STATE="$FIXROOT/.git/iahp-server/connectors.json"
if [[ -f "$RUNTIME_STATE" ]] && grep -q -- "$SECRET_B" "$RUNTIME_STATE" 2>/dev/null; then
  ok "the secret is actually stored machine-local, not silently dropped"
else
  bad "the secret is actually stored machine-local, not silently dropped" "not found in $RUNTIME_STATE"
fi

printf '\n%d passed, %d failed — evidence in %s\n' "$PASS" "$FAIL" "$OUT"
[[ "$FAIL" == 0 ]] || exit 1
