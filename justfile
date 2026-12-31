# Minion: the menu-bar usage app. `just run` installs dependencies if missing, then starts it (restarting a running copy).

app := justfile_directory() / "tray/node_modules/electron/dist/Electron.app"
# The dev launch's own log lives in the development layout's logs folder (docs/specs/minion-names.md § The folders, by kind), not in /tmp.
log := justfile_directory() / "build" / "logs" / "dev.log"

# Start the app, or restart it if it is already running. Detached; output goes to the log.
# Same as run, with the detailed debug log (build/logs/debug.log) on.
run-debug:
    MINION_DEBUG=1 just run

run:
    #!/usr/bin/env bash
    set -euo pipefail
    [ -d tray/node_modules ] || (cd tray && npm ci)
    mkdir -p "$(dirname "{{log}}")"
    if pgrep -f "{{app}}" >/dev/null; then
        echo "minion running; restarting"
        pkill -f "{{app}}" || true
        for _ in $(seq 50); do pgrep -f "{{app}}" >/dev/null || break; sleep 0.1; done
        pkill -9 -f "{{app}}" 2>/dev/null || true
    fi
    node tray/scripts/sign-dev.mjs # macOS shows notifications only from a signed app; npm installs Electron unsigned
    nohup node tray/start.mjs >{{log}} 2>&1 &
    disown
    echo "minion started (log: {{log}})"

# Windows has no Electron.app. The dev launch is this checkout's electron.exe; the log is %LOCALAPPDATA%\Minion\Logs\dev.log.
[windows]
run:
    if not exist tray\node_modules (cd tray && npm ci)
    node tray/start.mjs

# Build the unsigned DMGs (arm64 and x64) into tray/dist/.
dist:
    #!/usr/bin/env bash
    set -euo pipefail
    [ -d tray/node_modules ] || (cd tray && npm ci)
    cd tray && npm run dist

# Electron 43 DMGs named macos12 (macOS 12). Side-installs 43; does not replace tray Electron 45.
dist-macos12:
    #!/usr/bin/env bash
    set -euo pipefail
    [ -d tray/node_modules ] || (cd tray && npm ci)
    [ -d tray/packaging/macos12/node_modules ] || (cd tray/packaging/macos12 && npm ci)
    cd tray && npm run dist:macos12
