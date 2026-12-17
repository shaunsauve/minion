// PLUG-4 (docs/specs/minion-plugins.md "Plugin: browser", BR1-BR7): a Browsers topic fed by the extension's browser.tabs and browser.signin records.
// Needs no permission: it reads nothing outside its own data folder. All logic is in core.mjs; this file only connects it to `minion`.
// See also:
//   tray/plugins/browser/core.mjs - checks, state and views.
//   tray/plugins/browser/page.html - the Browsers page, which calls the handlers below.
//   extension/ - the reporter packs (lib/ + apps/chromium + apps/firefox), the only sender of these kinds.
import { createState } from "./core.mjs";

export default async function (minion) {
  const state = createState({ store: minion.store, link: (id, url) => minion.hub.open(id, url) });

  const refresh = async () => {
    await minion.ui.setGlance({ rows: await state.glanceRows() });
    await minion.ui.post("changed", null).catch(() => {});
  };
  const accept = (apply) => async (stored) => {
    try { await apply(stored); } catch (e) { minion.log(`dropped a ${stored?.kind} record: ${e.message}`); return; }
    await refresh();
  };

  minion.hub.onRecord("browser.tabs", accept(state.recordTabs));
  minion.hub.onRecord("browser.signin", accept(state.recordSignin));
  // BR7: the hub asks here for `records {kind: "tabs"}` and "browser.tabs"; the 2 s budget is the host's.
  minion.hub.answer("browser.tabs", (args) => state.rows("browser.tabs", args));
  minion.hub.answer("browser.signin", (args) => state.rows("browser.signin", args));

  // BR8, BR9: the agents' two ops. The hub routes browser_profiles and browser_open here (hubOps); a refusal's words reach the agent as they are.
  minion.hub.op("browser_profiles", (args) => state.profiles(args));
  minion.hub.op("browser_open", async (args, ctx) => { try { return await state.open(args, ctx); } finally { await refresh().catch(() => {}); } });

  minion.handle("view", () => state.view());
  // A page call arrives as its arguments: window.minion.call("rename", {browser, id, label}) is fn({browser, id, label}); `first` also takes a list.
  const first = (args) => (Array.isArray(args) ? args[0] : args) ?? {};
  minion.handle("rename", async (args) => { const { browser, id, label } = first(args); await state.rename(browser, id, label); await refresh(); return state.view(); });
  minion.handle("allowOpen", async (args) => { const { browser, id, allow } = first(args); await state.setAllow(browser, id, allow === true); await refresh(); return state.view(); });
  minion.handle("forget", async (args) => { const { browser, id } = first(args); await state.forget(browser, id); await refresh(); return state.view(); });

  // The glance shows the last value pushed even before the first record, so set it once the factory has returned. "Not reporting" ages, so repeat.
  let timer = null;
  minion.on("start", async () => { await refresh(); timer = setInterval(() => refresh().catch(() => {}), 60_000); timer.unref?.(); });
  minion.on("stop", () => { if (timer) clearInterval(timer); });
}
