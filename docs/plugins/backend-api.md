# The backend API: the `minion` object

Your `main` file default-exports a function. Minion calls it once with the `minion` object. The source of truth is `tray/plugins/shim.mjs`, and `tray/plugins/host.mjs` decides what each call may do.

```js
export default async function activate(minion) {
  // register handlers, commands and listeners here; start timers on "start"
}
```

Rules for every call:

- Every method on this object sends a message to Minion and returns a **promise** (except `on`, `handle`, `commands.register`, `services.answer`, `hub.onRecord`, `hub.answer`, `hub.op`, which return a **dispose** function, and `log`, which returns nothing).
- A call that needs a permission you did not declare, or the user did not agree to, rejects with `permission denied: <name>`.
- A call across the boundary that gets no answer in 10 seconds rejects with "the plugin did not answer".
- Everything you register is removed by Minion when your process exits, for any reason. You do not need to clean up.
- The factory must finish within 10 seconds, or Minion kills the process and restarts it. Minion pings your process every 15 seconds. A busy loop that blocks the event loop for 45 seconds is treated as a hang.

## Facts

| Member | Value |
|---|---|
| `minion.id` | Your plugin id. |
| `minion.version` | The `version` from `package.json`. |
| `minion.dataDir` | A folder only your plugin writes to (mode 0700). It survives updates and reinstalls. Write files here, nowhere else. |

## Events: `minion.on(event, fn)`

`minion.on(event, fn)` subscribes and returns a dispose function. `fn` gets the event's data, if any. A listener that throws is logged and the others still run.

| Event | When | Data |
|---|---|---|
| `start` | After your factory returns. Start timers and the first draw here. | none |
| `stop` | Minion is stopping you (turned off, quit, reload). You have 5 seconds, then the process is killed. | none |
| `sleep`, `wake` | The Mac suspends and resumes (`powerMonitor` `suspend` / `resume`). Not display-only sleep (screens off, Mac still up). The host event set, including display on/off when a measured API exists, is `docs/specs/minion-live.md`. Pause work on `sleep`; one round on `wake`. Do not trust `setInterval` across sleep. | none |
| `prefs` | The user (or your page) changed your preferences. | the values, like `minion.prefs.get()` |
| `pageOpen`, `pageClose` | Your page is shown or hidden. | none |
| `glanceOpen`, `glanceClose` | The menu-bar popover opens or closes. | none |
| `usage.changed` | After each usage refresh. Needs `usage: "read"`. | the same object as `minion.usage.get()` |

## `minion.handle(method, fn)`

```js
const dispose = minion.handle("range", async (days, harness) => ({ days, harness }));
```

Answers `window.minion.call("range", 7, "claude")` from your page. The arguments arrive as the page passed them: `fn(7, "claude")`. Return a JSON-able value; throwing sends the error message to the page. Needs a `topic` or `topics` contribution.

## `minion.ui`

| Call | Does | Needs |
|---|---|---|
| `minion.ui.post(topic, data)` | Push `data` to your open page. The page hears it with `window.minion.on(topic, fn)`. `topic` here is just a message name you choose. | a `topic` or `topics` contribution |
| `minion.ui.setGlance({ rows })` | Replace your section of the popover. Up to 50 rows. Row fields are in [ui.md](ui.md). | `contributes.glance` |
| `minion.ui.setMenu(items)` | Replace your menu items: `[{ command, title, enabled? }]`. `command` must be one of your declared commands. Up to 6; `title` is cut at 60 characters. Before you call it, the menu shows the items from the manifest. | `contributes.menu` |
| `minion.ui.fill(slot, subject, rows)` | Fill a slot in another module's UI for one subject. `rows` is up to 10 glance rows; an empty list clears it. Minion drops your fills when you stop. | `contributes.fills` naming the slot, plus `accounts: "read"` for `account.card` or `projects: "read"` or `"write"` for `project.page` |
| `minion.ui.openTopic({ topic, open? })` | Open one of your own topics in the app window. `open` is an id (`A-Z a-z 0-9 _ . : -`, 1 to 64) that your page reads as its location hash. An unknown topic rejects. | none |
| `minion.ui.openProject(id = null)` | Open Minion's Projects page: the list (`null`) or one project's page. | `projects: "read"` or `"write"` |
| `minion.ui.pickFolder({ create? })` | Native directory picker in the host. Resolves to the chosen absolute path, or `null` if they cancel. `{ create: true }` adds `createDirectory` (Scheduler **New**). Omit it for an existing directory only (Scheduler **Folder**). One folder; not `multiSelections`. The plugin does not create the window. | `projects: "write"` |

## `minion.commands.register(id, fn)`

```js
minion.commands.register("standup.now", async () => { /* … */ });
```

Runs `fn` when the command's menu item fires (or the command is activated). Returns a dispose function. `id` must be in `contributes.commands`.

## `minion.prefs.get()`

Returns your current preference values as an object, `{ days: 1, at: "09:00" }`. A preference with no stored value and no default is `null`. The `prefs` event fires when they change. To change them from your page, see `window.minion.prefs` in [page-api.md](page-api.md).

## `minion.store`

| Call | Does |
|---|---|
| `minion.store.get(key)` | The JSON value stored under `key`, or `null`. |
| `minion.store.set(key, value)` | Store a JSON value. Written atomically to `store.json` in your data folder. |

It is for small values. For anything big, write your own file in `minion.dataDir`.

## `minion.notify({ title, body, open? })`

Shows a macOS notification. `title` is cut at 80 characters, `body` at 200. With `open: true`, clicking it opens your page. Needs `notify: true`.

## `minion.exec(cmd, args = [], opts = {})`

```js
const run = await minion.exec("git", ["log", "--oneline", "-5"], { cwd: "/Users/alex/code/app", timeoutMs: 5000 });
run.onOutput(({ stream, data }) => { /* stream is "stdout" or "stderr" */ });
run.onExit(({ code, signal }) => { /* finished */ });
await run.kill();          // or run.kill("SIGKILL")
```

Starts a program with no shell, in its own process group. Resolves to `{ pid, onOutput, onExit, kill }`. `args` must be strings. `opts` takes `cwd`, `env` (added to Minion's own environment) and `timeoutMs` (after it, the program gets SIGTERM, then SIGKILL 10 seconds later). Standard input is closed. `kill` takes `"SIGTERM"` (default) or `"SIGKILL"`. Minion kills any program you started when your process exits.

Needs `exec` listing `cmd`. With `processes: "read"`, `ps` and `lsof` are allowed too. Anything else rejects with `permission denied: exec`.

## `minion.projects.list()`

Resolves to `[{ id, name, path }]`, the user's projects. Needs `projects: "read"` or `"write"`.

## `minion.projects.add({ path, create? })`

Registers that directory as a listed project (same ids `list()` returns). Resolves to `{ id, name, path }`. Rejects with a sentence when the path is not a folder, is the home folder, mkdir failed, or a cap is hit (`docs/specs/minion-projects.md` R19/R28). `{ create: true }`: if the path does not exist, Minion creates **one** directory (not a tree) and then registers it. The plugin must not `mkdir` outside `minion.dataDir`. Needs `projects: "write"`.

## `minion.accounts.list()`

Resolves to `[{ id, provider, name, launchEnv, dirs }]`. `launchEnv` is the environment a CLI is started with for that account (like `{ CLAUDE_CONFIG_DIR: "…" }`, or `{}` for a default login). `dirs` lists the CLI login folders on this Mac that belong to the account. Never a key or a token. Needs `accounts: "read"`.

## `minion.live`

Host-internal live facts. No extra permission.

| Call | Does | Needs |
|---|---|---|
| `minion.live.workingPids()` | Pids of AG5 working rows (Activity). Empty when Activity is off. | none |

## `minion.usage.get()`

Resolves to the user's plan usage: `{ asOf, minion, levels: { warn, bad }, accounts: [{ id, provider, name, state, windows: [{ window, label, left, resetsAt, level, class, paceLeft, pace }] }] }`. `left` is percent remaining. `state` is one of `fresh`, `held`, `signedOut`, `error`, `checking`. `pace` is `usedUp`, `usingFast`, `onTrack`, `roomToSpare` or `null`. Numbers and the user's own account names only. Needs `usage: "read"`. See `tray/plugins/usage.mjs`.

## `minion.services`

How plugins ask each other questions. The host routes by service name, never by plugin id.

| Call | Does | Needs |
|---|---|---|
| `minion.services.answer(name, fn)` | Provide a service you declared in `contributes.services`. `fn(args)` returns an object, within the `timeout` you declared. Returns a dispose function. | `contributes.services` naming it |
| `minion.services.call(name, args)` | Ask for a service. Resolves to the provider's object, or `null` when the provider is absent, off, slow, failed, answered with a non-object, or answered with more than 256 KB. It never rejects for those. | `permissions.services` naming it |
| `minion.services.has(name)` | Resolves to `true` when a provider is running right now. Lets you tell "turned off" from "slow". | `permissions.services` naming it |

Treat `null` as the ordinary case and draw something sensible.

## `minion.hub`

For plugins that work with Minion's hub (the local channel that browser extensions and agents talk to).

| Call | Does | Needs |
|---|---|---|
| `minion.hub.onRecord(kind, fn)` | `fn(stored)` receives each accepted record of one of your kinds. Returns a dispose function. | `contributes.hubKinds` naming the kind |
| `minion.hub.answer(kind, fn)` | `fn(args)` answers a read of your kind and returns a list of records. You have 2 seconds. | `contributes.hubKinds` naming the kind |
| `minion.hub.op(name, fn)` | `fn(args, { src })` answers an operation an agent asked for, and returns an object. 8 seconds in all. | `contributes.hubOps` naming it |
| `minion.hub.open(profile, url)` | Ask Minion to open an `https` address in a browser profile's own window. | `tabs: "open"` |

The shape of `args` and the records is up to the kind or op. See the [browser plugin](../../tray/plugins/browser/index.mjs) for a complete use.

## `minion.log(...args)`

Writes one line to Minion's log, prefixed with `[plugin <id>]`. Strings pass as they are; anything else is JSON. Use it instead of `console.log`.
