# The debug log

**Asked (operator, 2026-12-13).** *"minion crashed, can we enable a debug log, something that self manages, overwrites so it doesn't get big, but very detailed so that as it interacts, as it prepares to do things, as it does things there's a clean breadcrumb for troubleshooting?"*

**Where.** `~/Library/Logs/Minion/debug.log` (folder 0700, files 0600). At 2 MB it becomes `debug.1.log` (the old `debug.1.log` becomes `debug.2.log`, the oldest is dropped): never more than about 6 MB. Always on.

**A line.** `<ISO time> <LEVEL> <area> <event> key=value …`. Levels debug, info, warn, error. Strings are cut at 300 characters.

**What leaves a breadcrumb** (`tray/main.mjs`):
- app start (pid, versions), quit; memory once a minute (warn past 1 GB of heap);
- every IPC channel by name: `ipc <channel>.start` / `.done ms=` for calls, `ipc <channel>` for sends, `.failed err=` on a throw. Never the payload;
- the hover card's payload build (`card payload.start` / `.done`), the step that froze on 2026-12-13;
- uncaught exceptions (monitor only: behaviour unchanged) and unhandled rejections, with the first stack lines; windows that crash, hang or recover; child processes (plugins, utility processes) that die;
- every page's own warnings and errors (`page warning|error page=app.html at=app.html:3007 msg=…`) and preload failures;
- everything Minion already printed to the console (plugin host, hub, fetch shapes) at debug.

**Never logged.** A value whose key looks like a secret (token, secret, password, cookie, credential, auth, api key, bearer, `key`) is written `[redacted]`; IPC payloads, prompt or reply text, file contents. A log that cannot write never breaks the app.

**Code.** `tray/debuglog.mjs` (`createDebugLog`, `line`, `redact`, `span`), tested in `tray/debuglog.test.mjs`.
