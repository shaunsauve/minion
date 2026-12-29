# minion Homebrew cask: personal tap first, official after Gatekeeper (E83 / T-BREW-CASK)

**Asked (operator, 2026-12-28).** *"how do we submit a brew cask"* / *"plan for brew cask add, and aut-updates for non-brew installs"*

**Why.** Two install paths must not fight. Homebrew upgrades the copy it installed. GitHub/website DMGs use the in-app updater (E82). A self-swap of `/Applications/Minion.app` while Caskroom still holds a receipt desyncs brew.

**Decided (pm / this spec; do not reopen).** Phase 1 is the org tap `snowcreeksoftware/homebrew-minion` (`brew tap snowcreeksoftware/minion`) so unsigned GitHub 13+ arm64/x64 DMGs still install. Cask `url` / livecheck are `snowcreeksoftware/minion` **releases** (copied from `shaunsauve/minion` on each release). Advertised homepage is `https://snowcreeksoftware.com/minion`; advertised GitHub is `snowcreeksoftware/minion` (release snapshot). Working GitHub is `shaunsauve/minion` (branches and in-flight changes). Do not transfer `shaunsauve/minion`. This repo keeps `Casks/minion.rb` as the source copy. Phase 2 is a PR to `Homebrew/homebrew-cask` only after notarized default DMGs pass Gatekeeper — an unsigned official PR is forbidden. Token `minion` unless a clash appears. `macos12` is not this cask. `homebrew/core` is not this cask. MAS is closed (E53). Do not add `electron-updater`. Dist stays `--publish never`, dmg-only. E82 stays off for brew copies (`docs/specs/minion-app-update.md` U13). Do not transfer `shaunsauve/minion`.

**Built in:** nothing. Design only. Do not add `Casks/minion.rb` in this spec pass.

**Measured on this tree (2026-12-28).** Public releases: `https://github.com/shaunsauve/minion` (this checkout's `public` remote; `origin` is `minion-dev` and is not the cask URL). Latest tag `v0.4.0`. Default artifacts `Minion-0.4.0-arm64.dmg` / `Minion-0.4.0-x64.dmg` (Electron 45, `LSMinimumSystemVersion` 13.0). `macos12` artifacts exist and are **out**. `identity: "-"`. `appId` `com.snowcreeksoftware.minion`; Electron userData folder is still `minion-watch`; logs `~/Library/Logs/Minion`. `brew info --cask minion` → unavailable; `brew search` has `minio` / `minicom` / …, not `minion`. No `Casks/` directory.

## The promises

1. `brew install --cask minion` from this repo's tap installs the matching default (13+) GitHub DMG into Applications. `brew upgrade --cask minion` is how that copy moves forward.
2. That copy never runs E82 (no check, no prompt, no download, no swap). Drag-installed copies still do (E82).
3. Phase 2 does not open until the default 13+ DMGs are notarized and pass Gatekeeper. Unsigned stays Phase 1.

## Two phases

**Phase 1 (no Apple).** Dedicated tap repo `https://github.com/snowcreeksoftware/homebrew-minion` (Homebrew clones that for `brew tap snowcreeksoftware/minion`). File there: tap-root `Casks/minion.rb`. Source copy also lives in this product repo at the same path. Cask `url` / livecheck are `snowcreeksoftware/minion` releases; `homepage` is `https://snowcreeksoftware.com/minion`. Install:

```
brew tap snowcreeksoftware/minion
brew install --cask minion
```

Fully-qualified `brew install --cask snowcreeksoftware/minion/minion` is the fallback if the short token is refused. Homebrew 6+ may require `brew trust` of this tap. Bump both copies when a release ships (tap drift is the cost of a short tap name). Do not two-arg tap this product repo.

**Phase 2 (Apple).** Reopen T-SHIP-SIGN *only* for Developer ID + Hardened Runtime + notarize of the default Electron 45 / macOS 13+ two-arch DMGs (`docs/specs/minion-appstore.md`). Then PR `minion <ver> (new cask)` to `Homebrew/homebrew-cask`, file at that tap's current token path (today `Casks/m/minion.rb`). `brew audit --cask --online --new minion` must pass Gatekeeper. Until it does, do not open the PR. After merge, README can drop the personal-tap URL; this repo keeps `Casks/minion.rb` as the Phase 1 source until we decide to retire the tap.

## Rules that must always hold

- **C1. Token `minion`.** Measured free on 2026-12-28. Not Salt, not `minio`. If a clash lands before Phase 1 ships, vendor-prefix (`snowcreeksoftware-minion`) and E82's Caskroom detector uses that same token. Do not name it `minion-watch`.
- **C2. Default 13+ family only.** `url` is `https://github.com/snowcreeksoftware/minion/releases/download/v#{version}/Minion-#{version}-#{arch}.dmg` with `arch arm: "arm64", intel: "x64"` (electron-builder's Intel name is `x64`, not `x86_64`). Two `sha256` values, one per arch, from that asset. No `macos12` in the token, URL, livecheck, or caveats. Monterey stays GitHub/website + E82 (`docs/specs/minion-packaging.md` R3). Org releases are a copy of `shaunsauve/minion` release assets.
- **C3. `depends_on macos: :ventura`.** Floor is macOS 13, same as `">= :ventura"` (Homebrew deprecated the string-comparison form; both parse as `>=` 13). Do not set `:monterey`. Do not set a Linux `on_linux` block.
- **C4. Livecheck is GitHub latest on the org.** `GET /repos/snowcreeksoftware/minion/releases/latest` (`livecheck` `strategy :github_latest` on the cask `url`). E82 still uses `shaunsauve/minion`. Skip prereleases the way `/latest` already does. Website is not a second source. The org release must exist (copied) before brew can see it.
- **C5. Brew owns brew copies.** Homebrew's `auto_updates` stanza is `true` or omitted — there is no legal `auto_updates false`. **Omit the stanza.** Never `auto_updates true` (that makes `brew upgrade` skip the cask). The decided policy is brew upgrade + E82 off; omitting the stanza is how Homebrew spells it. E82 must not show a working Check for Updates on a brew copy, or a later audit will want `auto_updates true`.
- **C6. Zap userData and logs, not the shared usage-root.** `zap trash:` `~/Library/Application Support/minion-watch`, `~/Library/Application Support/Minion` (names-spec release dir, `docs/specs/minion-names.md`), `~/Library/Logs/Minion`. Do not zap `~/.config/iahp-usage` while a checkout still shares that frozen root — `brew uninstall --zap` would wipe `just run` data. After names slice 4, release data lives under Application Support/Minion and the zap already names it. Do not zap keychain `minion-plan`. Regular `brew uninstall` leaves zap paths.
- **C7. Unsigned stays quarantined.** Phase 1 caveat: Gatekeeper Open Anyway, same as README (once per downloaded version). Do not `xattr` off `com.apple.quarantine` in `postflight` (E82 U9 does not strip it either). Phase 2 drops that caveat.
- **C8. Official tap is Gatekeeper.** `homebrew/cask` requires artifacts that pass Gatekeeper on Homebrew-supported macOS (`docs.brew.sh/Acceptable-Casks`). Homebrew 5+ deprecates official casks that fail that check. Phase 1 is the org tap because we are unsigned. Phase 2 is forbidden until T-SHIP-SIGN has stapled the default DMGs.
- **C9. Dist recipe unchanged in Phase 1.** No zip, no `latest.yml`, no `--publish`, no `electron-updater`. Version + both sha256 in `Casks/minion.rb` bump when a GitHub release ships (manual in Phase 1). `just run` is not a cask.

## Contract with E82

| Copy | Who upgrades it | E82 |
|---|---|---|
| `just run` / git checkout | nobody | off (U1) |
| Drag from GitHub/website DMG | E82 (ask, then swap) | on |
| `brew install --cask minion` | `brew upgrade --cask minion` | off (U13) |

Detection of brew is **not** this spec's code; it is U13: Caskroom token `minion` under `/opt/homebrew/Caskroom` and `/usr/local/Caskroom`. The cask token and that directory name are the same string (C1).

## Shape of `Casks/minion.rb` (not the file)

Illustrative. Coder of T-BREW-CASK writes the real file. Fill sha256 from the GitHub asset `digest` (`sha256:<hex>`).

```ruby
cask "minion" do
  arch arm: "arm64", intel: "x64"

  version "0.4.0"
  sha256 arm:   "<arm64 digest hex>",
         intel: "<x64 digest hex>"

  url "https://github.com/snowcreeksoftware/minion/releases/download/v#{version}/Minion-#{version}-#{arch}.dmg"
  name "Minion"
  desc "Tracks your agentic workflow"
  homepage "https://snowcreeksoftware.com/minion"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: :ventura

  app "Minion.app"

  zap trash: [
    "~/Library/Application Support/minion-watch",
    "~/Library/Application Support/Minion",
    "~/Library/Logs/Minion",
  ]

  caveats <<~EOS
    Minion is not notarized. After install, open it from Applications, then
    System Settings → Privacy & Security → Open Anyway. Once per version.
  EOS
end
```

No `auto_updates` line. No `macos12`. No `postflight` that strips quarantine.

## Good and bad scenarios

- **Good: Phase 1 on arm64 Ventura+.** Two-arg tap, install, `/Applications/Minion.app` is 0.4.0 default arm64. Caskroom `…/Caskroom/minion` exists. E82 does not fetch. `brew upgrade --cask minion` after a 0.5.0 release + cask bump installs 0.5.0.
- **Good: Intel.** Asset is `Minion-<ver>-x64.dmg`. macos12 x64 is not downloaded.
- **Good: Monterey.** Cask refuses (`depends_on macos: :ventura`). Operator uses the `macos12` GitHub DMG and E82.
- **Good: drag-install, no Caskroom token.** E82 runs. Brew is not on the path as a detector.
- **Bad: PR to Homebrew/homebrew-cask while `identity: "-"`.** Audit fails Gatekeeper. C8.
- **Bad: `auto_updates true` because Settings has Check for Updates on a brew copy.** C5 + U13.
- **Bad: cask URL pointing at `Minion-<ver>-macos12-arm64.dmg`.** C2.
- **Bad: `depends_on macos: ">= :ventura"`** — deprecated string form; use `:ventura`.
- **Bad: zap `~/.config/iahp-usage` while checkouts still share it.** C6.
- **Bad: `brew tap shaunsauve/minion`**, cloning a missing `shaunsauve/homebrew-minion`. The tap is `snowcreeksoftware/minion`.
- **Bad: detecting brew via `PATH` and skipping E82 on a drag-install just because Homebrew is installed.** U13.

## Where the tree differs today

- No `Casks/minion.rb`. No tap instructions in README.
- E82 is specified, not built; U13 (brew skip) is the amend in `docs/specs/minion-app-update.md`.
- DMGs are unsigned. T-SHIP-SIGN cancelled (E53); Phase 2 reopens it only for default 13+ notarize, not MAS.

## The test that fails today (cask file, Phase 1 coder)

`Casks/minion.rb` is absent, so any pin that reads it is red. After T-BREW-CASK's coder pass, extend `tray/packaging.test.mjs` (plain node, no `brew`, no network, no dist, no `pkill`, no `security`) to read `../Casks/minion.rb` as text and assert:

1. `cask "minion"`
2. URL contains `Minion-#{version}-#{arch}.dmg` and does not contain `macos12`
3. `depends_on macos: :ventura`
4. no `auto_updates` stanza
5. `livecheck` + `github_latest`
6. `zap` names `minion-watch` and `Logs/Minion`
7. `arch` intel value is `x64`

That pin is **not** the brew-skip red. The brew skip is E82 case 12: `cd tray && node --test app-update.test.mjs` with `packaged: true` and an injected Caskroom `minion/` directory → `check()` does not call the fetcher.

## Coder handoff (T-BREW-CASK, not this spec pass)

Do not edit `tray/**` product JS in the spec pass. When implementing the cask:

| Path | Change |
|---|---|
| `Casks/minion.rb` | New. Shape above. Real sha256 from v0.4.0 (or current latest) GitHub `digest`. |
| `tray/packaging.test.mjs` | The pin in "The test that fails today". |
| `README.md` Install | `brew tap snowcreeksoftware/minion` then `brew install --cask minion`. Unsigned Open Anyway already there. |

Do not open a Homebrew/homebrew-cask PR. Do not `npm i`. Do not change `identity`. Do not add A# (that is `/qa`). Do not add F#.

### Out of scope

`minion@12` cask. `homebrew/core` formula. MAS. Linux cask. Sparkle. Stripping quarantine. Autobump CI for Phase 1. Transfer of `shaunsauve/minion`.

## Design decisions

| Decision | Why | Rejected |
|----------|-----|----------|
| Org tap `snowcreeksoftware/homebrew-minion`; recipe also in this repo | Short `brew tap snowcreeksoftware/minion`. Public GitHub is `snowcreeksoftware/minion`; site is snowcreeksoftware.com/minion. Pattern: name the instance (`_patterns/deployment-group.md`) — this cask is the 13+ GitHub DMG, not "the Minion download". | Two-arg tap of this product repo. Transferring `shaunsauve/minion`. `tray/packaging/homebrew/` (tap would not see it). |
| Omit `auto_updates` | Policy is brew upgrade. Homebrew only documents `auto_updates true`. `true` would skip `brew upgrade` and fight U13. | `auto_updates true`; writing `auto_updates false` (not a cookbook value) |
| Personal tap while unsigned; official PR only after notarize | `homebrew/cask` Gatekeeper audit. E53 cancelled SIGN; Phase 2 reopens SIGN for default 13+ only. | Unsigned official PR; MAS; pinning everyone to 43 |
| Zap minion-watch + Logs/Minion + Application Support/Minion; not iahp-usage | Epic named watch + logs. Names spec moves release data to Application Support/Minion. Shared `iahp-usage` still belongs to checkouts. | Zapping `~/.config/iahp-usage`; zapping keychain |

## Proposed, not built

`minion@12` · `homebrew/core` · Linux · autobump workflow · retiring the org tap after Phase 2 merge · custom Homebrew prefix in E82 detection.
