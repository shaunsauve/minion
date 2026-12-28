# minion in-app update: check GitHub, ask, then install (E82 / T-APP-UPDATE)

**Asked (operator, 2026-12-28).** *"how can we implement a check to see if update is available and auto-install if user says yes?"* then *"also we want a non-intrusive way to notify of update (once), and to turn on/off check for upates"*.

**Why.** 0.4.0 already ships four unsigned DMGs on GitHub. Today the operator has to notice a release and drag again. Silent replace of a menu-bar app that holds `hub.sock` and scheduled jobs is how you lose a running Mac. A modal on launch, or the same offer every 6 hours, is a nag; plan alerts already own Notification Center, and the menu-bar colour already means working/idle.

**Decided (pm / this spec; do not reopen).** Ask, never silent. GitHub Releases is the latest (`shaunsauve/minion`). Packaged app that Homebrew did not install. Homebrew cask installs are upgraded with `brew upgrade --cask` (E83 / U13); this updater stays off. Offer only the matching family (arch + macos12 vs default). Fail closed if GitHub is down. Do not add `electron-updater` (no zip, no `latest.yml`, no `--publish`, unsigned). Do not reopen notarize / MAS (E53 closed; T-SHIP-SIGN cancelled — E83 Phase 2 reopens SIGN for official cask only). Plugin catalog CT9 is plugin updates, not this. `just run` never updates itself. No auto-yes, no beta channel, no delta patches, no Windows. Brew cask: `docs/specs/minion-brew-cask.md`.

**Also decided (notify once, quietly).** Not a modal on launch. Not Notification Center. Not the menu-bar working/idle colour. Surface: one-line **glance footer** (not an account row, not a plugin card) **and** the same offer in Settings → General. Copy: **Minion \<new\> is available · Install · Dismiss**. **Once per version:** Dismiss records that tag; no footer until a *newer* tag than both running and dismissed. Background checks may still run when the toggle is on; they must not re-show the dismissed version. **Toggle:** Settings → General **Check for updates**, default **on** for packaged non-brew. Off → no U3 automatic check, no footer. **Check now** still works when off (one-shot; if newer, show the same footer/offer). Brew (U13) / `just run` (U1): no toggle; existing sentences. Persist toggle + dismissed version in userData, not `accounts.json`. Install still U9/U10.

**Built in:** nothing. Design only.

**Measured on this tree (2026-12-28).** `tray/package.json` version `0.4.0`; `scripts.dist` is `electron-builder --mac dmg --arm64 --x64 --publish never`; `build.mac.target` `dmg` only, `identity: "-"`, `hardenedRuntime: false`; no `electron-updater` dep; no `latest.yml`. `appId` is `com.snowcreeksoftware.minion`; userData folder is `minion-watch`. GitHub `GET /repos/shaunsauve/minion/releases/latest` is tag `v0.4.0` with four assets, each carrying `digest: "sha256:…"`:

| Asset | Family |
|---|---|
| `Minion-0.4.0-arm64.dmg` | default, Apple silicon |
| `Minion-0.4.0-x64.dmg` | default, Intel |
| `Minion-0.4.0-macos12-arm64.dmg` | Monterey, Apple silicon |
| `Minion-0.4.0-macos12-x64.dmg` | Monterey, Intel |

`just run` launches `tray/node_modules/electron/dist/Electron.app` with args `tray/` (`app.isPackaged === false`). Packaged is typically `/Applications/Minion.app`. Families: `docs/specs/minion-packaging.md`. Icebox has no updater to reuse.

## Recommendation (apply path)

**Rank 1 (build this): staged swap after a clean quit.** Install downloads the matching DMG, verifies the GitHub asset `digest`, mounts, copies `Minion.app` to a staging folder, then `app.quit()` so existing `before-quit` stops plugins and closes `hub.sock`. A detached helper waits for *this* pid only (never `pkill`), replaces the running bundle, and `open`s it. Unsigned in-place replace is possible: macOS does not require a Developer ID to overwrite a user-owned `Minion.app`. Authenticity is GitHub HTTPS plus the asset digest, not codesign. Gatekeeper may ask Open Anyway again for the new bits (README already: once per downloaded version). Do not strip `com.apple.quarantine`.

**Rank 2 (fallback only, still "install if yes"):** if the bundle is not writable, sits on a read-only DMG volume, or another process still has this bundle's executable open after our pid exits, Install opens the downloaded DMG and the operator drags, as today. Weaker apply; do not lead with it. Drag-while-the-old-app-runs is the hub.sock hazard this feature exists to avoid.

Unsigned replace is not a legal/signing fork. T-SHIP-SIGN stays cancelled. Notarize is not a prerequisite for this epic.

## The promises

1. A packaged Minion that Homebrew did not install notices when GitHub has a newer non-prerelease than `app.getVersion()`, offers that version **once** (glance footer + Settings → General), and replaces itself with the matching family DMG only if they choose **Install**.
2. Dismiss, a failed check, a failed download, or a failed apply leaves the running version and its hub/jobs alone.
3. `just run` / a git checkout is never rewritten and never offered an update.
4. The other family's DMG is never offered or installed.
5. A Homebrew cask install does not check, offer, download, or swap. Brew upgrades that copy.

## Rules that must always hold

- **U1. Packaged only.** The updater runs only when `app.isPackaged === true`. Development (`just run`, `app.isPackaged === false`, Electron.app + `tray/`) does not fetch GitHub, does not show the offer, and does not spawn the helper. Settings has no **Check for updates** toggle and no working **Check now** there (omit them, and show **This checkout does not update itself.**). U1 still wins when a Caskroom token exists on the Mac but *this* process is `just run`.
- **U13. Homebrew cask install does not self-update.** If a directory named the cask token (`minion`, unless C1 vendor-prefixes) exists under `/opt/homebrew/Caskroom` or `/usr/local/Caskroom`, this process does not check GitHub, does not offer, does not download, and does not swap — even when `app.isPackaged === true`. Settings has no **Check for updates** toggle and no working **Check now**: omit them, and show **This copy is updated with Homebrew.** Detection is those two directory prefixes plus the token name as a child directory (the Caskroom receipt). It is not `brew` on PATH, not `HOMEBREW_PREFIX`, not `which brew`, and not spawning `brew`. Inject `{ caskroomRoots }` in tests (plant a temp dir with or without `minion/`; do not scan the real Caskroom). A later vendor-prefix token is the same string the cask uses (`docs/specs/minion-brew-cask.md` C1). Presence of the receipt is enough: a drag-copy on the same Mac as a brew install is already fighting Caskroom, and a swap would make it worse.
- **U2. GitHub latest is the only latest.** `GET https://api.github.com/repos/shaunsauve/minion/releases/latest` (HTTPS, `User-Agent: Minion/<version>`, no token). The website is a mirror, not a second source. `/latest` already skips drafts; skip `prerelease: true` if one ever appears. No GH_TOKEN in the app.
- **U3. When we check.** Packaged **and not U13** **and Check for updates is on**: `whenReady`, delayed ~30 s so usage/hub start first — not on the 5-minute glance refresh. Then every **6 hours** while that process runs. Timeout 15 s. One check at a time. Not on every glance click, not on every Settings open (except **Check now**, U7). U1 and U13 never start this timer. **Off:** do not start the timer, do not run this delayed check, do not fetch on a 6-hour tick. Turning the toggle off stops the timer and hides the footer (it does not record Dismiss). Turning it on starts the timer; the next automatic check may offer again if the tag is still newer than running and dismissed. **Check now** is a one-shot that may fetch even when Off (U7).
- **U4. Version compare.** Running version is `app.getVersion()` (`0.4.0`). Release version is `tag_name` with a leading `v` stripped (`v0.4.0` → `0.4.0`). Compare `major.minor.patch` only (same shape as `tray/plugins/catalog.mjs` `cmpSemver`, but **do not import the catalog** — a plugin-catalog change must not skip an app update). Offer only when remote > running **and** remote > dismissed (U8). Equal or older than running: no offer (`current`). A non-semver tag: no offer (fail closed).
- **U5. Matching family only.** Two fields, because two artifacts can exist at once (`_patterns/deployment-group.md`; packaging R3). Never "the DMG".

  | Field | From the running app | Asset name |
  |---|---|---|
  | arch | `process.arch` (`arm64` or `x64`) | `-arm64.dmg` / `-x64.dmg` |
  | family | `LSMinimumSystemVersion` in `Contents/Info.plist`: `12.x` → `macos12`, anything else (today `13.0`) → default | `Minion-<ver>-macos12-<arch>.dmg` vs `Minion-<ver>-<arch>.dmg` |

  `minimumSystemVersion` is already the packaging stamp (`docs/specs/minion-packaging.md` R2/R3). Do not infer family from Electron's major (43 vs 45): after 2027-01-05 macos12 stays on 43 while default may move. Inject `{ arch, family }` in tests; do not launch Electron to pick an asset. No matching asset → no offer (never the other family).
- **U6. Ask, never silent.** A newer matching asset is an offer, then a wait. Download and apply run only after **Install**. No background replace, no Notification Center (plan alerts own that), no menu-bar colour change, no `dialog.showMessageBox` on launch, no auto-yes. At most one offer at a time (both surfaces show the same live offer). The renderer never receives `browser_download_url`; Install/Dismiss are IPC to main.
- **U7. Offer surface.** One-line **update footer** on the glance popover, pinned above chrome `#foot` (Open Minion / Settings / Help / Quit), visible on every popover tab. Not an account row, not a plugin glance section or card, not a replacement of `#foot`. Absent when there is no live offer (no empty reserved gap); glance height follows content. **And** the same line in Settings → General (the about card that already shows `v` + `app-about`). Copy on both: **Minion \<new\> is available · Install · Dismiss** (`<new>` is the stripped tag, `0.5.0`). **Install** starts U9/U10. **Dismiss** is U8.

  Settings → General on a packaged app that is **not** U13 also has:
  - **Check for updates** — toggle, default **on** (missing or malformed `check` in the store → on).
  - **Check now** — one-shot, works when the toggle is off. If the result is offerable, show the same footer/offer. If `{ status: "current" }`, **"You're on the latest."** If `{ status: "unknown" }`, **"Could not check."** If `{ status: "dismissed" }`, no offer and not "You're on the latest."

  U1: checkout sentence, no toggle, no Check now. U13: Homebrew sentence, no toggle, no Check now. A brew copy never paints "You're on the latest." or "Could not check." from this updater. Do not reuse Plugins Installed **Update**. Do not use `dialog.showMessageBox` for this offer. Check now does not start the 6-hour timer. A Check now offer while Off stays until Dismiss, Install, or this process quits; a later launch with Off still off does not re-show it until Check now again (it is not dismissed unless they clicked Dismiss).
- **U8. Once per version.** Dismiss. Do not download. Do not quit. Record the offered tag as `dismissed` (userData `app-update.json`, beside `appearance.json` / `alert-settings.json`; not in `accounts.json`). Shape: `{ check: boolean, dismissed: string | null }`. Missing or malformed `dismissed` → none. One tag, replaced on the next Dismiss — not a list, not `lastPromptAt`, not a 6-hour snooze. No footer, and no Settings offer line, until remote > running **and** remote > dismissed. A U3 background check with the toggle **on** may still fetch; if latest is the dismissed tag, return `{ status: "dismissed" }` and do not paint. A later packaged launch does not re-offer that tag. Running version unchanged. Install does not need a Dismiss record (the new running version is no longer older than that tag).
- **U9. What Install does (rank 1).**
  1. Download the matching asset to a fresh folder under userData (`minion-watch` today) over HTTPS from `browser_download_url`. Cap **512 MiB** (0.4.0 assets are ~122 MiB). Progress in a small main-process window or dialog; **Cancel** aborts, deletes the partial file, leaves the running app.
  2. SHA-256 of the file must equal the asset's GitHub `digest` (`sha256:<hex>`, measured on v0.4.0). Missing digest, malformed digest, or mismatch → refuse apply, delete the file, tell the operator, leave the running app (U11).
  3. `hdiutil attach -nobrowse -readonly` the DMG. Find `Minion.app` at the volume root (do not assume the volume name). Copy with `ditto` to staging (preserves the bundle; `cp -R` is not this). Detach. Staging `CFBundleIdentifier` must equal the running app's (`com.snowcreeksoftware.minion`).
  4. Dest is the running bundle (`process.execPath` three levels up, `…/Minion.app`), only if U1 holds, the path ends in `Minion.app`, it is writable, and it is not a checkout (no `tray/package.json` sitting next to a `.git` as the thing we would overwrite; dest is not under `tray/node_modules/electron`). Launch-from-the-DMG (read-only volume) → U10, do not swap.
  5. If another process still has this bundle's `Contents/MacOS/Minion` open (list by that exact executable path; never `pkill`, never a `Minion` substring), U10.
  6. Spawn a detached helper with `{ pid: process.pid, staging, dest }` (`stdio: ignore`, unref). Then `app.quit()` — the same path as **Quit Minion**: `before-quit` already `plugins.stop()` and `hubClaim.close()`. Update-quit is that quit. A live scheduled run is interrupted the same way Quit interrupts it. Do not `SIGKILL`. Do not wait for jobs to drain.
  7. Helper: wait until `kill -0 pid` fails, at most 60 s. If the pid is still alive, **abort**: leave dest untouched, do not kill. Then move dest aside (`Minion.app.bak` next to it), move staging onto dest, remove `.bak` on success; on any failure put `.bak` back. Then `open dest`. Do not strip quarantine. If Gatekeeper blocks `open`, the new bundle is already in place; the operator uses Open Anyway, as today.
- **U10. Fallback (rank 2).** `open` the downloaded DMG. The running app stays up. Tell the operator to drag Minion to Applications, then quit this copy. Still requires Install. Prefer U9 whenever dest is a writable packaged bundle with no other process on that executable.
- **U11. Fail closed. Unknown is not current** (`_patterns/unknown-is-a-state.md`). GitHub down, timeout, non-200, rate limit, malformed JSON, non-semver tag, no matching asset, missing/mismatch digest, mount failure: **no footer, no "You're on the latest."** Background check: silence. Manual **Check now**: **"Could not check."** Never install. Never treat a failed probe as "no update".
- **U12. Not plugin catalog, not glance account-row, not `electron-updater`.** The glance **update footer** (U7) is the notify surface; an account row, a plugin card, Notification Center, and the menu-bar working/idle colour are not. Do not add a `publish` block, a zip target, or `latest.yml`. `npm run dist` stays `--publish never` and dmg-only. Sharing `net.fetch` with the catalog fetcher is fine; importing `catalog.mjs` / `fetchinstall.mjs` or putting an Update button on a plugin card is not. SHA-256 of the DMG lives in `tray/app-update.mjs` (or a tiny helper it owns).

## Apply ranking (why U9 over "just open the DMG")

| | Staged swap after quit (U9) | Open the DMG (U10) |
|---|---|---|
| Install means install | yes | operator still drags |
| hub.sock / scheduler | closed on the same quit as today | old copy keeps the socket until they quit; drag can replace a live bundle |
| Unsigned | works on a user-owned `/Applications/Minion.app` | works (today's path) |
| Gatekeeper | may Open Anyway the new version | same |
| Helper risk | must wait this pid only; abort beats kill | none |

U9 is the better apply for this app because the hazard named in the ask is replace-while-running, which today's drag already does. Opening the DMG on Install is the escape hatch (U10), not the product.

## Good and bad scenarios

- **Good: first offer, packaged 0.4.0 default arm64, GitHub has 0.5.0, toggle on, nothing dismissed.** 30 s after launch the check sees `v0.5.0` and `Minion-0.5.0-arm64.dmg`. Glance gains one line above `#foot`: **Minion 0.5.0 is available · Install · Dismiss**. Settings → General shows the same line. No modal. No Notification Center. Menu-bar colour unchanged. Install → digest matches → quit → helper swaps `/Applications/Minion.app` → relaunch is 0.5.0. macos12 DMGs were on the release and were not downloaded.
- **Good: packaged macos12 x64, same release.** Asset is `Minion-0.5.0-macos12-x64.dmg` only. Default x64 is not offered.
- **Good: dismiss then the same version.** Dismiss hides the footer and the Settings offer. Hub still answers. No DMG on disk. `app-update.json` has `dismissed: "0.5.0"`. Six hours later, and on the next launch, a successful check of the same 0.5.0 does not paint (status `dismissed`).
- **Good: newer version after dismiss.** Dismissed `0.5.0`, GitHub now `v0.6.0`. Offer **Minion 0.6.0 is available · Install · Dismiss**. The 0.5.0 record does not block 0.6.0.
- **Good: toggle off.** Packaged non-brew, Check for updates Off. No delayed fetch, no 6-hour fetch, no footer. Settings still has the toggle (off) and **Check now**. U1/U13 sentences are not this copy.
- **Good: Check now while off.** Toggle Off, GitHub has 0.5.0, nothing dismissed. Check now fetches. Footer + Settings offer appear. Timer still not running. Quit and relaunch with Off still off: no footer until Check now again (0.5.0 was not dismissed).
- **Good: brew copy has no toggle.** Packaged brew cask, Caskroom token `minion` present, GitHub has 0.5.0. No fetch. No footer. Settings shows **This copy is updated with Homebrew.** No Check for updates, no Check now. `brew upgrade --cask minion` is the path (E83).
- **Good: already 0.5.0.** Successful check, no offer. Check now says you're on the latest.
- **Good: `just run` on a checkout whose package.json still says 0.4.0 while GitHub is 0.5.0.** No fetch. No footer. No toggle. Working tree untouched. Still U1 if `/opt/homebrew/Caskroom/minion` also exists. Settings: **This checkout does not update itself.**
- **Good: packaged drag-install, no `minion/` under either Caskroom, `brew` on PATH.** Check runs when the toggle is on. PATH is not the detector.
- **Good: GitHub times out.** No footer. Glance and hub unchanged. Check now: Could not check.
- **Good: dest not writable (admin-owned Applications).** After Install and a good digest, U10: the DMG opens; this process keeps running.
- **Good: Cancel during download.** Partial file gone. Still 0.4.0. Socket still this process's.
- **Bad: silent swap on launch because a newer tag exists.** U6 forbids it. The test in "The test that fails today" is this.
- **Bad: `dialog.showMessageBox` (or any modal) on launch or when a check finds a newer tag.** U7. The offer is the footer line.
- **Bad: a Notification Center banner for the update.** Competes with plan alerts. U6.
- **Bad: painting the menu-bar icon to mean "update available".** That colour is working/idle (`docs/specs/minion-live.md`).
- **Bad: an account row or a plugin glance card as the offer.** U7 / U12.
- **Bad: re-showing 0.5.0 after Dismiss because six hours passed.** U8 is skip-this-version, not a snooze.
- **Bad: the 6-hour timer (or the 30 s delayed check) fetching while Check for updates is off.** U3. Check now is the only fetch when Off.
- **Bad: offering macos12 to a 13+ install (or the reverse) because "there is a DMG".** U5.
- **Bad: `pkill -f Minion` or `pkill -f Electron` from the helper.** Only wait for the pid we passed. Activity's `ps` is not a licence to kill.
- **Bad: rewriting `tray/` or `Electron.app` from `just run`.** U1.
- **Bad: swapping `/Applications/Minion.app` because GitHub is newer while `…/Caskroom/minion` exists.** U13. That desyncs the receipt.
- **Bad: skipping the updater because `brew` is on PATH on a drag-install.** U13 is the Caskroom token, not PATH.
- **Bad: a Check for updates toggle on a brew copy or a `just run` checkout.** U13 / U1.
- **Bad: writing `check` or `dismissed` into `accounts.json`.** U8. userData `app-update.json` only.
- **Bad: CT9 Update on a plugin card replacing Minion.app.** Different product. Plugins stay plugins.
- **Bad: GitHub 500 painted as "You're on the latest."** U11.
- **Bad: digest missing, still copy the DMG in.** U9 step 2.
- **Bad: helper `open`s dest before the old pid has exited.** Wait, then 60 s abort.
- **Bad: a live scheduled job is SIGKILL'd on a path Quit does not use.** Update uses `app.quit()`.
- **Bad: adding `electron-updater`, a zip target, or `--publish github` so this spec can "use the library".** Dist stays as it is. U12.

## Where the code differs today

- No `tray/app-update.mjs`. `cd tray && node --test` has no app-update tests. No Caskroom detector; a packaged brew copy would take the E82 path if that module existed today. No `app-update.json`.
- `tray/main.mjs` `whenReady` starts refresh, hub, plugins, glance; it does not call GitHub Releases. `before-quit` already stops plugins and closes the hub — the quit half of U9 exists; the check/offer/swap does not. No `dialog.showMessageBox` for updates (and none should be added).
- `ipcMain.handle("app-about")` returns `{ version }` only. Settings → General shows `v` + Website/GitHub links; no Check for updates, no Check now, no offer line.
- `tray/glance.html` `#foot` is chrome only (Open Minion / Settings / Help / Quit). No update footer above it.
- `tray/package.json`: no `electron-updater`; `dist` is `--publish never`; mac target `dmg`; `identity: "-"`. No `latest.yml` in the repo or on the v0.4.0 release.
- Plugin catalog `cardState` **Update** is CT9 (`tray/plugins/catalog.mjs`). `fetchinstall.mjs` unpacks plugin `.tgz`/`.zip` with a 50 MiB cap — not a 120 MiB DMG and not `Minion.app`.
- Second packaged launch already runs without the hub (`hubClaim.role === "second"`). One-instance-only is still Proposed, not built. U9 therefore refuses swap when another process holds this bundle's executable (U9 step 5) rather than assuming a single copy.

## The test that fails today

`cd tray && node --test app-update.test.mjs`

There is no `tray/app-update.mjs` and no test file, so that command is red. After this work it is green **without** Electron, without a network, without `security`, without `pkill`, and without a dist build. Inject a fake `fetcher`, a fake clock, and `{ packaged, arch, family, version, caskroomRoots, checkEnabled, dismissed }`. Cases 1–13 assume `checkEnabled: true` and `dismissed: null` unless the row says otherwise. The brew skip is **case 12**: packaged + injected Caskroom `minion/` → no fetch. The dismissed-version red is **case 16**. The toggle-off timer red is **case 14**.

| # | Case | After | Today |
|---|---|---|---|
| 1 | `packaged: false` | `check()` does not call the fetcher | no module |
| 12 | `packaged: true`, injected `caskroomRoots` has a `minion/` directory | `check()` does not call the fetcher; `{ status: "brew" }`; no offer | **the brew-skip red** |
| 13 | `packaged: true`, `caskroomRoots` has no `minion/`, a fake `brew` binary is on PATH | fetcher **is** called (PATH is not the detector) | — |
| 2 | running `0.4.0` default arm64, fixture `v0.5.0` with four DMGs | offer `Minion-0.5.0-arm64.dmg` only | — |
| 3 | running macos12 x64, same fixture | offer `Minion-0.5.0-macos12-x64.dmg` only | — |
| 4 | running `0.5.0`, latest `v0.5.0` | `{ status: "current" }`, no offer | — |
| 5 | running `0.4.0`, latest `v0.3.0` | no offer | — |
| 6 | fetcher throws / 500 / timeout | `{ status: "unknown" }`, no offer, not `current` | — |
| 7 | latest has only the other family's assets | unknown / no offer, never that asset | — |
| 8 | matching asset, no `digest` | may *offer*, `apply()` refuses | — |
| 9 | digest hex ≠ sha256 of the bytes | `apply()` refuses; dest bundle not touched (inject a fake apply/fs) | — |
| 10 | `prerelease: true` | ignored | — |
| 11 | `apply()` / helper spawn | never called from `check()`; only from an explicit `yes()` / Install | the silent-install red |
| 14 | `packaged: true`, `checkEnabled: false`, automatic / timer `check()` | fetcher **is not** called; `{ status: "off" }`; no offer | **the toggle-off red** |
| 15 | `packaged: true`, `checkEnabled: false`, explicit Check now | fetcher **is** called; if newer, an offer | — |
| 16 | running `0.4.0`, latest `v0.5.0`, `dismissed: "0.5.0"`, `checkEnabled: true` | fetcher may be called; `{ status: "dismissed" }`; no offer | **the dismissed-version red** |
| 17 | running `0.4.0`, `dismissed: "0.5.0"`, latest `v0.6.0` | offer `Minion-0.6.0-…` for this family | — |

Keep-green (do not weaken `packaging.test.mjs`): `devDependencies` still has no `electron-updater`; `scripts.dist` still `--publish never` and dmg-only. That passing today is not this epic's red-proof.

## Coder handoff

Do not edit `extension/`. Do not `npm i electron-updater`. Do not change `identity`, `hardenedRuntime`, mac targets, or `--publish never`. Do not add A# (that is `/qa`). Do not teach the plugin catalog to update the app. Do not add `dialog.showMessageBox` for this offer. Do not post a Notification. Do not change the menu-bar colour.

### Files (when `/coder` builds)

| Path | Change |
|---|---|
| `tray/app-update.mjs` | New. Pure node: parse `/releases/latest`, strip `v`, `cmpSemver`, pick asset by U5, sha256 vs `digest`, U13 Caskroom token, U8 dismissed, U3 `checkEnabled`. Fetcher, clock, `caskroomRoots`, `checkEnabled`, and `dismissed` injected. No Electron import. Automatic `check()` with `checkEnabled: false` does not call the fetcher. |
| `tray/app-update.test.mjs` | New. The table above. Case 12 is the brew skip. Case 14 is toggle off (no fetch on the timer). Case 16 is dismissed version. |
| `tray/main.mjs` | Packaged and not U13: delay U3 check only when `check` is on; 6 h timer only when on; no `showMessageBox`; live offer → glance footer + Settings; Install → download → U9/U10. Read/write `app-update.json` in userData. Quit stays `app.quit()`. U13 never starts the timer. |
| `tray/glance.html` | One-line update footer above `#foot`. Hidden when no offer. Install / Dismiss IPC. Chrome `#foot` unchanged. |
| `tray/app.html` + `app-preload.cjs` + `app-about` | Settings → General: **Check for updates** + **Check now** when packaged and not brew; offer line when live. U13: Homebrew sentence, no toggle, no Check now. U1: checkout sentence, no toggle, no Check now. |
| helper | One-shot script the apply path writes under userData (paths + pid), spawned detached. Wait this pid; ditto/mv; `open`. Never `pkill`. |

### Dist / recipe

No change required for U5: `LSMinimumSystemVersion` already differs (13.0 vs 12.0). Do not add `latest.yml`. Do not add a zip target.

### Out of scope

Windows. MAS / notarize (E83 Phase 2 reopens SIGN for the official cask only). Auto-yes. Beta. Deltas. Updating `just run`. Plugin CT9. A privileged helper for admin-owned `/Applications` (U10 instead). Self-update of a brew install. Custom Homebrew prefixes beyond the two Caskroom roots. Notification Center. Menu-bar colour as an update badge.

## Design decisions

| Decision | Why | Rejected |
|---|---|---|
| Small GitHub check + download + swap | Dist is `--publish never`, dmg-only, unsigned. `electron-updater` wants zip + `latest-mac.yml` + signing we do not have. Boring wins. | Adding `electron-updater` and a publish pipeline |
| Glance update footer + Settings offer | A launch modal is the nag. Notification Center competes with plan alerts. Menu-bar colour already means working/idle. An account row would look like a login. | `dialog.showMessageBox`; Notification; tray colour; glance account-row; plugin card |
| Dismiss = this tag, forever until a newer one | Six-hour snooze is a repeating nag of the same version. Once per version is what was asked. | `lastPromptAt` snooze; re-prompt on every launch |
| Check for updates toggle, default on | Asked. Off means no automatic fetch and no footer, not "no updater": Check now remains a one-shot. Brew / `just run` have no control because those copies never self-update. | Hiding Check now when Off; a toggle on brew or a checkout |
| Persist in userData `app-update.json` | Toggle and dismissed tag are app settings, not a login. `accounts.json` is named logins (`docs/specs/minion-accounts.md`). | A key in `accounts.json`; `lastPromptAt` |
| Staged swap after clean quit (U9), DMG open as fallback (U10) | Install should install. Replace-while-running is the named hazard; today's drag does that. Unsigned copy of a user-owned `.app` works. | Leading with open-DMG; Sparkle; stripping quarantine |
| Family = Info.plist minimum OS + `process.arch` | Packaging already stamps 12.0 vs 13.0. Two families can exist at once, so the name is an instance. | Electron major; "the latest DMG" |
| Digest + HTTPS, fail closed | T-SHIP-SIGN cancelled. GitHub v0.4.0 already ships per-asset `digest`. A probe that did not happen is not "current". | Codesign as a gate; treating GitHub-down as up-to-date |
| Own module, not `catalog.mjs` | CT9 is plugins. Same `net.fetch` is fine; same UI is not. | Settings Plugins Update; glance account-row |
| Caskroom token `minion`, not `brew` on PATH | Homebrew's receipt is `…/Caskroom/<token>/`. `brew` on PATH is true on almost every Minion Mac and would skip E82 for drag-installs. Injected roots so tests never scan the real Caskroom. | `which brew`; `HOMEBREW_PREFIX`; spawning `brew list --cask` |

## Proposed, not built

Windows updater · delta patches · beta channel · auto-yes · updating a `just run` checkout · self-update of a brew install · one-instance lock so U9 step 5 is rare · Developer ID so Gatekeeper stops asking after each version · Caskroom prefixes other than `/opt/homebrew/Caskroom` and `/usr/local/Caskroom`.
