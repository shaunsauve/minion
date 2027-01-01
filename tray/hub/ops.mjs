// E39 slice A (docs/specs/minion-hub.md): the read ops, over disk, with plain node. No Electron, no network,
// no keychain, no writes. Reuses history/store.mjs, usage/sources.mjs and refresh.mjs; copies none of them.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { historyDir, hubDir, newestWeb, query, repos as repoRows } from "../history/store.mjs";
import { tilde } from "../tilde.mjs";
import { cleanAppearance, levelOf, levelsOf } from "../appearance.mjs";
import { queryRecords } from "./records.mjs";
import { identityFromFile, identityOf, readAccounts } from "../usage/sources.mjs";
import { dataDir, userDataDir as placesUserData } from "../places.mjs";
import { allowActivity, buildEvents, scrub } from "../plugins/phone/allow.mjs";
import { createEventLog } from "../plugins/phone/events.mjs";

export const RANGES = ["24h", "7d", "30d", "13mo", "all"];
const iso = (ms) => new Date(ms).toISOString();
const bad = (message) => Object.assign(new Error(message), { badArgs: true });

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

// The yellow and red lines in force (Settings, Appearance). Inside the app the hub is handed them; a relay answering from disk reads the copy
// the app keeps beside the usage files (levels.json), and a missing or broken one means the defaults, 20 and 10.
function levelsNow(levels) {
  if (levels) return levels;
  return levelsOf(cleanAppearance(readJson(path.join(dataDir(), "levels.json"))));
}

// Accounts without writing: readAccounts() migrates plans.json into accounts.json when the latter is absent,
// and a read must not create a file. names.json (history R4) is the fallback.
function accountList() {
  if (fs.existsSync(path.join(dataDir(), "accounts.json"))) return readAccounts().map(({ id, provider, name }) => ({ id, provider, name }));
  const names = readJson(path.join(historyDir(), "names.json")) ?? {};
  return Object.entries(names).filter(([, n]) => !n?.removed).map(([id, n]) => ({ id, provider: n.provider ?? "", name: n.name ?? id }));
}

function pickAccounts(list, account) {
  if (account === undefined) return list;
  if (typeof account !== "string" || !account) throw bad("account must be a non-empty string");
  const hit = list.filter((a) => a.id === account || a.name.toLowerCase() === account.toLowerCase());
  if (!hit.length) throw bad(`unknown account: ${account}`);
  return hit;
}

function checkRange(range) {
  if (!RANGES.includes(range)) throw bad(`range must be one of ${RANGES.join(", ")}`);
  return range;
}

// The newest plan- line per account id, from the newest month files down. Plain lines, so a corrupt one is skipped.
function newestPlanLines() {
  const dir = historyDir();
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return new Map(); }
  const newest = new Map();
  for (const f of files.filter((n) => /^plan-\d{4}-\d{2}\.jsonl$/.test(n)).sort().reverse()) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      let s;
      try { s = JSON.parse(raw); } catch { continue; }
      const t = Date.parse(s?.t);
      if (typeof s?.a !== "string" || Number.isNaN(t)) continue;
      if (typeof s.err !== "string" && (!s.w || typeof s.w !== "object")) continue;
      if (s.src === "web") continue; // H10: a browser's report never stands in for the fetched answer; newestWeb() adds it
      if (!newest.has(s.a) || newest.get(s.a).t < t) newest.set(s.a, { t, err: s.err, w: s.w });
    }
    if (newest.size) break; // an older month cannot hold a newer line
  }
  return newest;
}

function windowsOf(w, levels) {
  return Object.entries(w ?? {}).flatMap(([key, v]) => {
    if (!Array.isArray(v) || typeof v[0] !== "number") return [];
    const left = Math.max(0, Math.min(100, 100 - v[0]));
    const ms = v[1] ? Date.parse(v[1]) : NaN;
    return [{ key, left, resetsAt: Number.isNaN(ms) ? null : iso(ms), level: levelOf(left, levels) }];
  });
}

// live (E39b, only inside the app): the refresher's held answers, {windows(), checkedAt(id), notBefore(id)}.
// An account with no held answer yet (before the first round) falls back to its newest plan line.
function usageOf(accounts, live, now = Date.now(), levels) {
  const out = fetchedUsageOf(accounts, live, now, levels);
  // H10: browser-reported windows follow the fetched ones under their own "web " keys, each with its own time.
  const web = newestWeb();
  for (const a of out.out) {
    const r = web[a.id];
    if (r) a.windows = [...a.windows, ...windowsOf(r.w, levels).map((w) => ({ ...w, src: "web", reportedAt: iso(r.t) }))];
  }
  return out;
}

function fetchedUsageOf(accounts, live, now, levels) {
  const newest = newestPlanLines();
  const held = live?.windows() ?? {};
  const out = [];
  let asOf = null;
  for (const a of accounts) {
    if (live && held[a.id]) {
      const at = live.checkedAt(a.id);
      const until = live.notBefore(a.id);
      if (at) asOf = Math.max(asOf ?? 0, at);
      out.push({ ...a, windows: windowsOf(held[a.id], levels), checkedAt: at ? iso(at) : null, ...(until && until > now ? { heldUntil: iso(until) } : {}) });
      continue;
    }
    const s = newest.get(a.id);
    if (!s) { out.push({ ...a, windows: [], checkedAt: null }); continue; }
    asOf = Math.max(asOf ?? 0, s.t);
    out.push(s.err !== undefined ? { ...a, windows: [], checkedAt: iso(s.t), err: s.err } : { ...a, windows: windowsOf(s.w, levels), checkedAt: iso(s.t) });
  }
  return { out, asOf };
}


// Phone's event log lives in Electron userData (tray/places.mjs userDataDir). The caller's MINION_DATA_DIR wins over this process's, as before.
function userDataDir({ userData, env, home }) {
  return userData || placesUserData({ env: env?.MINION_DATA_DIR ? env : process.env, home });
}

// WHY: empty agents means a live probe saw nobody working; null means the probe did not run (CP8). has() false is Activity off.
async function activityOf({ now, live, services }) {
  const asOf = iso(now);
  if (!live && !services) return { live: false, asOf, activity: null };
  if (typeof services?.has !== "function" || typeof services?.call !== "function") return { live: true, asOf, activity: null };
  let present = false;
  try { present = await services.has("activity.now") === true; } catch { present = false; }
  if (!present) return { live: true, asOf, activity: { running: false } };
  let raw = null;
  try { raw = await services.call("activity.now"); } catch { raw = null; }
  return { live: true, asOf, activity: raw ? scrub(allowActivity(raw)) : null };
}

// Which login this process runs as: the agent's own config dir, from its inherited environment.
function loginFiles(env, home) {
  return [
    ["claude", env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, ".claude.json") : path.join(home, ".claude.json")],
    ["chatgpt", path.join(env.CODEX_HOME || path.join(home, ".codex"), "auth.json")],
    ["grok", path.join(home, ".grok", "auth.json")],
    ["gemini", path.join(home, ".gemini", "oauth_creds.json")],
  ];
}

function gitRoot(cwd) {
  try {
    return execFileSync("git", ["-C", cwd, "rev-list", "--max-parents=0", "HEAD"], { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).toString().split("\n")[0] || "";
  } catch { return ""; }
}

const OPS = {
  async usage({ account } = {}, { now, live, levels }) {
    const lines = levelsNow(levels);
    const { out, asOf } = usageOf(pickAccounts(accountList(), account), live, now, lines);
    return { live: Boolean(live), asOf: iso(asOf ?? now), levels: lines, accounts: out };
  },

  async history({ range, account } = {}, { now }) {
    checkRange(range);
    const pick = pickAccounts(accountList(), account);
    const r = query(range, account === undefined ? undefined : pick[0].id, { now });
    return { live: false, asOf: iso(now), range: r.range, from: iso(r.from), to: iso(r.to), accounts: r.accounts };
  },

  async repos({ range, account } = {}, { now, home }) {
    checkRange(range);
    const ids = pickAccounts(accountList(), account).map((a) => a.id);
    const r = repoRows(range, ids, { now, home });
    return {
      live: false, asOf: iso(now), range, from: iso(r.from), to: iso(r.to), seenSince: iso(r.seenSince),
      repos: r.repos.map(({ name, path: p, last, sessions, tokens, basis }) => ({ name, path: p, last: last ? iso(last) : null, sessions, tokens, basis })),
    };
  },

  async whoami({ cwd } = {}, { now, home, env, cwd: ownCwd, live, levels }) {
    if (cwd !== undefined && typeof cwd !== "string") throw bad("cwd must be a string");
    const dir = cwd ?? ownCwd;
    const accounts = accountList();
    // The login's identity key stays in this function; only the provider and the matched account leave.
    let login = null;
    let account = null;
    // AGY19: when an Antigravity env var is set, check Antigravity first; otherwise check ~/.gemini/antigravity-cli last
    // so it never overrides another CLI's active login. Never reads tokens or .db files.
    const agyEnv = Boolean(env.ANTIGRAVITY_AGENT || env.ANTIGRAVITY_APP_DATA_DIR || env.ANTIGRAVITY_CONVERSATION_ID);
    const agyLoginDir = env.ANTIGRAVITY_APP_DATA_DIR || path.join(home, ".gemini", "antigravity-cli");
    const checkAgy = async () => {
      if (!fs.existsSync(agyLoginDir)) return false;
      let mine = null;
      for (const a of accounts) {
        if (a.provider === "antigravity" && (await identityOf(a, { agyDir: agyLoginDir })) === "agy") { mine = a; break; }
      }
      login = { provider: "antigravity", source: tilde(agyLoginDir, home) };
      account = mine ?? null;
      return true;
    };
    if (!(agyEnv && await checkAgy())) {
      for (const [provider, file] of loginFiles(env, home)) {
        const identity = identityFromFile(provider, readJson(file));
        if (!identity) continue;
        let mine = null;
        for (const a of accounts) if (a.provider === provider && (await identityOf(a)) === identity) { mine = a; break; }
        if (!login || mine) { login = { provider, source: tilde(path.dirname(file), home) }; account = mine ?? null; }
        if (mine) break;
      }
      if (!login && !agyEnv) await checkAgy();
    }
    const lines = levelsNow(levels);
    const withLevels = account ? usageOf([account], live, now, lines).out[0] : null;
    let repo = null;
    const root = dir ? gitRoot(dir) : "";
    if (root) {
      const k = readJson(path.join(historyDir(), "repos.json"))?.repos?.[root];
      if (k) {
        const where = k.path ? tilde(k.path, home) : "";
        const charged = [];
        for (const a of accounts) {
          const row = repoRows("7d", [a.id], { now, home }).repos.find((r) => r.path === where);
          if (row?.last) charged.push({ id: a.id, name: a.name, provider: a.provider, last: row.last });
        }
        charged.sort((x, y) => y.last - x.last);
        repo = { name: k.name, path: where, chargedLast7d: charged.map((c) => ({ ...c, last: iso(c.last) })) };
      }
    }
    return { live: Boolean(live), asOf: iso(now), levels: lines, login, account: withLevels, repo };
  },

  async activity(_args = {}, ctx) {
    return activityOf(ctx);
  },

  async events({ after } = {}, { now, live, userData, env, home }) {
    if (after !== undefined && !Number.isInteger(after)) throw bad("after must be an integer");
    const file = path.join(userDataDir({ userData, env, home }), "plugin-data", "phone", "events.jsonl");
    const page = createEventLog({ file, now: () => now }).after(after ?? 0);
    return { live: Boolean(live), asOf: iso(now), ...buildEvents(page) };
  },

  // Records are written only by the app (H2); here they are read from the same files, live when the app answers.
  async records(args = {}, { now, live, answer }) {
    for (const k of ["kind", "subject", "since"]) if (args[k] !== undefined && typeof args[k] !== "string") throw bad(`${k} must be a string`);
    if (args.limit !== undefined && !(Number.isInteger(args.limit) && args.limit >= 1 && args.limit <= 200)) throw bad("limit must be an integer from 1 to 200");
    // PLUG-1 BR7: a kind a plugin registered is answered by that plugin, not read from the hub's files.
    const fromPlugin = answer ? await answer(args) : null;
    return { live: Boolean(live), asOf: iso(now), records: fromPlugin ?? queryRecords(hubDir(), args, now) };
  },
};

// One entry point for the relay: name, args, and the ambient facts a test can swap.
export async function call(name, args, ctx = {}) {
  if (!Object.hasOwn(OPS, name)) throw bad(`unknown tool: ${name}`);
  if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args))) throw bad("arguments must be an object");
  const full = { now: Date.now(), home: os.homedir(), env: process.env, cwd: process.cwd(), ...ctx };
  return OPS[name](args ?? {}, full);
}
