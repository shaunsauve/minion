# minion packaging: two macOS DMGs, one app (T-MAC-FLOOR)

**Asked (operator, 2026-12-16).** *"as long as we have the features we need, and it doesn't hurt our build for the most modern os version, I'd like to support as far back as possible"* — old Mac is 12.7.6 Monterey.

**Decided (operator / pm, 2026-12-16).** Default dist stays Electron 45 (Chromium's floor: macOS 13 Ventura+). A second artifact uses Electron 43.x, the last line that runs on 12. Same app JS. Do not pin everyone to 43. Do not claim 11 (Big Sur) works: it is already off maintained Electron. After 2027-01-05 Electron 43's own patches end; the 12.x DMG is then a freeze.

**Built in** (coder): `tray/package.json` scripts, `justfile`, side install `tray/packaging/macos12/`. Not in `tray/main.mjs` or any product HTML.

## Rules

- **R1 Two artifacts, same JS.** One tree of `tray/*.mjs` / HTML / plugins ships in both DMGs. Two Electrons, two DMGs per arch — not a fat binary with two runtimes, not a second app. `just run` / `npm start` keep the Electron 45 binary in `tray/node_modules`.
- **R2 Default is 13+.** `just dist` / `npm run dist` stay Electron `^45.2.1`, produce `Minion-<ver>-arm64.dmg` and `Minion-<ver>-x64.dmg`, and set `mac.minimumSystemVersion` to `13.0` (so a 12 Mac that downloads the wrong file gets a clear OS refusal). Unsigned as today (`identity: "-"`, no hardened runtime, not notarized).
- **R3 macOS 12 artifact.** A second recipe (`just dist-macos12` / `npm run dist:macos12`) packages the same files with Electron **43.x latest 43.10 patch** (line named 43.10.x as of 2026-12-16; lock the exact patch in the side lockfile, never a caret that can jump to 44). `mac.minimumSystemVersion` is `12.0`. Artifact names cannot be confused with R2:

  `Minion-<ver>-macos12-arm64.dmg`
  `Minion-<ver>-macos12-x64.dmg`

  Floor is **12.0**. Do not set 11.x. Do not document Big Sur.
- **R4 Isolate Electron 43.** Never `npm i electron@43` in `tray/` (that replaces the 45 binary `just run` uses). Side directory:

  `tray/packaging/macos12/package.json` — only `devDependencies.electron` pinned to the 43.10.x patch, plus its own `package-lock.json`.
  `tray/packaging/macos12/node_modules/` — gitignored via the existing `node_modules/` rule.

  The 12 recipe: `npm ci` in that directory, then electron-builder from `tray/` with `electronVersion` and `electronDist` pointing at `tray/packaging/macos12/node_modules/electron/dist`, plus the R3 `minimumSystemVersion` and `artifactName`. `tray/node_modules/electron` must still be 45 after the recipe. A guard in the recipe refuses to run if the side binary is missing or is not 43, or if `tray/node_modules/electron` is not 45.
- **R5 Freeze after 2027-01-05.** Electron 43's support window ends that date. After it, the 12.x DMG stays on the last 43.10.x patch already locked. Do not bump that artifact to 44+ (44 dropped Monterey). Do not keep two live Chromium lines for 12. Security updates for Monterey users stop with that freeze; the README says so.
- **R6 Same features.** Tray, notifications, keychain via `security`, hub socket, plugins (`WebContentsView`, `utilityProcess`, `protocol.handle`, `net.fetch`) all exist in Electron 30+/22+/25+. `tray/main.mjs` uses nothing that requires 44 or 45. No shim, no 12-only drop, no 45-only API as a required feature (no passkeys).
- **R7 CI.** `.github/workflows/test.yml` stays `macos-latest` + `cd tray && node --test`. Do not add a macOS 12 runner. Launch on 12.7.6 is proven on the operator's Mac, not in CI.
- **R8 `npm run build`.** The unpacked `dir` target stays Electron 45. No second `.app` recipe unless a later ask.

## The test that fails today

`cd tray && node --test packaging.test.mjs` is red: there is no `dist:macos12` script, no `tray/packaging/macos12/package.json`, and `build.mac` has no `minimumSystemVersion`.

`npm run dist` today writes only `Minion-<ver>-arm64.dmg` and `Minion-<ver>-x64.dmg` (Electron 45). A 12.7 Mac cannot launch those (Chromium's floor is 13). After this work: the same command still writes only those two names, still Electron 45; `npm run dist:macos12` writes the `macos12` names; `tray/node_modules/electron/package.json` `version` still starts with `45.`.

Operator proof (not CI): on 12.7.6, the `macos12` DMG launches; on 15.x, the default DMG is unchanged.

## Coder handoff

Do not edit `tray/main.mjs`, plugin JS, or HTML. Do not `npm i electron@43` in `tray/`.

### Files

| Path | Change |
|---|---|
| `tray/package.json` | Keep `electron: ^45.2.1`. Add `build.mac.minimumSystemVersion`: `"13.0"`. Add script `dist:macos12`. Do not change `dist` / `build` / `artifactName` for the default. |
| `tray/scripts/dist-macos12.mjs` | New. Packaging only. `npm ci` in `packaging/macos12` if needed; spawn electron-builder with R3/R4 overrides; refuse unless side electron is 43.x and tray electron is 45.x. |
| `tray/packaging/macos12/package.json` | New. Private, name `minion-electron-macos12`. `devDependencies.electron` = exact 43.10.x patch. No other deps. |
| `tray/packaging/macos12/package-lock.json` | Commit it (coder generates once with npm in that directory). |
| `justfile` | Keep `dist`. Add `dist-macos12` that installs the side tree then `cd tray && npm run dist:macos12`. `run` still uses `tray/node_modules/electron/dist/Electron.app`. |
| `tray/packaging.test.mjs` | New. `node --test` picks it up. |

### `dist:macos12` (shape)

From `tray/`:

```
npm run pack-extension && node scripts/dist-macos12.mjs
```

The script passes electron-builder (already a tray devDependency) at least:

- `--mac dmg --arm64 --x64 --publish never`
- `electronVersion` = the side package's exact 43.10.x
- `electronDist` = `packaging/macos12/node_modules/electron/dist`
- `mac.minimumSystemVersion` = `12.0`
- `mac.artifactName` = `${productName}-${version}-macos12-${arch}.${ext}`

Reuse the rest of `build` from `tray/package.json` (files, extraResources, `identity: "-"`, icon). Do not duplicate the file list in a second builder config unless CLI overrides will not merge — if a JSON fragment is required, keep it under `tray/packaging/macos12/` and inherit `files` from the default.

### `packaging.test.mjs` (must fail on current main)

Assert, by reading JSON, not by launching Electron:

1. `tray/package.json` `devDependencies.electron` matches `/^[\^~]?45\./`
2. `scripts.dist` is the current 45 recipe (electron-builder `--mac dmg --arm64 --x64`) and does not mention 43 or macos12
3. `scripts["dist:macos12"]` exists and does not `npm i` into `tray/`
4. `build.mac.minimumSystemVersion` is `"13.0"`; default `artifactName` is `${productName}-${version}-${arch}.${ext}` (no `macos12`)
5. `tray/packaging/macos12/package.json` `devDependencies.electron` matches `/^43\.10\./` and is not a range that includes 44
6. `justfile` contains a `dist-macos12` recipe and `run` still points at `tray/node_modules/electron`

### Electron 43 vs this app

Confirmed against `tray/main.mjs` (2026-12-16): `WebContentsView` (30+), `utilityProcess` (22+), `protocol.handle` / `registerSchemesAsPrivileged` (25+), `net.fetch` (22+), `Notification`, `Tray`, `powerMonitor`, `BrowserWindow`. Nothing needs 44/45. Ship the same JS.

### Out of scope

A third Electron. Pinning default to 43. macOS 11. A 12.x GitHub runner. Product-feature shims. Changing `identity` and notarizing (E53 ship path: `docs/specs/minion-appstore.md`).

## Design decision

| Decision | Why | Rejected |
|---|---|---|
| Two DMGs, Electron 45 default + 43 side-install | Operator wants 12 without freezing 15 on 43. Pattern: if two can exist at once, the name is an instance (`macos12` vs default), never "the DMG". | One pin (hurts 15, or locks 12 out). Fat binary with two Electrons. `npm i electron@43` in `tray/` (replaces `just run`). |
| Floor 12.0, freeze after 2027-01-05 | 11 is already off maintained Electron. 44 dropped Monterey. After EOL, last 43 patch is the 12 artifact. | Pretending Big Sur works. Bumping 12 to 44 later. |
