import pathlib
import sys

# Removes the stop() identity guard from iahp-server.sh, so the refusal cannot happen.
# Used by iahp-desktop/tests/test-operator-server-restart.sh as the RED-PROOF for the refusal
# assertions: with the guard gone, stop() must kill the foreign process again, and the
# suite's "the foreign process is STILL ALIVE" assertion must go red.
p = pathlib.Path(sys.argv[1])
t = p.read_text()

before = t

t = t.replace(
    '  if [ -n "$hp" ] && [ "$hp" != "$p" ]; then',
    '  if false; then',
)
t = t.replace(
    '  if ! health_ok; then',
    '  if false; then',
)

if t == before:
    sys.stderr.write("mutation did not apply — the guard's text moved; the red-proof would be a lie\n")
    sys.exit(1)

p.write_text(t)
sys.stderr.write("mutation applied: the stop() identity guard is disabled\n")
