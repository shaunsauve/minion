// PLUG-5 (docs/specs/minion-plugins.md CT1, CT5-CT7, CT9): download one catalog entry, prove it is what was reviewed, unpack it in process
// and hand the folder to the host's ordinary install. The network is an injected fetcher so this runs without one. Any failed step leaves
// nothing under plugins/ and removes its download and temp folder. Nothing here runs plugin code, a shell, `tar`, or `npm`.
// See also:
//   tray/plugins/catalog.mjs - the entry list and `cardState`, which decides whether an entry may be installed or updated at all.
//   tray/plugins/install.mjs - `installFromDir`, the folder copy this ends in (via host.install, which also records the source).
//   tray/plugins/manifest.mjs - P3 validation, `permsHash` and the permission words used to name a mismatch.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { cardState } from "./catalog.mjs";
import { describePermissions, permsHash, readPlugin } from "./manifest.mjs";

export const LIMITS = { download: 50 * 1024 * 1024, unpacked: 200 * 1024 * 1024, entries: 5000, downloadMs: 60_000 };

// ---- the tar reader (CT5 step 3) ----
const octal = (buf) => parseInt(buf.toString("latin1").replace(/\0.*$/, "").trim() || "0", 8);
const cstr = (buf) => buf.toString("utf8").replace(/\0.*$/s, "");

function safeRel(name) {
  const p = name.replace(/\/+$/, "");
  if (!p || p.includes("\0") || p.includes("\\") || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  const segs = p.split("/").filter((s) => s !== "." && s !== "");
  if (!segs.length || segs.includes("..")) return null;
  return segs.join("/");
}

// Returns [{path, dir, data}] or throws Error with the reason. Only regular files and directories pass; every other typeflag fails the
// whole archive, as does a path that is absolute, has a `..` segment, or has a backslash. Sizes are counted from the headers before any
// file is written, and gunzip itself is capped, so a small archive cannot inflate past the limit.
export function readTgz(buf, { maxUnpacked = LIMITS.unpacked, maxEntries = LIMITS.entries } = {}) {
  let tar;
  try { tar = zlib.gunzipSync(buf, { maxOutputLength: maxUnpacked + 16 * maxEntries * 1024 }); } catch (e) { throw new Error(e?.code === "ERR_BUFFER_TOO_LARGE" ? "The package is too large when unpacked" : "The package is not a .tgz"); }
  const out = [];
  let off = 0, total = 0, longName = null;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const size = octal(h.subarray(124, 136));
    const type = String.fromCharCode(h[156] || 48);
    const dataStart = off + 512;
    if (!(size >= 0) || dataStart + size > tar.length) throw new Error("The package is truncated");
    off = dataStart + Math.ceil(size / 512) * 512;
    if (type === "x" || type === "g") continue; // pax records: a path override is ignored, the ustar name below still applies and is checked
    if (type === "L") { longName = cstr(tar.subarray(dataStart, dataStart + size)); continue; }
    const prefix = cstr(h.subarray(345, 500));
    const name = longName ?? (prefix ? `${prefix}/${cstr(h.subarray(0, 100))}` : cstr(h.subarray(0, 100)));
    longName = null;
    if (type !== "0" && type !== "5") throw new Error(`The package holds a link or special file (${name.slice(0, 60)})`);
    const rel = safeRel(name);
    if (!rel) throw new Error(`The package holds an unsafe path (${name.slice(0, 60)})`);
    if (out.length >= maxEntries) throw new Error("The package has too many files");
    if (type === "0") { total += size; if (total > maxUnpacked) throw new Error("The package is too large when unpacked"); }
    out.push({ path: rel, dir: type === "5", data: type === "0" ? tar.subarray(dataStart, dataStart + size) : null });
  }
  return out;
}

// Writes the entries under `dest` (a fresh, empty folder) and returns the plugin folder: the single top-level directory when there is one.
export function writeEntries(entries, dest) {
  const root = path.resolve(dest);
  for (const e of entries) {
    const full = path.resolve(root, e.path);
    if (full !== root && !full.startsWith(root + path.sep)) throw new Error("The package holds an unsafe path");
    if (e.dir) { fs.mkdirSync(full, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, e.data, { flag: "wx", mode: 0o644 });
  }
  const tops = new Set(entries.map((e) => e.path.split("/")[0]));
  const only = tops.size === 1 ? [...tops][0] : null;
  const onlyIsDir = only && entries.some((e) => e.path === only ? e.dir : e.path.startsWith(only + "/"));
  return onlyIsDir ? path.join(root, only) : root;
}

// ---- the pipeline ----
const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

// CT5 step 4 / CT7: the package must be exactly what the entry said. Returns the reason or null.
export function matchProblem(entry, folder) {
  const pkg = readJsonFile(path.join(folder, "package.json"));
  const id = pkg?.minion?.id;
  if (typeof id !== "string") return "The package has no plugin id";
  const v = readPlugin(folder, id);
  if (!v.ok) return `The package is not a plugin: ${v.reason}`;
  const m = v.manifest;
  if (m.id !== entry.id) return `The package is "${m.id}", the catalog lists "${entry.id}"`;
  if (m.version !== entry.version) return `The package is version ${m.version}, the catalog lists ${entry.version}`;
  if (permsHash(m.permissions) !== permsHash(entry.permissions)) {
    const listed = new Set(describePermissions(entry.permissions));
    const extra = describePermissions(m.permissions).filter((w) => !listed.has(w));
    return extra.length ? `The package asks for ${extra.join("; ")}, which the catalog does not list` : "The package asks for different permissions than the catalog lists";
  }
  return null;
}

// `mode` is what the button said: "install" or "update". The same checks as the card (built-in, too new, no downgrade) run again here, so a
// stale page cannot install what the card would have refused. Throws Error(message) with the operator-facing reason.
export async function installFromCatalog({ entry, mode, fetcher, downloadsDir, host, bundledIds = [], appVersion }) {
  const card = cardState(entry, { installed: host.list(), bundledIds, appVersion });
  if (card.action !== mode) throw new Error(card.note || (card.badge === "installed" ? `${entry.name} is already installed` : card.badge === "builtin" ? `${entry.name} comes with Minion` : `${entry.name} cannot be ${mode === "update" ? "updated" : "installed"} from the catalog`));
  fs.mkdirSync(downloadsDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(downloadsDir, `${entry.id}-`));
  try {
    let bytes;
    try { bytes = await fetcher(entry.url, { maxBytes: LIMITS.download, timeoutMs: LIMITS.downloadMs, redirects: "https" }); } catch { throw new Error(`Could not download ${entry.id}`); }
    const file = path.join(work, `${entry.id}-${entry.version}.tgz`);
    fs.writeFileSync(file, bytes);
    if (crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== entry.sha256) throw new Error("The download does not match the catalog");
    const dest = path.join(work, "unpacked");
    fs.mkdirSync(dest);
    const folder = writeEntries(readTgz(bytes), dest);
    const bad = matchProblem(entry, folder);
    if (bad) throw new Error(bad);
    return await host.install(folder, { kind: "catalog", url: entry.url, version: entry.version, sha256: entry.sha256 });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ---- the real network (main.mjs passes Electron's net.fetch; tests pass a fake) ----
// CT1: catalog, README and icon follow redirects only to https on snowcreeksoftware.com; a package download (redirects: "https") may be
// redirected to any https host, because a GitHub release asset is served from a CDN. No cookies, no credentials, a fixed user agent.
export function httpsFetcher(fetchFn, { userAgent }) {
  return async function fetcher(url, { maxBytes, timeoutMs, redirects = "site" }) {
    let u = new URL(url);
    for (let hops = 0; hops < 6; hops++) {
      const okHost = redirects === "https" ? u.protocol === "https:" : u.protocol === "https:" && (u.hostname === "snowcreeksoftware.com" || u.hostname.endsWith(".snowcreeksoftware.com"));
      if (!okHost) throw new Error("refused redirect");
      const res = await fetchFn(u.href, { redirect: "manual", credentials: "omit", headers: { "user-agent": userAgent }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 300 && res.status < 400) { const loc = res.headers.get("location"); if (!loc) throw new Error("bad redirect"); u = new URL(loc, u); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const chunks = [];
      let n = 0;
      for await (const c of res.body) { n += c.length; if (n > maxBytes) throw new Error("too large"); chunks.push(Buffer.from(c)); }
      return Buffer.concat(chunks);
    }
    throw new Error("too many redirects");
  };
}
