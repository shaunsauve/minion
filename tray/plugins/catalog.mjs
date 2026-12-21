// PLUG-5 (docs/specs/minion-plugins.md Catalog, CT1-CT4, CT8, CT11): the remote plugin list. Pure of Electron: the network is an injected
// `fetcher(url, {maxBytes, timeoutMs}) -> Promise<Buffer>`, the clock and the cache file are parameters, so everything here runs without a network.
// Installed plugins never call this to start or run (CT4); only the Browse tab and the daily tick do.
// See also:
//   tray/plugins/fetchinstall.mjs - downloads, verifies and installs one entry; asks `cardState` here whether the entry may be installed.
//   tray/plugins/readme.mjs - draws a fetched README as a text-only tree (CT11).
//   tray/plugins/manifest.mjs - the id pattern, API_VERSIONS and the permission words the entries are checked against.
import fs from "node:fs";
import path from "node:path";
import { API_VERSIONS, describePermissions, ID } from "./manifest.mjs";
import { writeJsonAtomic } from "./host.mjs";

export const CATALOG_URL = "https://snowcreeksoftware.com/minion/plugins/catalog.json";
export const CATALOG_BASE = "https://snowcreeksoftware.com/minion/plugins/";
export const TIMES = { fresh: 5 * 60_000, daily: 24 * 3_600_000, catalogMs: 10_000, catalogMax: 1_000_000, readmeMax: 256 * 1024, iconMax: 64 * 1024 };

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/;
const HEX64 = /^[0-9a-f]{64}$/;
export const parseSemver = (v) => { const m = SEMVER.exec(String(v)); return m ? [+m[1], +m[2], +m[3]] : null; };
// -1, 0, 1; null when either is not a version. Pre-release tags are ignored: the catalog pins plain releases.
export function cmpSemver(a, b) {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const httpsUrl = (u) => { try { return new URL(u).protocol === "https:"; } catch { return false; } };

// Returns a reason string, or null when the entry is well formed (CT2 field list). An unknown permission key is rejected rather than
// ignored, so a card can never list fewer words than the package would be held to.
export function entryProblem(e) {
  if (!isObj(e)) return "not an object";
  if (typeof e.id !== "string" || !ID.test(e.id)) return "bad id";
  const str = (k, max) => typeof e[k] === "string" && e[k].trim() && e[k].length <= max;
  if (!str("name", 40)) return "bad name";
  if (!str("author", 60)) return "bad author";
  if (!str("description", 200)) return "bad description";
  if (!httpsUrl(e.homepage)) return "homepage is not https";
  if (!parseSemver(e.version)) return "version is not semver";
  if (typeof e.firstParty !== "boolean") return "firstParty is not true or false";
  if (!parseSemver(e.minAppVersion)) return "minAppVersion is not semver";
  if (!Number.isInteger(e.apiVersion)) return "apiVersion is not an integer";
  if (!isObj(e.permissions)) return "permissions is not an object";
  const known = new Set(["exec", "projects", "accounts", "notify", "processes", "files"]);
  for (const [k, v] of Object.entries(e.permissions)) {
    if (!known.has(k)) return `unknown permission "${k}"`;
    if (k === "exec" && !(Array.isArray(v) && v.every((x) => typeof x === "string" && /^[A-Za-z0-9._+-]+$/.test(x)))) return "exec lists bare program names";
    if (k === "projects" && v !== "read" && v !== "write") return 'projects is "read" or "write"';
    if (["accounts", "processes"].includes(k) && v !== "read") return `${k} is "read"`;
    if (k === "notify" && v !== true) return "notify is true";
    if (k === "files" && !(isObj(v) && Array.isArray(v.read) && v.read.every((x) => typeof x === "string"))) return "files is {read: [paths]}";
  }
  if (e.firstParty) return e.url !== null || e.sha256 !== null ? "a first-party entry has no url or sha256" : null;
  if (typeof e.url !== "string" || !httpsUrl(e.url) || !new URL(e.url).pathname.endsWith(".tgz")) return "url is not an https .tgz";
  if (typeof e.sha256 !== "string" || !HEX64.test(e.sha256)) return "sha256 is not 64 lowercase hex";
  return null;
}

// CT2: schema first (a catalog this Minion cannot read is not used at all), then entry by entry. A non-first-party entry that reuses a
// bundled id would be Shadowed (P1), so it is dropped here too.
export function parseCatalog(raw, { bundledIds = [], log = () => {} } = {}) {
  let doc = raw;
  if (typeof raw === "string" || Buffer.isBuffer(raw)) { try { doc = JSON.parse(String(raw)); } catch { return { error: "The catalog is not readable" }; } }
  if (!isObj(doc) || doc.schema !== 1) return { error: "This catalog needs a newer Minion" };
  if (!Array.isArray(doc.plugins)) return { error: "The catalog is not readable" };
  const entries = [], seen = new Set();
  for (const e of doc.plugins) {
    const why = entryProblem(e) ?? (seen.has(e.id) ? "duplicate id" : null) ?? (!e.firstParty && bundledIds.includes(e.id) ? "id is a built-in plugin" : null);
    if (why) { log(`catalog: dropped entry ${isObj(e) ? String(e.id).slice(0, 40) : "?"}: ${why}`); continue; }
    seen.add(e.id); entries.push(e);
  }
  return { entries, updated: typeof doc.updated === "string" ? doc.updated : "" };
}

// CT3, CT8, CT9: what a card shows and whether Install / Update is allowed. `installed` is host.list(); built-in is what is bundled in this
// copy of Minion, never the entry's firstParty flag.
// badge: "builtin" | "update" | "installed" | "needs" | "comes-with" | null. action: "install" | "update" | null.
export function cardState(entry, { installed = [], bundledIds = [], appVersion }) {
  const mine = installed.find((p) => p.id === entry.id && p.status !== "shadowed");
  const base = { id: entry.id, name: entry.name, author: entry.author, description: entry.description, homepage: entry.homepage, version: entry.version, permissions: describePermissions(entry.permissions) };
  if (bundledIds.includes(entry.id)) return { ...base, badge: "builtin", action: null, note: "" };
  if (entry.firstParty) return { ...base, badge: "comes-with", action: null, note: `Comes with Minion ${entry.minAppVersion}` };
  if (cmpSemver(entry.minAppVersion, appVersion) === 1 || !API_VERSIONS.includes(entry.apiVersion)) return { ...base, badge: "needs", action: null, note: `Needs Minion ${entry.minAppVersion}` };
  if (mine) {
    const newer = mine.source?.kind === "catalog" && cmpSemver(entry.version, mine.version) === 1;
    return { ...base, badge: newer ? "update" : "installed", action: newer ? "update" : null, installedVersion: mine.version, note: "" };
  }
  return { ...base, badge: null, action: "install", note: "" };
}

// CT10: a catalog install whose id a non-empty catalog no longer lists. Informational only; nothing is removed.
export const unlisted = (p, entries) => entries.length > 0 && p.source?.kind === "catalog" && !entries.some((e) => e.id === p.id);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function createCatalog({ fetcher, cacheFile, readmeDir, now = Date.now, bundledIds = () => [], log = console.log }) {
  let cache = null; // {fetchedAt, raw}: the last catalog that parsed
  try { cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")); } catch { cache = null; }
  let error = ""; // why the last fetch did not produce a catalog
  let busy = null;
  const icons = new Map();

  const view = () => {
    const have = cache?.raw ? parseCatalog(cache.raw, { bundledIds: bundledIds(), log: () => {} }) : null;
    const entries = have?.entries ?? [];
    return { entries, fetchedAt: cache?.fetchedAt ?? 0, updated: have?.updated ?? "", error, offline: !!error && entries.length > 0, empty: !entries.length };
  };

  // CT4. A catalog that fails to fetch or parse leaves the previous good one in place, and `error` says why for the footer.
  function refresh({ force = false } = {}) {
    if (!force && cache && now() - cache.fetchedAt < TIMES.fresh) return Promise.resolve(view());
    if (busy) return busy;
    busy = (async () => {
      try {
        const buf = await fetcher(CATALOG_URL, { maxBytes: TIMES.catalogMax, timeoutMs: TIMES.catalogMs });
        const parsed = parseCatalog(buf, { bundledIds: bundledIds(), log });
        if (parsed.error) { error = parsed.error; return; }
        cache = { fetchedAt: now(), raw: JSON.parse(String(buf)) };
        error = "";
        try { writeJsonAtomic(cacheFile, cache, 0o600); } catch (e) { log("catalog: could not save the cache:", e.code ?? e.message); }
      } catch (e) {
        error = "snowcreeksoftware.com did not answer";
        log("catalog: fetch failed:", e?.message ?? e);
      }
    })().then(view).finally(() => { busy = null; });
    return busy;
  }
  // Called on a timer by main: one fetch per 24 h at most (CT4).
  const tick = () => (now() - (cache?.fetchedAt ?? 0) >= TIMES.daily ? refresh({ force: true }) : Promise.resolve(view()));

  const entryOf = (id) => view().entries.find((e) => e.id === id) ?? null;

  // README and icon are found by id (CT11); the id must be a listed one, so a page cannot make the host fetch an arbitrary path.
  async function readme(id) {
    if (!entryOf(id)) return "";
    const file = readmeDir ? path.join(readmeDir, `${id}.md`) : null;
    try {
      const buf = await fetcher(`${CATALOG_BASE}${id}/README.md`, { maxBytes: TIMES.readmeMax, timeoutMs: TIMES.catalogMs });
      const text = buf.subarray(0, TIMES.readmeMax).toString("utf8");
      if (file) { try { fs.mkdirSync(readmeDir, { recursive: true }); fs.writeFileSync(file, text); } catch { /* the cache is best effort */ } }
      return text;
    } catch { try { return file ? fs.readFileSync(file, "utf8") : ""; } catch { return ""; } }
  }
  async function icon(id) {
    if (!entryOf(id)) return "";
    if (icons.has(id)) return icons.get(id);
    let out = "";
    try {
      const buf = await fetcher(`${CATALOG_BASE}${id}/icon.png`, { maxBytes: TIMES.iconMax, timeoutMs: TIMES.catalogMs });
      if (buf.length <= TIMES.iconMax && buf.subarray(0, 8).equals(PNG)) out = `data:image/png;base64,${buf.toString("base64")}`;
    } catch { /* a letter tile is drawn instead */ }
    icons.set(id, out);
    return out;
  }

  return { refresh, tick, view, entryOf, readme, icon };
}
