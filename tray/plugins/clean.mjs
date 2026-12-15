// What crosses from a plugin into Minion's own UI is cleaned here, once: the id shapes, the rows a plugin sets, the cards on them.
// Pure; host.mjs re-exports these so existing imports keep working. Spec: docs/specs/minion-plugins.md P11.

export const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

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

const MAX_ROWS = 50; // the popover scrolls past 2/3 of the screen; 8 was too few to list every agent (operator, 2026-12-13)
const LEVELS = new Set(["ok", "warn", "bad"]);
const MAX_SPARK = 24;
const STATUSES = new Set(["working", "idle"]);

// P11: what a plugin's glance rows may carry. `meter` (0-100) draws as a thin bar coloured by `level`; anything not a finite number is dropped.
const cleanSpark = (a) => a.slice(-MAX_SPARK).map((v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0));
function cleanCard(c) {
  return {
    lines: (Array.isArray(c.lines) ? c.lines : []).slice(0, 8).map((l) => ({ label: text(l?.label, 40), value: text(String(l?.value ?? ""), 120) })),
    ...(Array.isArray(c.spark) ? { spark: cleanSpark(c.spark) } : {}),
    ...(typeof c.sparkLabel === "string" ? { sparkLabel: text(c.sparkLabel, 60) } : {}),
  };
}
export function cleanGlanceRows(rows, { accounts = false } = {}) {
  return (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS).map((r) => ({
    label: text(r?.label, 80),
    ...(r?.value !== undefined ? { value: text(String(r.value), 80) } : {}),
    ...(LEVELS.has(r?.level) ? { level: r.level } : {}),
    ...(typeof r?.meter === "number" && Number.isFinite(r.meter) ? { meter: Math.min(100, Math.max(0, r.meter)) } : {}),
    // open: an opaque id the row hands back to the plugin's page as its location hash.
    ...(typeof r?.open === "string" && OPEN_ID.test(r.open) ? { open: r.open } : {}),
    // icon: a provider id ("claude", "grok", …); main draws Minion's own icon file for it, never anything the plugin supplies.
    ...(typeof r?.icon === "string" && ICON_ID.test(r.icon) ? { icon: r.icon } : {}),
    // status: "working" or "idle", drawn by the popover as its own glyph (a pulse, or Zzz) before the value.
    ...(STATUSES.has(r?.status) ? { status: r.status } : {}),
    // account: the id of the account this row's subject runs as (docs/specs/minion-modules.md); kept only for a plugin allowed accounts:read. Main draws that account's usage at the bottom of the row's card.
    ...(accounts && typeof r?.account === "string" && OPEN_ID.test(r.account) ? { account: r.account } : {}),
    // card: the hover card for this row, like a Usage account's: up to 8 {label, value} lines and an optional spark: up to 24 numbers 0-100, the timeline the card draws.
    ...(r?.card && typeof r.card === "object" ? { card: cleanCard(r.card) } : {}),
  }));
}

// A stored or submitted preference value, cleaned to its declared type; undefined when it does not fit.
export function cleanPref(d, v) {
  if (v === undefined || v === null) return undefined;
  switch (d.type) {
    case "number": { const n = Number(v); return Number.isFinite(n) ? Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, n)) : undefined; }
    case "boolean": return v === true || v === false ? v : undefined;
    case "choice": return d.options.includes(v) ? v : undefined;
    case "time": return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined;
    default: return typeof v === "string" ? v.slice(0, 500) : undefined;
  }
}
