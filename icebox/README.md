# minion-watch icebox

Reference code cut from minion-watch because no requested feature uses it (operator, 2026-12-05; E33 is the tray app in `tray/`). Nothing here is run or maintained. A new desktop feature searches here first and `git mv`s what it reuses back out, fixing imports in the same commit. Each folder keeps its original layout, so a file lifts back with one move.

- `tray.archive/` — the previous desktop app: shell, `iahp open` CLI, policy and single-instance code, the old usage window and their tests.
- `server/` — the local Python server (`iahp_server.py`, its routes, daemons, board, sessions, reap, send), including `server_routes/browser.py`.
- `console/` — the browser console the server served at `/`: TypeScript source, drivers and its tests.
- `tests/` — the server and console suites, plus the forwarders to `_shared/` helpers they used.
- Why each item was cut: `docs/specs/desktop-icebox.md`.
- `from-iahp/` — scripts and docs that served the desktop/server, moved out of the iahp skill library on 2026-12-10.
- `extension-v0.4/` — the 0.4.0 single-overlay reporter (AI-hosts-only, toolbar click sends the page). Replaced by `extension/` packs 0.5.0.
