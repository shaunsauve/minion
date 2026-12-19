# minion on Windows and on Mac (E50)

Design record of the 2026-12-12 seam, ported onto later main. That E50 number is already the browser-profile epic in `docs/EPICS.md`, so this file is not copied there. `usageRoot()` lives in `tray/usage/sources.mjs` (`~/.config/iahp-usage`). `tray/usage/root.mjs` is not in this tree. The `~/.minion` sentence below is the snapshot's; the port did not move the data root. Line numbers in "Where the code differs" are the snapshot's.

**Asked (operator, 2026-12-12).** One repo, working on Windows with the same functionality as the Mac app, or better where Windows forces a different mechanism. Linux later, not now.

**Decided, and not re-opened.** Stay on Electron. One program, two builds. Linux is a later plug-in of this seam, not a shipped target. Shared files do not call a Mac-only or Windows-only API. The seam is tray and window placement, the credential store, the hub listen address, the data root and CLI homes, native-host install, notifications, and packaging. Parsers, history, pages, and the hub protocol stay shared. "Improved" does not add a feature the Mac build lacks. E41 stays out. The data root stays `~/.minion` under the user profile. Frozen names stay (`IAHP_*`, service `iahp-plan`, userData folder `minion-watch`, host name `com.iahp.minion`). No new third-party dependency. The Windows build is unsigned, same as the Mac app. Parity is with the app as it is today.

**What this is.** The rules a Windows build and the existing Mac build both have to keep. It amends the listen *address* in `docs/specs/minion-hub.md` H1 on Windows only. It does not amend the hub protocol, and it does not amend account, glance, history, or alert rules except where a sentence below names one.

Measured on this machine (2026-12-12, Node v25.3.0, `os.homedir()` `C:\Users\user`, work area `0,0 1920×1040` inside a `1920×1080` screen). Electron is not installed (`tray/node_modules` is absent), so nothing below was observed by launching the app.

## Rules that must always hold

- **P1. One module is the seam.** `tray/platform.mjs` is the only file that may call `security`, `app.dock`, a named pipe, the registry, `csc.exe`, `icacls`, or DPAPI. Every other file calls that module. `process.platform === "darwin"` keeps today's behavior. `"win32"` is the body below. Any other platform throws an error whose `code` is `platform-not-shipped` from secrets, trash, host install, CLI launch, and packaging. `hubAddress` on linux may return the unix path (the same shape as darwin); nothing in this epic ships a linux build or installer. There is no second UI toolkit and no TCP listener.

- **P2. The tray has the same three gestures, and the window stays on the work area.** A click opens the glance, a double-click opens the app, a right-click opens the menu the app already has (Open, Settings, Quit). Closing the last window does not quit. Darwin hides the Dock (`app.dock?.hide?.()`), and that call stays in the darwin branch. Windows has no Dock.
  On Windows, Electron emits `click` and `double-click` for one double-click, and `setIgnoreDoubleClickEvents` is macOS-only. The glance waits the system's double-click time and does not open if `double-click` arrives first. That time is `HKCU\Control Panel\Mouse\DoubleClickSpeed` (550 ms on this machine); if the value is missing or not a number from 100 to 5000, use 500. Darwin does not wait: a wait would change the Mac glance.
  `placeNearTray(tray, win, area)` returns a point where the whole window lies inside `area` (the display work area). The window sits on the side of the tray rect that faces the center of `area`. A tray rect of width 0 or height 0 is a point at the work-area corner on the taskbar edge (on this machine, the bottom edge: the screen is 40 px taller than the work area and the work area starts at `y = 0`). The current expression `bounds.y + bounds.height + 4` (`tray/main.mjs` `anchor`) with a tray rect on that bottom edge (`y = 1040`, height 40) yields `y = 1084`, which is below the work area and below the screen. That input must come back inside the work area.
  The card stays `placeCard`: it already clamps to the work area.
  The tray image on darwin stays `iconTemplate.png` with `setTemplateImage`. On Windows the image is `brand/logo-32.png`. A template image is a mask for the Mac menu bar; it is the wrong picture on a Windows tray.
  The button that calls `shell.showItemInFolder` says "Reveal in Finder" on darwin and "Show in File Explorer" on Windows. The call stays. The strings are the ones in `tray/app.html` ("Reveal in Finder"). This is the same action, named for the file manager the platform has.

- **P3. Credentials stay in the platform store, under the same names.** The object tests replace is still `sources.keychain`, with `get(service, account)`, `set(service, json)`, and `del(service, account)`. `sources.mjs` does not spawn `security`.
  Darwin keeps today's `security` commands. The secret goes to `security` on stdin, never in argv. The service strings stay `iahp-plan` and `Claude Code-credentials-` plus the home hash (`claudeService`).
  Windows stores ciphertext with DPAPI, scope CurrentUser, through `System.Security.Cryptography.ProtectedData` in Windows PowerShell 5.1. A probe round-trip on this machine returned the same bytes (ciphertext 230 bytes for a short plaintext). Entropy is the service string, then a NUL, then the account key, so one account's file does not decrypt as another's. The plaintext is PowerShell's stdin. It is never an argument and never a temp file. The script itself may travel as `-EncodedCommand`; the secret must not.
  `set(service, json)` keys by the OS user (that is what darwin writes as `-a`). `keychainAdd` keys by the account id. `get(service, "")` reads the item `set` wrote. `get(service, id)` reads the item `keychainAdd` wrote. Files live at `<usageRoot>/secrets/<service>/user.bin` and `<usageRoot>/secrets/<service>/<id>.bin`. A service or id that contains a separator, a colon, or `..` is refused. `del` removes that file and no other.
  Not Windows Credential Manager: its blob cap is 2560 bytes, and `set` stores the oauth JSON. A cap is the wrong boundary for a token that grows. Not Electron `safeStorage`: it exists only in an Electron process after ready, and `sources.mjs` is loaded by plain node (`tray/bin/minion`, the tests).
  After the write, `icacls` (present at `C:\Windows\System32\icacls.exe`) turns inheritance off and grants the current user's SID only. The SID comes from the process token, not from a parsed username. `fs.fchmodSync` is not this boundary: `writeFileAtomic` succeeded on this machine, and a 0600 mode is not an NTFS ACL.

- **P4. The hub address is local, and it is not a TCP port.** The bytes on the connection stay newline-delimited JSON. `askHub` and the claim sequence (listen, `EADDRINUSE`, ping, reclaim) stay. This amends the *path* in hub H1 on Windows and leaves the rest of H1.
  Darwin: `<root>/hub.sock`, the 104-byte check, mode 0600, unlink a stale file. Unchanged.
  Windows: `\\.\pipe\minion-` plus the first 16 hex characters of SHA-256 over `path.resolve(root)`. The root is not part of the pipe name, so a long `IAHP_USAGE_ROOT` still fits. A `\\.\pipe\` address skips the 104-byte check. Any other address keeps it, so the existing "over 104 bytes" test still rejects a long filesystem path.
  Measured: `net` listen on `C:\TMP\...\hub.sock` raised `EACCES`. Listen on `\\.\pipe\minion-spec-<pid>` succeeded. The suite shows the same failure: from `tray/`, `node --test hub/server.test.mjs` — 3 failed, 2 passed. The three failures are `listen EACCES` at `tray/hub/socket.mjs:79` for `C:\tmp\mwf-*\usage\hub.sock`. The 104-byte test passed.
  `fs.chmodSync` on a live pipe returned without error in a probe. That success is not a 0600 boundary, and the Windows tests must not assert `fs.statSync(sock).mode` or `fs.existsSync(sock)`. The pass is: the same user opens a second connection and gets a ping, and a second `claimHub` returns `role: "second"` while the first still answers. There is no socket file to unlink. `EADDRINUSE` with no ping means a live holder; do not unlink a pipe path. A dead holder releases the name, and the next listen is the primary.
  A second Windows user's access was not measured. Node creates the pipe with a null security descriptor, which gets the process default DACL (the user, Administrators, and SYSTEM). That is the same shape as root being able to open a 0600 socket. No native addon is added to tighten it.
  `main.mjs`, `hub/host.mjs`, and `hub/mcp.mjs` take the address from `hubAddress(usageRoot())`, not from `path.join(usageRoot(), "hub.sock")`.

- **P5. The profile is `os.homedir()`, and the frozen folder names do not change.** `usageRoot()` stays `path.join(os.homedir(), ".minion")` unless `IAHP_USAGE_ROOT` is set. On this machine `os.homedir()` is `C:\Users\user`. `HOME` is also `C:\Users\user` here, so a `HOME` read happens to agree; Windows resolves the profile from `USERPROFILE` first, so the profile function is `os.homedir()`. `ledger.mjs` `projectOf` reads `process.env.HOME`. It uses `os.homedir()` instead. That is not a red test on this machine (the two strings are equal). It is the one profile read that is not `os.homedir()`.
  CLI homes stay the joins the code already uses: `.claude`, `.claude-domains`, `.codex`, `.grok`, `.gemini`, and `.claude.json` beside the profile. All five directories and `.claude.json` exist on this machine. `.minion` does not. There is no AppData redirect to invent.
  userData stays `path.join(app.getPath("appData"), "minion-watch")`, or `MINION_USER_DATA` (`main.mjs`). The frozen string is the folder `minion-watch`. The parent is Electron's appData. On this machine `APPDATA` is `C:\Users\user\AppData\Roaming`. The `~/Library/Application Support/minion-watch` line in `docs/release/DEVELOPER-NOTES.md` is the darwin parent, not a second name.
  Trash: darwin keeps `~/.Trash`, or `IAHP_USAGE_TRASH` when that is set. Windows sends the directory to the Recycle Bin through `Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory` with `RecycleOption.SendToRecycleBin` (PowerShell 5.1, `Add-Type -AssemblyName Microsoft.VisualBasic`). `.Trash` does not exist on this profile. `IAHP_USAGE_TRASH` still wins, so a test does not touch the real bin. The migration of `~/.config/iahp-usage` stays; that directory is absent here.

- **P6. The native host keeps the name `com.iahp.minion`, and Windows registers it where the browser looks.** `callerOk` stays. The browser's own arguments (Chromium origin, or the Firefox manifest path and add-on id) still reach `host.mjs`. The stub adds `--browser <name>` and forwards the rest, which is what the Mac shell wrapper does.
  Darwin: the Library manifests and the `#!/bin/sh` wrapper in `tray/bin/minion` stay.
  Windows: HKCU, the default value of the key is the full path of the manifest JSON (Chrome's documented location). Hives that exist on this machine, none of them yet holding `com.iahp.minion`:
  - chrome → `Software\Google\Chrome\NativeMessagingHosts\com.iahp.minion`
  - edge → `Software\Microsoft\Edge\NativeMessagingHosts\com.iahp.minion`
  - brave → `Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.iahp.minion`
  - firefox → `Software\Mozilla\NativeMessagingHosts\com.iahp.minion`
  Arc has no hive here (`HKCU\Software\Arc` is absent). `install --browser arc` on Windows exits 2 and writes nothing. The key is not guessed.
  The manifest `path` is a native exe. Chrome starts an exe directly and sends a non-exe through `cmd.exe` (Chromium `launch_context_win.cc`). The exe is compiled at install time by `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`, which exists; `csc` is not on PATH. It is not committed and it is not a package. The stub spawns `node.exe` with the absolute path of `tray/bin/minion`, then `host --browser <name>`, then the arguments it received. `UseShellExecute` is false, stdio is inherited, and the stub waits and returns node's code. The node path is `process.execPath` of the process that ran install. The Mac wrapper's PATH scan splits on `:` (`tray/bin/minion`); Windows does not use that scan (`C:` and `;` make it wrong).
  `bin/` stays unpackaged, as on Mac. The operator installs the host from a checkout: `node tray/bin/minion install --browser <name>`. `install --agents` on Windows prints `node <absolute minion> mcp`, because a shebang file is not a command there.
  A test that sets `HOME` and not `USERPROFILE` does not move `os.homedir()` on Windows. The install test must point the scratch profile at the variable `os.homedir()` reads, or it writes into the real profile. `hub/install.test.mjs` sets `HOME` only. It was not run here for that reason.

- **P7. An alert is still the note `alerts.mjs` already decides, shown by Electron.** `alerts.mjs` does not gain a platform branch. `showNote` in `main.mjs` stays `new Notification({ title, body })`, and a click still opens that account.
  On Windows, before any notification: `app.setAppUserModelId("com.iahp.minion.app")`, the `build.appId` already in `tray/package.json`. The call is absent today (no `setAppUserModelId` under `tray/`).
  Electron's notification document says a Windows toast needs a Start Menu shortcut that carries the AppUserModelID, and that Electron creates that shortcut only for Squirrel. This package is `dir`, not Squirrel, so the seam writes one per-user shortcut, `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Minion.lnk`, aimed at the running exe, with `System.AppUserModel.ID` equal to `com.iahp.minion.app`. `WScript.Shell` cannot set that property. The same `csc.exe` as P6 writes the shortcut. No new package. No toast was shown here: Electron is not installed. The pass is the app's existing "Send test alert" on a Windows launch. Darwin gets neither the id call nor the shortcut.

- **P8. Sign-in still spawns the CLI as data, not as a shell string.** `signInSpec` stays the command, the args, and one env var for the account home. The page still sees a status word, one https URL, and whether a code is wanted.
  On Windows the seam resolves the command with `where.exe` and then:
  - an `.exe` on that list is spawned with no shell. Measured: `claude` is `C:\Users\user\.local\bin\claude.exe`, and `spawn('claude', ['--version'])` exited 0 printing `2.1.332`. `grok` is `C:\Users\user\.grok\bin\grok.exe`.
  - if the only Windows-runnable file is a `.cmd`, it is spawned as `cmd.exe /d /s /c` plus the absolute `.cmd` path plus the spec's args, each a separate argument, with `windowsVerbatimArguments`. The home stays in the environment. The extensionless `#!/bin/sh` shim `where.exe` also prints is not used. Measured: `codex` resolves to that shim and to `codex.cmd`. `spawn('codex', ['--version'])` raised `ENOENT`. `spawn` of a `.cmd` path raised `EINVAL` (Node 25 refuses a `.cmd` without a shell). `gemini` is the same pair of shims; `signInSpec` returns null for gemini today, and this spec does not add a gemini command.
  The sentence in `signin.mjs` that says "on this Mac" says "on this computer" on both platforms. The Mac sentence stays true, and the Windows one stops naming the wrong machine.

- **P9. `npm run build` builds the host platform, unsigned, as a directory.** Darwin stays `electron-builder --mac dir --publish never` with `identity: null`, output `tray/dist/mac/Minion.app`. Windows is `electron-builder --win dir --publish never`, no `CSC_LINK`, `forceCodeSigning: false`, `win.icon` `brand/logo-256.png` (electron-builder, already a dependency, does the conversion). Output `tray/dist/win-unpacked/Minion.exe`.
  The builder was not run: `tray/node_modules` is absent. What fails today is the script itself. `tray/package.json` `scripts.build` is `electron-builder --mac dir --publish never`, and `build` has a `mac` key and no `win` key. After `npm ci`, that command is the failing run; the pass is `Minion.exe` under `dist/win-unpacked`.

- **P10. The dev launcher starts the exe this platform actually has.** `tray/start.mjs` spawns `node_modules/.bin/electron`. On Windows that file is `electron.cmd`, and spawning a `.cmd` is the `EINVAL` in P8. The Windows binary is `node_modules/electron/dist/electron.exe`. It was not started: Electron is not installed, and starting it would open the app on the real profile.
  `just run` is a bash recipe (`just --show run`): `pgrep`, `pkill`, `nohup`, `disown`, log `/tmp/minion.log`, and `Electron.app`. `sh` exists (`C:\Program Files\Git\usr\bin\sh.exe`), so just can enter the recipe, and the recipe still looks for a Mac bundle. Darwin keeps that recipe. Windows runs `node tray/start.mjs`, logs to `%TEMP%\minion.log`, and stops a previous process only when its image is this checkout's `electron.exe`. It does not signal a process by a broad name.

- **P11. These do not grow a platform branch.** Provider parsers, history files, the pages in `app.html`, hub ops, record kinds, native-messaging frames, and MCP method names. No E41 tiles. No Linux installer. No second window toolkit. No TCP port. `skill-tally.ps1` is already named from `injectables.mjs` for Windows; this spec does not change it. Running that script is E50.4.

- **P12. A successful chmod is not the Windows boundary.** `writeFileAtomic` keeps `fchmodSync` so darwin still gets 0600. On this machine the call succeeded (`ATOMIC-OK` on a temp file). If `fchmodSync` throws `EPERM`, `ENOSYS`, or `ENOTSUP` on Windows, the write still commits. Secret files take their ACL from P3, not from the mode argument.

## Scenarios

- **Good: a click, then a double-click.** The tray rect sits on the bottom edge of this machine's work area. The glance opens above the icon, entirely inside `y = 0..1040`. A double-click within 550 ms opens the app and does not leave the glance up. A right-click opens the existing menu.
- **Good: a MiniMax key.** `saveKey` writes ciphertext under `secrets/iahp-plan/<id>.bin`. A later `get` returns the same string. `removeAccount` deletes that file and sends the home to the Recycle Bin. The plaintext is not in the process list.
- **Good: the hub.** The app listens on `\\.\pipe\minion-<hash of the root>`. `minion mcp` and the native host use that same string. A second launch logs that it is running without the hub. Quit releases the pipe. A root longer than 104 bytes still listens, because the pipe name does not contain the root.
- **Good: Chrome.** `node tray/bin/minion install --browser chrome` writes the HKCU value and an exe, and does not write anything under `Library\Application Support`. The exe forwards the origin Chrome passes, and `callerOk` still sees it.
- **Bad: `security` is missing.** `keychain.set` fails closed. No plaintext file is left. The page still gets the fixed "Could not save the key." line, not the spawn error.
- **Bad: the pipe is held.** Ping succeeds, so the second process does not try to unlink a pipe. A filesystem path passed to `claimHub` that is over 104 bytes is still refused before listen.
- **Bad: Codex on this machine.** `spawn('codex')` is `ENOENT` and a direct `.cmd` spawn is `EINVAL`. The seam runs `codex.cmd` through `cmd.exe`. A CLI that is not installed at all still produces the "not installed" line, now saying "on this computer".
- **Bad: Arc on Windows.** `install --browser arc` exits 2. The Chrome key is unchanged. Nothing is written under a made-up Arc path.
- **Bad: a toast before the shortcut exists.** `setAppUserModelId` has been called and the Start Menu shortcut carries the same id. "Send test alert" shows a toast, and the click opens that account. Darwin is unchanged: no shortcut, no id call.

## Where the code differs

- `tray/usage/sources.mjs` `keychain` (the spawn of `security` at `set`, about line 208, and `keychainAdd`). Moves behind P3. The export stays, so tests that replace `sources.keychain` do not change.
- `tray/usage/sources.mjs` `clearAccount` (the `.Trash` path, about line 164). P5.
- `tray/usage/root.mjs` `retargetHosts` (the `Library\Application Support` join, line 46). P6. The usage-root move itself stays.
- `tray/main.mjs` `anchor` (line 169), the tray `click` / `double-click` handlers (lines 992–993), `app.dock?.hide?.()` (line 1001), `claimHub(path.join(usageRoot(), "hub.sock"))` (line 970), `showNote` (line 109). P2, P4, P7.
- `tray/hub/socket.mjs` `claimHub` listen and `chmod` (line 79). P4. The 104-byte check stays for a non-pipe address.
- `tray/hub/host.mjs` and `tray/hub/mcp.mjs` (the `path.join(..., "hub.sock")` lines). P4.
- `tray/bin/minion` install paths (line 38) and the `PATH` split (line 53). P6.
- `tray/start.mjs` the `.bin/electron` spawn (line 11). P10.
- `tray/package.json` `scripts.build` and the `mac`-only `build` block. P9.
- `justfile` `run`. P10.
- `tray/usage/signin.mjs` the "on this Mac" sentence (line 20) and the spawn (line 60). P8.
- `tray/skills/ledger.mjs` `projectOf` (line 238) reads `HOME`. P5.
- `tray/app.html` "Reveal in Finder" (the four labels). P2.
- `tray/hub/records.mjs` `writeFileAtomic` `fchmodSync` (line 189). P12. Darwin behavior stays.

## Tests that fail on Windows today

Each row was run or read on this machine. A row that was not run says so.

| Rule | Fails today | Passes after |
|---|---|---|
| P3 | `node --input-type=module -e "import { keychain } from './tray/usage/sources.mjs'; await keychain.set('minion-spec-probe','{}')"` → `SET-FAIL ENOENT spawn security ENOENT`. `security` is not on PATH. | The same call with a throwaway service round-trips through DPAPI and `del` removes the file. The real `iahp-plan` store is not the fixture. |
| P4 | `node --test hub/server.test.mjs` from `tray/`: 3 failed, 2 passed. Failures are `listen EACCES` at `socket.mjs:79` for `C:\tmp\mwf-*\usage\hub.sock`. | That command passes. The three tests assert a same-user ping and `role: "second"`, not a file mode. The 104-byte test still rejects a long filesystem path. |
| P2 | `anchor` in `main.mjs:169` is `bounds.y + bounds.height + 4`. With this machine's work area (`0,0 1920×1040`) and a tray rect on the bottom edge (`y = 1040`, height 40) the y is 1084, outside the work area. The app was not launched. | A node test of `placeNearTray` with those numbers returns a window inside the work area. A double-click 550 ms apart opens the app and not the glance. |
| P6 | `tray/bin/minion` joins `os.homedir()` to `Library\Application Support\...` (line 38). The Chrome hive exists and has no `com.iahp.minion` value. The install test was not run: it sets `HOME` only, and `os.homedir()` would still be the real profile. | `node tray/bin/minion install --browser chrome` with `USERPROFILE` and `IAHP_USAGE_ROOT` both on a scratch dir writes the HKCU value and an exe, and writes nothing under `Library`. `install --browser arc` exits 2. |
| P8 | `spawn('codex', ['--version'])` → `ENOENT`. `spawn` of a temp `.cmd` → `EINVAL`. `spawn('claude', ['--version'])` → exit 0, so the failure is the shim, not every CLI. | Sign-in for a chatgpt account spawns `codex.cmd` through `cmd.exe` and does not raise `EINVAL`. A missing command still reports not installed. |
| P7 | No `setAppUserModelId` under `tray/`. Not observed as a toast: Electron is not installed. | A Windows launch's "Send test alert" shows a toast whose click opens the account. The shortcut's AppUserModelID equals `com.iahp.minion.app`. |
| P9 | `tray/package.json` `scripts.build` is `electron-builder --mac dir --publish never`, and there is no `win` target. The builder was not run (`tray/node_modules` absent). | After `npm ci`, `npm run build` exits 0 and `tray/dist/win-unpacked/Minion.exe` exists. No `CSC_LINK`. |
| P10 | `just --show run` prints `pgrep`, `pkill`, `Electron.app`, and `/tmp/minion.log`. `start.mjs:11` spawns `node_modules/.bin/electron`, a `.cmd` on Windows. Not started. | `just run` on Windows starts `electron.exe` from this checkout and writes the log under `%TEMP%`. |
| P5 | `clearAccount` uses `path.join(os.homedir(), ".Trash")` (`sources.mjs` about line 164). `.Trash` does not exist on this profile. The Recycle Bin API was not executed. | With `IAHP_USAGE_TRASH` unset, removing a scratch account (scratch `IAHP_USAGE_ROOT`) places the home in the Recycle Bin and does not create `.Trash`. |
| P12 | `writeFileAtomic` on a temp file succeeded, including `fchmodSync`. The pass-today is the point: a green chmod does not prove an ACL. | A secret file's `icacls` output names the current user and not `Everyone` or `Users`. A forced `fchmod` failure on Windows still leaves the written bytes in place. |

## Decisions

| Decision | Why | Rejected |
|---|---|---|
| `tray/platform.mjs` is the only platform branch | Shared files stay free of `security` and of the registry, which is what keeps the next feature from landing on one OS | `if (win32)` scattered through `sources.mjs`, `main.mjs`, and `bin/minion` |
| DPAPI files under `secrets/`, not Credential Manager | `set` stores an oauth JSON, and Credential Manager caps a blob at 2560 bytes. A cap is not a store | Credential Manager; Electron `safeStorage` (Electron-only, and node loads `sources.mjs`) |
| A named pipe, not a TCP port | Hub H1 forbids a port. A filesystem path is not a listen address on this Node: `EACCES` at `socket.mjs:79` | `localhost` with a token; keeping `hub.sock` as a file and hoping |
| The pipe name is a hash of the root, not `hub.sock` | Two tests with two roots must not share a pipe, and a pipe cannot live at a filesystem path. The frozen name `hub.sock` stays the darwin path | One global `\\.\pipe\minion` (tests would collide) |
| Host stub compiled with Framework `csc.exe` | Chrome runs an exe directly. `csc.exe` is on this machine and is not a package. `csc` is not on PATH, so the full path is the one | A `.cmd` or `.ps1` manifest path; a new native-messaging npm package; a committed exe |
| Checkout node remains the host, as on Mac | `bin/` is unpackaged today. The Windows stub is the CreateProcess-shaped wrapper around that same script | Making `Minion.exe` the host, which is a second install story |
| Start Menu shortcut for toasts, written by the same `csc.exe` | Electron documents that a `dir` build does not get Squirrel's shortcut, and without it a toast has no AppUserModelID to attach to | `electron-windows-notifications`; switching the package from `dir` to Squirrel |
| Sign-in of a `.cmd` goes through `cmd.exe /d /s /c` with separate argv | Node 25 raises `EINVAL` on a direct `.cmd` spawn and `ENOENT` on `codex`. The home stays in the environment, so the shell never parses it | `shell: true` with a concatenated string; spawning the `#!/bin/sh` shim |
| Glance delay on Windows only, from `DoubleClickSpeed` | Both events fire for one double-click, and a delay on Mac would change a glance that already feels right. This machine's value is 550 | Ignoring double-click; one gesture for both actions |
| `npm run build` follows `process.platform` | A Mac target on Windows is the wrong binary, and this checkout does not cross-build | `electron-builder --mac --win` from one OS |

## Not verified here

Electron is not installed, so the tray, the glance, a toast, and `electron-builder --win dir` were not run. A second Windows user was not available, so the pipe DACL was not probed. The Recycle Bin call was not executed. Arc's registry path was not found because Arc is not installed. `hub/install.test.mjs` was not run, because its scratch `HOME` is not what `os.homedir()` reads on Windows.

## Proposed, not built

A Linux installer. E41 glance tiles. A packaged native host that does not need the checkout. An Arc host location on Windows, until a hive is seen.
