// PLUG-1 (P10): what the minion-plugin:// scheme serves. minion-plugin://<id>/<path> is a file inside that plugin's folder and nothing
// else (a path that climbs out, or a symlink that leaves, is a 404); minion-plugin://minion.host/tokens.css is the theme tokens.
// See also:
//   tray/main.mjs - registers the scheme and passes servePlugin() to protocol.handle.
//   tray/plugins/page-preload.cjs - the one preload a plugin page gets.
import fs from "node:fs";
import path from "node:path";
import { ID } from "./manifest.mjs";

export const CSP = "default-src 'self'; style-src 'self' minion-plugin://minion.host; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
// Chromium caches standard+secure custom-scheme ES modules unless 200s refuse the store (P10 / T-PLUGIN-NOSTORE).
export function responseHeaders(type) {
  return { "content-type": type, "content-security-policy": CSP, "cache-control": "no-store" };
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };

// Light and dark tokens the app's own pages use, so a plugin page follows the system theme without asking the host for anything.
// body.mp-page: a page laid out like the app's own topic pages (Usage): the window background, the page's title row and controls on it,
// each section in its own card (.mp-box), tiles (.mp-tile) and segmented switches (.mp-seg) as Usage draws them.
export const TOKENS_CSS = `:root{color-scheme:light dark;--text:#1d1d1f;--text-2:#6e6e73;--surface:#fff;--bg:#ececec;--sep:rgba(0,0,0,.1);--hover:rgba(0,0,0,.04);--accent:#007aff;--ok:#248a3d;--bad:#c62828;--bad-bg:#fde7e7;--r-ctl:6px;--r-box:10px;--font:-apple-system,BlinkMacSystemFont,sans-serif}
@media (prefers-color-scheme:dark){:root{--text:#f2f2f2;--text-2:#a1a1a6;--surface:#2a2a2a;--bg:#1e1e1e;--sep:rgba(255,255,255,.1);--hover:rgba(255,255,255,.05);--accent:#0a84ff;--ok:#30d158;--bad:#ff7b72;--bad-bg:#3d2222}}
html{height:100%}
body{margin:0;padding:16px;background:var(--surface);color:var(--text);font:13px/18px var(--font)}
body.mp-page{background:var(--bg);padding:0 0 20px;display:flex;flex-direction:column;gap:16px;height:100%;box-sizing:border-box;overflow:auto;min-height:0}
.mp-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.mp-head h1{margin:0;font-size:20px;line-height:26px;font-weight:600;display:flex;align-items:center;gap:10px;min-width:0}
.mp-ico{width:28px;height:28px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;color:#fff;flex:none}
.mp-ico svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.mp-box{background:var(--surface);border:.5px solid var(--sep);border-radius:var(--r-box);padding:10px 12px;min-width:0}
.mp-bh{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap}
.mp-bh h2{margin:0;font-size:13px;line-height:18px;font-weight:600}
.mp-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.mp-tile{background:var(--surface);border:.5px solid var(--sep);border-radius:var(--r-box);padding:8px 10px;min-width:0}
.mp-tile .k{font-size:11px;line-height:14px;font-weight:500;color:var(--text-2);text-transform:uppercase;letter-spacing:.04em}
.mp-tile .big{font-size:18px;line-height:26px;font-weight:600;font-variant-numeric:tabular-nums}
.mp-tile .rs{font-size:11px;line-height:14px;color:var(--text-2)}
.mp-seg{display:inline-flex;background:var(--hover);border:.5px solid var(--sep);border-radius:var(--r-ctl);padding:1px}
.mp-seg button{border:0;background:none;font:12px/18px var(--font);color:var(--text);height:20px;padding:0 8px;border-radius:5px;cursor:pointer}
.mp-seg button[aria-pressed="true"]{background:var(--surface);box-shadow:0 .5px 1.5px rgba(0,0,0,.25);font-weight:600}
.mp-seg button:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 40%,transparent);outline-offset:1px}
.mp-sub{color:var(--text-2);font-size:12px;margin-top:-10px}
[hidden]{display:none!important}
.mp-backdrop[hidden],.mp-sheet[hidden]{display:none!important}
.mp-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.18);z-index:5;animation:mp-fadein 180ms ease-out}
.mp-sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:640px;max-width:calc(100% - 48px);bottom:auto;max-height:calc(100% - 48px);z-index:6;background:var(--surface);border-radius:var(--r-box);box-shadow:0 10px 30px rgba(0,0,0,.25);padding:24px;display:flex;flex-direction:column;gap:0;min-height:0;animation:mp-drop 180ms ease-out}
.mp-sheet-head,.mp-sheet-foot{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mp-sheet-head{justify-content:space-between;padding-bottom:12px}
.mp-sheet-head h2{margin:0;font-size:15px;line-height:20px;font-weight:600}
.mp-sheet-body{flex:1 1 auto;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:16px;scroll-padding:12px;padding-bottom:16px}
.mp-sheet:not(.grow) .mp-sheet-body{flex:none;overflow-y:visible}
.mp-sheet-foot{justify-content:flex-end;padding-top:12px;border-top:.5px solid var(--sep)}
.mp-sheet.leaving,.mp-backdrop.leaving{animation:mp-fadeout 140ms ease-in forwards}
@keyframes mp-drop{from{transform:translate(-50%,calc(-50% - 24px));opacity:0}}
@keyframes mp-fadein{from{opacity:0}}
@keyframes mp-fadeout{to{opacity:0}}
@media (prefers-reduced-motion:reduce){.mp-backdrop,.mp-sheet,.mp-sheet.leaving,.mp-backdrop.leaving{animation:none!important}}
.qbtn { all: unset; display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; margin-left: 6px; padding: 0; vertical-align: 2px; box-sizing: border-box; border-radius: 50%; border: 1px solid var(--text-3, #aeaeb2); background: none; color: var(--text-2); font: 600 10px/1 -apple-system, BlinkMacSystemFont, sans-serif; cursor: help; }
.qbtn:focus, .qbtn:active { color: var(--text-2); border-color: var(--text-3, #aeaeb2); outline: none; background: none; }
.qbtn:hover, .qbtn:focus-visible { color: var(--text); border-color: var(--text-2); outline: none; }
.qbtn[hidden] { display: none; }
.hint { position: fixed; z-index: 1100; max-width: 260px; padding: 3px 8px; border-radius: 5px; background: rgba(40,40,40,.92); color: #fff; font: 11px/15px -apple-system, BlinkMacSystemFont, sans-serif; pointer-events: none; white-space: normal; box-shadow: 0 2px 8px rgba(0,0,0,.2); }`;

// A topic's icon exactly as the sidebar draws it (app.html makeTopicIcon: the topic colour in a rounded square, the manifest's icon shapes in
// white), so a page that draws its own title row (header "own") shows the same icon from the same source instead of a copy of it.
export function topicIconSvg({ color, shapes }) {
  const c = /^#[0-9a-f]{6}$/i.test(color ?? "") ? color : "#8e8e93";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><rect width="28" height="28" rx="7" fill="${c}"/><svg x="5" y="5" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes || '<circle cx="12" cy="12" r="8"/>'}</svg></svg>`;
}

// -> {status, type, body?: string, file?: string}. pluginDir(id) is the folder of an enabled plugin, or null. topicIcon(id, topicId) -> {color, shapes} or null:
// minion-plugin://<id>/_topic/<topicId>.svg is that topic's sidebar icon.
export function resolveRequest(urlText, pluginDir, topicIcon = () => null) {
  let u;
  try { u = new URL(urlText); } catch { return { status: 400 }; }
  const id = u.hostname;
  let rel;
  try { rel = decodeURIComponent(u.pathname); } catch { return { status: 400 }; }
  // minion.host: a dot makes it never a plugin id (ID), and unlike the old `_host` it is a host a CSP source can name (Chromium dropped
  // `minion-plugin://_host` from style-src, so every plugin page lost the theme tokens). `_host` is still answered for pages not yet moved.
  if (id === "minion.host" || id === "_host") return rel === "/tokens.css" ? { status: 200, type: "text/css", body: TOKENS_CSS } : { status: 404 };
  if (!ID.test(id)) return { status: 404 };
  const dir = pluginDir(id);
  if (!dir) return { status: 404 };
  const ti = /^\/_topic\/([a-z0-9][a-z0-9-]{0,40})\.svg$/.exec(rel);
  if (ti) { const t = topicIcon(id, ti[1]); return t ? { status: 200, type: "image/svg+xml", body: topicIconSvg(t) } : { status: 404 }; }
  const full = path.resolve(dir, "." + (rel === "/" ? "/page.html" : rel));
  if (!full.startsWith(dir + path.sep)) return { status: 404 };
  let real;
  try { real = fs.realpathSync(full); if (!real.startsWith(fs.realpathSync(dir) + path.sep) || !fs.statSync(real).isFile()) return { status: 404 }; } catch { return { status: 404 }; }
  return { status: 200, type: TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream", file: real };
}
