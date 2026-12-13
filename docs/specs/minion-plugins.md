# Minion plugins: a framework, and three plugins that ship with it (PLUG-0)

**What this is.** How a feature can be added to Minion as one folder that brings everything it needs (its code, its page, its glance rows, its menu items, its settings, its data) without anyone editing `main.mjs`, `app.html` or `app-preload.cjs`. Then three first plugins built on it: **agents** (what agent CLIs are running on this Mac right now), **browser** (which browser profiles are open on which AI sites, and where the operator is signed in), and **scheduler** (run an agent on a project with a fixed prompt, on a timetable). Design only. It builds on `docs/specs/minion-hub.md` (the socket, `records.mjs`, the native host, H4–H13) and `docs/specs/minion-history.md` (session logs). **seen** means read in this repo or on this Mac on 2026-12-12. **unverified** means nobody has checked it.

**Asked (operator).** *"I'd like to create a plugin framework for minion such that the functionality is completely self contained. I'd like it to be inspired by the pi project or other very popular similar projects. The two use cases I would offer is 1. a plugin that tracks active agents on the local computer 2. a plugin that works in conjunction with browser extensions to track tabs, profiles. and authenticated sessions"*, then *"a third use case is a scheduler that can invoke agents on configured projects with predefined prompts at scheduled intervals or dates"*.

**Decided by pm before design** (not re-opened here): plugins run out of process, one Electron `utilityProcess` each, behind an RPC proxy; plugin pages render in their own sandboxed view with one generic bridge; bundled plugins in `tray/plugins/<id>/`, user plugins in `<userData>/plugins/<id>/`, installed from a local path or a tag-pinned git URL, no registry (superseded 2026-12-12 by PLUG-0b: a reviewed catalog is the v1 install path, see **Catalog**); the v1 contributions are the six listed under Contributions; `agents` and `browser` ship on, `scheduler` ships off; schedules live in the plugin's data dir; existing features are not ported in this work.

**Where the idea comes from.** pi (`badlogic/pi-mono`, the coding agent's extensions): an extension is a folder with `index.ts` or a `package.json` naming it; it is found by location (`~/.pi/agent/extensions/`, a project's `.pi/extensions/`); it exports one factory `export default function (pi) {}`; everything it registers returns an unsubscribe; it starts timers on `session_start` and cleans up on `session_shutdown`; `/reload` re-reads them. We take that shape. We do **not** take pi's trust model (extensions run inside the agent with full access) or its 40-plus events. From VS Code and Raycast we take **declarative contributions** (the host can draw a menu item or a settings form from the manifest without running plugin code) and **activation events** (a plugin's code starts only when something it declared happens).

**Today.** There is no plugin code. `tray/main.mjs` is 1,005 lines with 71 `ipcMain` handlers named `app-<feature>-<verb>`, each mirrored by hand in `tray/app-preload.cjs` (seen). A Settings topic is hard-wired in five places in `tray/app.html`: the `TOPICS` list (line 1598), `TOPIC_PANE`, `markTopic`, `selectTopic` and the pane's own HTML (seen). The tray's right-click menu is four fixed items (main.mjs 995, seen). The glance and card draw `glanceRows` (refresh.mjs 26) and have no slot for anything else. Background work uses `worker_threads` (`projects/worker.mjs`, `skills/worker.mjs`, seen); `utilityProcess`, `powerMonitor`, `WebContentsView` and `protocol.handle` appear nowhere in `tray/` (seen). Electron is `^45.2.1` (seen), which has all four.

## The promises
1. A plugin is one folder. Adding, removing or disabling it changes nothing else in Minion's code or files.
2. A plugin that crashes, hangs or loops forever cannot freeze the tray, the glance or the app window.
3. Before a plugin runs for the first time, the operator sees what it asks to do, in words, and says yes. A new version that asks for more asks again.
4. Turning a plugin off removes everything it added (sidebar entry, glance rows, menu items, hub routes, child processes) at once, and nothing it wrote outside its own data folder.
5. The three first plugins work as described below with no setup beyond enabling them (and installing extension v0.3 for **browser**).
6. Minion says honestly what a plugin can do: permissions are **consent, not a sandbox**. A plugin is Node code running as the operator.
7. A plugin from the catalog is byte-for-byte the package that was reviewed when it was listed, or it is not installed. Minion says plainly that review is all the catalog offers.

## Framework rules that must always hold
- **P1. One folder, one manifest.** A plugin is a folder whose `package.json` has a `minion` key. The folder name is the plugin id, `[a-z][a-z0-9-]{1,31}`, and must equal `minion.id`. A bundled id wins over a user plugin with the same id, which is listed as "shadowed" and never runs.
- **P2. Found by location only.** Minion looks in `tray/plugins/*/` (bundled) then `<userData>/plugins/*/` (user; `<userData>` is `~/Library/Application Support/minion-watch`), one level deep. Nothing else is scanned. "Reload plugins" in Settings repeats the scan; there is no file watcher.
- **P3. Validated before listed as runnable.** A manifest that fails the schema (unknown contribution, bad id, `apiVersion` outside what this Minion supports, missing `main`, a permission not in the vocabulary) is listed with its reason and cannot be enabled. Validation reads JSON only and runs no plugin code.
- **P4. One process per plugin.** An enabled plugin runs in its own `utilityProcess` started from `tray/plugins/shim.mjs`, which imports the plugin's `main` and calls its default-export factory with the `minion` object. Everything the plugin calls on `minion` is a message over a `MessagePort`. No plugin code runs in the main process or in any renderer except its own page (P10).
- **P5. Everything returns a disposable, and the host keeps the list.** Each registration (`on`, `handle`, `commands.register`, `hub.onRecord`, `exec`) is recorded by the **host**, keyed by plugin id. When the process exits, for any reason, the host removes them all, kills the plugin's `exec` children, and clears its glance section and menu items. Cleanup never depends on the plugin's own code running.
- **P6. Data stays in its folder.** Each plugin gets `<userData>/plugin-data/<id>/` (0700), named `minion.dataDir`. Code (`plugins/<id>`) and data (`plugin-data/<id>`) are separate folders, so updating or reinstalling a plugin keeps its data, and "Remove data" is its own button. A plugin writes nowhere else except through a host call its permissions allow. For bundled plugins this is checked by a test (below); for user plugins it is a promise the plugin makes, not one Minion can enforce (promise 6).
- **P7. Consent per version.** Enabling shows the manifest's `permissions` in words ("Run these programs: claude, grok", "Read your projects list"). Consent is stored in `<userData>/plugins.json` as `{id, version, permsHash, enabled}`. When a newer version's permission set differs, the plugin is disabled with "asks for new permissions" until the operator says yes again. The host refuses any `minion` call whose permission is not consented (`permission denied: exec`), whatever the plugin's code tries.
- **P8. Supervised.** Start: the factory must return (or its promise settle) within 10 s. Heartbeat: the host pings every 15 s and the shim answers from the plugin's own event loop, so a busy loop misses it; three missed pings (45 s) is a hang, and the process is killed. A crash or a hang restarts after 1 s, 5 s, 30 s, 2 min, 10 min. Five exits within 10 minutes stops it as "Stopped: crashed 5 times in 10 minutes" until the operator presses Restart. Stop: the host emits `stop`, waits up to 5 s, then kills.
- **P9. Calls time out, they do not wait.** Every call across the port (page → plugin, command, menu click) has a 10 s deadline and fails with "the plugin did not answer" rather than blocking its caller. The host never `await`s a plugin on the path of a refresh round, the glance, or a menu opening; it draws the last value the plugin pushed.
- **P10. A plugin page is a separate, sandboxed web page.** A topic page is the plugin's `page.html`, shown in a `WebContentsView` laid over the app window's content area, with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, loaded from `minion-plugin://<id>/` (a `protocol.handle` that serves files from that plugin's folder only, CSP `default-src 'self'; connect-src 'none'`). Its one preload, `tray/plugins/page-preload.cjs`, exposes `window.minion.call(method, ...args)` → IPC channel `plugin:<id>:<method>` → that plugin's `handle(method)`, and `window.minion.on(topic, fn)` for its `ui.post` messages. `app-preload.cjs` is never edited for a plugin. Theme tokens come from `minion-plugin://_host/tokens.css`.
- **P11. Contributions drawn by the host are text.** Glance rows, menu items, the preferences form and notification text are drawn by Minion from data, with `textContent`, never HTML from a plugin. Limits: a glance section is a title and at most 50 rows (8 until 2026-12-13; a rows tab lists them all up to 2/3 of the screen's height, then scrolls); a plugin adds at most 6 menu items; a notification body is at most 200 characters.
  - *Amendment 2026-12-13, popover tabs.* The popover is usage only unless the operator opts a plugin in: Settings → Plugins has a per-plugin **Show in popover** switch (off by default; stored as `showInPopover` in `plugins.json` beside consent) for plugins whose manifest has `contributes.glance`. Each opted-in, running plugin with rows adds a tab (label: the glance title, else the plugin title) after **Usage**; the tab row appears only with two or more pages, an open lands on the last tab picked (remembered across restarts; Usage when that tab is gone — amended 2026-12-13, was "every open lands on Usage"), ⌘1-⌘9 and Left/Right switch tabs. A plugin tab ends with **More…**, which opens that plugin's page in the main window — omitted when any of its rows has `open` (2026-12-13), since the rows already go there. A stopped or disabled plugin's tab disappears.
  - *Amendment 2026-12-13, one tab contract.* The popover's tabs come from one registry (`tray/glance/tabs.mjs`): `register({id, title, order, kind, source})` returns a dispose, and the popover draws its tab row from `list()` alone. **Usage is a built-in tab provider on the same contract** (`tray/usage/glance-tab.mjs`, order 0, kind `usage`, the rich renderer): it registers itself but still runs in the main process, because it reads credentials and calls vendor APIs, which a plugin process must not touch. A plugin's tab is kind `rows`, registered by main for each opted-in plugin with rows. Channels: `glance-tabs` (the list), `glance-rows` (Usage's own), `glance-tab-content` `{id, rows}` (rows tabs; replaces `glance-sections`). The tab row is hidden when the list has one entry.
- **P12. Hub kinds stay under the hub's rules.** A plugin may declare hub kinds, named `<id>.<word>`, door `ext` only. The hub refuses a plugin kind exactly as it refuses a built-in one: H5 size and rate limits, H7 secret checks **and** the `@`-address check (always on for plugin kinds), H6 time. A record that passes is appended nowhere by the hub; it is handed to the owning plugin's `hub.onRecord`. A plugin kind from a disabled plugin is refused with "no plugin takes <kind>".
- **P13. A small API.** The `minion` object below is the whole surface. Adding an event or a method is a spec change, not a convenience.

## The manifest
```json
{
  "name": "minion-scheduler", "version": "1.0.0", "type": "module", "main": "index.mjs",
  "minion": {
    "id": "scheduler", "apiVersion": 1, "title": "Scheduler",
    "description": "Runs an agent on a project with a fixed prompt, on a timetable.",
    "defaultEnabled": false,
    "activation": ["onStartup"],
    "permissions": { "exec": ["claude", "grok"], "projects": "read", "accounts": "read", "notify": true },
    "contributes": {
      "topic": { "label": "Scheduler", "icon": "icon.svg", "color": "#5856d6", "page": "page.html" },
      "glance": { "title": "Scheduled" },
      "menu": [{ "command": "scheduler.runNext", "title": "Run next schedule now" }],
      "commands": [{ "id": "scheduler.runNext", "title": "Run next schedule now" }],
      "preferences": [
        { "id": "graceHours", "type": "number", "title": "Run a missed schedule if Minion wakes within", "unit": "hours", "default": 2, "min": 0, "max": 24 },
        { "id": "keepRuns", "type": "number", "title": "Keep logs of the last", "unit": "runs per schedule", "default": 20, "min": 1, "max": 200 }
      ],
      "hubKinds": []
    }
  }
}
```
- `activation`: `onStartup`, `onPageOpen`, `onGlanceOpen`, `onCommand:<id>`, `onHubRecord:<kind>`. Until one happens the plugin is listed as "Enabled, idle" and no process exists. The host can still draw its sidebar entry, menu items and preference form from the manifest.
- `permissions` vocabulary (v1): `exec: [program names]`, `projects: "read"`, `accounts: "read"`, `notify: true`, `processes: "read"` (lets `exec` run `ps` and `lsof` only, with fixed arguments), `files: { "read": [paths under ~] }` (shown as a list; consent only, P6).
- `preferences` types: `string`, `number`, `boolean`, `choice` (`options`), `time` (`HH:MM`). The host draws the form at the top of the plugin's page area and stores values in `plugin-data/<id>/prefs.json`.

## The `minion` API (apiVersion 1)
| Call | Does | Needs |
|---|---|---|
| `minion.id`, `.version`, `.dataDir` | Facts | — |
| `on(event, fn)` → dispose | Subscribe to one of the events below | — |
| `handle(method, fn)` → dispose | Answer `window.minion.call(method)` from its own page | `topic` |
| `ui.post(topic, data)` | Push data to its open page | `topic` |
| `ui.setGlance({rows:[{icon?, label, value?, level?, meter?}]})` | Replace its glance section (P11). *Amendment 2026-12-13:* `meter` (number 0-100, clamped; non-numbers dropped) draws a thin bar under the row, coloured by `level`. *Amendment 2026-12-13 (2):* `spark` (up to 24 numbers 0-100, newest last; non-numbers become 0) draws a thin line under the row in the account card's sparkline style, on a fixed 24-point axis ending at a "now" tick (fewer points start part way across); `open` (a plain id, `[A-Za-z0-9_.:-]{1,64}`) makes the row a button that opens the plugin's page with `#<open>` as its location hash. A row with either draws like a Usage account row (status dot from `level`, name, chevron, strip and value). Popover rows show no hover hint. `icon` (a provider id, `[a-z0-9-]{1,24}`) is drawn as Minion's own icon file for that provider in place of the dot, coloured by `level`; an unknown id draws nothing. `status` (`working` or `idle`) draws the popover's own glyph before the value: a green pulse, or a small "Zzz"; Agents sends it and keeps only the idle minutes, sub-agent count and "stale" as the value | `glance` |
| `ui.setMenu([{command, title, enabled?}])` | Replace its menu items (P11) | `menu` |
| `commands.register(id, fn)` → dispose | Run when its menu item or command fires | `commands` |
| `prefs.get()` | Current preference values | — |
| `store.get(key)`, `store.set(key, value)` | JSON in `dataDir/store.json`, atomic (tmp then rename) | — |
| `notify({title, body, open?})` | macOS notification through `showNote`; a click opens its page | `notify` |
| `exec(cmd, args, {cwd, env, timeoutMs})` → `{pid, onOutput, onExit, kill}` | Spawn without a shell, in its own process group, owned by the host (P5) | `exec` lists `cmd` |
| `projects.list()` | `[{id, name, path}]` from `projects.json` | `projects` |
| `accounts.list()` | `[{id, provider, name, launchEnv}]`; `launchEnv` is `{CLAUDE_CONFIG_DIR: home}` etc., or `{}` for a default login. Never a token or key | `accounts` |
| `hub.onRecord(kind, fn)` → dispose | Receive accepted records of its own kinds (P12) | `hubKinds` |
| `hub.answer(kind, fn)` → dispose | Answer the hub's read of its own kind (`queryRecords`, MCP `records`); 2 s budget (BR7) | `hubKinds` |
| `log(...args)` | One line to the main-process log, prefixed `[plugin <id>]` | — |

**Events (9).** `start` (after the factory returns; start timers here, not in the factory), `stop` (5 s to clean up), `sleep` and `wake` (from `powerMonitor` `suspend` / `resume`), `prefs` (values changed), `pageOpen` / `pageClose` (its page shown or hidden), `glanceOpen` / `glanceClose`.

## Lifecycle
1. **Discover** (P2) at start and on Reload. 2. **Validate** (P3). 3. **Enable**: bundled `defaultEnabled: true` plugins are enabled on first run with their consent recorded (they are part of Minion); every other enable goes through the consent sheet (P7). 4. **Activate** on its first activation event: start the process, send `init` over the port, call the factory, wait for it (P8), emit `start`. 5. **Run**, supervised (P8, P9). 6. **Deactivate** on disable, quit or Reload: `stop`, 5 s, kill, dispose all (P5). 7. **Crash or hang**: dispose all, back off, restart, or stop after five (P8). The Settings **Plugins** topic (built in, not a plugin) lists each plugin with its state: Running, Enabled idle, Disabled, Stopped (reason), Invalid (reason), Shadowed.

**Install.** Two ways, both ending in the same copy (`tray/plugins/install.mjs` `installFromDir`) into `<userData>/plugins/<id>/`, and both leaving the plugin Disabled until consented (P7):
- **From the catalog** (the normal way, v1, PLUG-0b): Plugins → Browse → Install. The steps and their rules are CT5–CT7 below.
- **From a folder** (developer mode): Plugins → Installed → "Developer: install from folder…". The plugin is labelled **Unreviewed** for as long as it is installed (CT12).
No `npm install` is ever run and nothing executes during install; a plugin ships its dependencies inside its package. (Before PLUG-0b this said "local folder only, no URL install": pm, 2026-12-12. The catalog changes that because each listed package is reviewed and pinned by its sha256; an arbitrary URL is still not accepted.)

## Catalog (PLUG-0b)
**Asked (operator).** *"The plugins I'd like to be browseable via a remote repository, sort of like the obsidian model. I'd like to host those plugins on snowcreeksoftware/minion/extensions or whatever endpoint and naming convention seems best."*

**The model, from Obsidian.** Obsidian keeps one list, `community-plugins.json` in `obsidianmd/obsidian-releases` (id, name, author, description, repo), changed only by a reviewed pull request; each plugin is its own GitHub repo; the app downloads `manifest.json` and `main.js` from that repo's latest release; an in-app browser searches, shows the readme, installs, enables and updates. We keep the list, the review-by-PR, the author-hosted releases and the in-app browser. We change one thing: Obsidian trusts whatever the repo's **latest** release is at download time, so a plugin reviewed once can ship anything later. Our entry pins **one version and the sha256 of its package**, so every new version is a new PR (CT13).

**Names and places** (decided by pm; the folder name chosen here).
| What | Where |
|---|---|
| Source of truth | Its own public repo `shaunsauve/minion-plugins` (like Obsidian's `obsidian-releases`): `catalog.json`, `<id>/README.md`, `<id>/icon.png`. Listing = a merged PR there. Kept out of `shaunsauve/minion` because that repo is rebuilt from the private one at each export, which would drop a merged PR (pm, 2026-12-12). |
| Published copy (the only URL the app knows) | `https://snowcreeksoftware.com/minion/plugins/catalog.json`, `…/minion/plugins/<id>/README.md`, `…/minion/plugins/<id>/icon.png` |
| Packages | hosted by each author, normally a GitHub release asset; never copied to our site |
| How to list one, how to publish | `docs/release/PLUGIN-CATALOG.md` |

Why `catalog/` and not `plugins/`: this spec already uses `plugins/<id>` for **code** (`tray/plugins/<id>/` bundled, `<userData>/plugins/<id>/` installed, P2, P6). A root `plugins/` holding only READMEs and a JSON list, beside a `tray/plugins/` holding code, is where a contributor would put a plugin's code by mistake. The user-facing word stays **plugins** (the URL, the UI); "extension" stays the browser extension's.

Why "plugins" in the URL and not "extensions" (pm): Minion already ships a browser **extension**; two things called extensions would be confused in every support conversation. The stable domain survives the repo moving or being renamed.

**`catalog.json`** (schema 1):
```json
{
  "schema": 1,
  "updated": "2026-12-12T18:00:00Z",
  "plugins": [
    { "id": "scheduler", "name": "Scheduler", "author": "Snow Creek Software",
      "description": "Runs an agent on a project with a fixed prompt, on a timetable.",
      "homepage": "https://github.com/shaunsauve/minion", "version": "1.0.0", "firstParty": true,
      "minAppVersion": "0.2.0", "apiVersion": 1,
      "permissions": { "exec": ["claude", "grok"], "projects": "read", "accounts": "read", "notify": true },
      "url": null, "sha256": null },
    { "id": "standup", "name": "Standup", "author": "Jane Doe",
      "description": "Each morning, lists what your agents changed yesterday, per project.",
      "homepage": "https://github.com/janedoe/minion-standup", "version": "1.2.0", "firstParty": false,
      "minAppVersion": "0.2.0", "apiVersion": 1,
      "permissions": { "projects": "read", "notify": true },
      "url": "https://github.com/janedoe/minion-standup/releases/download/v1.2.0/standup-1.2.0.tgz",
      "sha256": "9f2c4e1a7b3d5f60812a4c9e0d7b6a5f3e2d1c0b9a8f7e6d5c4b3a2918070605" }
  ]
}
```
Fields: `id` (P1 pattern, unique in the file), `name` (≤ 40), `author` (≤ 60), `description` (≤ 200, one sentence), `homepage` (https), `version` (semver, equals the package's `package.json` version), `firstParty`, `minAppVersion` (semver), `apiVersion` (integer), `permissions` (the P7 vocabulary, equal to the package manifest's), `url` (https, ends `.tgz` or `.zip`; `null` for first-party) and `sha256` (64 lowercase hex of the package bytes; `null` for first-party). README and icon are found by id; they are not fields.

**The Plugins topic gets two tabs.** **Installed**: today's list (state, enable, consent, Restart, Remove, Remove data), plus Update and Unreviewed badges and the developer install. **Browse**: a search box (matches name, author, description, id), a list of cards (icon, name, author, description, one chip per permission in words, badge **Built-in**, **Installed**, **Update** or **Needs Minion X**), and a detail view (the card, the README, the homepage as text with an Open button, Install / Update). Footer: the trust line (CT13) and "Catalog as of <date>".

### Catalog rules that must always hold
- **CT1. One catalog, fetched one way.** The host fetches `CATALOG_URL` (a constant, `https://snowcreeksoftware.com/minion/plugins/catalog.json`) over HTTPS with Electron `net` from the main process: 10 s timeout, 1 MB cap, redirects followed only to `https:` on `snowcreeksoftware.com`. The request carries no cookie, no id of this Mac or its plugins, and the user agent `Minion/<version>`. This fetch, README/icon fetches (CT11) and package downloads (CT5) are the only network the plugin framework makes.
- **CT2. Entries are checked one by one.** A catalog whose `schema` is not 1 is not used ("This catalog needs a newer Minion"); the cached one stays. Within schema 1, each entry is checked against the field list above; a bad entry is dropped with one log line naming its id and reason, and the rest show. A non-first-party entry whose id is a bundled id is dropped (it would be Shadowed, P1).
- **CT3. Incompatible is shown, not hidden.** An entry whose `minAppVersion` is above this Minion's version, or whose `apiVersion` this Minion does not speak (manifest.mjs `API_VERSIONS`), shows "Needs Minion <minAppVersion>" with Install disabled.
- **CT4. Refreshed rarely, cached always.** Fetched when Browse opens (unless fetched in the last 5 min) and otherwise at most once per 24 h while Minion runs. The last good catalog is kept in `<userData>/catalog-cache.json` with `fetchedAt`. A failed fetch keeps the cache, and Browse says "Catalog as of 9 Dec (snowcreeksoftware.com did not answer)". No cache and no network: "The catalog could not be reached". Installed plugins never read the catalog to start or run; offline changes nothing about them.
- **CT5. Install is one pipeline; any failed step leaves nothing behind.** (1) Download `url` into `<userData>/plugin-downloads/` (HTTPS only, redirects to any `https:` host allowed because GitHub release assets redirect to a CDN, 60 s, 50 MB cap). (2) The sha256 of the downloaded bytes must equal the entry's, else "The download does not match the catalog" and the file is deleted. (3) Unpack into a fresh temp dir **in process** (`.tgz`: zlib plus a ustar reader; `.zip`: central directory plus `zlib.inflateRawSync`). Only regular files and directories are written; an absolute path, a `..` segment, a symlink, a hard link or a device entry fails the whole unpack; caps 200 MB unpacked and 5,000 entries. If every entry sits under one top-level directory, that directory is the plugin folder. (4) P3 validation of that folder, then id, version and `permsHash(permissions)` must equal the entry's, else refused naming the field ("The package asks for exec: curl, which the catalog does not list"). (5) `installFromDir`. (6) `plugins.json` records `source: {kind: "catalog", url, sha256, version}`. The download and temp dir are removed on every path.
- **CT6. Nothing runs during install.** No `npm install`, no lifecycle scripts, no `tar` or `unzip` binary, no plugin code. Validation reads JSON only (P3). After install the plugin is Disabled, has no process, and waits for the consent sheet (P7).
- **CT7. Permissions are shown before the download and must not change after it.** The card shows the entry's permissions as chips; the package's manifest must declare the same set (CT5 step 4); the consent sheet then shows the same words. A reviewer checks entry and manifest agree when the PR is opened; the app checks it again on every install.
- **CT8. Built-in is the app's word, not the catalog's.** The **Built-in** badge is shown for an id bundled in this copy of Minion (`tray/plugins/<id>/`), whatever `firstParty` says, and such an entry has no Install or Update button (catalog versions of first-party plugins are not downloaded in v1). A `firstParty: true` entry that this Minion does not bundle shows "Comes with Minion <minAppVersion>" and no Install. `firstParty` is otherwise only a label for the website list.
- **CT9. Updates are offered, never applied by themselves.** An installed plugin with `source.kind: "catalog"` whose catalog version is newer (semver) shows **Update** in both tabs. Update runs CT5 steps 1–4 into temp; then the host deactivates the plugin (Lifecycle 6), replaces its code folder (its `plugin-data/<id>` is untouched, P6), and re-runs P7: same `permsHash`, it comes back in its previous state; a different one, it is disabled "asks for new permissions: …". A failed update leaves the old version installed and running. Older catalog versions are never offered (no downgrade). A plugin installed from a folder never shows Update.
- **CT10. Leaving the catalog does not uninstall.** An installed catalog plugin whose id is no longer listed keeps running and shows "No longer in the catalog" on Installed. Minion never removes or disables a plugin because of the catalog in v1 (a revocation list is Proposed).
- **CT11. Remote content is drawn as text.** The README (`…/plugins/<id>/README.md`, ≤ 256 KB, fetched when the detail opens, cached beside the catalog) is drawn by Minion's own small markdown reader into DOM nodes with `textContent`: headings, paragraphs, lists, code blocks, inline code, emphasis. Raw HTML is shown as text; images are not loaded (shown as "[image: alt]"); a link shows its URL and opens only `https:` in the default browser on click. The icon is `icon.png` only (no SVG: it can carry script), ≤ 64 KB, checked for the PNG signature and drawn from a `data:` URL; anything else draws a letter tile.
- **CT12. Unreviewed stays labelled.** A plugin installed from a folder carries **Unreviewed** on Installed and in its consent sheet ("This plugin did not come from the catalog. Nobody but you has looked at it.") for as long as it is installed, including after its id later appears in the catalog.
- **CT13. The trust line says exactly what review buys.** Shown in Browse and on every catalog consent sheet: "Plugins in the catalog were reviewed by Snow Creek Software when listed, and Minion checks that what you download is exactly what was reviewed. A plugin is still a program running as you." What the sha256 and review protect against: an author (or someone holding their GitHub account) replacing the release asset after review; a download corrupted or swapped in transit. What they do not: a plugin that was malicious when reviewed and was not caught; a compromised snowcreeksoftware.com, which can serve any entry with any hash (a signed catalog is Proposed). Because the entry pins a version, every new version of a plugin is a new reviewed PR.

### Catalog scenarios
- **Good: install from Browse.** The operator opens Plugins → Browse, searches "standup", reads its README, sees chips "Read your projects list · Show notifications", presses Install. Seconds later it is on Installed as Disabled; the consent sheet shows the same two lines; Enable starts it.
- **Good: an update with the same permissions.** standup 1.3.0 is merged and published. Next day Installed shows Update; one press replaces the code, keeps its data, and it is running again on 1.3.0 without a new consent sheet.
- **Bad: the asset was swapped after review.** The author re-uploads `standup-1.2.0.tgz` with different bytes. Install fails at step 2, "The download does not match the catalog"; nothing is written under `plugins/`.
- **Bad: the package asks for more than the card said.** The package manifest adds `exec: ["curl"]`. Install fails at step 4 naming `exec: curl`; nothing installed.
- **Bad: a path-escaping archive.** The tgz has `../../.zshrc`. Unpack fails; the temp dir is removed; nothing outside it was written.
- **Bad: an update asks for more.** standup 1.4.0 adds `accounts: "read"`. Update installs the code and leaves it Disabled "asks for new permissions: Read your logins" until the operator agrees.
- **Bad: offline on a plane.** Browse shows the cached list "Catalog as of 9 Dec (snowcreeksoftware.com did not answer)"; Install fails at download with "Could not download standup"; every installed plugin runs as before.
- **Bad: an old Minion.** An entry needs `minAppVersion` 0.4.0 on Minion 0.2.0: the card shows "Needs Minion 0.4.0", Install disabled.

## Plugin: agents (on by default)
**What it shows.** A **Agents** topic listing every agent CLI running on this Mac, newest first: provider icon, project (repo name, or the cwd as `~/…`), login, model, state (**working** / **idle**), running for. Each row opens that agent's details (2026-12-13): folder, login, model, started, last log write, CPU, session id (from the log's file name), log folder, parent, process id, the redacted command, and its sub-agents; Back or Esc returns to the list, and an agent that has ended says so. Glance rows (2026-12-13): no summary line; one row per running agent, all of them ("None running" when there are none; " · stale" on each row after a failed round); each agent row is the provider icon plus the project name (no tool word), with the worktree's short id after it when the agent runs in a linked git worktree (`minion · a7e7`; the id is the worktree folder name without an `agent-`/`worktree-` prefix, its first 4 characters when hex, else up to 12; the project comes from the main repo the worktree belongs to); each agent row carries a timeline (`spark`): one point per 5-minute slot over the last 2 h from the slot it started in, the slot's average of each round's sample (CPU, at least 15 while working, 0 idle; an unsampled slot is 0) and `open: pid-<pid>`, which opens that agent's details. Manifest permissions: `processes: "read"`, `accounts: "read"`, `projects: "read"`, `files.read: ["~/.claude", "~/.claude-domains", "~/.codex", "~/.grok", "~/.gemini", "<usageRoot>/homes"]`.

- **AG1. Read-only.** It never signals, kills, attaches to or writes to an agent process or its logs in v1. It has no `exec` permission beyond `ps` and `lsof`.
- **AG2. One `ps`, one `lsof` per round.** `ps -U <uid> -o pid=,ppid=,lstart=,pcpu=,comm=,args=` then, for the matched pids only, `lsof -a -d cwd -Fn -p <pid,pid,…>`. Only the operator's own processes. Both have a 5 s timeout; a failed round keeps the last list, marked "as of HH:MM".
- **AG3. What counts as an agent.** `comm` or the first script in `args` is `claude`, `codex`, `gemini` or `grok` (a node-launched CLI shows `node …/bin/claude`; matching both forms is **unverified** until checked against a real `ps`). A child agent whose parent is also an agent (subagents) is shown nested under it, not as its own row. MiniMax runs as `claude`; it is told apart by the model its session log records.
- **AG4. Matched to a log, never guessed.** For each process, the newest session log under the configured roots (the same roots as `history/logs.mjs` `defaultRoots` plus every `homes/<id>`) whose recorded cwd equals the process cwd and whose first entry is no earlier than the process start minus 10 s. The root gives the login (matched to an account the way `logs.mjs` already does), the log gives the model and session id, and the cwd gives the project (`projects.json` id, by realpath under a project folder). No matching log: the row shows provider and cwd only, with login and model "unknown". Two processes that match the same log: the older process gets it; the other is "unknown".
- **AG5. Working or idle.** **working** when its matched log changed in the last 30 s **or** the process used more than 5% CPU in the round; otherwise **idle** with "idle 12 min" (from the log's mtime). A process with no log uses CPU only.
- **AG6. Cadence.** Every 10 s while its page or the glance is open (`pageOpen` / `glanceOpen`), every 60 s otherwise, paused on `sleep`, one round at once on `wake`. A round never overlaps the previous one.
- **AG7. Nothing leaves the plugin but rows.** No prompt text, no log content, no args beyond the program name and its flags with values replaced by `…` (an agent's args can hold a prompt).

## Plugin: browser (on by default; needs extension v0.3)
**What it shows.** A **Browsers** topic: browser → profile (its label) → that profile's open AI-site tabs (host, title, active) and its signed-in sites ("claude.ai: signed in as Shaun", "grok.com: signed in", "chatgpt.com: signed out", each "as of 14:02"). Manifest: `hubKinds: ["browser.tabs", "browser.signin"]`, `activation: ["onStartup"]`. It replaces the built-in `tabs` kind and `hub/tabs.json`, which no page reads today (seen: only `records.mjs` and its test touch `tabs.json`).

- **BR1. A profile is the extension's install, not the browser.** Extension v0.3 makes 16 random bytes (Crockford base32) on first install and keeps them in `storage.local` as `installId`. Every record carries it in its subject, `profile:<installId>`. So two Chrome profiles are two installs and two entries; today's `ext:chrome` single slot is why one profile overwrites the other. `src` stays `ext:<browser>` from the native host's `--browser` flag (hub H9).
- **BR2. The label lives in Minion.** A new profile shows as "Chrome profile 1"; the operator renames it on the Browsers page. The label is stored in `plugin-data/browser/profiles.json` by `installId` and never sent to the extension. A profile not heard from in 30 days is offered for removal, never removed on its own.
- **BR3. Tabs keep the hub's rules.** `browser.tabs` carries exactly today's `tabs` payload (`sites.json` hosts only, no incognito, ≤ 40, `path` ≤ 200 with no query or fragment, `title` ≤ 120, emails and JWT-shaped titles blanked by the extension) plus nothing. A snapshot replaces that profile's last one in `plugin-data/browser/tabs.json`; there is no tab history. Stale after 15 minutes, as today.
- **BR4. Signed-in is a boolean, and at most a display name.** For each `sites.json` host, when a tab of it finishes loading, the extension runs that site's check in the page (`scripting.executeScript` under the existing host permissions) and sends `browser.signin` `{host, signedIn: true|false, name?}`. `name` is the site's on-screen display name, only when the operator turned on "Show names" for that profile, at most 60 characters, and dropped by the extension if it contains `@`. No cookie, token, account id, email, avatar URL or response body is ever read into the record. The hub refuses one that slips through (P12, H7); note that a payload key containing `session`, `token` or `key` is refused by H7's key check, so the fields are named `signedIn` and `name`.
- **BR5. Signed-in is "as last seen".** With no open tab of a site, its state is the last one seen with its time, never re-checked in the background. There is no fetch to a site's account endpoint for this check.
- **BR6. Per-site checks are data in the extension.** Each check is a small function keyed by host in `extension/signin.js`, reading only visible page state (for example, whether the site's own sign-in button is present). Which element each site exposes is **unverified** for all four sites and is the first thing the build checks in a real browser.
- **BR7. Agents still read tabs.** The MCP `records {kind:"tabs"}` read (hub spec) keeps working: the hub does not know the browser plugin's files: the plugin answers it. A plugin may contribute a hub read for a kind it registered (`minion.hub.answer(kind, fn)`), and `queryRecords {kind:"tabs"}` asks the browser plugin over RPC, one record per profile with `subj: "profile:<id>"`, label included. Plugin disabled, crashed or slow (> 2 s): nothing, not an error.

## Plugin: scheduler (off by default)
**What it shows.** A **Scheduler** topic: the list of schedules (name, project, agent and login, next run, last result), an editor, and each schedule's runs (start, duration, result, its log). A glance section "Next: nightly-review in 3 h". Enabling shows: "Run these programs: claude, grok · Read your projects list · Read your logins (names and folders, never keys) · Show notifications".

**A schedule** (in `plugin-data/scheduler/schedules.json`, atomic writes, 0600):
```json
{ "id": "01JF…", "name": "nightly-review", "enabled": true, "project": "a1b2c3d4e5f6",
  "agent": { "cli": "claude", "account": "k3f9a2c1", "model": "sonnet", "permissionMode": "default" },
  "prompt": "Review yesterday's commits and list risks in docs/REVIEW.md",
  "when": { "kind": "weekly", "days": ["mon","tue","wed","thu","fri"], "time": "07:30" },
  "timeoutMin": 30, "nextRun": "2026-12-14T07:30:00-08:00", "lastRun": { "at": "…", "result": "ok" } }
```
`when.kind` is `interval` (`everyMin` ≥ 15), `daily` (`time`), `weekly` (`days`, `time`) or `dates` (a list of local `YYYY-MM-DDTHH:MM`, each run once).

**Why Minion-side, not in the repo.** The icebox scheduler (`icebox/server/server_schedule.py`) wrote the schedule into the target project beside `.agents.json`, so it travelled with the project. That was right for a server whose schedules were part of a project's workflow. Here a schedule names a **login on this Mac** and spends that login's quota, and it is run by this Minion. In a repo it would be committed and pushed, so a teammate's checkout would carry a schedule naming a login id that means nothing to them, and the icebox needed a lock living outside the repo just to edit the file safely. In the plugin's folder it has one writer, no lock, and goes away with the plugin's data.

- **SC1. The exact command is shown before it can be enabled.** The editor builds the run as data (`{cmd, args, env, cwd}`, as `signInSpec` does) and shows it as one line (`CLAUDE_CONFIG_DIR='…/homes/k3f9a2c1' claude -p '<prompt>' --output-format text --permission-prompts none` in `~/src/iahp`). Enable stays greyed until that preview has been shown for the current values. "Run now" runs the same thing.
- **SC2. Headless command per CLI, as verified from `--help` on 2026-12-12.** The prompt is always one argv element; nothing goes through a shell.

  | CLI | Command | Status |
  |---|---|---|
  | claude | `claude -p <prompt> --output-format text --permission-prompts none [--permission-mode <m>] [--model <m>]`, env `CLAUDE_CONFIG_DIR` | **Supported.** seen: `-p, --print` "Print response and exit"; `--permission-prompts none` "anything that would prompt is denied automatically"; modes `acceptEdits, auto, bypassPermissions, manual, dontAsk, plan` |
  | grok | `grok -p <prompt> --cwd <dir> --output-format plain [--permission-mode <m>] [-m <model>]`, env `GROK_HOME` | **Supported.** seen: `-p, --single` "Single-turn prompt. Prints the response to stdout and exits"; `--output-format` "for headless mode"; same mode list without `manual` |
  | codex | candidate `codex exec <prompt>`, env `CODEX_HOME` | **Unsupported until verified.** `codex exec --help` failed here: the npm package's native binary `codex-darwin-x64/vendor/x86_64-apple-darwin/codex/codex` is missing (ENOENT) |
  | gemini | none recorded | **Unsupported until verified.** `gemini` is not installed on this Mac |
  | minimax | (claude with a MiniMax key) | **Unsupported in v1.** It would need the host to hand a stored key into a plugin process, which `accounts.list` never does |

  An unsupported CLI is shown in the agent picker, disabled, with its reason. Turning one on is a one-row change to this table after its `--help` is read.
- **SC3. The permission mode is the operator's choice, shown in the preview.** Default `default` with prompts denied, so an unattended run cannot do anything that would have asked. `bypassPermissions` is offered only with the warning "this run can change any file and run any command without asking".
- **SC4. Never overlaps itself.** When a schedule comes due while its previous run is still going, the new one is not started and is recorded as `skipped: still running`. Different schedules may run at once (at most 3 at a time; a fourth waits for a slot, up to its grace window).
- **SC5. Next run is computed on the local calendar.** As renewals R1–R2: `daily` and `weekly` use calendar day arithmetic and the local zone, so 07:30 stays 07:30 across a DST change; a time that does not exist that day (02:30 on a spring-forward day) runs at the first minute after the gap. `interval` counts from the previous **scheduled** time, not the previous finish. `nextRun` is written to disk when computed, so a restart does not lose it.
- **SC6. One timer, re-checked.** The plugin keeps one `setTimeout` to the earliest `nextRun`, capped at 60 s, and re-checks due schedules each time it fires and on `wake`. A timer is never trusted across sleep.
- **SC7. Missed runs.** On `start` or `wake`, a schedule whose `nextRun` is in the past runs **once** if now is within `graceHours` (default 2) of it, and is otherwise recorded `missed` with its time. Several missed occurrences of one schedule collapse to one run or one `missed` entry. Then `nextRun` moves to the next future time. A Mac asleep or Minion quit never produces a burst of runs.
- **SC8. Every run is checked before it starts.** The project id must be in `projects.list()` and its folder must exist; the login must be in `accounts.list()`; the CLI must be on `PATH` (resolved once per run, absolute path logged). Any failure records `failed: <reason>` without starting anything, and notifies.
- **SC9. Output is kept, bounded.** stdout and stderr go to `plugin-data/scheduler/runs/<scheduleId>/<startISO>.log` (0600), capped at 5 MB (the rest dropped with a final `[truncated]` line). The last `keepRuns` (default 20) logs per schedule are kept, and none older than 30 days.
- **SC10. Timeout and cancel.** A run is killed at `timeoutMin` (default 30, max 240): SIGTERM to its process group, SIGKILL 10 s later; recorded `timed out`. The page's Cancel does the same and records `cancelled`. Disabling the plugin or quitting Minion cancels running runs (P5) and records `cancelled: Minion quit`.
- **SC11. Notified on finish and fail.** One notification per run: "nightly-review finished (4 min)" or "nightly-review failed: exit 1" / "timed out" / "project folder missing". A click opens that run's log. `skipped` and `missed` notify only once per day per schedule.

## Scenarios
- **Good: an agent appears.** The operator runs `claude` in `~/src/iahp`. Within 10 s (glance open) the glance shows "Agents: 1 working", row "iahp · Max · opus · working". Ten minutes after the last reply it reads "idle 10 min".
- **Good: two profiles.** Chrome "Work" and Chrome "Personal" each have the extension. Browsers shows Chrome → "Chrome profile 1" (3 claude.ai tabs, claude.ai signed in) and "Chrome profile 2" (1 grok.com tab, grok.com signed in). The operator renames them; neither overwrites the other.
- **Good: a dry run.** The operator makes a weekday 07:30 claude review on `iahp`, sees the one-line command, enables it, presses Run now, and gets "nightly-review finished (3 min)" with the log one click away.
- **Bad: laptop asleep through a run.** The lid closes at 22:00; the 07:30 schedule is due while asleep. At 08:10 the Mac wakes: `wake` fires, 40 min is within the 2 h grace, the run starts once. Woken at 11:00 instead: it is recorded `missed 07:30` and next runs tomorrow.
- **Bad: a crash loop.** A user plugin throws in its factory. It restarts after 1 s, 5 s, 30 s, 2 min, then stops: "Stopped: crashed 5 times in 10 minutes", with its last error line and a Restart button. The tray, glance and app never paused.
- **Bad: a plugin hangs.** A plugin enters `while (true) {}`. Its page's calls fail after 10 s with "the plugin did not answer"; after 45 s of missed heartbeats it is killed, its glance rows and menu items vanish, and it restarts with backoff.
- **Bad: permission denied.** A user plugin with only `notify` calls `minion.exec("rm", …)`. The host refuses: "permission denied: exec". (It could still `import("node:child_process")` itself; promise 6 says so in the consent sheet.)
- **Bad: a new version asks for more.** scheduler 1.1 adds `exec: ["codex"]`. On update it is disabled with "asks for new permissions: run codex" until the operator agrees.
- **Bad: a CLI is missing.** A grok schedule fires after `grok` was uninstalled. SC8 records `failed: grok is not on PATH`, nothing starts, one notification.
- **Bad: a project was removed.** The schedule's project id is no longer in `projects.json`. `failed: project not found`; the schedule stays, shown with a warning, until edited.
- **Bad: a sign-in check reads an email.** A site shows the operator's email as their display name. The extension drops `name` (it contains `@`); if a bug sent it, the hub refuses the record (P12). The page shows "signed in" with no name.
- **Bad: the browser plugin is off.** The extension keeps sending; the hub refuses `browser.*` with "no plugin takes browser.tabs" and the extension shows its `!` badge; MCP `records {kind:"tabs"}` returns no records.

## The tests that fail today
- (a) `tray/plugins/manifest.test.mjs`: a fixture folder per P1/P3 case (bad id, id ≠ folder, unknown permission, `apiVersion: 2`, missing `main`) is listed Invalid with its reason; a valid one is listed Disabled; a bundled and a user plugin with one id lists the user one Shadowed. No plugin code runs (the fixture's `main` throws on import).
- (b) `tray/plugins/host.test.mjs` (plain node, a fake process launcher): a plugin that registers a menu item and a glance section then exits has both removed (P5); five exits in 10 min stop it (P8, fake clock); a plugin that does not answer three pings is killed; a call with no answer fails at 10 s (P9); an `exec` without the permission is refused (P7).
- (c) `tray/plugins/consent.test.mjs`: a version with a changed `permsHash` is disabled until consent.
- (d) `records.test.mjs`: a `browser.tabs` record with no owning plugin is refused; with one it reaches its handler and writes no hub file; an `@` in `browser.signin` `name` is refused.
- (e) `tray/plugins/agents/match.test.mjs`: a fixed `ps` text, `lsof -Fn` text and fixture log roots give the expected rows, nesting, login, model and working/idle (AG3–AG5).
- (f) `tray/plugins/scheduler/when.test.mjs`: next-run across DST, a spring-forward gap, `interval` from scheduled time, and missed/grace collapse (SC5, SC7) with a fake clock and `TZ=America/Los_Angeles`; `command.test.mjs`: the exact argv for claude and grok and refusal for codex, gemini, minimax (SC2).
- (h) `tray/plugins/catalog.test.mjs` (fixture catalogs, no network): a bad entry is dropped and the rest kept; `schema: 2` keeps the cache; `minAppVersion` above the app gives "Needs Minion"; a non-first-party bundled id is dropped (CT2, CT3, CT8).
- (i) `tray/plugins/fetchinstall.test.mjs` (a fake fetcher injected into the pipeline, no network): wrong sha256, a permissions or version mismatch, an archive with `..`, an absolute path, a symlink, and one over the size cap each fail and leave `plugins/` and the temp dirs empty; a good `.tgz` and a good `.zip` (with and without a top-level dir) install Disabled with `source.kind: "catalog"` (CT5–CT7); an update with a new `permsHash` lands Disabled, one with the same hash keeps its enabled state, a failed one keeps the old folder (CT9).
- (j) `tray/plugins/readme.test.mjs`: `<script>`, `<img onerror>` and `![x](https://…)` in a README produce text nodes only and no element but the allowed set (CT11).
- (g) Bundled data boundary (P6): each bundled plugin runs against `HOME` and `<userData>` in a temp dir with fixtures, and afterwards no file outside `plugin-data/<id>` has changed.
PLUG-1 built (a)–(c) and the folder install; (h)–(j) fail today because `catalog.mjs`, `fetchinstall.mjs` and `readme.mjs` do not exist.

## Where the code differs
- **main.mjs.** New `tray/plugins/host.mjs` (discover, validate, consent, supervise, the dispose list), `shim.mjs` (runs in the `utilityProcess`, builds the `minion` proxy), `rpc.mjs` (port messages with ids and deadlines), `page-preload.cjs`, the `minion-plugin://` protocol. main.mjs starts the host on `whenReady` and stops it on `before-quit`, forwards `powerMonitor` `suspend`/`resume`, routes `plugin:<id>:*` IPC to the host, and builds the tray menu from the four fixed items plus each plugin's items (between Settings and the separator), rebuilt on change.
- **app.html.** `TOPICS` gains the built-in **Plugins** topic and then one entry per running-or-idle plugin topic from the host. `TOPIC_PANE`, `markTopic` and `selectTopic` gain one generic branch: a plugin topic hides every built-in pane and asks main to show that plugin's `WebContentsView` in the content rectangle (resized with the window, hidden on any other topic). The preferences form is drawn by app.html from the manifest.
- **Glance and card.** The `onRows` payload gains `sections: [{plugin, title, rows}]`, drawn below the account rows with the same row component, words only.
- **Hub.** `records.mjs` `KINDS` becomes the built-in table plus `registerKind(kind, plugin)` / `unregisterKind`, with `noAddresses` forced on; `server.mjs` hands accepted plugin records to the host. The built-in `tabs` kind and `hub/tabs.json` are removed; `queryRecords` for a plugin-registered kind asks that plugin's `hub.answer` handler (BR7).
- **Extension 0.3.** `installId`, `profile:<installId>` subjects, kinds `browser.tabs` and `browser.signin`, `signin.js`, the "Show names" switch per profile (in the extension's options page).
- **app-preload.cjs, once.** The framework adds four calls, never one per plugin: `plugins()` (list and state), `pluginSet(id, {enabled, consent, prefs})`, `showPluginPage(id, rect)` / `hidePluginPage()`, and `onPluginsChanged`.
- **Catalog (PLUG-0b).** New `tray/plugins/catalog.mjs` (fetch, cache, entry checks, CT1–CT4, CT8), `fetchinstall.mjs` (download, sha256, in-process unpack, match, then `installFromDir`; the fetcher is injected so it tests without a network, CT5–CT7, CT9), `readme.mjs` (the text-only markdown reader, CT11). `host.mjs` `install(srcDir, source)` already takes a `source`; it gains `update(id)`. `app-preload.cjs` gains `catalog()`, `catalogInstall(id)`, `pluginUpdate(id)`, still not one call per plugin. `app.html` Plugins topic gains the Installed / Browse tabs. New `catalog/` at the repo root and a publish step for the website (`docs/release/PLUGIN-CATALOG.md`).
- **Not changed.** The existing IPC handlers, usage, accounts, projects, skills, history and alerts.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| One `utilityProcess` per plugin | A crash or a loop is contained and attributable, and the host can kill it | In-process like pi: no isolation, a hang freezes the tray |
| Host owns the dispose list | Cleanup works when the plugin is dead, which is when it matters | Trust the plugin's `stop` handler |
| Declarative contributions | Menu, sidebar and settings appear without starting the process; lazy activation is possible | Register everything from code at start |
| Pages in a sandboxed `WebContentsView` with one bridge | No edit to `app-preload.cjs` per plugin; a page cannot reach Node | Plugin HTML injected into app.html: shares its privileges |
| Permissions shown as consent, said to be consent | `utilityProcess` is Node with full access; claiming a sandbox would be false | A real sandbox (seatbelt, a VM): far more work, Proposed |
| A reviewed catalog is the v1 install path (PLUG-0b, supersedes "local folder only") | Browsing and one-click install is what the operator asked for; review plus a pinned sha256 means one click installs exactly what someone looked at | Local folder only: safe, but nobody finds plugins; arbitrary URLs: one click runs unseen code |
| Catalog entry pins version + sha256 (not "latest release" as Obsidian does) | A GitHub release asset can be replaced after review; the hash makes that fail | Obsidian's latest-release: no PR per version, but review covers only the first one |
| Catalog source in `catalog/`, published to `snowcreeksoftware.com/minion/plugins/` | `plugins/<id>` already means code in this spec; the domain outlives the repo | Root `plugins/` (pm's first choice): reads as where code goes; raw GitHub URLs: break when the repo moves |
| Built-in decided by what the app bundles, not the catalog flag | A catalog entry cannot make itself look first-party in the app | Trust `firstParty`: any reviewed PR mistake becomes a trust badge |
| Unpack in process, files and dirs only | No external binary runs during install, and path, link and size rules are ours to enforce | `/usr/bin/tar`: less code, but its link and path handling is not ours to test |
| Local folder install kept as developer mode, labelled Unreviewed | Authors need it to build a plugin; the label keeps it honest | Remove it: no way to develop a plugin |
| The hub asks a plugin for its kind's reads | The hub never learns a plugin's file paths; the plugin stays self-contained | Hub reads the plugin's data file: couples two components to one path |
| Schedules in plugin data | One writer, names a local login, never committed | In the repo (icebox): travels, but leaks login ids and needs an outside lock |
| Unsupported CLIs fail closed | A guessed headless flag could start an interactive session that never exits | Ship the documented-elsewhere flags unverified |

## Proposed, not built
Promote any of these only on the operator's say-so.
- Port existing features (usage, accounts, projects, skills, notifications) to bundled plugins; the API above is meant to be able to host them, given a `refresh` event and a usage-row contribution.
- Catalog: a signed catalog (ed25519 over `catalog.json`, the public key built into the app), so a compromised website cannot list or re-hash a package; a `revoked: [{id, versions, reason}]` list that disables an installed version (wanted with signing, since an unsigned one lets the website switch plugins off); downloading catalog versions of first-party plugins between app releases; images in READMEs; install from an arbitrary git URL.
- A real sandbox for user plugins (macOS seatbelt profile per `utilityProcess`, or `sandbox` once Electron supports it there).
- Agents: stop or focus a session, show its current tool call, tmux panes (the icebox `server_sessions.py`).
- Browser: Safari; a signed-in check that does not need an open tab; per-profile usage.
- Scheduler: codex, gemini and MiniMax once verified (SC2); a schedule that runs only when a login has quota left; chaining one run into another; exporting a schedule into a repo for sharing.
- Project-local plugins (pi's `.pi/extensions/`), which would run code from any cloned repo.


**Amended by pm, 2026-12-12.** Catalog source moves to the separate public repo `shaunsauve/minion-plugins` (the export rebuilds `shaunsauve/minion`, so PRs there cannot be merged durably). Release assets are `.tgz` only: one unpacker to write and harden, not two. Where this section says `catalog/` read the root of `shaunsauve/minion-plugins`, and where it says `.zip` read nothing.
