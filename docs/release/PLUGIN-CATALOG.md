> **Amended 2026-12-12:** the catalog lives in its own public repo, `shaunsauve/minion-plugins`; `catalog/` below means that repo's root. Archives are `.tgz` only.
> **2026-12-13:** `shaunsauve/minion-plugins` exists (private until the operator makes it public), checked out at `~/src/minion-plugins`, seeded with the three first-party entries, READMEs and icons. The website copy under `website/pages/plugins/` is gitignored here.

# The Minion plugin catalog: listing a plugin, and publishing the list

The rules this follows are in `docs/specs/minion-plugins.md`, **Catalog** (CT1–CT13). In short: the list of plugins Minion can browse is `catalog/catalog.json` in this repository; it is published to `https://snowcreeksoftware.com/minion/plugins/catalog.json`, which is the only address the app reads; each plugin's package lives in its author's own GitHub release; an entry pins one version and the sha256 of its package, so every new version is a new reviewed pull request.

## Layout
```
catalog/
  catalog.json            the list (schema 1), entries sorted by id
  <id>/README.md          shown in the app's detail view, as text (CT11)
  <id>/icon.png           128×128 PNG, at most 64 KB; no SVG
```
Published as `/minion/plugins/catalog.json`, `/minion/plugins/<id>/README.md`, `/minion/plugins/<id>/icon.png`.

## For a plugin author

Start from `shaunsauve/minion-plugin-template` (a GitHub template repo, checkout `~/src/minion-plugin-template`): an example plugin, a test with a stand-in `minion` object, `scripts/pack.mjs` (checks, packs, prints the sha256 and catalog entry) and a release workflow that does steps 2–3 on a `v*` tag. The steps below are what it automates.

### 1. Build the plugin folder
- A folder whose `package.json` has a `minion` key (spec, **The manifest**): `id` equal to the folder name, `apiVersion`, `permissions`, `main`, and `version`.
- Everything it needs is inside it. Minion never runs `npm install`: bundle your code (for example with esbuild into one `index.mjs`) or include the production `node_modules` you need.
- No symlinks, no hard links, no files outside the folder. Minion refuses an archive with any of them (CT5).
- Try it first with Plugins → Installed → "Developer: install from folder…" on the exact folder you are about to pack.

### 2. Pack it
From the folder's parent:
```sh
tar -czf standup-1.2.0.tgz --exclude .git --exclude '.DS_Store' standup
shasum -a 256 standup-1.2.0.tgz
```
Only `.tgz` is accepted. The archive may hold the folder itself or just its contents. Limits: 50 MB packed, 200 MB unpacked, 5,000 entries.

### 3. Release it
Attach the archive to a GitHub release in your plugin's own repository, tagged with the version:
```sh
gh release create v1.2.0 standup-1.2.0.tgz --title "standup 1.2.0"
```
**Never replace an asset once its hash is in the catalog.** Minion checks the sha256 on every install, so a replaced asset stops installing for everyone. New bytes mean a new version and a new pull request.

### 4. Open the pull request
Against `shaunsauve/minion-plugins`, changing only `catalog.json` (your one entry) and `<id>/`:
```json
{ "id": "standup", "name": "Standup", "author": "Jane Doe",
  "description": "Each morning, lists what your agents changed yesterday, per project.",
  "homepage": "https://github.com/janedoe/minion-standup", "version": "1.2.0", "firstParty": false,
  "minAppVersion": "0.2.0", "apiVersion": 1,
  "permissions": { "projects": "read", "notify": true },
  "url": "https://github.com/janedoe/minion-standup/releases/download/v1.2.0/standup-1.2.0.tgz",
  "sha256": "<the 64 hex characters from shasum>" }
```
- `permissions` must be exactly your manifest's, or Minion refuses the install (CT7).
- `description` is one sentence, at most 200 characters. If the plugin talks to any network service, say so there: the permission vocabulary has no network entry, so the description is where a user learns it.
- The README is drawn as plain text with simple markdown (headings, lists, code, emphasis). HTML is shown as text and images are not loaded.
- An update is the same pull request with `version`, `url` and `sha256` changed, plus the README if it changed. If the permissions change, say so in the PR: users will be asked to agree again.

## For the reviewer
For each new or changed entry, before approving:
1. Download `url` and check `shasum -a 256` equals `sha256`.
2. List the archive (`tar -tzvf`): only regular files and directories, no `..`, no absolute paths, no links.
3. Unpack it into an empty scratch folder and compare its `package.json` `minion.id`, `version` and `minion.permissions` with the entry.
4. Read the code: `main` and everything it imports that is not a widely used library. For vendored libraries, check they match a published version. Look for network calls, writes outside `minion.dataDir`, `child_process` used around `minion.exec`, and anything the description does not mention.
5. Install it in developer mode from the unpacked folder, consent, and use it once.
6. Check the README and icon follow the rules above, and that the PR touches nothing but this plugin's entry and folder.

Approval means "we read this exact package and it does what it says". It does not mean it is safe in every way, and the app says so (CT13).

## For the operator: landing and publishing

### Landing a merged entry
The public repository is regenerated from the private one on every export (a fresh one-commit tree), so a PR merged on the public side would be lost at the next export. Land it in the private repository instead:
1. Review on the public PR as above and approve there.
2. Review and merge the PR on `shaunsauve/minion-plugins` (it must touch only `catalog.json` and `<id>/`).
3. Export and push the public repository as usual; then close the PR with a comment naming the commit.

### Publishing the list to the website
`website/pages/` is published to `https://snowcreeksoftware.com/minion/` by the site's publish tool (the operator's publishing notes beside `website/pages/` describe it). The catalog goes up as a copy:
1. Check the catalog: valid JSON, `schema: 1`, ids unique and sorted, and every non-first-party entry's `url` downloads to its `sha256` (reviewer steps 1–3 again, for every changed entry since the last publish).
2. Copy `catalog/catalog.json` to `website/pages/plugins/catalog.json`, and each `catalog/<id>/` to `website/pages/plugins/<id>/`. Delete any `website/pages/plugins/<id>/` whose id is no longer listed.
3. Set `updated` in the published copy to the current UTC time.
4. Publish the site as usual. Only files under `website/pages/` are uploaded.
5. Confirm: `curl -s https://snowcreeksoftware.com/minion/plugins/catalog.json | shasum -a 256` equals `shasum -a 256 website/pages/plugins/catalog.json`. Then open Plugins → Browse in Minion and check the new entry appears and installs.

The copy under `website/pages/plugins/` is not a second source: edit `catalog/` only. A `just catalog-publish` recipe for steps 1–3 and a `.gitignore` entry for the copy are follow-ups, not built yet.

### Removing a listing
Delete the entry and its folder in a commit, then publish. Installed copies keep running and show "No longer in the catalog" (CT10). Minion cannot switch off an installed plugin remotely in v1; that needs the signed catalog with a revocation list, which is Proposed.
