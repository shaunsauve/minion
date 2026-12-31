#!/bin/sh
# Minion's portable skill tally (docs/specs/minion-skills.md S28-S31). Strict POSIX sh.
#   sh skill-tally.sh <skill-name> [project]   count one use of a skill
#   sh skill-tally.sh --report                 print the log
# Line format, one per key, sorted:  <skill> <project> <machine> <count> <YYYY-MM-DD>
# Safety: exits 0 and prints nothing whatever happens; writes only the log beside this script, one temp sibling and one lock
# directory beside it; no network, no eval, no sourcing; if the lock is not free within ~0.5 s the count is skipped.
# The folder is this script's own (spec § The folders, by kind): the tally is installed into the data folder's skill-tally/, so the log lands
# there without the script naming a path (N10).
LC_ALL=C
export LC_ALL

tally_main() {
  dir=$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd) || return 0
  [ -n "$dir" ] || return 0
  if [ "$1" = "--report" ]; then
    [ -f "$dir/skill-tally.log" ] && cat "$dir/skill-tally.log"
    return 0
  fi
  name=$(printf '%s' "$1" | sed 's|^/||' | cut -c1-100)
  printf '%s' "$name" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9:_.-]*$' || return 0

  project="$2"
  if [ -z "$project" ]; then
    top=""
    if command -v git >/dev/null 2>&1; then top=$(git rev-parse --show-toplevel 2>/dev/null); fi
    if [ -n "$top" ]; then project=$(basename "$top"); else project=$(basename "$PWD"); fi
  fi
  project=$(printf '%s' "$project" | cut -c1-100)
  printf '%s' "$project" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9:_.-]*$' || project="-"

  machine=$(hostname -s 2>/dev/null || hostname 2>/dev/null || uname -n 2>/dev/null)
  machine=$(printf '%s' "$machine" | tr 'A-Z' 'a-z' | sed 's/\..*//; s/[^a-z0-9_.-]//g' | cut -c1-40)
  printf '%s' "$machine" | grep -Eq '^[a-z0-9]' || machine="unknown"

  mkdir -p "$dir" 2>/dev/null || return 0
  log="$dir/skill-tally.log"
  lock="$dir/.skill-tally.lock"
  tmp="$dir/.skill-tally.tmp.$$"
  tries=0
  while ! mkdir "$lock" 2>/dev/null; do
    tries=$((tries + 1))
    [ "$tries" -ge 10 ] && return 0
    # a lock older than a minute belongs to a process that died
    if [ -n "$(find "$lock" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then rmdir "$lock" 2>/dev/null; continue; fi
    sleep 0.05
  done
  trap 'rmdir "$lock" 2>/dev/null; rm -f "$tmp" 2>/dev/null' EXIT INT TERM

  src=/dev/null
  [ -f "$log" ] && src="$log"
  # over the cap the write is skipped, never truncated
  [ "$(wc -l < "$src" | tr -d ' ')" -ge 5000 ] && return 0
  today=$(date +%Y-%m-%d)
  awk -v k="$name $project $machine" -v d="$today" '
    NF == 5 && ($1 " " $2 " " $3) == k && $4 ~ /^[0-9]+$/ { if ($4 + 0 > c) c = $4 + 0; seen = 1; next }
    { print }
    END { print k " " (c + 1) " " d }
  ' "$src" 2>/dev/null | sort > "$tmp" 2>/dev/null || return 0
  [ -s "$tmp" ] && mv -f "$tmp" "$log" 2>/dev/null
  return 0
}

tally_main "$@" >/dev/null 2>&1
exit 0
