// The popover's one tab contract. Anything that wants a tab in the glance popover registers here: the
// built-in Usage module (usage/glance-tab.mjs) and every plugin the operator turned "Show in popover" on for
// (main.mjs syncs those from plugins.sections()). Pure: no Electron, so main.mjs and the tests share it.
//
// See also:
//   usage/glance-tab.mjs - the built-in Usage tab, order 0, kind "usage".
//   plugins/host.mjs - sections() and the ui.setGlance row sanitizer feeding kind "rows" tabs.
//   glance.html - draws the tab row from list() and each tab by its kind.
//   docs/specs/minion-plugins.md - the plugin-facing row fields.

export const USAGE_TAB = "usage";

// kind "usage": the rich renderer (bars, levels, hover card). kind "rows": the generic status renderer plugins use.
export const KINDS = new Set(["usage", "rows"]);

// The tab row is chrome for choosing between pages; with one page there is nothing to choose.
export const tabRowVisible = (list) => Array.isArray(list) && list.length > 1;

export function createTabs() {
  const entries = new Map(); // id -> {id, title, order, kind, more, source, seq}
  const listeners = new Set();
  let seq = 0;
  const notify = () => { for (const fn of [...listeners]) fn(); };

  // `more` (optional) is the plugin id the tab's "More…" link opens; built-ins leave it out.
  function register({ id, title, order = 100, kind = "rows", source, more }) {
    if (typeof id !== "string" || !id) throw new Error("tab needs an id");
    if (!KINDS.has(kind)) throw new Error(`unknown tab kind: ${kind}`);
    if (entries.has(id)) throw new Error(`tab already registered: ${id}`);
    const entry = { id, title: String(title || id), order: Number(order) || 0, kind, more, source: typeof source === "function" ? source : () => null, seq: seq++ };
    entries.set(id, entry);
    notify();
    return () => { if (entries.get(id) === entry) { entries.delete(id); notify(); } };
  }

  const list = () => [...entries.values()]
    .sort((a, b) => a.order - b.order || a.seq - b.seq)
    .map((e) => ({ id: e.id, title: e.title, kind: e.kind, ...(e.more ? { more: e.more } : {}) }));

  // What a tab shows now; a throwing source is an empty tab, never a broken popover.
  function content(id) {
    try { return entries.get(id)?.source() ?? null; } catch { return null; }
  }

  const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  return { register, list, content, onChange };
}
