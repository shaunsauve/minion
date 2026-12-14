#!/usr/bin/env bash
# Build the cleaned public tree from HEAD of this (private) repo into $1, as a fresh one-commit git repo.
# INTERNAL: this script, public-omit.txt and public-scrub.txt are themselves omitted from the export.
# Idempotent: re-running replaces the target's contents. It refuses a non-empty directory it did not
# create (marker .git/minion-public-export), so a wrong argument cannot delete anything else.
# Usage: scripts/export-public.sh [target-dir]      default: /tmp/minion-public
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/minion-public}"
IDENT_NAME="Snow Creek Software"
IDENT_EMAIL="shaunsauve@users.noreply.github.com"
# Anything matching this in the exported tree fails the export (private names, emails, home paths).
LEAK='/Users/user|/Users/shaun|evolvevet|tryhampr|shaun@|shaunsauve@|wikinaut|hampr|dotfiles|freeloadr|apocrypha|tswb|bedbidder|openplc|gympkeeper|dewee|tetherling'

if [ -e "$OUT" ] && [ -n "$(ls -A "$OUT" 2>/dev/null)" ] && [ ! -f "$OUT/.git/minion-public-export" ]; then
  echo "refusing: $OUT exists, is not empty and is not a previous export" >&2; exit 1
fi
rm -rf "$OUT"; mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

mkdir -p "$OUT/.git"; touch "$OUT/.git/minion-public-export"
git -C "$SRC" archive HEAD | tar -x -C "$OUT"

# Omit list
while IFS= read -r line; do
  case "$line" in ''|'#'*) continue;; esac
  rm -rf "${OUT:?}/${line%/}"
done < "$SRC/scripts/public-omit.txt"

# Scrub rules
SCRUB_FILES=$(cd "$OUT" && { find docs -type f -name '*.md'; ls README.md CONTRIBUTING.md ONTOLOGY.md SECURITY.md; } 2>/dev/null)
while IFS= read -r rule; do
  case "$rule" in ''|'#'*) continue;; esac
  T=$'\t'; flags="${rule%%"$T"*}"; rest="${rule#*"$T"}"; pat="${rest%%"$T"*}"; rep="${rest#*"$T"}"
  [[ "$flags" == *m* ]] && pat="(?m)$pat"
  [[ "$flags" == *s* ]] && pat="(?s)$pat"
  # shellcheck disable=SC2086
  (cd "$OUT" && PAT="$pat" REP="$rep" perl -0pi -e 'BEGIN{$p=qr/$ENV{PAT}/; $r=$ENV{REP}} s/$p/$r/g' $SCRUB_FILES)
done < "$SRC/scripts/public-scrub.txt"

cat > "$OUT/.gitignore" <<'G'
node_modules/
tray/dist/
.env
.env.*
!.env.example
*.pem
*.p12
.DS_Store
G

# Gate: nothing private may survive.
if hits=$(cd "$OUT" && rg -n -i --no-messages -g '!package-lock.json' -g '!*.png' -g '!*.icns' "$LEAK" . ); then
  echo "export blocked, private names left in the tree:" >&2; echo "$hits" | cut -c1-200 >&2; exit 1
fi

VERSION="$(node -p "require('$SRC/tray/package.json').version")"
cd "$OUT"
git init -q -b main
# A release after the first goes on top of the public main (no force push): its tree replaces the parent's.
PUBLIC_URL="${MINION_PUBLIC_URL:-https://github.com/shaunsauve/minion.git}"
if git fetch -q "$PUBLIC_URL" main 2>/dev/null; then git reset -q --soft FETCH_HEAD; fi
git add -A
GIT_AUTHOR_NAME="$IDENT_NAME" GIT_AUTHOR_EMAIL="$IDENT_EMAIL" GIT_COMMITTER_NAME="$IDENT_NAME" GIT_COMMITTER_EMAIL="$IDENT_EMAIL" \
  git -c user.name="$IDENT_NAME" -c user.email="$IDENT_EMAIL" -c commit.gpgsign=false commit -q --no-verify -m "Minion $VERSION"
echo "exported $(git ls-files | wc -l | tr -d ' ') files to $OUT ($(git rev-parse --short HEAD))"
