# Minion Watch: the menu-bar usage app. Bare `just` lists the recipes.

app := "$HOME/src/minion-watch/tray/node_modules/electron/dist/Electron.app"
log := "/tmp/minion-watch.log"

[private]
default:
    @just --list

# Install the tray's dependencies from the lockfile.
setup:
    cd tray && npm ci

# The tray's node:test suite.
test:
    cd tray && node --test

# An unsigned Minion Watch.app under tray/dist/. No notarizing, no publishing.
build:
    cd tray && npm run build

# Start the app, or restart it if it is already running. Detached; output goes to the log.
start:
    #!/usr/bin/env bash
    set -euo pipefail
    if pgrep -f "{{app}}" >/dev/null; then
        echo "minion-watch running; restarting"
        pkill -f "{{app}}" || true
        for _ in $(seq 50); do pgrep -f "{{app}}" >/dev/null || break; sleep 0.1; done
        pkill -9 -f "{{app}}" 2>/dev/null || true
    fi
    nohup node tray/start.mjs >{{log}} 2>&1 &
    disown
    echo "minion-watch started (log: {{log}})"

# Stop the app, whatever launched it from this checkout.
stop:
    -pkill -f "{{app}}"

# Writes the browser's native messaging host files. Run by the operator, never by an agent.
install-browser name:
    tray/bin/minion-watch install --browser {{name}}

# Tests, then the build.
check: test build
