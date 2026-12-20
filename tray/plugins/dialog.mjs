// Child plugin dialog (T-SCHED-WIN): the file a page may load is a relative path in its own folder.
// See also:
//   tray/main.mjs - openPluginDialog BrowserWindow (parent/modal) and pluginViews register.
//   tray/plugins/page-preload.cjs - window.minion.ui.openDialog.

export const DIALOG_WIDTH = 720;
export const DIALOG_MIN_HEIGHT = 560;

export function dialogFileRel(file) {
  const raw = String(file ?? "");
  const f = raw.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!f || f.includes("\0") || f.includes("://")) return null;
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return null;
  const parts = f.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  if (!parts.every((p) => /^[A-Za-z0-9._-]+$/.test(p))) return null;
  return parts.join("/");
}

export function dialogQuery(query) {
  if (!query || typeof query !== "object" || Array.isArray(query)) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v == null || v === "") continue;
    const key = String(k);
    if (!/^[A-Za-z0-9_-]+$/.test(key)) continue;
    sp.set(key, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function dialogUrl(pluginId, file, query) {
  const id = String(pluginId ?? "");
  const rel = dialogFileRel(file);
  if (!id || !rel) return null;
  return `minion-plugin://${id}/${rel}${dialogQuery(query)}`;
}
