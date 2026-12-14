// PLUG-1 (P10): what the minion-plugin:// scheme serves. minion-plugin://<id>/<path> is a file inside that plugin's folder and nothing
// else (a path that climbs out, or a symlink that leaves, is a 404); minion-plugin://minion.host/tokens.css is the theme tokens.
// See also:
//   tray/main.mjs - registers the scheme and passes servePlugin() to protocol.handle.
//   tray/plugins/page-preload.cjs - the one preload a plugin page gets.
import fs from "node:fs";
import path from "node:path";
import { ID } from "./manifest.mjs";

export const CSP = "default-src 'self'; style-src 'self' minion-plugin://minion.host; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };

// Light and dark tokens the app's own pages use, so a plugin page follows the system theme without asking the host for anything.
export const TOKENS_CSS = `:root{color-scheme:light dark;--text:#1d1d1f;--text-2:#6e6e73;--surface:#fff;--sep:rgba(0,0,0,.1);--accent:#007aff;--font:-apple-system,BlinkMacSystemFont,sans-serif}
@media (prefers-color-scheme:dark){:root{--text:#f2f2f2;--text-2:#a1a1a6;--surface:#1e1e1e;--sep:rgba(255,255,255,.12);--accent:#0a84ff}}
body{margin:0;padding:16px;background:var(--surface);color:var(--text);font:13px/18px var(--font)}`;

// -> {status, type, body?: string, file?: string}. pluginDir(id) is the folder of an enabled plugin, or null.
export function resolveRequest(urlText, pluginDir) {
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
  const full = path.resolve(dir, "." + (rel === "/" ? "/page.html" : rel));
  if (!full.startsWith(dir + path.sep)) return { status: 404 };
  let real;
  try { real = fs.realpathSync(full); if (!real.startsWith(fs.realpathSync(dir) + path.sep) || !fs.statSync(real).isFile()) return { status: 404 }; } catch { return { status: 404 }; }
  return { status: 200, type: TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream", file: real };
}
