# Writing a Minion plugin

Minion is a Mac menu-bar app that reports on your AI agents and plans. A **plugin** adds a feature to it: a page in the app window, rows in the menu-bar popover, a menu item, settings, notifications. This folder is everything you need to write one.

## What a plugin is

- A **folder**. Its `package.json` has a `minion` key. The folder name is the plugin id.
- It runs in **its own process**. If it crashes or hangs, Minion keeps working and restarts it.
- Its page (if it has one) is a **separate, sandboxed web page** inside Minion's window.
- The user sees what it asks for, in words, and agrees before it runs the first time.

Permissions are consent, not a sandbox. A plugin is Node code running as the user, so say honestly what yours does.

## Quick start (5 minutes)

1. Open the template repository, [shaunsauve/minion-plugin-template](https://github.com/shaunsauve/minion-plugin-template), and click **Use this template**. Clone your copy.
2. In `package.json`, change `name`, `minion.id` (2 to 32 characters: `a-z`, `0-9`, `-`, starting with a letter), `title` and `description`. The folder you install must have the same name as `minion.id`.
3. Run `npm test`. The template has a test with a stand-in `minion` object.
4. In Minion open **Plugins**, then **Installed**, then **Developer: install from folder…**. Pick your folder.
5. Turn the plugin on and agree to its permissions. It is labelled **Unreviewed** until it is in the catalog.
6. Change the code, then install from the folder again to pick the change up.

Minion never runs `npm install`. If you use packages, bundle them into the folder.

## The mental model

```
your folder
  package.json   the manifest: id, permissions, what you add to Minion
  index.mjs      the backend: runs in its own process, gets a `minion` object
  page.html      the page: runs in a sandbox, gets `window.minion`
```

- **Backend.** `index.mjs` default-exports a function. Minion calls it once with the `minion` object. Everything on that object is a message to Minion, so a call can be refused (no permission) or time out (10 seconds). Start timers on the `start` event, not in the function body. See [backend-api.md](backend-api.md).
- **Page.** `window.minion.call("name", x, y)` runs the handler you registered with `minion.handle("name", fn)` in the backend, as `fn(x, y)`. The backend pushes data to the page with `minion.ui.post(topic, data)`. See [page-api.md](page-api.md).
- **Other modules.** Modules never import each other. They link only through Minion, by shared subject ids (an account id, a project id), and a module that is missing is the normal case. Your plugin must draw correctly when another gives it nothing. See [ui.md](ui.md).

A smallest backend:

```js
export default async function activate(minion) {
  minion.handle("hello", async (name) => `Hello, ${name}`);
  minion.on("start", () => minion.ui.setGlance({ rows: [{ label: "Hello", value: "ready", level: "ok" }] }));
}
```

## Pages

| Page | What it covers |
|---|---|
| [manifest.md](manifest.md) | Every field of `package.json`'s `minion` key, every permission, a full example |
| [backend-api.md](backend-api.md) | Every member of the `minion` object, with signatures and the permission each needs |
| [page-api.md](page-api.md) | `window.minion` in a page, what a page may not do, theming |
| [ui.md](ui.md) | Where a plugin can appear, the row vocabulary, slots, UI conventions |
| [testing-and-publishing.md](testing-and-publishing.md) | Testing without Minion, packing, the catalog |

## Worked examples

These plugins ship inside Minion and use the same API you do.

- [agents](../../tray/plugins/agents/) (shown as Activity): several topics, a hidden topic, a page's own settings, slots, a service.
- [scheduler](../../tray/plugins/scheduler/): commands, a menu item, preferences, `exec`, notifications.
- [browser](../../tray/plugins/browser/): hub kinds and hub ops, with a browser extension.
- [phone](../../tray/plugins/phone/): `usage`, `serve`, a service call.

The design rules behind all of this are in [docs/specs/minion-plugins.md](../specs/minion-plugins.md) and [docs/specs/minion-modules.md](../specs/minion-modules.md).

## For maintainers: keep these current

A change to the plugin API or manifest updates `docs/plugins/` in the same commit; `tray/plugins/docs.test.mjs` enforces it. The test reads the code (the `minion` object, `window.minion`, the permission and contribution lists in `tray/plugins/manifest.mjs`) and fails with the name that is missing and the page to update. It checks that a name is mentioned, not that the words are right, so read the page you touch.
