import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS_TABS, settingsTabOf, routeOpen, cleanTab, appMenuTemplate, popoverMenuTemplate } from "./settingsroute.mjs";

// NO-FOLD: pure routing; the one table of where every old entry point now lands.
test("old pane names route to a Settings tab, dashboards stay in the main window", () => {
  for (const v of ["notifications", "appearance", "plugins"]) assert.deepEqual(routeOpen({ view: v }), { window: "settings", tab: v });
  assert.deepEqual(routeOpen({ view: "settings" }), { window: "settings", tab: "general" });
  for (const o of [{}, { view: "account", id: "a" }, { view: "plugin", id: "x" }, { view: "projects" }]) assert.deepEqual(routeOpen(o), { window: "main" });
  assert.equal(settingsTabOf("usage"), null);
  assert.equal(cleanTab("bogus"), "general");
  assert.equal(cleanTab("appearance"), "appearance");
  assert.deepEqual(SETTINGS_TABS, ["general", "notifications", "appearance", "plugins"]);
});

test("menus carry Settings… on Cmd-comma and Quit", () => {
  const calls = [];
  const pop = popoverMenuTemplate({ openSettings: () => calls.push("s"), openHelp: () => calls.push("h"), quit: () => calls.push("q") });
  assert.deepEqual(pop.filter((i) => i.label).map((i) => i.label), ["Settings…", "Help", "Quit Minion"]);
  pop[0].click(); pop[1].click(); pop[3].click();
  assert.deepEqual(calls, ["s", "h", "q"]);
  const app = appMenuTemplate("Minion", () => {}, () => calls.push("mh"));
  const item = app[0].submenu.find((i) => i.label === "Settings…");
  assert.equal(item.accelerator, "CmdOrCtrl+,");
  assert.ok(app[0].submenu.some((i) => i.role === "quit"));
  assert.ok(app.some((m) => m.role === "editMenu"));
  const help = app.find((m) => m.role === "help");
  help.submenu[0].click();
  assert.equal(help.submenu[0].label, "Minion Help");
  assert.equal(calls.at(-1), "mh");
});
