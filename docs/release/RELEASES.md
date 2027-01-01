# Releasing Minion — the requirements and the order

*What a release is, what must be true before one goes out, and the order the pieces are cut in.
Written after the 0.5.0 release (2026-12-31), from what that release actually measured.*

*This is Minion's copy of the protocol. The library owns the general one — the initiative
is `T-RELEASE-SKILL` in `~/src/iahp/docs/TODO.md` — and this file is what Minion needs:
its own repositories, its own cask, its own Chocolatey package, its own naming.*

## The shape of a release

| Piece | Where it lives | Who reads it |
|---|---|---|
| The source of the release | a **branch** in `shaunsauve/minion` (the working GitHub), tagged `v<version>` | anyone cloning the working repo |
| The published snapshot | `snowcreeksoftware/minion` (the org repo): `main` reset to the release tag, and a release with the assets | the website, the Homebrew cask, the Chocolatey package |
| The assets | the release in **both** repos | the site, the cask, the package |
| The download links | `https://github.com/snowcreeksoftware/minion/releases/download/v<version>/…` | the site, the cask, the package |
| The package sources | `chocolatey/` in this repo, pushed to `snowcreeksoftware/chocolatey-minion` | the package repo |

**The org repo is a mirror, not the source.** Its `main` is force-reset to the latest release's
tag by `.github/workflows/mirror-release.yml` (hourly, and on demand). Everything the public
sees — the site, the cask, the package — points at the **org** repo, so a release is only real
once the org repo has the tag and the release.

## What must be true before a release goes out

1. **The version is bumped** in `tray/package.json` (and `package-lock.json`), and it is the
   version in the artifact names: `Minion-<version>-<arch>.dmg`.
2. **The tree the release is cut from is the product being released, and it is the trunk.**
   The working repo's `main` and this checkout's `main` were two lineages with no merge base
   (see § The lineage rule); a release cut from either one alone shipped half the 0.5.0 story.
   The fork is fixed first, and the release is cut from the reconciled trunk.
3. **The released tree carries no `.github/`.** The mirror's token cannot push a tag that adds a
   workflow file ("refusing to allow a GitHub App to create or update workflow"), so a release
   tree with `.github/workflows/test.yml` in it makes the mirror's tag push fail and the
   release never reaches the org repo. Measured on 0.5.0: the mirror's run failed for exactly
   this reason, and the tag had to be pushed by hand.
4. **Every asset has its checksum recorded** — the cask's two `sha256` lines and the Chocolatey
   package's `tools/VERIFICATION.txt` — and both are the checksums of the *published* assets
   (`gh release view <tag> --json assets -q '.assets[] | "\(.name) \(.digest)"'`).
5. **The website points at the new version**: the hero's download links and the version line
   under them (`website/pages/index.html`), then `freeloadr push` from the repo root. The
   homepage tile and the more-apps entry live in the `snowcreeksoftware` workspace, not here.
6. **The tap's cask is the new version** (`Casks/minion.rb` in this repo, pushed to
   `snowcreeksoftware/homebrew-minion`), and `brew style Casks/minion.rb` reports no offenses
   (`brew style` wants the `zap` list alphabetical).
7. **The platform package matches the release**: `snowcreeksoftware/chocolatey-minion` holds
   `minion.nuspec` (the version), `tools/chocolateyinstall.ps1` (the release's Windows zip and
   its checksum) and `tools/chocolateyUninstall.ps1`.
8. **The release notes say what a person would notice**, in the shape of the 0.4.0 notes: the
   downloads by name and architecture, the behaviour that changed, and the first-launch caveat
   (the build is unsigned: right-click → Open).
9. **The operator has looked at the build.** The release is not announced until someone has run
   the app that was cut. A smoke run uses the two arguments the app takes, so nothing of the
   operator's is touched: `node tray/start.mjs --data-dir /tmp/minion-smoke --previous ignore`.

## The order

```
1. bump the version                        tray/package.json, tray/package-lock.json
2. cut the release branch                   git switch -c release/<version> <the product tree>
3. build                                   just dist            → the two 13+ DMGs
                                           just dist-macos12    → the two Monterey DMGs
                                           npx electron-builder --win zip --x64   → the Windows zip
4. commit and push the branch               git push <working repo> release/<version>
5. tag and push                            git tag -a v<version> release/<version>; git push <working repo> v<version>
6. release in the WORKING repo             gh release create v<version> --repo shaunsauve/minion --title "Minion <version>" --notes-file <notes> <assets>
7. mirror                                  gh workflow run mirror-release.yml --repo snowcreeksoftware/minion
   (or: push the tag to the org repo by hand, then create the same release there)
8. the cask                                 update Casks/minion.rb (version + checksums), brew style, push to the tap
9. the website                              update the download links and the version line, freeloadr push
10. the package                             update chocolatey/ (version, url, checksum), push to the package repo
11. verify                                  every asset URL returns 200; the site serves the new links;
                                           the cask's checksums equal the release's digests
```

Step 7 has two ways out because of requirement 3. The mirror does all three jobs (reset `main`,
push the tag, create the release); when the released tree carries a workflow file, its token
cannot push the tag, and the tag and the release have to be done by hand:

```
git push https://github.com/snowcreeksoftware/minion.git v<version>
gh release create v<version> --repo snowcreeksoftware/minion --title "Minion <version>" --notes-file <notes> <assets>
```

## The tag is the source of every distribution

**Every release is a tag, and the tag names the exact code that shipped.** Nothing
downloads from a branch, and nothing is built from a tree the tag does not name.

- The release's tag is `v<version>` in the working repo (`shaunsauve/minion`). It points at
  the commit whose tree is the product that shipped.
- Every distribution reads that tag: the org repo's release (which the mirror makes from the
  tag), the website's download links, the Homebrew cask's URL, the Chocolatey package's URL,
  and the in-app updater's check.
- **The assets are built from the tagged tree.** A release whose assets were built from
  different code is not that release: re-cutting a tag means rebuilding every asset and
  replacing it (`gh release upload --clobber`), and the cask's checksums change with it.
- **The tag moves only with the assets.** Moving a tag without rebuilding the assets leaves
  the source and the distributions disagreeing, which is the one thing this rule exists to
  prevent.

## The lineage rule

The release is cut from a **branch** that says which product shipped. `main` is whatever the
working sessions are using, and on 2026-12-31 those sessions were on two lineages with no
merge base: this checkout's `main` carried the 0.5.0 features (the updater, the tap, the ship
list), and the working repo's `main` carried a month of product work that had never reached a
release (the accounts-and-history change, the Windows fixes). A release from either one alone
would have shipped half the 0.5.0 story.

**So: the release branch is the record of what shipped, and the tag points at it.** The org
repo's `main` follows the tag, and the public never sees the working sessions' `main`.

**One lineage, though.** The two lineages were reconciled on 2026-12-31 (`unify/0.5.0`): the
released product, plus the operator's later work — the data in `~/.minion`, the one-time offer
for an older install, and the Windows fixes — carried over. The working repo's `main` is that
lineage now. **A release is cut from the trunk, not from a side branch that will drift:** if the
sessions are working on two lineages, the fork is fixed first, and the fix is its own commit
with its own reason.

## What a release does not do

- It does not cut `main`, and it does not merge the working sessions' branches into it.
- It does not notarize. The build is ad-hoc signed (`identity: "-"`), so the first launch asks
  for "Open Anyway" once per version, and the official `Homebrew/homebrew-cask` PR waits for a
  Developer ID (E83 phase 2).
- It does not publish to `chocolatey/chocolatey-packages`. That is a pull request to a
  third-party repository, and it waits until the package has been installed on a Windows machine
  at least once.
- It does not run the unit suites unless the operator has said they may run (asked 2026-12-27,
  still unanswered). The release's own checks are the build, the asset digests and the URLs.

## The traps this file exists for

- **The mirror's token cannot push a tag that adds a workflow file.** Requirement 3. Measured:
  `! [remote rejected] v0.5.0 -> v0.5.0 (refusing to allow a GitHub App to create or update
  workflow .github/workflows/test.yml without workflows permission)`.
- **`workflows: write` is not a valid `permissions:` key**, so it cannot be granted that way.
  The error is `Unexpected value 'workflows' (Line: 10, Col: 3)`.
- **The cask's `zap` list must be alphabetical** (`brew style`), or the tap carries an offense.
- **The package's icon path is `minion_icon.png`**, not `minion-icon.png` (404 otherwise).
- **The site's deploy is `freeloadr push` from the repo root**, and the CLI is at
  `~/src/freeloadr/freeloadr` (it finds `deploy.conf` beside its own binary).
- **The org repo's release is what the cask and the site point at**, so a release in the working
  repo alone is invisible to the people who click the links.
