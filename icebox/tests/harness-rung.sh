#!/usr/bin/env bash
# Forwarder — iahp-desktop/tests/ reaches the library's harness through this file, so a
# suite's `$HERE/harness-rung.sh` keeps working across the desktop boundary. The harness is
# the library's: it is also what refuses a fixture binding the operator's port. A suite that
# repointed at `_shared/` directly would work too; this names the crossing point once.
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../_shared/harness-rung.sh"
