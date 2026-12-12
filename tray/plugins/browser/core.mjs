// PLUG-4 (docs/specs/minion-plugins.md BR1-BR5, BR7): the browser plugin's logic with no I/O of its own: the checks on what the extension
// sends, the per-browser-per-profile state, and the views (page, glance, hub read). index.mjs wires it to the `minion` object.
// The hub has already refused credential-shaped keys and @-addresses (P12, H7); the checks here repeat them, so a record that reached
// this plugin by any other route still cannot put one in the store.
// See also:
//   tray/plugins/browser/index.mjs - the plugin entry.
//   extension/background.js, extension/signin.js - what sends these records.
//   tray/hub/records.mjs - the hub's own checks, which run first.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The extension's one list of sites (H13). A packaged app without the extension folder falls back to the four known hosts.
const FALLBACK_SITES = ["grok.com", "claude.ai", "chatgpt.com", "gemini.google.com"];
export function loadSites() {
  try {
    const f = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "extension", "sites.json");
    const hosts = JSON.parse(fs.readFileSync(f, "utf8")).map((s) => s.host).filter((h) => typeof h === "string");
    if (hosts.length) return hosts;
  } catch { /* fall through */ }
  return FALLBACK_SITES;
}

export const BROWSER_NAMES = { chrome: "Chrome", arc: "Arc", brave: "Brave", edge: "Edge", firefox: "Firefox" };
export const STALE_MS = 15 * 60_000; // BR3: three missed 5-minute heartbeats
export const FORGET_AFTER_MS = 30 * 86_400_000; // BR2: offered for removal, never removed on its own
const MAX_TABS = 40;
const MAX_LABEL = 40;

const refuse = (message) => Object.assign(new Error(message), { refusal: true });
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// ---- what must never be stored: an address, a JWT, a cookie pair, a long opaque token, or a credential-shaped key ----
const ADDRESS = /\S+@\S+\.\S+/;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/;
const COOKIE_PAIR = /(?:^|[;\s])[A-Za-z0-9_.-]{2,40}=[A-Za-z0-9%_.+/-]{16,}/;
const OPAQUE = /(?:^|[^A-Za-z0-9])[A-Za-z0-9_+=]{40,}(?:$|[^A-Za-z0-9])/; // a long unbroken run is a token; a uuid path has dashes and slashes, so it splits
const SECRET_KEY = /cookie|token|secret|password|authorization|bearer|session|key/i;

export function secretShaped(s) {
  if (typeof s !== "string") return false;
  const forms = [s, s.normalize("NFKC")];
  try { forms.push(decodeURIComponent(s)); } catch { return true; } // text that will not decode is refused, not guessed at
  return forms.some((x) => ADDRESS.test(x) || JWT.test(x) || COOKIE_PAIR.test(x) || OPAQUE.test(x));
}

function noSecrets(v) {
  if (typeof v === "string") { if (secretShaped(v)) throw refuse("Refused: a value looks like an email address or a credential."); return; }
  if (Array.isArray(v)) { v.forEach(noSecrets); return; }
  if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (SECRET_KEY.test(k)) throw refuse(`Refused: the key "${k}" looks like a credential.`); noSecrets(x); }
}

const text = (v, max, what) => {
  if (typeof v !== "string") throw refuse(`${what} must be text.`);
  if (v.length > max) throw refuse(`${what} is at most ${max} characters.`);
  return v;
};

// BR1: the profile is the extension's install. 16 random bytes in lowercase Crockford base32 is 26 characters (the hub's subject alphabet is lowercase).
export const PROFILE = /^profile:([0-9a-hjkmnp-tv-z]{26})$/;
export function profileOf(subj) {
  const m = typeof subj === "string" ? PROFILE.exec(subj) : null;
  if (!m) throw refuse("A browser record's subject is profile:<the extension's install id>.");
  return m[1];
}
export function browserOf(src) {
  const m = typeof src === "string" ? /^ext:([a-z0-9._-]{1,40})$/.exec(src) : null;
  if (!m) throw refuse("A browser record comes from the extension door.");
  return m[1];
}

// BR3: exactly the old `tabs` payload: {tabs: [{host, path, title, active}], more?}.
export function checkTabs(p, sites) {
  if (!isObj(p) || !Array.isArray(p.tabs)) throw refuse("A tabs snapshot needs a tabs list.");
  for (const k of Object.keys(p)) if (k !== "tabs" && k !== "more") throw refuse(`A tabs snapshot has no "${k.slice(0, 30)}".`);
  if (p.tabs.length > MAX_TABS) throw refuse(`A tabs snapshot holds at most ${MAX_TABS} tabs; count the rest in more.`);
  const tabs = p.tabs.map((x) => {
    if (!isObj(x)) throw refuse("A tab is an object.");
    for (const k of Object.keys(x)) if (!["host", "path", "title", "active"].includes(k)) throw refuse(`A tab has no "${k.slice(0, 30)}".`);
    if (!sites.includes(x.host)) throw refuse(`Refused: tabs are taken only for known AI sites, not "${String(x.host).slice(0, 60)}".`);
    const pth = text(x.path, 200, "A tab's path");
    if (!pth.startsWith("/") || /[?#]/.test(pth)) throw refuse("Refused: a tab's path is a path only (no query or fragment).");
    if (typeof x.active !== "boolean") throw refuse("A tab's active is true or false.");
    const t = { host: x.host, path: pth, title: text(x.title, 120, "A tab's title"), active: x.active };
    noSecrets(t);
    return t;
  });
  if (p.more !== undefined && !(Number.isInteger(p.more) && p.more >= 0)) throw refuse("more is a count.");
  return { tabs, ...(p.more !== undefined ? { more: p.more } : {}) };
}

// BR4: {host, signedIn: boolean, name?}. name is a display name: at most 60 characters, never an address.
export function checkSignin(p, sites) {
  if (!isObj(p)) throw refuse("A sign-in record is an object.");
  for (const k of Object.keys(p)) if (!["host", "signedIn", "name"].includes(k)) throw refuse(`A sign-in record has no "${k.slice(0, 30)}".`);
  if (!sites.includes(p.host)) throw refuse(`Refused: sign-in is taken only for known AI sites, not "${String(p.host).slice(0, 60)}".`);
  if (typeof p.signedIn !== "boolean") throw refuse("signedIn is true or false.");
  const out = { host: p.host, signedIn: p.signedIn };
  if (p.name !== undefined) {
    out.name = text(p.name, 60, "A name");
    if (/[@＠]/.test(out.name.normalize("NFKC")) || /[@＠]/.test(out.name)) throw refuse("Refused: a name is never an email address.");
    noSecrets(out.name);
  }
  return out;
}

const label = (v) => {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (!s) throw new Error("A label is not empty.");
  if (s.length > MAX_LABEL) throw new Error(`A label is at most ${MAX_LABEL} characters.`);
  return s;
};

// ---- state: profiles[browser][id], tabs[browser][id], signin[browser][id][host]; BR2 labels live only here ----
// `store` is minion.store: get(key) / set(key, value), both async. Writes are queued, so two records never interleave a read-modify-write.
export function createState({ store, sites = loadSites(), now = Date.now }) {
  let chain = Promise.resolve();
  const locked = (fn) => { const run = chain.then(fn); chain = run.catch(() => {}); return run; };
  const load = async () => ({ profiles: (await store.get("profiles")) ?? {}, tabs: (await store.get("tabs")) ?? {}, signin: (await store.get("signin")) ?? {} });
  const save = async (s, keys) => { for (const k of keys) await store.set(k, s[k]); };

  function seen(s, browser, id, t) {
    const mine = (s.profiles[browser] ??= {});
    if (!mine[id]) mine[id] = { n: Math.max(0, ...Object.values(mine).map((x) => x.n ?? 0)) + 1, firstSeen: t };
    mine[id].lastSeen = t;
  }

  // BR3: a snapshot replaces that profile's last one; no history.
  const recordTabs = (stored) => locked(async () => {
    const browser = browserOf(stored.src), id = profileOf(stored.subj);
    const p = checkTabs(stored.p, sites);
    const s = await load();
    seen(s, browser, id, stored.t);
    (s.tabs[browser] ??= {})[id] = { t: stored.t, ...p };
    await save(s, ["profiles", "tabs"]);
  });

  // BR4, BR5: the last state seen per site, with its time.
  const recordSignin = (stored) => locked(async () => {
    const browser = browserOf(stored.src), id = profileOf(stored.subj);
    const p = checkSignin(stored.p, sites);
    const s = await load();
    seen(s, browser, id, stored.t);
    ((s.signin[browser] ??= {})[id] ??= {})[p.host] = { signedIn: p.signedIn, ...(p.name !== undefined ? { name: p.name } : {}), t: stored.t };
    await save(s, ["profiles", "signin"]);
  });

  const rename = (browser, id, value) => locked(async () => {
    const s = await load();
    if (!s.profiles[browser]?.[id]) throw new Error("No such profile.");
    s.profiles[browser][id].label = label(value);
    await save(s, ["profiles"]);
  });

  const forget = (browser, id) => locked(async () => {
    const s = await load();
    for (const k of ["profiles", "tabs", "signin"]) { delete s[k][browser]?.[id]; if (s[k][browser] && !Object.keys(s[k][browser]).length) delete s[k][browser]; }
    await save(s, ["profiles", "tabs", "signin"]);
  });

  const defaultLabel = (browser, n) => `${BROWSER_NAMES[browser] ?? browser} profile ${n ?? 1}`;

  // Browser -> profile -> that profile's tabs and signed-in sites. Everything is plain data; the page draws it with textContent.
  async function view() {
    const s = await load();
    const t0 = now();
    const browsers = Object.keys(s.profiles).sort().map((browser) => ({
      browser, name: BROWSER_NAMES[browser] ?? browser,
      profiles: Object.entries(s.profiles[browser]).sort((a, b) => (a[1].n ?? 0) - (b[1].n ?? 0)).map(([id, pr]) => {
        const tabs = s.tabs[browser]?.[id];
        const sign = s.signin[browser]?.[id] ?? {};
        return {
          id, label: pr.label ?? defaultLabel(browser, pr.n), custom: pr.label !== undefined, lastSeen: pr.lastSeen,
          removable: t0 - Date.parse(pr.lastSeen) > FORGET_AFTER_MS,
          tabsAt: tabs?.t ?? null, stale: tabs ? t0 - Date.parse(tabs.t) > STALE_MS : true,
          tabs: tabs?.tabs ?? [], more: tabs?.more ?? 0,
          signin: sites.filter((h) => sign[h]).map((h) => ({ host: h, ...sign[h] })),
        };
      }),
    }));
    return { browsers };
  }

  // BR7: one hub record per profile.
  async function rows(kind, { subject, since } = {}) {
    const v = await view();
    const sinceMs = since === undefined ? -Infinity : Date.parse(since);
    const out = [];
    for (const b of v.browsers) for (const pr of b.profiles) {
      const subj = `profile:${pr.id}`;
      if (subject !== undefined && subject !== subj) continue;
      if (kind === "browser.tabs" && pr.tabsAt && !(Date.parse(pr.tabsAt) < sinceMs)) {
        out.push({ subj, t: pr.tabsAt, stale: pr.stale, p: { browser: b.browser, label: pr.label, tabs: pr.tabs, ...(pr.more ? { more: pr.more } : {}) } });
      } else if (kind === "browser.signin" && pr.signin.length) {
        const t = pr.signin.map((x) => x.t).sort().at(-1);
        if (Date.parse(t) < sinceMs) continue;
        out.push({ subj, t, p: { browser: b.browser, label: pr.label, sites: pr.signin } });
      }
    }
    return out.sort((a, c) => Date.parse(c.t) - Date.parse(a.t));
  }

  // The glance: at most 8 rows (P11), live profiles first.
  async function glanceRows() {
    const v = await view();
    const all = v.browsers.flatMap((b) => b.profiles.map((pr) => ({ b, pr })));
    if (!all.length) return [{ label: "No browser reporting", value: "install the extension" }];
    all.sort((x, y) => Number(x.pr.stale) - Number(y.pr.stale));
    return all.slice(0, 8).map(({ b, pr }) => {
      const parts = [];
      if (!pr.stale) parts.push(`${pr.tabs.length + pr.more} AI tab${pr.tabs.length + pr.more === 1 ? "" : "s"}`);
      else parts.push("not reporting");
      const signed = pr.signin.filter((x) => x.signedIn).map((x) => x.host);
      if (signed.length) parts.push(`signed in: ${signed.join(", ")}`);
      return { label: `${b.name} · ${pr.label}`, value: parts.join(" · "), ...(pr.stale ? { level: "warn" } : {}) };
    });
  }

  return { recordTabs, recordSignin, rename, forget, view, rows, glanceRows };
}
