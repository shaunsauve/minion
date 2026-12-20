// Plugin page view bounds: slot (#plpSlot) vs the BrowserWindow content rect while a modal covers the window.
// See also:
//   tray/main.mjs - coverWindow IPC, showPluginPage must not snap back to the slot while covering.
//   tray/plugins/page-preload.cjs - window.minion.ui.coverWindow.
export function pluginViewBounds(covering, slot, content) {
  if (covering) {
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    return { x: 0, y: 0, width: n(content?.width ?? content?.[0]), height: n(content?.height ?? content?.[1]) };
  }
  return slot ?? null;
}
