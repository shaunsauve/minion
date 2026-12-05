#!/usr/bin/env bash
# E32.1 — the two desktop-app sections still say click-for-usage AND Open-shows-dashboard.
#
#   test-e32-desktop-docs.sh     (no arguments)
#
# exit:  0 both shipped sections carry every required phrase; a copy missing one fails
#        1 a phrase is gone from a shipped section, or the red-proof did not go red
#
# THE SUBJECT IS THE TWO SECTIONS, not the rest of the files. E32.1's contract is
# docs/ARCHITECTURE.md § The desktop app and docs/REQUIREMENTS.md § The desktop app.
# A grep of the whole file would pass a phrase that drifted into another heading.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
ARCH="$ROOT/docs/ARCHITECTURE.md"
REQ="$ROOT/docs/REQUIREMENTS.md"
PASSED=0
FAILED=0

extract() {
  awk '
    /^## The desktop app$/ {on=1}
    on {print}
    on && NR>1 && /^## / && !/^## The desktop app$/ {exit}
  ' "$1"
}

ok() { PASSED=$((PASSED + 1)); printf 'ok  %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf 'FAIL  %s\n' "$1"; }

check() {
  local label="$1" body="$2"
  shift 2
  local p
  for p in "$@"; do
    if printf '%s' "$body" | grep -F -- "$p" >/dev/null; then
      ok "$label has: $p"
    else
      fail "$label missing: $p"
    fi
  done
}

BOTH=(
  "Clicking the menu-bar / tray icon reveals a usage window"
  "Claude"
  "Grok"
  "MiniMax"
  "ChatGPT"
  "Gemini"
  "Not registered."
  "credential on this machine"
  "remaining usage from that plan's own API"
  "Secrets stay in the shell process and are never drawn"
  "A plan with no credential is not scraped"
  "still reveal the dashboard"
  "one shell and one icon"
  "desktop/usage/"
  "folded into that shell"
  "not a second process"
  "plan remaining"
  "not console Usage"
  "not session spend"
  "minion-watch/server/iahp-server.sh"
  "port other than 4247"
  "CommandOrControl+Alt+I"
  "iahp open"
)

ARCH_KEEP=(
  "The Electron process is the shell"
  "A second launch does not start a second shell or a second server"
)

REQ_KEEP=(
  "The usage window is plan remaining, not console Usage and not session spend"
)

ARCH_BODY="$(extract "$ARCH")"
REQ_BODY="$(extract "$REQ")"

if [ -z "$ARCH_BODY" ] || [ -z "$REQ_BODY" ]; then
  fail "extract produced an empty section"
fi

check architecture "$ARCH_BODY" "${BOTH[@]}" "${ARCH_KEEP[@]}"
check requirements "$REQ_BODY" "${BOTH[@]}" "${REQ_KEEP[@]}"

# Red-proof: deleting `Not registered.` from a copy of the architecture extract
# must make the same phrase check fail. A checker that cannot go red is not one.
MUTATED="$(printf '%s' "$ARCH_BODY" | sed 's/Not registered\.//g')"
if printf '%s' "$ARCH_BODY" | grep -F -- "Not registered." >/dev/null; then
  ok "shipped architecture extract contains Not registered. before the mutation"
else
  fail "shipped architecture extract already lacks Not registered. — red-proof has no subject"
fi
if printf '%s' "$MUTATED" | grep -F -- "Not registered." >/dev/null; then
  fail "red-proof: sed did not remove Not registered. from the copy"
else
  ok "red-proof: the same check is red on a copy with Not registered. deleted"
fi

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
