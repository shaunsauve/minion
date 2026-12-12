// E39 slices B and C (docs/specs/minion-hub.md H4-H8, H12, H13): the checks on a written record, the append,
// the tabs.json replace, and the read. The app is the only writer (H2); the MCP relay's disk fallback only calls queryRecords.
// See also:
//   tray/hub/server.mjs - dispatches the socket's write and records ops here.
//   tray/hub/links.mjs - receives each accepted usage record (onUsage) and joins it to an account.
//   tray/history/store.mjs - hubDir() and trim(), which deletes records- months past 3 (H12).
//   extension/sites.json - the one list of AI sites (H13), read here.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hubDir } from "../history/store.mjs";

// H13: the extension's own list, so a site added there is accepted here without a second edit.
export const SITES = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension", "sites.json"), "utf8"));
const SITE_HOSTS = new Set(SITES.map((s) => s.host));
const USAGE_HOSTS = new Set(SITES.filter((s) => s.usage).map((s) => s.host));

// H4: one table, and each door has its own kinds. store: "tabs" replaces tabs.json; anything else appends to records-.
// maxBytes: H5 (a tabs snapshot may be 16 KB). The browser's kinds are also held to H7's address check.
export const KINDS = {
  note: { doors: ["mcp"], check: (p) => checkNote(p) },
  event: { doors: ["mcp"], check: (p) => checkEvent(p) },
  usage: { doors: ["ext"], noAddresses: true, check: (p, ctx) => checkUsage(p, ctx) },
  page: { doors: ["ext"], noAddresses: true, check: (p, ctx) => checkPage(p, ctx) },
  tabs: { doors: ["ext"], noAddresses: true, maxBytes: 16384, store: "tabs", check: (p, ctx) => checkTabs(p, ctx) },
};

const MAX_BYTES = 4096;
const MAX_TEXT = 2000;
const MAX_PER_MINUTE = 60;
const MAX_PER_DAY = 5000;
const HOUR = 3_600_000;
const SUBJ = /^[a-z0-9:._/-]{0,120}$/;
const SRC = /^(mcp|ext):[a-z0-9._-]{1,40}$/;
const SECRET_KEY = /cookie|token|secret|password|authorization|bearer|session|key/i;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/;
const ADDRESS = /\S+@\S+\.\S+/;
const DAY = 86_400_000;
const STALE_MS = 15 * 60_000; // three missed 5-minute heartbeats: that browser is likely closed
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const refuse = (message) => Object.assign(new Error(message), { refusal: true });

function ulid(ms) {
  let t = "";
  for (let n = ms, i = 0; i < 10; i++, n = Math.floor(n / 32)) t = CROCKFORD[n % 32] + t;
  let r = "";
  for (const b of crypto.randomBytes(16).subarray(0, 16)) r += CROCKFORD[b % 32];
  return t + r.slice(0, 16);
}

// H7: a credential-shaped key or a JWT-shaped string anywhere in the record, subject included.
function noSecrets(v) {
  if (typeof v === "string") { if (JWT.test(v)) throw refuse("Refused: a value looks like a credential (secret shaped)."); return; }
  if (Array.isArray(v)) { v.forEach(noSecrets); return; }
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (SECRET_KEY.test(k)) throw refuse(`Refused: the key "${k}" looks like a credential (secret shaped).`);
      noSecrets(x);
    }
  }
}

// H7, browser kinds: an @-address anywhere (selected text included) is refused, never redacted.
function noAddresses(v) {
  if (typeof v === "string") { if (hasAddress(v)) throw refuse("Refused: a value looks like an email address."); return; }
  if (v && typeof v === "object") for (const x of Object.values(v)) noAddresses(x);
}

// H7: the same address pattern on the text a reader would see once the encoding is undone: NFKC folds full-width "＠".
const hasAddress = (s) => ADDRESS.test(s) || ADDRESS.test(s.normalize("NFKC"));
// A url or path is also tested percent-decoded ("%40" is "@"); text that will not decode is refused, not guessed at.
function noEncodedAddress(s) {
  let d;
  try { d = decodeURIComponent(s); } catch { throw refuse("Refused: a value is not valid percent-encoding."); }
  if (hasAddress(d)) throw refuse("Refused: a value looks like an email address.");
}

const isObj = (p) => p && typeof p === "object" && !Array.isArray(p);
const str = (v, max, what) => {
  if (typeof v !== "string") throw refuse(`${what} must be text.`);
  if (v.length > max) throw refuse(`${what} is at most ${max.toLocaleString("en-US")} characters.`);
  return v;
};

// p: {windows: {"web <name>": [usedPercent 0-100, resetsAt ISO within 400 days | null]}, acct?: 12 hex}.
// The "web " prefix is required, so a reported window can never take a fetched window's key (H10).
function checkUsage(p, { subj, t }) {
  const host = subj.startsWith("web:") ? subj.slice(4) : "";
  if (!USAGE_HOSTS.has(host)) throw refuse(`Refused: usage is taken only for a sites.json host with usage (web:<site>), not "${subj.slice(0, 60)}".`);
  if (!isObj(p) || !isObj(p.windows)) throw refuse("A usage record needs windows.");
  const entries = Object.entries(p.windows);
  if (!entries.length || entries.length > 8) throw refuse("A usage record has 1 to 8 windows.");
  const windows = {};
  for (const [key, v] of entries) {
    if (!/^web [a-z0-9 ]{1,24}$/.test(key)) throw refuse(`A reported window's key starts with "web " (H10), not "${key.slice(0, 30)}".`);
    if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "number" || !(v[0] >= 0 && v[0] <= 100)) throw refuse("A window's used percent is a number from 0-100.");
    let reset = null;
    if (v[1] !== null) {
      const ms = typeof v[1] === "string" ? Date.parse(v[1]) : NaN;
      if (Number.isNaN(ms) || Math.abs(ms - t) > 400 * DAY) throw refuse("A window's reset is an ISO time within 400 days, or null.");
      reset = v[1];
    }
    windows[key] = [v[0], reset];
  }
  if (p.acct !== undefined && !(typeof p.acct === "string" && /^[0-9a-f]{12}$/.test(p.acct))) throw refuse("acct is the first 12 hex of a SHA-256 of the site's user id.");
  return { windows, ...(p.acct !== undefined ? { acct: p.acct } : {}) };
}

// p: {url, title, text?, clipped?}. url is http(s) origin plus path: H7 refuses a query, a fragment or a user@ part.
function checkPage(p, { subj }) {
  if (!isObj(p)) throw refuse("A page needs a url and a title.");
  const url = str(p.url, 500, "A page's url");
  let u = null;
  try { u = new URL(url); } catch { /* refused below */ }
  if (!u || !["https:", "http:"].includes(u.protocol)) throw refuse("Refused: a page's url is an http or https address.");
  if (/[?#]/.test(url) || u.username || u.password || url !== u.origin + u.pathname) throw refuse("Refused: a page's url is origin and path only (no query, fragment or user@).");
  if (subj !== `web:${u.host}`) throw refuse(`A page's subject is web:<its host> (web:${u.host}).`);
  noEncodedAddress(url);
  const out = { url, title: str(p.title, 300, "A page's title") };
  if (p.text !== undefined) out.text = str(p.text, MAX_TEXT, "A page's text");
  if (p.clipped !== undefined) {
    if (typeof p.clipped !== "boolean") throw refuse("clipped is true or false.");
    out.clipped = p.clipped;
  }
  return out;
}

// p: {tabs: [{host, path, title, active}], more?}: a snapshot of the sites.json tabs, never a diff.
function checkTabs(p, { subj, src }) {
  if (subj !== `browser:${src.slice(4)}`) throw refuse(`A tabs snapshot's subject is its browser (browser:${src.slice(4)}).`);
  if (!isObj(p) || !Array.isArray(p.tabs)) throw refuse("A tabs snapshot needs a tabs list.");
  if (p.tabs.length > 40) throw refuse("A tabs snapshot holds at most 40 tabs; count the rest in more.");
  const tabs = p.tabs.map((x) => {
    if (!isObj(x)) throw refuse("A tab is an object.");
    if (!SITE_HOSTS.has(x.host)) throw refuse(`Refused: tabs are taken only for sites.json hosts, not "${String(x.host).slice(0, 60)}".`);
    const pth = str(x.path, 200, "A tab's path");
    if (!pth.startsWith("/") || /[?#]/.test(pth)) throw refuse("Refused: a tab's path is a path only (no query or fragment).");
    noEncodedAddress(pth);
    if (typeof x.active !== "boolean") throw refuse("A tab's active is true or false.");
    return { host: x.host, path: pth, title: str(x.title, 120, "A tab's title"), active: x.active };
  });
  if (p.more !== undefined && !(Number.isInteger(p.more) && p.more >= 0)) throw refuse("more is a count.");
  return { tabs, ...(p.more !== undefined ? { more: p.more } : {}) };
}

function checkNote(p) {
  if (!p || typeof p !== "object" || typeof p.text !== "string" || !p.text.trim()) throw refuse("A note needs non-empty text.");
  if (p.text.length > MAX_TEXT) throw refuse(`A note's text is at most ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  return { text: p.text };
}

function checkEvent(p) {
  if (!p || typeof p !== "object" || typeof p.name !== "string" || !p.name.trim()) throw refuse("An event needs a name.");
  if (p.name.length > 120) throw refuse("An event's name is at most 120 characters.");
  const data = p.data ?? {};
  if (typeof data !== "object" || Array.isArray(data) || data === null) throw refuse("An event's data is a flat object.");
  const entries = Object.entries(data);
  if (entries.length > 20) throw refuse("An event's data has at most 20 entries.");
  for (const [, v] of entries) {
    if (!["string", "number", "boolean"].includes(typeof v)) throw refuse("An event's data holds only string, number or boolean values (flat).");
    if (typeof v === "string" && v.length > MAX_TEXT) throw refuse(`A data string is at most ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  }
  return { name: p.name, data };
}

const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);

// tabs.json: {"ext:<browser>": {id, t, at?, p}}, one entry per browser, replaced whole by write-then-rename.
function readTabs(dir) { return readJsonFile(path.join(dir, "tabs.json")); }

// A file that will not parse is moved to <name>.bad (over an older one) and the read starts fresh, so the next write
// does not silently drop every other entry; links.json holds the operator's account choices. Missing is just empty.
export function readJsonFile(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return {}; }
  try { const v = JSON.parse(text); if (isObj(v)) return v; } catch { /* quarantined below */ }
  try { fs.renameSync(file, `${file}.bad`); } catch { /* nothing more to do */ }
  console.warn(`minion hub: ${path.basename(file)} did not parse; kept as ${path.basename(file)}.bad and started fresh.`);
  return {};
}

// A unique temp opened "wx" in the target's folder, then renamed over it: a symlink planted at a fixed temp name or at
// the destination is never written through (rename replaces the link itself).
export function writeFileAtomic(file, data, mode = 0o600) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "wx", mode);
  try { fs.writeSync(fd, data); fs.fchmodSync(fd, mode); } catch (e) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw e; }
  fs.closeSync(fd);
  try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

// onUsage(stored): called with each accepted usage record, after it is kept, so links.mjs can join it to an account.
// PLUG-1 (docs/specs/minion-plugins.md P12, BR7): a plugin's kinds. registerKind(kind, plugin) makes `<id>.<word>` writable from the extension door,
// under the same size, rate, secret and @-address rules (always on); the accepted record is handed to onPluginRecord(plugin, kind, stored)
// and appended nowhere. pluginAnswer(plugin, kind, args) is asked for reads of that kind, with answerMs (2 s) to reply.
const PLUGIN_KIND = /^[a-z][a-z0-9-]{1,31}\.[a-z0-9]+$/;
export function createRecords({ dir = hubDir(), now = Date.now, onUsage = () => {}, onPluginRecord = () => {}, pluginAnswer = async () => [], answerMs = 2000 } = {}) {
  const rate = new Map(); // src -> {minute, inMinute, day, inDay}; in memory, a restart starts clean
  const pluginKinds = new Map(); // kind -> plugin id

  function registerKind(kind, plugin) {
    if (typeof kind !== "string" || !PLUGIN_KIND.test(kind) || !kind.startsWith(plugin + ".")) throw new Error(`a plugin kind is named ${plugin}.<word>, not "${String(kind).slice(0, 40)}"`);
    if (KINDS[kind]) throw new Error(`"${kind}" is a built-in kind`);
    pluginKinds.set(kind, plugin);
  }
  const unregisterKind = (kind, plugin) => { if (pluginKinds.get(kind) === plugin) pluginKinds.delete(kind); };
  const checkPluginPayload = (p) => {
    if (!isObj(p)) throw refuse("A plugin record's payload is an object.");
    return p;
  };

  function write(src, rec) {
    if (typeof src !== "string" || !SRC.test(src)) throw refuse("Refused: unknown source.");
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) throw refuse("A record is an object.");
    const door = src.slice(0, src.indexOf(":"));
    const owner = typeof rec.kind === "string" ? pluginKinds.get(rec.kind) : undefined;
    const kind = KINDS[rec.kind] ?? (owner ? { doors: ["ext"], noAddresses: true, plugin: owner, check: checkPluginPayload } : undefined);
    if (!kind && typeof rec.kind === "string" && PLUGIN_KIND.test(rec.kind)) throw refuse(`Refused: no plugin takes ${rec.kind}.`);
    if (!kind || !kind.doors.includes(door)) throw refuse(`Refused: kind "${String(rec.kind).slice(0, 20)}" is not allowed from ${door}.`);
    const subj = rec.subj ?? "";
    if (typeof subj !== "string" || !SUBJ.test(subj)) throw refuse("A subject is at most 120 characters from a-z 0-9 : . _ / -.");
    noSecrets(rec);
    if (kind.noAddresses) noAddresses(rec);

    const t = now();
    let at;
    if (rec.at !== undefined) {
      const ms = typeof rec.at === "string" ? Date.parse(rec.at) : NaN;
      if (Number.isNaN(ms) || ms < t - HOUR || ms > t) throw refuse("Refused: at must be an ISO time within the last hour and not in the future.");
      at = new Date(ms).toISOString();
    }
    const p = kind.check(rec.p, { subj, src, t });

    const stored = { id: ulid(t), t: new Date(t).toISOString(), ...(at ? { at } : {}), src, kind: rec.kind, subj, p };
    const line = JSON.stringify(stored);
    const max = kind.maxBytes ?? MAX_BYTES;
    if (Buffer.byteLength(line) > max) throw refuse(`Refused: a record is at most ${max / 1024} KB.`);

    // Counted only once the record is otherwise good, so a bad request does not use up a source's allowance.
    const minute = Math.floor(t / 60_000);
    const day = new Date(t).toISOString().slice(0, 10);
    const r = rate.get(src) ?? { minute, inMinute: 0, day, inDay: 0 };
    if (r.minute !== minute) { r.minute = minute; r.inMinute = 0; }
    if (r.day !== day) { r.day = day; r.inDay = 0; }
    if (r.inMinute >= MAX_PER_MINUTE) throw refuse(`Refused: too many records from ${src} (rate limit ${MAX_PER_MINUTE} a minute).`);
    if (r.inDay >= MAX_PER_DAY) throw refuse(`Refused: too many records from ${src} (rate limit ${MAX_PER_DAY.toLocaleString("en-US")} a day).`);
    r.inMinute++; r.inDay++;
    rate.set(src, r);

    if (kind.plugin) {
      try { Promise.resolve(onPluginRecord(kind.plugin, rec.kind, stored)).catch(() => {}); } catch { /* the plugin's trouble is not the sender's */ }
      return { id: stored.id };
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (kind.store === "tabs") {
      // H12: no history, one snapshot per browser. Write then rename, so a reader never sees half a file.
      const all = readTabs(dir);
      all[src] = { id: stored.id, t: stored.t, ...(at ? { at } : {}), p };
      const file = path.join(dir, "tabs.json");
      writeFileAtomic(file, JSON.stringify(all));
      return { id: stored.id };
    }
    fs.appendFileSync(path.join(dir, `records-${monthOf(t)}.jsonl`), line + "\n", { mode: 0o600 });
    if (rec.kind === "usage") {
      try { onUsage(stored); } catch (e) { console.error("minion hub: linking a usage report failed:", e?.message ?? e); } // the record is kept either way
    }
    return { id: stored.id };
  }

  // BR7: a read of a plugin's kind goes to that plugin; slow, absent or failing is "nothing", never an error.
  async function answer(args = {}) {
    const plugin = typeof args.kind === "string" ? pluginKinds.get(args.kind) : undefined;
    if (!plugin) return null;
    let timer;
    try {
      const rows = await Promise.race([pluginAnswer(plugin, args.kind, args), new Promise((r) => { timer = setTimeout(() => r([]), answerMs); })]);
      const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 1000) : 50;
      return (Array.isArray(rows) ? rows : []).filter(isObj).slice(0, limit).map((r) => ({ src: `plugin:${plugin}`, kind: args.kind, subj: typeof r.subj === "string" ? r.subj.slice(0, 120) : "", t: typeof r.t === "string" ? r.t : undefined, untrusted: true, p: r.p }));
    } catch { return []; } finally { clearTimeout(timer); }
  }

  return { write, query: (args = {}) => queryRecords(dir, args, now()), registerKind, unregisterKind, answer };
}

// H8: newest first, each wrapped as untrusted data. Corrupt lines are skipped.
// kind "tabs" reads tabs.json instead: one record per browser, stale past 15 minutes. With no kind, tabs are left out.
export function queryRecords(dir, { kind, subject, since, limit = 50 } = {}, now = Date.now()) {
  const sinceMs = since === undefined ? -Infinity : Date.parse(since);
  if (Number.isNaN(sinceMs)) throw Object.assign(new Error("since must be an ISO time"), { badArgs: true });
  if (kind === "tabs") {
    return Object.entries(readTabs(dir))
      .map(([src, e]) => ({ src, kind: "tabs", subj: `browser:${src.slice(src.indexOf(":") + 1)}`, t: e?.t, untrusted: true, stale: now - Date.parse(e?.t) > STALE_MS, p: e?.p }))
      .filter((r) => !Number.isNaN(Date.parse(r.t)) && Date.parse(r.t) >= sinceMs && (subject === undefined || r.subj === subject))
      .sort((a, b) => Date.parse(b.t) - Date.parse(a.t))
      .slice(0, limit);
  }
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^records-\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse(); } catch { return []; }
  const out = [];
  for (const f of files) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    const lines = text.split("\n");
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
      if (!lines[i]) continue;
      let r;
      try { r = JSON.parse(lines[i]); } catch { continue; }
      const tms = Date.parse(r?.t);
      if (Number.isNaN(tms) || tms < sinceMs || tms > now + 60_000) continue;
      if (kind !== undefined && r.kind !== kind) continue;
      if (subject !== undefined && r.subj !== subject) continue;
      out.push({ src: r.src, kind: r.kind, subj: r.subj, t: r.t, untrusted: true, p: r.p });
    }
    if (out.length >= limit) break;
  }
  return out;
}
