# Where a plugin appears

A plugin can add to five places. You declare each in the [manifest](manifest.md) and feed it from the [backend](backend-api.md).

| Place | Declared by | Fed by |
|---|---|---|
| A page in the app window's sidebar | `contributes.topic` or `topics` | your `page` files, `minion.handle`, `minion.ui.post` |
| A tab in the menu-bar popover | `contributes.glance` | `minion.ui.setGlance` |
| The menu | `contributes.menu` and `commands` | `minion.commands.register`, `minion.ui.setMenu` |
| Another module's UI (a slot) | `contributes.fills` | `minion.ui.fill` |
| Settings | `contributes.preferences` | `minion.prefs.get`, the `prefs` event |

Minion draws everything except your page itself. What your plugin sends to those places is **text**: Minion draws it with `textContent`, never as HTML, and cleans it first (types, lengths, counts). A field that does not fit is dropped silently.

## Sidebar topics

Each topic is a sidebar entry with its own `page`. A plugin may have up to 3, plus one hidden topic that is only reached by a link (`minion.ui.openTopic`) and names a sidebar `parent`. Minion draws the title row unless the topic says `"header": "own"`. Settings are not on the page: they sit behind a cog at the right of the title row, which opens a sheet. See [manifest.md](manifest.md).

## The popover tab

A plugin with `contributes.glance` can show a tab in the menu-bar popover, after Usage. The popover is usage only until the user opts a plugin in: Settings, Plugins, **Show in popover** (off by default). So never rely on it being shown. A stopped or turned-off plugin's tab goes away.

Call `minion.ui.setGlance({ rows })` whenever your data changes. Minion keeps your last rows and draws them at once when the popover opens, so never make the popover wait on you. A row with `open` makes the popover a button into your page. If no row has `open`, the tab ends with a **More…** link to your page.

### Row fields

Up to 50 rows. Every field is optional except that a row should have a `label`.

| Field | Meaning |
|---|---|
| `label` | The row's name. 80 characters at most. |
| `value` | The text at the right. 80 characters at most. A number is turned into text. |
| `level` | `"ok"`, `"warn"` or `"bad"`. Colours the row's dot, icon and meter. |
| `meter` | A number 0 to 100 (clamped). Draws a thin bar under the row, coloured by `level`. |
| `icon` | A provider id like `"claude"` or `"grok"` (`a-z`, `0-9`, `-`, 24 characters at most). Minion draws its own icon for that provider, in place of the dot. An unknown id draws nothing. You cannot supply your own image. |
| `status` | `"working"` (a green pulse) or `"idle"` (a small "Zzz"), drawn before the value. |
| `open` | An id (`A-Z a-z 0-9 _ . : -`, 1 to 64). Clicking the row opens your page (the topic named by `glance.topic`) with `#<open>` as its location hash. |
| `account` | An account id. Minion adds that account's usage windows at the foot of the row's hover card. Only kept for a plugin with `accounts: "read"`, and only on `setGlance` rows. An unknown id draws nothing. |
| `card` | A hover card for the row. See below. |

### Hover cards

`card` gives a row the hover card Usage's account rows have. It opens on hover or keyboard focus.

| Field | Meaning |
|---|---|
| `card.lines` | Up to 8 `{ label, value }` lines. `label` 40 characters, `value` 120. |
| `card.spark` | Up to 24 numbers, 0 to 100, newest last. Drawn as a small line chart ending at "now". Anything not a finite number becomes 0. |
| `card.sparkLabel` | A caption for the chart, 60 characters. |

```js
minion.ui.setGlance({ rows: [{
  icon: "claude", label: "claude · api", status: "working", value: "2 sub-agents",
  level: "ok", open: "a-3f9a2c1d0b11", account: "k3f9a2c1",
  card: { lines: [{ label: "Project", value: "api" }, { label: "Idle", value: "0 min" }], spark: [10, 40, 80, 60], sparkLabel: "CPU, last 2 h" },
}] });
```

## Slots: showing up inside another module

A **slot** is a place another module draws and lets you fill. A slot is pushed: you send rows when they change, and the owner draws whatever is there. If you are off, crashed or slow, the owner simply shows nothing. Declare the slots in `contributes.fills` and call `minion.ui.fill(slot, subject, rows)`.

| Slot | Owner | Where it draws | Subject | Also needs |
|---|---|---|---|---|
| `account.card` | Usage | A quiet section at the foot of an account's hover card, one per filling plugin, headed **In use on this Mac** on darwin and **In use on this computer** otherwise. | an account id | `accounts: "read"` |
| `project.page` | Projects | A quiet card after the other cards on a project's page, one per filling plugin. No rows, no card. | a project id | `projects: "read"` |
| `glance.tab` | the popover | A tab after Usage. You do not call `fill` for it: it is `contributes.glance` plus the user's **Show in popover** switch. | none | |

Rows for a slot use the same row fields, at most 10 per subject (the `account` field is not used there). A row with `open` opens your page at that id. Clear a subject with an empty list. Minion drops all your fills when your process stops.

The full rules are in [docs/specs/minion-modules.md](../specs/minion-modules.md).

### Subjects: how modules join

Modules cross-reference only through ids both sides already have. Names never join (a login called "default" is not an id).

| Subject | Id | Who has it |
|---|---|---|
| account | the account id | Usage, and plugins with `accounts: "read"` |
| project | the project id | Projects, and plugins with `projects: "read"` |
| browser profile | `profile:<installId>` | the browser plugin |
| agent | `a-` and 12 hex characters | the agents plugin |

### Coping with absence

The rule: **no module imports another, every link goes through Minion as data, and the absent case is the ordinary case.**

- Filling a slot: nothing to do when the owner is absent. Minion drops it.
- Asking a service (`minion.services.call`): you get `null` for an absent, off, slow or failing provider. Show nothing, or a plain "not available", and carry on. Use `minion.services.has` when you must tell "turned off" from "slow".
- Never throw into your own UI because another plugin is missing.

## UI conventions

These are the conventions Minion's own pages follow. Follow them and your plugin will feel like part of the app.

- **Lay a page out like Usage.** Use `body.mp-page`, a `.mp-head` title row, and one `.mp-box` card per section. See [page-api.md](page-api.md). A page taller than the plugin slot scrolls inside the view; a working list is not left with a row cut in half at the bottom. If the page owns a primary action, declare `"header": "own"` and put that action on `.mp-head` with the cog; do not also take the host heading. Inset is `body.mp-page` plus the host content padding, not a third pad; a page cog matches host `.plcog` (28×28, svg 17).
- **A create/edit form over a list is a dialog, not a second card.** Two host shapes, pick by whether the form must stay inside the app window:
  - **In-window sheet** (default for a modal that can live in the pane, or cover it): `.mp-backdrop` + `.mp-sheet` in the plugin page. `role="dialog"` `aria-modal="true"`, labelled by the title; Tab cycles inside; Escape dismisses a nested list first, then the sheet. A modal may be larger than the pane: `window.minion.ui.coverWindow(true)` expands the plugin view to the **window content** (sidebar included); the sheet is a **centered card** — not hug-to-`#plpSlot`. Hug the fields; grow when the body is long; max size is the window content minus inset. Close/Cancel/Escape calls `coverWindow(false)`. Do not park the plugin view. One overlay at a time with settings: dismiss the editor first (`coverWindow(false)`, Cancel, no extra confirm). Not `window.confirm`, not host `.addsheet`.
  - **Child dialog window** (when the form must not be clipped to the app window — Scheduler **New schedule** / **Edit**, T-SCHED-WIN): `window.minion.ui.openDialog({ file, title, width, height, minHeight, query })`. Host `new BrowserWindow({ parent: appWindow, modal: true, … })` loads a page in **this** plugin's folder. **Yes:** that is an OS window. It can be larger than the parent and sit outside it; `parent`/`modal` do not clip bounds. Settings, Project folders, and SKILL preview already use `new BrowserWindow` + load; this dialog also sets `parent`/`modal` so it is a child sheet. Size for the form (~720 wide, height hugs / min ~560). The list stays in the app window. One editor at a time: a second New focuses the existing child. Cancel, Escape, Save, and window close dismiss it. Do **not** also call `coverWindow`. Do not park the list. Form fields still follow the product spec (Scheduler: SC16 Calendar Repeat — Name, Date|Time, Does not repeat / Daily / Weekly on {weekday} / Every weekday / Custom…, Project, Prompt; More options holds harness/trigger/SC1). Layout `docs/research/scheduler-calendar.md` (`92f0173`): ~720, pad 24, Custom nested in the same window — the window is the 720 card, no backdrop over the list. `coverWindow` is not this dialog.
  One label per field — no `.mp-bh` restating it. Listboxes stay in body flow, not `position: absolute` over the foot. Body scrolls (`flex: 1; min-height: 0; overflow-y`); head and foot `flex: none`. The foot never overlays a field. Do not fill a cavern for four fields.
- **Notes go behind a "?".** A footnote or explanation is a small **?** after the section's heading with the note as its hover text, not a paragraph under it. Keep visible text short. The "?" never looks selected (Usage U15: muted `--text-2` / `--text-3`; hover/keyboard may gray-darken; never `--accent` or the system highlight). The host helpers "?" after a plugin title is the same control.
- **Truncated text shows in full on hover.** If a cell or a row is cut with an ellipsis, put the whole text in its `title` attribute.
- **A dashboard page holds no settings.** Settings live behind a cog at the top right of the page's title row, in a sheet titled "<Topic> settings". Minion draws the cog and sheet (preferences, and the "works better with" helpers that still need action). Helpers already installed are not in the sheet: they are a small "?" after the page title, as notes are everywhere else. If your topic draws its own title row (`"header": "own"`), put your cog at the right end of it, after any range switch, label it "Settings for <plugin>", and call `window.minion.ui.openSettings()`. Inline settings (`"prefs": "page"`) are for a page that is itself a settings surface; do not draw both.
- **The plugin list is in Settings.** Turning plugins on and off, Browse, Add from folder and Reload are in the Settings window (Plugins tab, ⌘, or the "…" menu in the popover), not in the main window, which holds dashboards only. A plugin topic page opens in the main window.
- **Say what it is, in these words:**
  - **provider**: a company whose AI you use (Claude, Grok, …). Not "vendor" or "service".
  - **agent**: one running AI assistant doing work for the user.
  - **harness**: the program an agent runs in (a CLI such as Claude Code or Codex).
  - **AI session**: one agent conversation, with its log.
  - **browser login**: being signed in to an AI website in a browser profile.
  - Never a bare "session". Say "AI session" or "browser login".
- **Plain sentences.** Short, concrete, no jargon the user did not already meet in Minion.
- **Level means what it says.** `ok` is fine, `warn` needs attention soon, `bad` needs it now. Do not use `bad` for "nothing to show".
