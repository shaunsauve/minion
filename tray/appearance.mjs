// Appearance settings (docs/specs/minion-appearance.md, E45). Pure: no Electron, no clock. main.mjs keeps appearance.json in
// userData and broadcasts payloadOf(settings); the pages apply it. Only numbers, hex colours and repo names cross IPC (R9).
// The marked blocks are copied byte for byte into tray/app.html (and card.html for the theme one); appearance.test.mjs fails if they drift.
export const DEFAULTS = { week: null, short: null, warn: 20, bad: 10, repos: [] };
export const MAX_PINS = 50;

// <appearance-theme>
// level from % left: strict on the unrounded number, so exactly `bad` is warn and exactly `warn` is ok (refresh spec R1).
// <appearance-level>
function levelOf(left, t) {
  const warn = t && Number.isFinite(t.warn) ? t.warn : 20, bad = t && Number.isFinite(t.bad) ? t.bad : 10;
  return left < bad ? "bad" : left < warn ? "warn" : "ok";
}
// </appearance-level>
// The window colours as CSS appended after the page's own tokens: light colours, then dark ones under the media query.
// payload.week / payload.short are {l, d} or null (null keeps the page's own default). Hex only; anything else is ignored.
function themeCss(p) {
  const ok = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
  let l = "", d = "";
  for (const k of ["week", "short"]) {
    const v = p && p[k];
    if (v && ok(v.l) && ok(v.d)) { l += "--win-" + k + ":" + v.l + ";"; d += "--win-" + k + ":" + v.d + ";"; }
  }
  return ":root{" + l + "}@media (prefers-color-scheme:dark){:root{" + d + "}}";
}
// </appearance-theme>

// <appearance-repos>
// The repo palette as the page's --s-1..--s-6 tokens, light and dark. A pinned colour near either of a pair reserves the pair.
const PALETTE = [
  { css: "var(--s-1)", light: "#007aff", dark: "#0a84ff" }, { css: "var(--s-2)", light: "#7a5af5", dark: "#9d87ff" },
  { css: "var(--s-3)", light: "#0b7285", dark: "#3bc9db" }, { css: "var(--s-4)", light: "#c2255c", dark: "#f06595" },
  { css: "var(--s-5)", light: "#e8590c", dark: "#ff922b" }, { css: "var(--s-6)", light: "#2f9e44", dark: "#51cf66" },
];
const NEAR = 48; // RGB distance (of 441) under which two colours count as the same one
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbDist = (a, b) => { const x = rgbOf(a), y = rgbOf(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
// names: repo names in rank order. pins: [{name, color}]. Returns {colorOf: Map name -> colour, shown: Set of names that are their own series}.
// A pinned repo always has its pinned colour and is always its own series (never folded into Other), whatever its rank.
// An unpinned repo in the top `top` ranks takes the next palette colour that is not near a pinned colour; when those run out it goes to Other.
// Every pinned colour is reserved, even for a pinned repo that is not in `names` (not seen in this range).
function assignColors(names, pins, top, palette) {
  const pal = palette || PALETTE, n = top == null ? 6 : top;
  const pinOf = new Map((pins || []).map((p) => [p.name.toLowerCase(), p.color]));
  const free = pal.filter((c) => ![...pinOf.values()].some((h) => rgbDist(h, c.light) < NEAR || rgbDist(h, c.dark) < NEAR));
  const colorOf = new Map(), shown = new Set();
  names.forEach((name, i) => {
    const pin = pinOf.get(name.toLowerCase());
    if (pin) { colorOf.set(name, pin); shown.add(name); }
    else if (i < n && free.length) { colorOf.set(name, free.shift().css); shown.add(name); }
  });
  return { colorOf, shown };
}
// </appearance-repos>

export { levelOf, themeCss, assignColors, PALETTE, NEAR, rgbDist };

const HEX = /^#[0-9a-fA-F]{6}$/;
const hexOf = (v) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : null);
const pct = (v) => {
  const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
};

// Whatever arrives (a page, a file on disk) becomes settings with only known fields. A pair of levels that is not
// 1 <= bad < warn <= 99 falls back to 20 and 10 together, so a stored file can never give a nonsense scale.
export function cleanAppearance(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  let warn = pct(r.warn) ?? DEFAULTS.warn, bad = pct(r.bad) ?? DEFAULTS.bad;
  if (!(bad < warn)) { warn = DEFAULTS.warn; bad = DEFAULTS.bad; }
  const seen = new Set(), repos = [];
  for (const p of Array.isArray(r.repos) ? r.repos : []) {
    const name = typeof p?.name === "string" ? p.name.trim().slice(0, 120) : "";
    const color = hexOf(p?.color);
    if (!name || !color || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    repos.push({ name, color });
    if (repos.length >= MAX_PINS) break;
  }
  return { week: hexOf(r.week), short: hexOf(r.short), warn, bad, repos };
}

// WCAG contrast, to judge a picked colour against the dark surface (app.html --surface, dark).
export const DARK_SURFACE = "#2a2a2a";
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luma = (h) => { const [r, g, b] = rgbOf(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export function contrast(a, b) {
  const x = luma(a), y = luma(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const toHex = (v) => "#" + v.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
// The colour the dark window gets: the picked colour when it reaches 3:1 on the dark surface, else the picked colour mixed
// toward white in 4% steps until it does (same hue family, lighter).
export function darkVariant(hex, surface = DARK_SURFACE, min = 3) {
  if (contrast(hex, surface) >= min) return hex;
  const c = rgbOf(hex);
  for (let t = 0.04; t <= 1.0001; t += 0.04) {
    const m = toHex(c.map((v) => v + (255 - v) * t));
    if (contrast(m, surface) >= min) return m;
  }
  return "#ffffff";
}

export const levelsOf = (s) => ({ warn: s.warn, bad: s.bad });

// What crosses to the pages: hex colours as {l, d} (null = the page's own default), two whole numbers, and pinned repo names with colours.
export function payloadOf(s) {
  const pair = (h) => (h ? { l: h, d: darkVariant(h) } : null);
  return { week: pair(s.week), short: pair(s.short), warn: s.warn, bad: s.bad, repos: s.repos.map((p) => ({ name: p.name, color: p.color })) };
}
