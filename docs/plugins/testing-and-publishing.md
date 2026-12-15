# Testing and publishing

## Testing without Minion

Keep your logic in plain modules with no `minion` calls, and test those with `node --test`. For the entry point, pass `activate` a stand-in `minion` object that records what it is given. The [template](https://github.com/shaunsauve/minion-plugin-template) does this in `core.test.mjs`:

```js
function fakeMinion(prefs = { greeting: "Hello" }) {
  const store = new Map(), handlers = {}, registered = {}, events = {}, glances = [];
  return {
    glances, handlers, registered, events,
    store: { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } },
    prefs: { get: async () => prefs },
    ui: { setGlance: (g) => glances.push(g), post: () => {} },
    notify: () => {},
    commands: { register: (id, fn) => { registered[id] = fn; } },
    handle: (m, fn) => { handlers[m] = fn; },
    on: (e, fn) => { events[e] = fn; },
    log: () => {},
  };
}

test("start draws the popover row", async () => {
  const m = fakeMinion();
  await activate(m);
  await m.events.start();
  assert.equal(m.glances.at(-1).rows[0].label, "Hello");
});
```

Stub only what your plugin uses. Remember the real object returns promises, and that a handler is called as `fn(x, y)`.

Then try the real thing: **Plugins, Installed, Developer: install from folder…** on the exact folder you will pack. Check the page in light and dark mode, turn the plugin off and on, and read Minion's log for `[plugin <id>]` lines.

Minion's own tests use `tray/plugins/testkit.mjs`, which has fake plugin processes that speak Minion's real wire protocol. It is not part of the plugin API, so do not depend on it. The bundled plugins show tests at every size, for example [scheduler](../../tray/plugins/scheduler/) and [phone](../../tray/plugins/phone/).

## Packing

A plugin package is a `.tgz` of the folder.

- Everything it needs is inside. Minion never runs `npm install`. Bundle your code (for example with esbuild into one `index.mjs`) or include the production `node_modules` you need.
- No symlinks, no hard links, no files outside the folder. Minion refuses an archive with any of them.
- Leave out `.git`, tests and tooling.
- Limits: 50 MB packed, 200 MB unpacked, 5,000 entries.

The template's `scripts/pack.mjs` checks your manifest, packs, and prints the sha256 and a catalog entry. By hand, from the folder's parent:

```sh
tar -czf standup-1.2.0.tgz --exclude .git --exclude '.DS_Store' standup
shasum -a 256 standup-1.2.0.tgz
```

The archive may hold the folder itself or just its contents. Only `.tgz` is accepted.

## Releasing

Attach the archive to a GitHub release in your own repository, tagged with the version:

```sh
gh release create v1.2.0 standup-1.2.0.tgz --title "standup 1.2.0"
```

**Never replace a release asset once its hash is in the catalog.** Minion checks the sha256 on every install, so a replaced asset stops installing for everyone. New bytes mean a new version.

## The catalog

Minion's **Plugins, Browse** lists plugins from a reviewed catalog. The catalog lives in the repository [shaunsauve/minion-plugins](https://github.com/shaunsauve/minion-plugins). Each plugin's package stays in its author's own GitHub release; the catalog pins one version and the sha256 of its package, so every new version is a new reviewed pull request.

Open a pull request against that repository, changing only `catalog.json` (your one entry) and your `<id>/` folder:

```json
{ "id": "standup", "name": "Standup", "author": "Jane Doe",
  "description": "Each morning, lists what your agents changed yesterday, per project.",
  "homepage": "https://github.com/janedoe/minion-standup", "version": "1.2.0", "firstParty": false,
  "minAppVersion": "0.2.0", "apiVersion": 1,
  "permissions": { "projects": "read", "notify": true },
  "url": "https://github.com/janedoe/minion-standup/releases/download/v1.2.0/standup-1.2.0.tgz",
  "sha256": "<the 64 hex characters from shasum>" }
```

- `permissions` must be exactly your manifest's, or Minion refuses the install.
- `description` is one sentence, at most 200 characters. If the plugin talks to any network service, say so: the permission vocabulary has no network entry, so the description is where a user learns it.
- `<id>/README.md` is shown in the app's detail view as plain text with simple markdown (headings, lists, code, emphasis). HTML is shown as text and images are not loaded.
- `<id>/icon.png` is optional: 128 by 128 PNG, at most 64 KB. No SVG.
- An update is the same pull request with `version`, `url` and `sha256` changed, plus the README if it changed. If the permissions change, say so in the PR: users will be asked to agree again.

### What a reviewer checks

1. The download at `url` has the sha256 you gave.
2. The archive holds only regular files and directories: no `..`, no absolute paths, no links.
3. Its `package.json` `minion.id`, `version` and `permissions` match the entry.
4. The code: your `main` and everything it imports that is not a widely used library. Network calls, writes outside `minion.dataDir`, `child_process` used around `minion.exec`, and anything the description does not mention.
5. It installs from the folder, asks for consent, and works.
6. The README and icon follow the rules above, and the PR touches nothing else.

Approval means "we read this exact package and it does what it says". It does not mean it is safe in every way, and Minion says so.

The rules behind this are CT1 to CT13 in [docs/specs/minion-plugins.md](../specs/minion-plugins.md).
