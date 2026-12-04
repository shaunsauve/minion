#!/usr/bin/env bash
# console-out — where a console harness puts its capture directory, and whether that
# directory is readable by the next checkout.
#
#   source iahp-desktop/console/drivers/console-out.sh
#   OUT="$(console_out test-console-e1802 "${1:-}")" || exit 2
#
# WHY A FUNCTION AND NOT A LINE IN EACH HARNESS. Every console harness needed an
# out-dir, and every one of them declared it as `OUT="${1:?usage: ...}"` — a REQUIRED
# argument. `run-suites.sh` runs every suite with NO arguments, so a harness that
# required one was a harness that could not be discovered without also being broken.
# Thirteen copies of the same line, each of which had to be changed the moment the
# runner's calling convention was understood, is the shape `console-dist-current.sh`'s own
# header names: "a verification idiom retyped from memory is the defect, not the typo in
# any one copy."
#
# THE DEFAULT IS UNDER `docs/captures/`, and it is there for a reason the house already
# knows: a capture in `$TMPDIR` is gone the moment the seat is reaped, so no judge can
# reach it, and an acceptance criterion has nothing to cite. `docs/internal/` is
# gitignored in this repo, so an intent to keep durable evidence anywhere git ignores
# fails SILENTLY — hence the `check-ignore` below, which asks git about the directory
# BEFORE anything is created. `check-ignore` answers for a path that does not exist yet,
# which is the state it is asked about.
#
# THE PATH IS CHECKED, NOT ASSUMED. A harness that writes its evidence somewhere git
# drops looks exactly like a harness that ran: the frames are gone, the assertions are
# not, and the report says green.
#
# exit:  0 the out dir is printable · 2 it is gitignored, or uncreatable
console_out() {  # console_out <suite-name> [given-dir]
  local who="$1" given="${2:-}" out=""
  if [[ -n "$given" ]]; then
    out="$given"
  else
    out="$REPO/docs/captures/$who-$(date +%Y%m%dT%H%M%S)"
  fi
  if git -C "$REPO" check-ignore -q "$out" 2>/dev/null; then
    echo "$who: REFUSED — $out is gitignored, so the frames would be dropped by the next checkout." >&2
    echo "  Point at a path git carries, or negate it in .gitignore." >&2
    return 2
  fi
  mkdir -p "$out" || { echo "$who: REFUSED — could not create $out" >&2; return 2; }
  printf '%s\n' "$out"
}
