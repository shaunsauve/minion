// What crosses from a plugin into Minion's own UI is cleaned here, once: the id shapes, the rows a plugin sets, the cards on them.
// Pure; host.mjs re-exports these so existing imports keep working. Spec: docs/specs/minion-plugins.md P11.

export const OPEN_ID = /^[A-Za-z0-9_.:-]{1,64}$/; // an opaque id a row or a subject carries
export const ICON_ID = /^[a-z0-9-]{1,24}$/;       // a provider id naming one of Minion's own icon files

// Rows from the host carry an icon id the host already validated; they cross as Minion's own icon markup (iconSvg(id)), or without one.
export function resolveRowIcons(rows, iconSvg) {
  return rows.map((r) => {
    if (!r.icon) return r;
    const { icon, ...rest } = r;
    const svg = iconSvg(icon);
    return svg ? { ...rest, icon: svg } : rest;
  });
}
