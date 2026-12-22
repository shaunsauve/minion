# The page API: `window.minion`

A topic's `page` is an HTML file in your folder. Minion shows it in a separate sandboxed web page laid over the app window's content area. It is loaded from `minion-plugin://<your id>/`, which serves files from your folder and nothing else. The one script Minion injects is `tray/plugins/page-preload.cjs`, and it exposes `window.minion`.

Which plugin a call is for is decided by Minion from the page that sent it, never from anything the page says. A page can only reach its own plugin.

## `window.minion`

| Member | Does |
|---|---|
| `window.minion.call(method, ...args)` | Runs the backend's `minion.handle(method, fn)` as `fn(...args)`. Returns a promise of the handler's return value. It rejects (the message names the cause) if the handler throws, the plugin is off or not running, there is no such handler, or 10 seconds pass. |
| `window.minion.on(topic, fn)` | Calls `fn(data)` each time the backend runs `minion.ui.post(topic, data)` with that topic. There is no way to unsubscribe, so subscribe once. |
| `window.minion.prefs.get()` | Promise of `{ values, preferences }`: your current values, and the `preferences` list from your manifest. |
| `window.minion.prefs.set(id, value)` | Change one preference. The value is cleaned to its declared type exactly as Minion's own form does. Resolves to all the stored values. Rejects for an id the manifest does not list or a value that does not fit. |
| `window.minion.prefs.onChange(fn)` | Calls `fn(values)` whenever the values change, from the host's settings sheet or from `set`. |
| `window.minion.ui.openSettings()` | Opens your plugin's settings sheet in the app window (the same sheet the host's cog opens). For a page that draws its own title row (`"header": "own"`) and so its own cog. Minion decides which plugin from the page that called; there is no argument. Does nothing if the plugin has no settings. |
| `window.minion.ui.coverWindow(on)` | While `on` is true, Minion sizes this page's `WebContentsView` to the BrowserWindow **content** bounds (sidebar included). While false, the view returns to `#plpSlot`. For an **in-window** modal that must be larger than the pane. Close, Cancel, and Escape must pass false. Settings still parks the view; call `coverWindow(false)` first. One overlay at a time. Not a second BrowserWindow, not a host HTML form. **Scheduler New/Edit must not use this** (T-SCHED-WIN): that form is `openDialog`, a child OS window. |
| `window.minion.ui.openDialog({ file, title, width, height, minHeight, query })` | Opens (or focuses) **one** child `BrowserWindow` for this plugin. Host (`tray/main.mjs`) does `new BrowserWindow({ parent: appWindow, modal: true, title, width, height, minHeight, … })` and loads `file` from **this** plugin's folder (`minion-plugin://<id>/<file>`, same page-preload / CSP as the topic page). Plugin id is the sender's, never an argument. `file` is a relative path inside the plugin folder (a climb or a foreign id is refused). **Yes:** a child window is an OS window. `parent` / `modal` do not clip it to the parent — it may be larger than, and sit outside, the app window. Pattern matches Settings / Project folders / SKILL preview (`new BrowserWindow` + load), plus `parent`/`modal` so it is a child sheet. One per plugin: a second call from a topic page **focuses** the existing child and does not create another or reload it (draft kept); from the child itself, the host closes that child then creates. Closing the child (Cancel, Escape, Save, window close) leaves the topic page where it was. The list page must not call `coverWindow` for this. **Scheduler New/Folder pickers are not a new `window.minion.ui` member:** the editor page calls `window.minion.call` into the plugin, which uses backend `minion.ui.pickFolder` / `minion.projects.add` (`docs/plugins/backend-api.md`). Do not add `pickFolder` to this preload. |

```js
const data = await window.minion.call("range", 7, "claude");
window.minion.on("update", (d) => draw(d));

const { values, preferences } = await window.minion.prefs.get();
await window.minion.prefs.set("days", 7);
window.minion.prefs.onChange((v) => draw(v));
```

**Settings do not belong on a dashboard page.** Minion puts them behind a cog at the right of the page's title row, which opens a sheet holding your preference form and any "works better with" helper that still needs installing (installed helpers are a "?" after the title). You write nothing for that on a topic where Minion draws the title.

If your topic draws its own title row (`"header": "own"`), draw a cog at the right end of that row (after any range switch) and call `window.minion.ui.openSettings()` from its click handler. Show the cog only when `prefs.get()` lists preferences. Label it "Settings for <your plugin>".

```js
cog.addEventListener("click", () => window.minion.ui.openSettings());
```

Use `prefs.get`, `prefs.set` and `prefs.onChange` to draw settings inline in your own page only when the page is itself a settings or editing surface. Inline settings on a dashboard page are discouraged. Set `"prefs": "page"` on the topic so the cog sheet leaves the preference form out.

A row in the popover with an `open` id loads your page with that id as its location hash (`#a-1f2e…`). Read `location.hash` on load and on `hashchange`. `minion.ui.openTopic({ topic, open })` does the same.

## What a page may not do

Every page is served with this Content-Security-Policy:

```
default-src 'self'; style-src 'self' minion-plugin://minion.host; img-src 'self' data:;
font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'
```

So:

- **No network from the page.** `fetch`, `XMLHttpRequest` and WebSocket are blocked (`connect-src 'none'`). If you need data from the internet, fetch it in the backend and pass it with `call` or `ui.post`. (Minion has no network permission; say it in your description.)
- **Scripts, styles, images and fonts come from your folder only.** Put them in files next to the page. Images may also be `data:` URIs. Other origins, including a CDN, are blocked.
- **No inline `<script>` and no inline `<style>` or `style="…"` in the HTML.** Use files. Setting `element.style.x` from your script still works.
- No plugins or `<object>`, no `<base>`, no form posts.
- No Node. The page runs with `sandbox`, context isolation and `nodeIntegration` off. The only bridge is `window.minion`.
- A path that climbs out of your folder, or a symlink that leaves it, is a 404.

## Theming

Link Minion's tokens first, then your own stylesheet:

```html
<!doctype html>
<meta charset="utf-8">
<title>Standup</title>
<link rel="stylesheet" href="minion-plugin://minion.host/tokens.css">
<link rel="stylesheet" href="page.css">
<body class="mp-page">
  <script src="page.js"></script>
</body>
```

`tokens.css` follows the system's light or dark setting. It sets the colour variables you should use instead of hard-coded colours, and a base style for `body`.

| Variable | Meaning |
|---|---|
| `--text`, `--text-2` | Text, and quieter text |
| `--surface`, `--bg` | Card and window backgrounds |
| `--sep`, `--hover` | Hairlines, and a hover wash |
| `--accent`, `--ok` | The accent blue, and the OK green |
| `--r-ctl`, `--r-box` | Corner radius of a control, and of a card |
| `--font` | The system font stack |

Add `class="mp-page"` to `<body>` to lay the page out like Minion's own topic pages (Usage): the window background, sections in cards, a title row. The page is shown in a view sized to the pane slot (`#plpSlot`); `body.mp-page` fills that height and scrolls inside it. The host does not grow the view to fit the page. A list taller than the slot scrolls inside the view; a row is not left cut in half at the bottom. **Exception (in-window modal):** `coverWindow(true)` expands that same view to the window content bounds; `coverWindow(false)` puts it back. **Exception (child dialog):** `openDialog` is a separate OS window, not an expansion of this view — Scheduler New/Edit uses that, not `coverWindow`. These classes come with it:

| Class | Use |
|---|---|
| `.mp-head` | The page's title row. Put an `h1` in it and any controls (like a range switch) at its right. |
| `.mp-ico` | The coloured icon square inside the `h1`. |
| `.mp-box` | A section card. Use `.mp-bh` for its heading row, with an `h2`. |
| `.mp-tiles`, `.mp-tile` | A responsive grid of figures. In a tile: `.k` the label, `.big` the value, `.rs` a small line under it. |
| `.mp-seg` | A segmented switch of buttons. The selected one has `aria-pressed="true"`. |
| `.mp-sub` | A quiet line of text under the title. |
| `.mp-backdrop`, `.mp-sheet` | An **in-window** dialog over the page (create/edit over a list). `role="dialog"`. Default coverage is the slot. A modal that must stay in the app window and needs room calls `coverWindow(true)` first: the view (and backdrop) cover the **window content**, sidebar dimmed; the sheet is a **centered card** sized for the form — not hug-to-`#plpSlot`, not a full-window cavern. Hug the fields; grow when the body is long; max size is the window content minus inset. Body `flex:1; min-height:0; overflow-y`; head/foot `flex:none`. Foot never covers a field. Close/Cancel/Escape: `coverWindow(false)`. Do not park the plugin view. **Scheduler New/Edit is not this:** it is `openDialog` (child `BrowserWindow`). The form still uses SC16 **inside that window** (Name, Date|Time, Repeat, Project, Prompt; pad 24); the window is the **720** card — no backdrop over the list. Repeat is a first-screen Does not repeat control (T-SCHED-CAL); Custom is nested in that window; cadence is not inside Advanced. `coverWindow` is not this dialog. Rec `docs/research/scheduler-calendar.md`. |

```html
<header class="mp-head"><h1>Standup</h1>
  <div class="mp-seg"><button aria-pressed="true">Today</button><button aria-pressed="false">Week</button></div>
</header>
<section class="mp-box"><div class="mp-bh"><h2>Agents</h2></div> … </section>
<div class="mp-tiles"><div class="mp-tile"><div class="k">Runs</div><div class="big">12</div><div class="rs">this week</div></div></div>
```

### Notes behind a "?"

Minion's own pages keep long explanations out of the way: a short **?** button after a section's heading, with the note as its hover text. That "?" never looks selected: muted `--text-2` glyph, `--text-3` ring; hover and keyboard focus may gray-darken to `--text` / `--text-2`; never `--accent` and never the macOS/Electron default-button highlight. Use `tokens.css` `.qbtn` (`minion-plugin://minion.host/tokens.css`). Keep `type="button"`, `aria-label` (the hint), `cursor: help`. Do not copy the rule from agents. See [ui.md](ui.md) for the conventions.

### Your own title row

With `"header": "own"` on the topic, Minion draws no title and your page draws a `.mp-head` itself. To show the same icon as the sidebar, use `minion-plugin://<your id>/_topic/<topic id>.svg`: Minion draws that file from your topic's `icon` and `color`.
