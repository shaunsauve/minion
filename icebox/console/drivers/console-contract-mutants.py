#!/usr/bin/env python3
"""Write mutant copies of the console client, each carrying a defect that really shipped.

Separate from the suite that runs them because the replacements contain backticks, `${`
and quotes — passing those through a shell heredoc into python mangled every one, and the
suite's own "the mutation did not apply" assertion caught it. That assertion is why this
file exists rather than a cleverer quoting scheme: a mutant that was never mutated proves
nothing, and the only safe place to write one is a file the shell does not read.

usage: console-contract-mutants.py <real-api.ts> <out-dir>
Prints one line per mutant: <name>\t<path>
"""

import sys
from pathlib import Path

# Each is a defect from the E15 console drive, named by what it was. A mutant that cannot
# be traced to a real defect is a guess about what might break.
MUTANTS = [
    (
        "the reap preview as a GET at a path that does not exist",
        "'POST', `/reap/${encodeURIComponent(repo)}/preview`",
        "'GET', `/projects/${encodeURIComponent(repo)}/reap`",
    ),
    (
        "apocrypha under the wrong prefix",
        "`/apocrypha/${encodeURIComponent(repo)}/files`",
        "`/projects/${encodeURIComponent(repo)}/apocrypha`",
    ),
    (
        "a board write with the wrong verb",
        "'POST', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/complete`, {}",
        "'GET', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/complete`",
    ),
    (
        "a daemon action with a verb that has no route",
        "`/daemons/${encodeURIComponent(key)}/restart`",
        "`/daemons/${encodeURIComponent(key)}/reboot`",
    ),
]

# The control. A change that moves no call must NOT be flagged, or a check that always
# failed would pass the three above and prove nothing.
BENIGN = ("a change that moves no call", "export const api = {", "// touched\nexport const api = {")


def main() -> int:
    real = Path(sys.argv[1])
    out = Path(sys.argv[2])
    source = real.read_text()
    for name, before, after in MUTANTS + [BENIGN]:
        if before not in source:
            print(f"MISSING\t{name}\tthe text it mutates is not in the client any more",
                  file=sys.stderr)
            return 2
        d = out / name.replace(" ", "_")[:40]
        d.mkdir(parents=True, exist_ok=True)
        target = d / "api.ts"
        target.write_text(source.replace(before, after, 1))
        kind = "benign" if name == BENIGN[0] else "defect"
        print(f"{kind}\t{name}\t{target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
