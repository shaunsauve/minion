# minion in-app update: check GitHub, ask, then install (E82 / T-APP-UPDATE)

**Asked (operator, 2026-12-28).** *"how can we implement a check to see if update is available and auto-install if user says yes?"*

**Why.** 0.4.0 already ships four unsigned DMGs on GitHub. Today the operator has to notice a release and drag again. Silent replace of a menu-bar app that holds `hub.sock` and scheduled jobs is how you lose a running Mac.

**Decided (pm / this spec; do not reopen).** Ask, never silent. GitHub Releases is the latest (`shaunsauve/minion`). Packaged app that Homebrew did not install. Homebrew cask installs are upgraded with `brew upgrade --cask` (E83 / U13); this updater stays off. Offer only the matching family (arch + macos12 vs default). Fail closed if GitHub is down. Do not add `electron-updater` (no zip, no `latest.yml`, no `--publish`, unsigned). Do not reopen notarize / MAS (E53 closed; T-SHIP-SIGN cancelled — E83 Phase 2 reopens SIGN for official cask only). Plugin catalog CT9 is plugin updates, not this. `just run` never updates itself. No auto-yes, no beta channel, no delta patches, no Windows. Brew cask: `docs/specs/minion-brew-cask.md`.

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

**Rank 1 (build this): staged swap after a clean quit.** Yes downloads the matching DMG, verifies the GitHub asset `digest`, mounts, copies `Minion.app` to a staging folder, then `app.quit()` so existing `before-quit` stops plugins and closes `hub.sock`. A detached helper waits for *this* pid only (never `pkill`), replaces the running bundle, and `open`s it. Unsigned in-place replace is possible: macOS does not require a Developer ID to overwrite a user-owned `Minion.app`. Authenticity is GitHub HTTPS plus the asset digest, not codesign. Gatekeeper may ask Open Anyway again for the new bits (README already: once per downloaded version). Do not strip `com.apple.quarantine`.

**Rank 2 (fallback only, still "install if yes"):** if the bundle is not writable, sits on a read-only DMG volume, or another process still has this bundle's executable open after our pid exits, Yes opens the downloaded DMG and the operator drags, as today. Weaker apply; do not lead with it. Drag-while-the-old-app-runs is the hub.sock hazard this feature exists to avoid.

Unsigned replace is not a legal/signing fork. T-SHIP-SIGN stays cancelled. Notarize is not a prerequisite for this epic.

## The promises

1. A packaged Minion that Homebrew did not install notices when GitHub has a newer non-prerelease than `app.getVersion()`, shows that to the operator, and replaces itself with the matching family DMG only if they say yes.
2. No, a failed check, a failed download, or a failed apply leaves the running version and its hub/jobs alone.
3. `just run` / a git checkout is never rewritten and never offered an update.
4. The other family's DMG is never offered or installed.
5. A Homebrew cask install does not check, prompt, download, or swap. Brew upgrades that copy.

## Rules that must always hold

- **U1. Packaged only.** The updater runs only when `app.isPackaged === true`. Development (`just run`, `app.isPackaged === false`, Electron.app + `tray/`) does not fetch GitHub, does not show the prompt, and does not spawn the helper. Settings has no working Check for Updates there (omit the button, or disable it with "This checkout does not update itself."). U1 still wins when a Caskroom token exists on the Mac but *this* process is `just run`.
- **U13. Homebrew cask install does not self-update.** If a directory named the cask token (`minion`, unless C1 vendor-prefixes) exists under `/opt/homebrew/Caskroom` or `/usr/local/Caskroom`, this process does not check GitHub, does not prompt, does not download, and does not swap — even when `app.isPackaged === true`. Settings has no working Check for Updates: omit the button, or disable it, and show **This copy is updated with Homebrew.** Detection is those two directory prefixes plus the token name as a child directory (the Caskroom receipt). It is not `brew` on PATH, not `HOMEBREW_PREFIX`, not `which brew`, and not spawning `brew`. Inject `{ caskroomRoots }` in tests (plant a temp dir with or without `minion/`; do not scan the real Caskroom). A later vendor-prefix token is the same string the cask uses (`docs/specs/minion-brew-cask.md` C1). Presence of the receipt is enough: a drag-copy on the same Mac as a brew install is already fighting Caskroom, and a swap would make it worse.
- **U2. GitHub latest is the only latest.** `GET https://api.github.com/repos/shaunsauve/minion/releases/latest` (HTTPS, `User-Agent: Minion/<version>`, no token). The website is a mirror, not a second source. `/latest` already skips drafts; skip `prerelease: true` if one ever appears. No GH_TOKEN in the app.
- **U3. When we check.** Packaged **and not U13** `whenReady`, delayed ~30 s so usage/hub start first — not on the 5-minute glance refresh. Then every **6 hours** while that process runs. Timeout 15 s. One check at a time. Not on every glance click, not on every Settings open (except the manual button, U8). U1 and U13 never start this timer.
- **U4. Version compare.** Running version is `app.getVersion()` (`0.4.0`). Release version is `tag_name` with a leading `v` stripped (`v0.4.0` → `0.4.0`). Compare `major.minor.patch` only (same shape as `tray/plugins/catalog.mjs` `cmpSemver`, but **do not import the catalog** — a plugin-catalog change must not skip an app update). Offer only when remote > running. Equal or older: no offer. A non-semver tag: no offer (fail closed).
- **U5. Matching family only.** Two fields, because two artifacts can exist at once (`_patterns/deployment-group.md`; packaging R3). Never "the DMG".

  | Field | From the running app | Asset name |
  |---|---|---|
  | arch | `process.arch` (`arm64` or `x64`) | `-arm64.dmg` / `-x64.dmg` |
  | family | `LSMinimumSystemVersion` in `Contents/Info.plist`: `12.x` → `macos12`, anything else (today `13.0`) → default | `Minion-<ver>-macos12-<arch>.dmg` vs `Minion-<ver>-<arch>.dmg` |

  `minimumSystemVersion` is already the packaging stamp (`docs/specs/minion-packaging.md` R2/R3). Do not infer family from Electron's major (43 vs 45): after 2027-01-05 macos12 stays on 43 while default may move. Inject `{ arch, family }` in tests; do not launch Electron to pick an asset. No matching asset → no offer (never the other family).
- **U6. Ask, never silent.** A newer matching asset is a prompt, then a wait. Download and apply run only after Yes. No background replace, no Notification-only "update installed", no auto-yes. At most one prompt at a time.
- **U7. Yes / No surface.** Main-process `dialog.showMessageBox` (not the plugin catalog Update button, not a glance row, not CT9). Copy: **Minion \<new\> is available (you have \<old\>). Install now?** Buttons: **Install** / **Not now**. Settings → General (the about card that already shows `v` + `app-about`) gets **Check for Updates…** on a packaged app that is **not** U13 — same check function, same prompt if newer, "Could not check." if unknown, "You're on the latest." only after a *successful* check that is not newer. U1: checkout sentence. U13: Homebrew sentence, no working button. Do not reuse Plugins Installed **Update**. A brew copy never paints "You're on the latest." or "Could not check." from this updater.
- **U8. What No does.** Dismiss. Do not download. Do not quit. Record `lastPromptAt` (userData, beside other settings; not in `accounts.json`). Do not prompt again until U3's 6 hours have passed *and* latest is still newer. Not a skip-this-version. A later packaged launch inside the snooze window is silent. Running version unchanged.
- **U9. What Yes does (rank 1).**
  1. Download the matching asset to a fresh folder under userData (`minion-watch` today) over HTTPS from `browser_download_url`. Cap **512 MiB** (0.4.0 assets are ~122 MiB). Progress in a small main-process window or dialog; **Cancel** aborts, deletes the partial file, leaves the running app.
  2. SHA-256 of the file must equal the asset's GitHub `digest` (`sha256:<hex>`, measured on v0.4.0). Missing digest, malformed digest, or mismatch → refuse apply, delete the file, tell the operator, leave the running app (U11).
  3. `hdiutil attach -nobrowse -readonly` the DMG. Find `Minion.app` at the volume root (do not assume the volume name). Copy with `ditto` to staging (preserves the bundle; `cp -R` is not this). Detach. Staging `CFBundleIdentifier` must equal the running app's (`com.snowcreeksoftware.minion`).
  4. Dest is the running bundle (`process.execPath` three levels up, `…/Minion.app`), only if U1 holds, the path ends in `Minion.app`, it is writable, and it is not a checkout (no `tray/package.json` sitting next to a `.git` as the thing we would overwrite; dest is not under `tray/node_modules/electron`). Launch-from-the-DMG (read-only volume) → U10, do not swap.
  5. If another process still has this bundle's `Contents/MacOS/Minion` open (list by that exact executable path; never `pkill`, never a `Minion` substring), U10.
  6. Spawn a detached helper with `{ pid: process.pid, staging, dest }` (`stdio: ignore`, unref). Then `app.quit()` — the same path as **Quit Minion**: `before-quit` already `plugins.stop()` and `hubClaim.close()`. Update-quit is that quit. A live scheduled run is interrupted the same way Quit interrupts it. Do not `SIGKILL`. Do not wait for jobs to drain.
  7. Helper: wait until `kill -0 pid` fails, at most 60 s. If the pid is still alive, **abort**: leave dest untouched, do not kill. Then move dest aside (`Minion.app.bak` next to it), move staging onto dest, remove `.bak` on success; on any failure put `.bak` back. Then `open dest`. Do not strip quarantine. If Gatekeeper blocks `open`, the new bundle is already in place; the operator uses Open Anyway, as today.
- **U10. Fallback (rank 2).** `open` the downloaded DMG. The running app stays up. Tell the operator to drag Minion to Applications, then quit this copy. Still requires Yes. Prefer U9 whenever dest is a writable packaged bundle with no other process on that executable.
- **U11. Fail closed. Unknown is not current** (`_patterns/unknown-is-a-state.md`). GitHub down, timeout, non-200, rate limit, malformed JSON, non-semver tag, no matching asset, missing/mismatch digest, mount failure: **no banner, no "You're on the latest."** Background check: silence. Manual Check for Updates: **"Could not check."** Never install. Never treat a failed probe as "no update".
- **U12. Not plugin catalog, not glance, not `electron-updater`.** Do not add a `publish` block, a zip target, or `latest.yml`. `npm run dist` stays `--publish never` and dmg-only. Sharing `net.fetch` with the catalog fetcher is fine; importing `catalog.mjs` / `fetchinstall.mjs` or putting an Update button on a plugin card is not. SHA-256 of the DMG lives in `tray/app-update.mjs` (or a tiny helper it owns).

## Apply ranking (why U9 over "just open the DMG")

| | Staged swap after quit (U9) | Open the DMG (U10) |
|---|---|---|
| Yes means install | yes | operator still drags |
| hub.sock / scheduler | closed on the same quit as today | old copy keeps the socket until they quit; drag can replace a live bundle |
| Unsigned | works on a user-owned `/Applications/Minion.app` | works (today's path) |
| Gatekeeper | may Open Anyway the new version | same |
| Helper risk | must wait this pid only; abort beats kill | none |

U9 is the better apply for this app because the hazard named in the ask is replace-while-running, which today's drag already does. Opening the DMG on Yes is the escape hatch (U10), not the product.

## Good and bad scenarios

- **Good: packaged 0.4.0 default arm64, GitHub has 0.5.0.** 30 s after launch the check sees `v0.5.0` and `Minion-0.5.0-arm64.dmg`. Dialog. Install → digest matches → quit → helper swaps `/Applications/Minion.app` → relaunch is 0.5.0. macos12 DMGs were on the release and were not downloaded.
- **Good: packaged macos12 x64, same release.** Asset is `Minion-0.5.0-macos12-x64.dmg` only. Default x64 is not offered.
- **Good: Not now.** Dialog closes. Hub still answers. No DMG on disk. Six hours later, or a launch after that, the same 0.5.0 is offered again.
- **Good: already 0.5.0.** Successful check, no dialog. Manual check says you're on the latest.
- **Good: `just run` on a checkout whose package.json still says 0.4.0 while GitHub is 0.5.0.** No fetch. No dialog. Working tree untouched. Still U1 if `/opt/homebrew/Caskroom/minion` also exists.
- **Good: packaged brew cask, GitHub has 0.5.0, Caskroom token `minion` present.** No fetch. No dialog. Settings shows **This copy is updated with Homebrew.** `brew upgrade --cask minion` is the path (E83).
- **Good: packaged drag-install, no `minion/` under either Caskroom, `brew` on PATH.** Check runs. PATH is not the detector.
- **Good: GitHub times out.** No dialog. Glance and hub unchanged. Manual check: Could not check.
- **Good: dest not writable (admin-owned Applications).** After Yes and a good digest, U10: the DMG opens; this process keeps running.
- **Good: Cancel during download.** Partial file gone. Still 0.4.0. Socket still this process's.
- **Bad: silent swap on launch because a newer tag exists.** U6 forbids it. The test in "The test that fails today" is this.
- **Bad: offering macos12 to a 13+ install (or the reverse) because "there is a DMG".** U5.
- **Bad: `pkill -f Minion` or `pkill -f Electron` from the helper.** Only wait for the pid we passed. Activity's `ps` is not a licence to kill.
- **Bad: rewriting `tray/` or `Electron.app` from `just run`.** U1.
- **Bad: swapping `/Applications/Minion.app` because GitHub is newer while `…/Caskroom/minion` exists.** U13. That desyncs the receipt.
- **Bad: skipping the updater because `brew` is on PATH on a drag-install.** U13 is the Caskroom token, not PATH.
- **Bad: CT9 Update on a plugin card replacing Minion.app.** Different product. Plugins stay plugins.
- **Bad: GitHub 500 painted as "You're on the latest."** U11.
- **Bad: digest missing, still copy the DMG in.** U9 step 2.
- **Bad: helper `open`s dest before the old pid has exited.** Wait, then 60 s abort.
- **Bad: a live scheduled job is SIGKILL'd on a path Quit does not use.** Update uses `app.quit()`.
- **Bad: adding `electron-updater`, a zip target, or `--publish github` so this spec can "use the library".** Dist stays as it is. U12.

## Where the code differs today

- No `tray/app-update.mjs`. `cd tray && node --test` has no app-update tests. No Caskroom detector; a packaged brew copy would take the E82 path if that module existed today.
- `tray/main.mjs` `whenReady` starts refresh, hub, plugins, glance; it does not call GitHub Releases. `before-quit` already stops plugins and closes the hub — the quit half of U9 exists; the check/ask/swap does not.
- `ipcMain.handle("app-about")` returns `{ version }` only. Settings → General shows `v` + Website/GitHub links; no Check for Updates.
- `tray/package.json`: no `electron-updater`; `dist` is `--publish never`; mac target `dmg`; `identity: "-"`. No `latest.yml` in the repo or on the v0.4.0 release.
- Plugin catalog `cardState` **Update** is CT9 (`tray/plugins/catalog.mjs`). `fetchinstall.mjs` unpacks plugin `.tgz`/`.zip` with a 50 MiB cap — not a 120 MiB DMG and not `Minion.app`.
- Second packaged launch already runs without the hub (`hubClaim.role === "second"`). One-instance-only is still Proposed, not built. U9 therefore refuses swap when another process holds this bundle's executable (U9 step 5) rather than assuming a single copy.

## The test that fails today

`cd tray && node --test app-update.test.mjs`

There is no `tray/app-update.mjs` and no test file, so that command is red. After this work it is green **without** Electron, without a network, without `security`, without `pkill`, and without a dist build. Inject a fake `fetcher`, a fake clock, and `{ packaged, arch, family, version, caskroomRoots }`. The brew skip is **case 12**: packaged + injected Caskroom `minion/` → no fetch.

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
| 11 | `apply()` / helper spawn | never called from `check()`; only from an explicit `yes()` | the silent-install red |

Keep-green (do not weaken `packaging.test.mjs`): `devDependencies` still has no `electron-updater`; `scripts.dist` still `--publish never` and dmg-only. That passing today is not this epic's red-proof.

## Coder handoff

Do not edit `extension/`. Do not `npm i electron-updater`. Do not change `identity`, `hardenedRuntime`, mac targets, or `--publish never`. Do not add A# (that is `/qa`). Do not teach the plugin catalog to update the app.

### Files (when `/coder` builds)

| Path | Change |
|---|---|
| `tray/app-update.mjs` | New. Pure node: parse `/releases/latest`, strip `v`, `cmpSemver`, pick asset by U5, sha256 vs `digest`, U13 Caskroom token. Fetcher, clock, and `caskroomRoots` injected. No Electron import. |
| `tray/app-update.test.mjs` | New. The table above. Case 12 is the brew skip. |
| `tray/main.mjs` | Packaged and not U13: delay U3 check, 6 h timer, dialog U7, `yes()` → download → U9/U10. Quit stays `app.quit()`. U13 never starts the timer. |
| `tray/app.html` + `app-preload.cjs` + `app-about` | Settings → General: Check for Updates… when packaged and not brew. U13: Homebrew sentence, no working button. U1: checkout sentence. |
| helper | One-shot script the apply path writes under userData (paths + pid), spawned detached. Wait this pid; ditto/mv; `open`. Never `pkill`. |

### Dist / recipe

No change required for U5: `LSMinimumSystemVersion` already differs (13.0 vs 12.0). Do not add `latest.yml`. Do not add a zip target.

### Out of scope

Windows. MAS / notarize (E83 Phase 2 reopens SIGN for the official cask only). Auto-yes. Beta. Deltas. Updating `just run`. Plugin CT9. Skip-this-version. A privileged helper for admin-owned `/Applications` (U10 instead). Self-update of a brew install. Custom Homebrew prefixes beyond the two Caskroom roots.

## Design decisions

| Decision | Why | Rejected |
|---|---|---|
| Small GitHub check + download + swap | Dist is `--publish never`, dmg-only, unsigned. `electron-updater` wants zip + `latest-mac.yml` + signing we do not have. Boring wins. | Adding `electron-updater` and a publish pipeline |
| Staged swap after clean quit (U9), DMG open as fallback (U10) | Yes should install. Replace-while-running is the named hazard; today's drag does that. Unsigned copy of a user-owned `.app` works. | Leading with open-DMG; Sparkle; stripping quarantine |
| Family = Info.plist minimum OS + `process.arch` | Packaging already stamps 12.0 vs 13.0. Two families can exist at once, so the name is an instance. | Electron major; "the latest DMG" |
| Digest + HTTPS, fail closed | T-SHIP-SIGN cancelled. GitHub v0.4.0 already ships per-asset `digest`. A probe that did not happen is not "current". | Codesign as a gate; treating GitHub-down as up-to-date |
| Own module, not `catalog.mjs` | CT9 is plugins. Same `net.fetch` is fine; same UI is not. | Settings Plugins Update; glance banner |
| Caskroom token `minion`, not `brew` on PATH | Homebrew's receipt is `…/Caskroom/<token>/`. `brew` on PATH is true on almost every Minion Mac and would skip E82 for drag-installs. Injected roots so tests never scan the real Caskroom. | `which brew`; `HOMEBREW_PREFIX`; spawning `brew list --cask` |

## Proposed, not built

Windows updater · delta patches · beta channel · auto-yes · skip this version · updating a `just run` checkout · self-update of a brew install · one-instance lock so U9 step 5 is rare · Developer ID so Gatekeeper stops asking after each version · Caskroom prefixes other than `/opt/homebrew/Caskroom` and `/usr/local/Caskroom`.
