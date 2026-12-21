# The manifest

A plugin's manifest is its `package.json`. Minion reads the `minion` key, plus `version` and `main` from the top level. It reads JSON only and never runs your code to validate. A manifest that fails is listed with its reason and cannot be turned on. The validator is `tray/plugins/manifest.mjs`.

## A complete example

```json
{
  "name": "minion-standup",
  "version": "1.2.0",
  "type": "module",
  "main": "index.mjs",
  "minion": {
    "id": "standup",
    "apiVersion": 1,
    "title": "Standup",
    "description": "Each morning, lists what your agents changed yesterday, per project.",
    "defaultEnabled": false,
    "activation": ["onStartup"],
    "permissions": {
      "projects": "read",
      "accounts": "read",
      "notify": true,
      "exec": ["git"]
    },
    "tools": [
      { "id": "git", "name": "git", "why": "Reads each project's recent commits.", "check": "git", "install": { "brew": "git" } }
    ],
    "contributes": {
      "topics": [
        { "id": "standup", "label": "Standup", "icon": "icon.svg", "color": "#ff9f0a", "page": "page.html", "prefs": "page" },
        { "id": "day", "label": "Day", "icon": "icon.svg", "color": "#ff9f0a", "page": "day.html", "header": "own", "sidebar": false, "parent": "standup" }
      ],
      "glance": { "title": "Standup", "topic": "standup" },
      "commands": [{ "id": "standup.now", "title": "Write today's standup" }],
      "menu": [{ "command": "standup.now", "title": "Write today's standup" }],
      "preferences": [
        { "id": "at", "type": "time", "title": "Write it at", "default": "09:00" },
        { "id": "days", "type": "number", "title": "Look back", "unit": "days", "default": 1, "min": 1, "max": 14 },
        { "id": "only", "type": "choice", "title": "Which agents", "options": ["all", "working"], "default": "all" },
        { "id": "quiet", "type": "boolean", "title": "Stay quiet on weekends", "default": true },
        { "id": "prefix", "type": "string", "title": "Title prefix", "default": "Standup" }
      ],
      "fills": ["project.page"]
    }
  }
}
```

## Top-level fields

| Field | Meaning |
|---|---|
| `version` | Required, a string. Use `x.y.z`. A new version that asks for more permissions asks the user again. |
| `main` | Required. A file in the folder: the backend entry point. It default-exports a function. A path may not climb out of the folder. |
| `minion` | Required. The object below. |

## The `minion` key

| Field | Meaning |
|---|---|
| `id` | Required. `a-z`, `0-9` and `-`, 2 to 32 characters, starting with a letter. It must equal the folder name. |
| `apiVersion` | Required. Today `1` is the only value. |
| `title` | Required. The name Minion shows. |
| `description` | One sentence. The catalog allows 200 characters. If the plugin talks to a network service, say so here: there is no network permission. |
| `defaultEnabled` | `true` turns it on at first run, but only for plugins that ship inside Minion. For yours it has no effect: the user always turns it on. |
| `activation` | When the process starts. A list of `onStartup` (default), `onPageOpen`, `onGlanceOpen`, `onCommand:<id>` and `onHubRecord:<kind>`. Until one happens the plugin is "Enabled, idle" and no process exists. |
| `permissions` | What it may ask Minion to do. See below. |
| `tools` | Helper programs it works better with. See below. |
| `contributes` | What it adds to Minion. See below. |

## `permissions`

Each key is a grant. Minion refuses a call whose permission was not agreed to (`permission denied: exec`), whatever your code tries. Ask only for what you use.

| Permission | Value | What it grants |
|---|---|---|
| `exec` | list of bare program names, like `["git", "claude"]` | `minion.exec` may run those programs, with no shell. A program that is not installed fails only that call. |
| `processes` | `"read"` | `minion.exec` may also run `ps` and `lsof`. |
| `projects` | `"read"` or `"write"` | `"read"`: `minion.projects.list`, `minion.ui.openProject`, and filling the `project.page` slot. `"write"` includes `"read"`, plus `minion.projects.add` and `minion.ui.pickFolder`. Consent for write: **Read and add to your projects list**. Changing `read` to `write` is a new permission set (the plugin is asked again). |
| `accounts` | `"read"` | `minion.accounts.list` (names and ids, never keys), filling the `account.card` slot, and the `account` field on glance rows. |
| `usage` | `"read"` | `minion.usage.get` and the `usage.changed` event: the user's plan usage. |
| `notify` | `true` | `minion.notify`. |
| `tabs` | `"open"` | `minion.hub.open`: open a web page in one of the user's browser profiles. |
| `services` | list of up to 8 service names, like `["activity.now"]` | `minion.services.call` and `minion.services.has` for exactly those names. |
| `serve` | `"lan"` | Serve to phones the user pairs, on their network. The consent sheet says so. There is no `minion` call for it today. |
| `files` | `{ "read": ["~/.claude"] }` | Consent text only: Minion lists the folders. It does not enforce them, and no `minion` call reads files for you. |

Any other key is refused as `unknown permission`. The catalog entry must repeat your `permissions` exactly.

## `tools`

Up to 6 helper programs. An installed helper is only information: it is a small **?** after the page title, whose hover text reads "Works better with <tool> (installed): <why>". A helper that is not installed (or failed, or has a Show in Finder button) is also named in that **?**, with where to fix it, and has a row with its button in the settings sheet under **Works better with**. If nothing needs doing, the sheet has no such block (and no cog, when the plugin has no preferences either). Nothing installs without a click.

| Field | Meaning |
|---|---|
| `id` | Required, unique. `a-z`, `0-9`, `-`, 32 characters at most. |
| `name` | Required. 1 to 40 characters. |
| `why` | Required. One sentence, 120 characters at most. |
| `check` | A bare program name looked up on the login shell's PATH, to show Installed or Not installed. |
| `install` | Exactly one of `{ "brew": "formula" }` (a plain formula, no tap or flags), `{ "url": "https://…" }`, or `{ "reveal": "relative/path" }` (shown in Finder; relative to the plugin folder). |

## `contributes`

Every key is optional. An unknown key is refused.

| Key | What it is |
|---|---|
| `topic` | One page in the sidebar (see topic fields). Use this or `topics`, not both. |
| `topics` | 1 to 3 pages in the sidebar, plus one hidden. |
| `glance` | Rows in the menu-bar popover. `{ "title": "…", "topic": "<topic id>" }`. `title` is required. `topic` names where "open" goes, and it must be one of your topic ids. |
| `menu` | Up to 6 items, `{ "command": "<declared command id>", "title": "…" }`. |
| `commands` | `{ "id": "…", "title": "…" }`. A command runs when its menu item fires. Use ids like `standup.now`. |
| `preferences` | Settings the user changes. See below. |
| `fills` | Slots in other modules' UI that you fill: `account.card`, `project.page`. See [ui.md](ui.md). |
| `services` | Services you answer, up to 8: `{ "name": "activity.now", "timeout": 2000 }`. Names are `word.word` (lowercase, `a-z0-9`). `timeout` is milliseconds, 100 to 10000, default 2000. |
| `hubKinds` | Record kinds you take from the Minion hub, each named `<your id>.<word>`, like `standup.note`. |
| `hubOps` | Operations you answer for agents over the hub: up to 8 distinct names, `a-z`, `0-9`, `_`, starting with a letter. |

### Topic fields

With `topic` (one page) the topic's id is `main`. With `topics` every topic needs a unique `id`.

| Field | Meaning |
|---|---|
| `id` | `topics` only. `a-z`, `0-9`, `-`, 24 characters at most, starting with a letter. |
| `label` | Required. The sidebar name. |
| `icon` | An SVG file in the folder. Only simple shapes survive (`path`, `circle`, `rect`, `line`, `polyline`, `polygon`, `ellipse`); no script, style or link. Draw it on a 24 by 24 viewBox with strokes. |
| `color` | `#rrggbb`. The sidebar icon's background. |
| `page` | The HTML file for this topic, in the folder. Without it the topic has no page. |
| `header` | `"own"`: your page draws its own title row; Minion draws none. Absent: Minion draws the title. |
| `prefs` | Where the settings go. `true` (the default choice): Minion draws a cog at the right of this topic's title row; it opens a sheet with your preference form and your `tools`. `"page"`: the sheet leaves the form out and your page draws settings itself with `window.minion.prefs` (discouraged on a dashboard page). `false`: not here. If no sidebar topic says `true` or `"page"`, the first topic carries the settings. A topic with `"header": "own"` has no host title row, so it draws its own cog and calls `window.minion.ui.openSettings()` ([page-api.md](page-api.md)). |
| `sidebar` | `false` hides the topic from the sidebar. It is reached only by `minion.ui.openTopic`. A hidden topic does not count toward the 3, so you may have 4 when one is hidden. At least one topic must be in the sidebar. |
| `parent` | For a hidden topic: the id of a sidebar topic of yours. The sidebar keeps that parent highlighted while the hidden topic is open. |

### Preferences

`id` is a letter followed by letters, digits or `_`, unique. `title` is required. Minion stores the values in your data folder and cleans every value to its type, so `minion.prefs.get()` always gives you a valid value or your `default`.

| `type` | Extra fields | Value |
|---|---|---|
| `number` | `min`, `max`, `unit`, `default` | a number, clamped to `min` and `max` |
| `boolean` | `default` | `true` or `false` |
| `choice` | `options` (a non-empty list of strings), `default` | one of the options |
| `time` | `default` | `"HH:MM"`, 24 hours |
| `string` | `default` | text, 500 characters at most |

`unit` is shown after the field (like "hours"). A preference with no stored value and no `default` reads as `null`.

## What is not checked

The validator does not check `default` against `min` and `max`, and it does not check that a `color` is valid (an invalid one draws grey). Keep them right yourself.
