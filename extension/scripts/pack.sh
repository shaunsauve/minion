#!/usr/bin/env bash
# Copy lib/ reporter files into both pack roots. Manifests stay per-engine.
# --check: cmp lib/{background,snapshot,signin,options,sites,popup,panel}.* against both
# apps/chromium/ and apps/firefox/; exit 0 iff every packed copy matches lib/,
# non-zero on any drift.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)

packed_names() {
  local f
  for f in "$root"/lib/{background,snapshot,signin,options,sites,popup,panel}.*; do
    [ -f "$f" ] || continue
    printf '%s\n' "$(basename "$f")"
  done
}

if [ "${1:-}" = "--check" ]; then
  status=0
  while IFS= read -r name; do
    for pack in chromium firefox; do
      if ! cmp -s "$root/lib/$name" "$root/apps/$pack/$name"; then
        echo "drift: lib/$name != apps/$pack/$name" >&2
        status=1
      fi
    done
  done < <(packed_names)
  exit "$status"
fi

for pack in chromium firefox; do
  dest="$root/apps/$pack"
  mkdir -p "$dest"
  for f in "$root/lib"/*; do
    [ -f "$f" ] || continue
    cp "$f" "$dest/$(basename "$f")"
  done
done
