# minion ship: notarized DMG first; Mac App Store is incompatible with the core (E53)

**Asked (operator, 2026-12-20).** *"we need to proceed with a plan to release minion to appstore"*

**Why.** Unsigned DMGs (`tray/package.json` `build.mac.identity: "-"`, `hardenedRuntime: false`) die in Gatekeeper. The named storefront is the Mac App Store. Minion's value is local: session logs, keychain `minion-plan`, spawned CLIs, Unix hub, native messaging. A Store build that cannot do those is not Minion.

**Verdict.** **Notarize-first. MAS-incompatible-core.** Website and GitHub stay the ship channel. Do not submit a sandboxed empty glance. A later MAS listing is a *reduced product* the operator would have to accept in writing (paste-only keys, no CLI sign-in, no hub, no native host, no scheduler spawn) — that is not this epic.

**Operator 2026-12-20.** *"ok abandon the apple store initiative, it will be github releases for now."* E53 closed, not done. Do not implement MAS, Connect, or sandbox entitlements. GitHub (+ website) unsigned DMGs remain the ship. Spec kept as the record of why Store was dropped.

**Builds on.** `docs/specs/minion-packaging.md` (two DMG families, Electron 45 / 43). Frozen names: `docs/release/DEVELOPER-NOTES.md`. Hub: `docs/specs/minion-hub.md`. Phone: `docs/specs/minion-companion.md`. Pattern: local-first (`~/.claude/skills/_patterns/local-first.md`) — the operator's CLI homes *are* the local contract; App Sandbox's container is a different machine.

## Recommendation (channel order)

1. **T-SHIP-ACCT** (human). Apple Developer Program for Snow Creek Software. Agents cannot enroll.
2. **T-SHIP-SIGN.** Developer ID Application + Hardened Runtime + notarize on the default **Electron 45 / macOS 13+** two-arch DMGs. This is the Gatekeeper fix. Same JS. `macos12` is the next SIGN slice, same identity, not MAS.
3. **T-SHIP-PRIVACY.** Public privacy policy URL (site already at snowcreeksoftware.com/minion/) and a written list of what the app reads (logs, keychain, local network). Needed before any Store listing; useful on the website now.
4. **T-SHIP-MAS.** Blocked on this spec's MAS-incompatible-core verdict unless the operator accepts a reduced product. Do not author entitlements that gut glance/accounts/scheduler/hub.

Website + GitHub remain a channel after any future Store listing (pm assumption, kept).

## Promises

1. A stranger who downloads the default DMG from the website or GitHub can open Minion without right-click Open / Open Anyway, once T-SHIP-SIGN has landed and the operator's Developer ID is in the keychain or CI.
2. That notarized app still reads session logs, uses keychain `minion-plan`, spawns agent CLIs, binds `hub.sock`, and can install the native host — the same product as today's unsigned build.
3. The Mac App Store is not a packaging flag on the same binary. MAS requires `com.apple.security.app-sandbox` and the **MAS flavor of Electron**. The darwin Electron 45/43 DMGs cannot be submitted as-is.
4. `macos12` (Electron 43) stays a website/GitHub artifact. MAS does not replace it; Apple's Store floor is the current shipping macOS, not Monterey.
5. Bundle id stays `com.iahp.minion.app`. Electron userData is already pinned to `~/Library/Application Support/minion-watch` in `tray/main.mjs` and does not follow `appId`. Native host name `com.snowcreeksoftware.minion` is a different string and stays.

## Rules that must always hold

- **S1. Do not gut the glance to fit the sandbox.** If a capability the glance, accounts, scheduler, or hub needs is forbidden under App Sandbox, the MAS reading is *incompatible*, not "ship without it".
- **S2. Two channels, two signatures.** Direct download: Developer ID Application, Hardened Runtime on, notarize, **no** App Sandbox. Mac App Store (if ever): Apple Distribution, App Sandbox on, MAS Electron, Hardened Runtime off (Store sandbox is the containment). Mixing those flags on one target is a launch crash or a Gatekeeper refusal.
- **S3. Frozen paths stay outside the bundle.** `~/.config/iahp-usage`, `IAHP_*`, `minion-watch`, host `com.snowcreeksoftware.minion`. A sandbox container is not a rename of those; it orphans them. Keychain service is `minion-plan` (not frozen).
- **S4. Temporary-exception entitlements are not a plan.** `com.apple.security.temporary-exception.files.home-relative-path.read-only` can technically list `/.claude/` etc. App Review guideline **2.4.5(i)** wants apps sandboxed and not reaching into other apps' data. Quinn/DTS: Review takes a dim view of home-relative exceptions; file exceptions **do not apply to Unix domain sockets**. Do not design MAS around exceptions Apple will not grant.
- **S5. `bin/minion` is not in the DMG today** (`tray/package.json` `files` excludes `bin/**`). Native-host install and MCP stdio still run from a checkout. SIGN does not have to package `bin/minion`; MAS **2.4.5(ii)** would anyway forbid writing host manifests into Chrome's shared folders.
- **S6. Same JS on both DMG families.** SIGN and a later macos12 notarize change identity, hardened runtime, and notarize — not `tray/main.mjs`. No `process.mas` forks in product code unless a later reduced-MAS epic is explicitly accepted.

## Capability verdicts

Each row: **keep** (works on notarized Developer ID, no extra entitlement beyond Electron's JIT), **entitlement** (named key, still compatible), **user-prompt** (TCC / Open panel / local-network prompt), **drop**, **MAS-incompatible**.

| # | Capability | Code | Notarized DMG (SIGN) | Mac App Store |
|---|---|---|---|---|
| 1 | Read session logs under `~/.claude`, `~/.codex`, `~/.grok`, `~/.gemini` (and `~/.claude-domains`) | `tray/history/logs.mjs` `defaultRoots` | **keep** | **MAS-incompatible**. Silent read of other tools' homes. Open-panel bookmarks cannot be the first-run path for hidden CLI dirs. Home-relative temp exceptions fail Review (2.4.5(i)). |
| 2 | Keychain service `minion-plan` | `tray/usage/sources.mjs` `SERVICE`, `keychainAdd` / `spawn("security", ["-i"])` | **keep** (spawn `/usr/bin/security`; Hardened Runtime still allows it) | **MAS-incompatible**. Sandbox keychain is the app's group, not the login items `security` already wrote. Spawning `security` inherits the sandbox. Existing `minion-plan` items would be orphaned. |
| 3 | Spawn agent CLIs (`claude`, `codex`, `grok`, `gemini`, scheduled runs) | `tray/usage/signin.mjs` `spawn`; `tray/plugins/exec.mjs` `spawnProgram`; `tray/plugins/host.mjs`; `tray/main.mjs` `fullerPath` | **keep** | **MAS-incompatible**. Apple: a sandboxed app cannot run programs outside its bundle / container / app group, including user-selected folders, without `files.user-selected.executable` — and Review still rejects "run the user's `claude`". Guideline 2.4.5(iv). |
| 4 | Unix socket `hub.sock` under `~/.config/iahp-usage` | `tray/hub/socket.mjs` `claimHub`; `tray/usage/sources.mjs` `usageRoot`; `tray/main.mjs` `claimHub(path.join(usageRoot(), "hub.sock"), …)` | **keep** | **MAS-incompatible**. Sandbox bind is the container. File temp exceptions do not cover Unix sockets (Apple DTS). MCP clients are configured for this path (H1). Moving the socket breaks every agent config on the Mac. |
| 5 | Native messaging host `com.snowcreeksoftware.minion` written outside the app bundle | `tray/bin/minion` `install --browser` → `~/Library/Application Support/<Browser>/NativeMessagingHosts/com.snowcreeksoftware.minion.json` plus wrapper under `usageRoot()/hub/bin` | **keep** (operator still runs install from a checkout; S5) | **MAS-incompatible**. 2.4.5(ii): self-contained bundle; cannot install code or resources in shared locations. Chrome/Firefox host folders are shared locations. |
| 6 | Menu-bar / accessory Electron app | `tray/main.mjs` `Tray`, `app.dock?.hide?.()` (not `LSUIElement`) | **keep** | **keep**. Menu-bar apps are allowed. Hiding the Dock matches 2.4.5(iii) (do not auto-add a Dock icon). Optional later: `LSUIElement` in Info.plist; not required. |
| 7 | Scheduler spawning work in user project folders | `tray/plugins/scheduler/engine.mjs` `resolve` + `exec`; `tray/plugins/exec.mjs`; writes `.minion/schedule-results` | **keep** | **MAS-incompatible** (spawn, #3). User-selected project folders (`files.user-selected.read-write` + security-scoped bookmarks) could grant *cwd* only; they do not make `claude` in `/usr/local/bin` legal. |
| 8 | Phone plugin LAN HTTPS (E51, off by default) | `tray/plugins/phone/server.mjs` `https.createServer`, `listen(port, "0.0.0.0")`; `tray/plugins/phone/index.mjs`; permission `serve: "lan"` | **keep**; first listen may raise the application firewall (companion spec, unverified) | **entitlement** *if* MAS existed: `com.apple.security.network.server` + `network.client`, plus **user-prompt** `NSLocalNetworkUsageDescription`. Off-by-default helps Review. Still blocked by S1 because the rest of the app is incompatible. |
| 9 | Browser extension unpacked / Chrome Web Store | Out of this spec except native host install (#5). Host name stays `com.snowcreeksoftware.minion`. | n/a | n/a |

**Also measured**

| Topic | Today | SIGN (notarized DMG) | MAS |
|---|---|---|---|
| Hardened Runtime | `hardenedRuntime: false` | **on**; Electron needs `com.apple.security.cs.allow-jit`. No App Sandbox. | **off** on the `mas` target (electron-builder); sandbox is the containment. MAS Electron flavor required — darwin Electron will not launch sandboxed. |
| Identity | `identity: "-"` (ad-hoc) | Developer ID Application (team from T-SHIP-ACCT). Never commit `.p12`. | Apple Distribution + MAS provisioning profile. Different cert from SIGN. |
| Notarize | none | `notarytool` (altool is gone). Staple the DMG. | Apple notarizes Store binaries; do not notarytool a `mas` pkg. |
| Bundle id | `appId` `com.iahp.minion.app` | **keep**. userData is `minion-watch` via `app.setPath`, not `appId`. A rename to `com.snowcreeksoftware.minion` is **not required** and would collide with the native host *name* in docs even if Apple allowed the same string for two roles. | Same id if they ever list; register it in App Store Connect. |
| Two-arch + macos12 | Electron 45 `Minion-<ver>-<arch>.dmg`; Electron 43 `Minion-<ver>-macos12-<arch>.dmg` | Notarize **both families**, 45 first. Same Developer ID. | One Store listing; not the 12 freeze path. |

## Good and bad scenarios

- **Good: stranger, default DMG.** Downloads `Minion-<ver>-arm64.dmg` from GitHub or snowcreeksoftware.com/minion/. Double-click, drag to Applications, open. Gatekeeper accepts (Developer ID + staple). Glance, accounts, scheduler, hub behave as on this Mac today.
- **Good: Monterey.** Downloads the `macos12` DMG. Same after the macos12 SIGN slice. Not in the Store.
- **Good: Phone off.** No TCP listen, as today (CP1). Turning Phone on may prompt the firewall / local network. That is not MAS.
- **Bad: MAS binary that "just adds sandbox".** Darwin Electron + `com.apple.security.app-sandbox` fails to launch. Even with MAS Electron: `os.homedir()` is the container, so `usageRoot()` is not `~/.config/iahp-usage`; `hub.sock` cannot bind there; `security` cannot see `minion-plan`; `spawn("claude")` is denied; history scan of `~/.claude` is empty. Glance of "No agents registered." is the gutted product S1 forbids.
- **Bad: home-relative temp exceptions for `/.claude/`, `/.codex/`, `/.config/iahp-usage/`.** Might work on a local `mas-dev` run. Review rejects 2.4.5(i). Unix socket still does not bind.
- **Bad: packaging `bin/minion` into the Store app so `install --browser` writes Chrome's NativeMessagingHosts.** 2.4.5(ii).
- **Bad: renaming `appId` to move off `iahp` without pinning userData.** Today `tray/main.mjs` already pins `minion-watch`. Do not *remove* that pin. Do not rename frozen `iahp-usage`.

## Where the code differs today

- `tray/package.json` `build.mac`: `identity: "-"`, `hardenedRuntime: false`, no `entitlements`, no `notarize`, no `mas` target. `appId` `com.iahp.minion.app`. Electron `^45.2.1`. `files` excludes `bin/**`.
- `tray/packaging/macos12/` is Electron 43.10.x **darwin**, not MAS Electron.
- `tray/main.mjs`: dock hide + Tray; `app.setPath("userData", … "minion-watch")`; hub claim at `usageRoot()/hub.sock`; PATH padded for CLIs.
- No entitlements plist in the repo. No Developer ID. No `notarytool` recipe. `just dist` / `npm run dist` still unsigned.

## The test that fails today

**SIGN slice (coder, after T-SHIP-ACCT has a cert on the machine or CI).** A `node --test` file that **reads JSON and files only** (no Electron launch, no `security`, no notary network):

1. `tray/package.json` `build.mac.identity` is not `"-"`.
2. `build.mac.hardenedRuntime` is `true`.
3. An entitlements file the mac target names exists and contains `com.apple.security.cs.allow-jit` = true and does **not** contain `com.apple.security.app-sandbox`.
4. `build.mac` still has `minimumSystemVersion` `"13.0"` and the default `artifactName` (no `macos12`); `devDependencies.electron` still `^45`.
5. There is a documented recipe (`justfile` or `package.json` script) that is the notarized dist, distinct from unsigned local `build` if unsigned dir builds remain for dev.

Today (2026-12-20) assertions 1–3 and 5 are red: identity `"-"`, `hardenedRuntime` false, no entitlements file, `npm run dist` is the unsigned two-arch DMG.

**Operator proof (not CI, after SIGN):** download the stapled DMG on a Mac that did not build it; open without Open Anyway. `spctl --assess --verbose` on the `.app` is accepted. Do not put `spctl` in the unit file.

**MAS slice:** no test until the operator accepts a reduced product. A green MAS entitlements file that ships sandbox without the capabilities above is a false pass.

## Sequence of slices

| Slice | Does | Blocked on |
|---|---|---|
| T-SHIP-ACCT | Paid Apple Developer; team id; Developer ID Application (+ Apple Distribution only if MAS is unblocked). Write team id into packaging notes. Never commit secrets. | Human |
| T-SHIP-SIGN | Entitlements (JIT, no sandbox); Hardened Runtime; Developer ID; `notarytool` + staple; default 13+ arm64 and x64 DMGs. Keep two-arch. Website/GitHub ship these. | ACCT; this spec |
| T-SHIP-SIGN macos12 | Same identity and notarize on Electron 43 `macos12` DMGs. Side install unchanged (`minion-packaging.md` R4). | SIGN for 45 |
| T-SHIP-PRIVACY | Policy URL + nutrition-label draft of what is read (session logs, keychain service name not values, local network only if Phone on). `/privacy-lawyer`. | This spec's capability list |
| T-SHIP-MAS | Only if operator vetoes MAS-incompatible-core and names the dropped set. Then: MAS Electron, `mas` target, sandbox entitlements, Connect listing, screenshots of **sample** data. | Operator product fork; PRIVACY; ACCT distribution cert |

Coder for SIGN: do not edit `tray/main.mjs` / plugin JS / HTML. Do not enable `app-sandbox` on the default `mac` target. Do not add a `mas` target in the same slice.

## Design decision

| Decision | Why | Rejected |
|---|---|---|
| Notarize-first; MAS-incompatible-core | Gatekeeper is the install bug. App Sandbox cannot keep logs, `minion-plan`, CLI spawn, `hub.sock`, or native-host install. Local-first pattern: the CLI homes are the contract. | MAS-now (empty glance). One sandboxed binary for both channels. Temp-exception lottery. |
| Keep `com.iahp.minion.app` | Already the `appId`. userData is `minion-watch` by explicit `setPath`, so a future cosmetic rename would not have to move it — and is still not required. Host id stays `com.snowcreeksoftware.minion`. | Rename now "for the Store". Colliding bundle id with the native host name. |
| Website + GitHub stay | pm assumption; Monterey lives here; hub/CLI users need an unsandboxed binary even if a reduced MAS app appears later. | Store-only. |

## Out of scope

Entitlements file contents as a committed product of *this* spec (SIGN coder writes them). electron-builder identity values in git. CI secrets. Listing copy. iOS. Renaming frozen `iahp` paths. Packaging `bin/minion` into the DMG. Chrome Web Store for the extension.
