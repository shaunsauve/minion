// Where each surface lives (operator, 2026-12-15: "This isn't really settings, its more like the dashboard isn't it? Settings are instead
// opened separately on a section by section basis"). The main window holds dashboards only; app-wide settings live in a separate Settings
// window with one tab per pane. Pure, so main.mjs and the tests share one answer.
//
// See also:
//   tray/main.mjs - showApp / showSettings, the popover menu and the application menu that use these.
//   tray/app.html - the same page runs in both windows; `?mode=settings&tab=` selects the tabbed layout.

export const SETTINGS_TABS = ["general", "notifications", "appearance", "plugins"];

// A view name that used to open a pane in the main window -> the Settings tab that now owns it ("settings" alone: the first tab).
export function settingsTabOf(view) {
  if (view === "settings") return SETTINGS_TABS[0];
  return SETTINGS_TABS.includes(view) ? view : null;
}

// showApp's options -> the window that should open. Anything that is not a settings pane stays a dashboard in the main window.
export function routeOpen(opts = {}) {
  const tab = settingsTabOf(opts.view);
  return tab ? { window: "settings", tab } : { window: "main" };
}

// A tab name from the outside (a query string, a message) is only ever one of ours.
export const cleanTab = (tab) => (SETTINGS_TABS.includes(tab) ? tab : SETTINGS_TABS[0]);

// The standard macOS application menu with Settings… (⌘,) in its usual place, plus the Edit / View / Window roles Electron's default menu
// had, so copy and paste in a field and the dev shortcuts keep working.
export function appMenuTemplate(name, openSettings, openHelp) {
  return [
    { label: name, submenu: [
      { role: "about" }, { type: "separator" },
      { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings },
      { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { role: "quit" },
    ] },
    { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Minion Help", click: openHelp }] },
  ];
}

// The popover footer's "…" menu.
export function popoverMenuTemplate({ openSettings, openHelp, quit }) {
  return [
    { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings },
    { label: "Help", click: openHelp },
    { type: "separator" },
    { label: "Quit Minion", click: quit },
  ];
}
