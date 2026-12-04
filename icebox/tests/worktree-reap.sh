#!/usr/bin/env bash
# Forwarder — see harness-rung.sh in this directory. worktree-reap.sh is /reap's
# implementation and stays in the library; suites both run it and hand its path to python,
# so this forwards argv rather than sourcing.
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../_shared/worktree-reap.sh" "$@"
