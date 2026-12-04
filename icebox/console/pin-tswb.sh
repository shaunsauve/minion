#!/usr/bin/env bash
# Freeze @tswb/core into iahp-desktop/console/.pin/tswb-core.tgz.
#
# npm extracts a file: tarball into node_modules as a copy. A file: directory is
# a symlink, and the page is served from that path on every request — so a
# symlink into the tswb checkout would publish that checkout's mid-edit dist.
# tswb gitignores packages/*/dist, and npm pack honours that ignore, so the
# tarball is built from a staging dir after `tsc`, not from the checkout itself.
#
# The tarball is the pin. Once it exists, this script does not read tswb again
# unless called with --refresh. The packed revision is PIN_COMMIT below: the
# last tswb commit that still exports PanelRegistry and SelectionBus, which the
# console imports. The next commit, 76b1258, deletes SelectionBus. $TSWB_SRC
# packs that directory instead, for a checkout you already chose.
set -euo pipefail

PIN_COMMIT=006e54bdd65dbdc5cec33444f3f29504b1895002

HERE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
PIN_DIR="$HERE/.pin"
PIN="$PIN_DIR/tswb-core.tgz"
REFRESH=0
[[ "${1:-}" == "--refresh" ]] && REFRESH=1

if [[ -f "$PIN" && "$REFRESH" -eq 0 ]]; then
  exit 0
fi

find_src() {
  if [[ -n "${TSWB_SRC:-}" ]]; then
    printf '%s\n' "$TSWB_SRC"
    return 0
  fi
  local parent
  # The checkout is a SIBLING OF THE REPO, so the search starts above the repo root —
  # three levels up now that the console lives at iahp-desktop/console/.
  parent="$(cd "$HERE/../../.." && pwd)"
  if [[ -f "$parent/tswb-pinned/packages/core/package.json" ]]; then
    printf '%s\n' "$parent/tswb-pinned"
    return 0
  fi
  if [[ -f "$parent/tswb/packages/core/package.json" ]]; then
    printf '%s\n' "$parent/tswb"
    return 0
  fi
  return 1
}

SRC="$(find_src)" || {
  echo "pin-tswb: no tswb checkout to pack." >&2
  echo "  Looked for \$TSWB_SRC, then ../../../tswb-pinned, then ../../../tswb." >&2
  exit 1
}
if [[ ! -f "$SRC/packages/core/package.json" ]]; then
  echo "pin-tswb: $SRC has no packages/core/package.json" >&2
  exit 1
fi

if [[ ! -x "$SRC/node_modules/.bin/tsc" && ! -x "$SRC/packages/core/node_modules/.bin/tsc" ]]; then
  npm install --prefix "$SRC"
fi
if [[ -x "$SRC/node_modules/.bin/tsc" ]]; then
  TSC="$SRC/node_modules/.bin/tsc"
else
  TSC="$SRC/packages/core/node_modules/.bin/tsc"
fi

STAGE="$(mktemp -d)"
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT

if [[ -n "${TSWB_SRC:-}" ]]; then
  CORE="$SRC/packages/core"
  npm run build -w packages/core --prefix "$SRC"
else
  if ! git -C "$SRC" cat-file -e "$PIN_COMMIT^{commit}" 2>/dev/null; then
    echo "pin-tswb: $SRC does not contain $PIN_COMMIT" >&2
    exit 1
  fi
  git -C "$SRC" archive "$PIN_COMMIT" packages/core | tar -x -C "$STAGE"
  CORE="$STAGE/packages/core"
  # Tests ship inside src/ and import node:test. The page does not need them,
  # and this toolchain has no @types/node for that commit's tsconfig.
  python3 - "$CORE/tsconfig.json" <<'PY'
import json, sys
path = sys.argv[1]
with open(path) as fh:
    cfg = json.load(fh)
exclude = list(cfg.get("exclude") or [])
for pattern in ("**/*.test.ts", "**/*.spec.ts"):
    if pattern not in exclude:
        exclude.append(pattern)
cfg["exclude"] = exclude
with open(path, "w") as fh:
    json.dump(cfg, fh, indent=2)
    fh.write("\n")
PY
  (cd "$CORE" && "$TSC" -p tsconfig.json)
fi

if [[ ! -f "$CORE/dist/index.js" ]]; then
  echo "pin-tswb: build did not write $CORE/dist/index.js" >&2
  exit 1
fi
if [[ ! -f "$CORE/css/tokens.css" ]]; then
  echo "pin-tswb: $CORE/css/tokens.css is missing" >&2
  exit 1
fi

PACK="$STAGE/pack"
mkdir -p "$PACK"
cp "$CORE/package.json" "$PACK/package.json"
cp -R "$CORE/dist" "$PACK/dist"
cp -R "$CORE/css" "$PACK/css"

mkdir -p "$PIN_DIR"
packed="$(npm pack --ignore-scripts --pack-destination "$PIN_DIR" "$PACK" | tail -n 1)"
packed_base="$(basename "$packed")"
if [[ "$PIN_DIR/$packed_base" != "$PIN" ]]; then
  rm -f "$PIN"
  mv "$PIN_DIR/$packed_base" "$PIN"
fi

tar -tzf "$PIN" | grep -qx 'package/dist/index.js'
tar -tzf "$PIN" | grep -qx 'package/css/tokens.css'

# The specifier does not change when the bytes do. npm then reinstalls the
# cached tarball named by the lockfile integrity, not the file just written.
# Drop the copy and that integrity so the next install reads this tarball.
if [[ "$REFRESH" -eq 1 ]]; then
  rm -rf "$HERE/node_modules/@tswb/core"
  python3 - "$HERE/package-lock.json" <<'PY'
import json, sys
path = sys.argv[1]
try:
    with open(path) as fh:
        lock = json.load(fh)
except FileNotFoundError:
    raise SystemExit(0)
entry = lock.get("packages", {}).get("node_modules/@tswb/core")
if isinstance(entry, dict):
    entry.pop("integrity", None)
    with open(path, "w") as fh:
        json.dump(lock, fh, indent=2)
        fh.write("\n")
PY
fi

echo "pin-tswb: $PIN"
