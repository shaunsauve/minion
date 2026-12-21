# How Minion's modules use each other without needing each other

**Asked (operator, 2026-12-13).** *"come up with a clear way the different modules can depend on one another but cope with them being absent like that"*, while asking for the Usage hover card to show an account's agents "IF activities is active".

**What a module is.** Anything that adds to Minion: the built-in **Usage** (accounts, plans, history), and each plugin (**Activity**, **Browser**, **Scheduler**, third-party ones). A module can be missing: a plugin is off, not installed, crashed, still starting, or slow. Usage is always there but runs in the main process, so plugins never see its code.

## The rule

**No module imports another. Every link goes through the host, as data, keyed by a shared subject, and the absent case is the ordinary case.** A module that uses another must draw correctly when the other gives it nothing.

## The two kinds of link

| | **Slot** (show something in another module's UI) | **Service** (ask another module a question) |
|---|---|---|
| Example | Activity adds "claude · minion, working" to the Usage hover card of the account it runs as | Browser asks "which profiles are signed in to claude.ai"; an agent asks through MCP |
| Who owns the shape | The module that draws the slot (Usage owns `account.card`) | The module that answers (Browser owns `browser_profiles`) |
| Declared in | the filler's manifest: `contributes.fills: ["account.card"]` | the provider's manifest: `contributes.hubOps` (today, for agents); later `contributes.services` |
| Data | rows in the popover row vocabulary (`label, value, level, status, icon, open, card`), cleaned by the host (P11) | a JSON object, wrapped as reported data |
| Absent provider | the slot shows nothing; no heading, no placeholder, no error | the caller gets "not available" (never a throw into the caller's UI, never a wait past its timeout) |

**Slots for drawing, services for asking.** A slot is pushed: the filler sends its rows when they change, the owner draws whatever is there when it draws. So a slow or dead filler can never make the owner wait. A service is pulled: the caller asks, with a timeout, and copes with no answer.

## Subjects: the keys everything joins on

Modules cross-reference only through ids that both sides already have. The host owns this list:

| Subject | Id | Who knows it |
|---|---|---|
| account | the account id in `accounts.json` | Usage; plugins with `accounts: "read"` |
| project | the project id in `projects.json` | Projects; plugins with `projects: "read"` or `"write"` (`write` includes `read`) |
| browser profile | `profile:<installId>` | Browser |
| agent | `a-<hex>` (the `open` id: `a-` + 12 hex of sha256(harness, place); an agent is its harness and place, not its process, AG-PLACE 2026-12-14) | Activity |

A slot is filled per subject: Activity fills `account.card` for account `k3f9a2c1`. A filler can only fill subjects it can name, so it needs the permission that lists them (Activity reads accounts already). Names never join (a login called "default" is not an id).

## Slots that exist

| Slot | Owner | Drawn | Subject |
|---|---|---|---|
| `glance.tab` | the popover | a tab after Usage (the tab registry, `tray/glance/tabs.mjs`; plugins enter it through `contributes.glance` + Show in popover) | none |
| `account.card` | Usage | a quiet section at the foot of an account's hover card headed **In use on this Mac** when Electron `process.platform` is `darwin`, and **In use on this computer** otherwise (one string for the process; small grey text; a working agent only tints its icon green), one per filling plugin; a row with `open` opens that plugin's page at that id (its `glance.topic`) | account |
| `project.page` | Projects | a quiet **Agents** card after the other cards on a project's page, one per filling plugin; no rows, no card; a row with `open` opens that plugin's page at that id (its `glance.topic`). Up to 10 rows. The filler needs `projects: "read"` | project |

*Cross-module navigation (2026-12-14):* a plugin with `projects: "read"` or `"write"` opens the core Projects topic with `minion.ui.openProject(id|null)` (the list, or one project's page); the host refuses without the permission and ids that are not `[A-Za-z0-9_.:-]{1,64}`. Plugin to its own topics stays `ui.openTopic`.

*account.card heading (operator, 2026-12-18: "change On this Mac to In use on this computer|Mac (depending on windows vs mac)").* Only the extras `.xh`. `darwin` → **In use on this Mac**. Every other `process.platform`, including `win32` and `linux`, → **In use on this computer**. One string for the process, the same on every extras section, not per row. The card page has no Node, so `tray/card-preload.cjs` exposes `process.platform` as `window.card.platform` and the page maps that; the heading is not a `card-show` field and not `navigator.platform`. No plugin fill still draws no section and no heading. **In use** names this section (agents on this machine). The card header still says **working** or **idle**. Comments and every other "this Mac" string stay.

**The test that fails today.** That `.xh` is the literal `On this Mac` (`tray/card.html`), and `window.card` has no platform. After: `darwin` shows `In use on this Mac`; `win32`, `linux` and any other platform show `In use on this computer`; an empty extras list still draws no `.xh`.

A new slot is added by the owner, with its row limit and where it draws, in this table first.

## How each side copes

- **Owner (draws a slot).** Reads `host.filled(slot, subject)` when drawing: a list of `{plugin, title, rows}` for running, enabled plugins only. Empty list → draws nothing. It never names a plugin in its code.
- **Filler (plugin).** Calls `minion.ui.fill(slot, subject, rows)`; an empty `rows` clears it. The host drops every fill of a plugin when it stops, crashes or is turned off (P5), so a stale "working" never outlives the process that said it.
- **Caller (service).** Treats "not available", a timeout and an error the same way: show nothing or a plain "not available", carry on.
- **Provider (service).** Answers within its declared timeout or not at all.

## What this replaces

- The idea of Usage reading Activity's files or calling into the plugin directly.
- Per-feature IPC channels for each cross-module link. One fill call and one read cover every slot.

## Where the code differs (2026-12-13)

- `glance.tab` predates this spec and uses its own registry; it already behaves as a slot (absent plugin, no tab).
- Services: agents use MCP `hubOps`; between plugins, `contributes.services` is built (2026-12-14). The first is `activity.now` (Activity answers, Phone asks): the provider declares `{name, timeout}` and answers with `minion.services.answer`; the caller uses `minion.services.call(name, args)` (an object or null: absent, off, timeout, error, non-object and over 256 KB are all null) and `minion.services.has(name)` (a provider is running); both name the service in `permissions.services`. The host routes by service name, never by plugin id, and drops a plugin's services when it stops (P5).
- `project.page`: Activity fills it with each project's agents (running, plus those ended in the last 24 h); only an agent in a folder Minion lists as a project has an id to be shown under.
- `account.card`: Activity fills it with each account's agents (icon, project, working or idle; a row opens the agent). An agent counts toward the account of its last session on that place (harness + place), not only when its log folder belongs to exactly one Minion account — last session wins; see AG-USE / AG4 in `minion-plugins.md`. Minion's core gives plugins with `accounts: "read"` each account's `dirs`: the CLI login folders whose identity is that account's, the same match Usage uses. Otherwise: a `CLAUDE_CONFIG_DIR` the account is started with, its `homes/<id>` folder, or a default folder when exactly one account of that provider has no folder of its own. A shared default folder still yields an account when history tokens for that project pick one (last write). Otherwise it is on no card.
- Row `account` subject (2026-12-15, operator: "at the bottom of the activity popup for an agent to show a quick viz of the usage that that agent is using"; amended 2026-12-16 last-used): a glance row of a plugin with `accounts: "read"` may carry `account: <account id>` for that last session. Usage draws that account's windows at the foot of the row's hover card; unknown or absent draws nothing. The plugin imports nothing from Usage.
- **Extras heading (T-CARD-INUSE).** `tray/card.html` still sets every extras `.xh` to the literal `On this Mac`. `tray/card-preload.cjs` does not expose `process.platform` on `window.card`. The test that fails today is that literal heading.
