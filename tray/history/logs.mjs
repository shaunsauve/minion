// Session-log scan (docs/specs/minion-watch-history.md R5-R9, E1-E8): reads Claude, MiniMax, Codex, Grok and
// Gemini session logs READ-ONLY and appends token lines to history/tokens-YYYY-MM.jsonl. Only time, directory,
// model, ids and token counters are kept (R5); prompts and replies are parsed past and dropped.
// Ported from minion-watch/icebox/server/server_agentstate.py (Python, left in the icebox): _config_roots,
// USAGE_KEYS, _dedup_key, _SYNTHETIC_MODEL; the --git-common-dir call is server_sessions.py _pane_is_engaged.
//
// See also:
//   minion-watch/tray/history/store.mjs - repos(range, account) reads these lines back; trim/compact own the files' lifecycle.
//   minion-watch/tray/usage/sources.mjs - identityFromFile / identityOf / cliLogins: how a login becomes an account (R7).
//   minion-watch/tray/main.mjs - queues scan() after each refresh round, chained and never overlapping (R9).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { historyDir } from "./store.mjs";
import { identityFromFile, identityOf as realIdentityOf } from "../usage/sources.mjs";

const BUDGET_MS = 1000;           // R9
const CHUNK = 4 * 1024 * 1024;
const KEEP_IDS = 200;
const FRESH_MS = 2 * 86_400_000;  // only files touched this recently keep message ids; an idle file is not appended to
const SYNTHETIC_MODEL = "<synthetic>";
const RANK = { k: 0, l: 1, o: 2 };
// Account providers by log family: Codex logs belong to a ChatGPT account.
const KIND_PROVIDER = { claude: "claude", codex: "chatgpt", grok: "grok", gemini: "gemini" };

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const hourKey = (ms) => new Date(ms).toISOString().slice(0, 13) + "Z";

// Where the logs are. IAHP_LOG_ROOTS names a JSON file of the same shape, so a live check can be pointed at a copy.
export function defaultRoots(home = os.homedir()) {
  const claude = [];
  if (process.env.CLAUDE_CONFIG_DIR) claude.push(process.env.CLAUDE_CONFIG_DIR);
  claude.push(path.join(home, ".claude"));
  try {
    const domains = path.join(home, ".claude-domains");
    for (const d of fs.readdirSync(domains).sort()) claude.push(path.join(domains, d));
  } catch { /* no per-domain dirs is a normal machine */ }
  const seen = new Set();
  const dirs = claude.filter((d) => {
    let key = d;
    try { key = fs.realpathSync(d); } catch { return false; }
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const base = { claude: dirs, codex: process.env.CODEX_HOME || path.join(home, ".codex"), grok: path.join(home, ".grok"), gemini: path.join(home, ".gemini"), home };
  const file = process.env.IAHP_LOG_ROOTS;
  return { ...base, ...(file ? readJson(file) ?? {} : {}) };
}

// ---- repo key (R8, E2, E3) ----
function git(args, cwd) {
  try { return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim(); } catch { return ""; }
}

function makeResolver(file, home) {
  const doc = readJson(file) ?? {};
  const data = { repos: doc.repos ?? {}, cwds: doc.cwds ?? {} };
  const nameOf = (p) => (p === home ? "~" : path.basename(p));
  const put = (key, entry) => { data.repos[key] = { ...data.repos[key], ...entry }; };
  function resolveFresh(cwd, ms) {
    let dir = cwd;
    let tail = null;
    if (!exists(dir)) {
      // The cwd is gone and was never seen: strip the known worktree tails (E2).
      const c = /^(.*)\/\.claude\/worktrees\/[^/]+(?:\/.*)?$/.exec(cwd);
      const g = /^(.*)\/\.grok\/worktrees\/src-([^/]+)\/[^/]+(?:\/.*)?$/.exec(cwd);
      if (c) dir = c[1];
      else if (g) { dir = path.join(g[1], "src", g[2]); tail = { name: g[2], path: dir }; }
      else dir = null;
    }
    if (dir && exists(dir)) {
      const root = git(["rev-list", "--max-parents=0", "HEAD"], dir).split("\n")[0];
      if (root) {
        const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], dir);
        const main = common ? (path.basename(common) === ".git" ? path.dirname(common) : common) : dir;
        put(root, { name: nameOf(main), path: main, main, lastSeen: ms });
        return root;
      }
    }
    const shown = tail?.path ?? dir ?? cwd;
    const key = `path:${shown}`;
    put(key, { name: tail?.name ?? nameOf(shown), path: shown, lastSeen: ms });
    return key;
  }
  return {
    has: (cwd) => cwd in data.cwds,
    root(cwd, ms) {
      let root = data.cwds[cwd];
      if (!root) root = data.cwds[cwd] = resolveFresh(cwd, ms);
      const e = data.repos[root];
      if (e && ms > (e.lastSeen ?? 0)) e.lastSeen = ms;
      return root;
    },
    save() { writeAtomic(file, data); },
  };
}

function writeAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ---- file listing ----
function listFiles(base, match) {
  let names = [];
  if (!base) return [];
  try { names = fs.readdirSync(base, { recursive: true }); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!match(name.split(path.sep).join("/"))) continue;
    const file = path.join(base, name);
    try { const s = fs.statSync(file); if (s.isFile()) out.push({ file, size: s.size, mt: s.mtimeMs }); } catch { /* gone */ }
  }
  return out;
}

// Reads whole lines from st.off; handle(line) returns false to stop before that line (the cursor stays on it).
// Returns true when it reached the end of the file.
function readLines(file, st, size, handle, over) {
  let fd;
  try { fd = fs.openSync(file, "r"); } catch { return true; }
  try {
    let want = CHUNK;
    for (;;) {
      if (st.off >= size) return true;
      const buf = Buffer.allocUnsafe(Math.min(want, size - st.off));
      const got = fs.readSync(fd, buf, 0, buf.length, st.off);
      const last = buf.lastIndexOf(10, got - 1);
      if (last < 0) {
        if (st.off + got >= size) return true; // an unfinished last line: wait for its newline
        want *= 2; // a single line longer than the chunk (big tool output)
        continue;
      }
      want = CHUNK;
      let start = 0;
      while (start <= last) {
        const end = buf.indexOf(10, start);
        if (handle(buf.toString("utf8", start, end)) === false) return false;
        st.off += end - start + 1;
        start = end + 1;
      }
      if (over()) return st.off >= size;
    }
  } finally { fs.closeSync(fd); }
}

// ---- scan ----
export async function scan(accounts, cliLogins, opts = {}) {
  const t0 = performance.now();
  const budget = opts.budgetMs ?? BUDGET_MS;
  const over = () => performance.now() - t0 > budget;
  const home = opts.roots?.home ?? os.homedir();
  // Given roots replace the defaults whole: a family left out is not read, so a fixture never reaches a real log folder.
  const roots = opts.roots ? { claude: [], codex: "", grok: "", gemini: "", ...opts.roots } : defaultRoots(home);
  const dir = historyDir();
  const identity = opts.identityOf ?? realIdentityOf;
  const ids = await Promise.all(accounts.map((a) => Promise.resolve(identity(a)).catch(() => "")));
  const logins = cliLogins ?? [];

  const accountFor = (provider, ident) => (ident ? accounts.find((a, i) => a.provider === provider && ids[i] === ident)?.id : undefined);
  const loginIdentity = (provider) => logins.find((l) => l.provider === provider)?.identity ?? "";
  const loginLabel = (provider, ident) => logins.find((l) => l.provider === provider && l.identity === ident)?.label;
  const minimaxAccount = () => {
    const mm = accounts.filter((a) => a.provider === "minimax");
    if (mm.length === 1) return mm[0].id;
    const want = loginIdentity("minimax");
    return (want && accountFor("minimax", want)) || "cli:minimax";
  };

  const stateFile = path.join(dir, "scan.json");
  const state = readJson(stateFile) ?? {};
  state.files ??= {};
  const resolver = makeResolver(path.join(dir, "repos.json"), home);
  const acc = new Map();
  let from = state.from ?? Infinity;
  let worked = false; // a pass always makes some progress, even with no budget left

  function charge({ ms, a, cwd, s, b, i = 0, o = 0, cw = 0, cr = 0 }) {
    const r = resolver.root(cwd, ms);
    const h = hourKey(ms);
    const key = `${h}|${a}|${r}|${s}`;
    let e = acc.get(key);
    if (!e) acc.set(key, (e = { h, a, r, s, b, l: ms, in: 0, out: 0, cw: 0, cr: 0, n: 0 }));
    if (RANK[b] < RANK[e.b]) e.b = b;
    if (ms > e.l) e.l = ms;
    e.in += i; e.out += o; e.cw += cw; e.cr += cr; e.n += 1;
    if (ms < from) from = ms;
    worked = true;
  }
  // false: no git budget left for a directory never seen, so the record waits for the next pass.
  const canResolve = (cwd) => resolver.has(cwd) || !over() || !worked;
  const msOf = (t) => (typeof t === "number" ? (t < 1e12 ? t * 1000 : t) : Date.parse(t));
  const num = (x) => (Number.isFinite(x) ? x : 0);
  const entry = (job) => (state.files[job.file] ??= { off: 0 });
  const keepIds = (st, job) => { st.ids = Date.now() - job.mt < FRESH_MS ? [...st.seen].slice(-KEEP_IDS) : []; delete st.seen; };
  const seenOf = (st) => (st.seen ??= new Set(st.ids ?? []));

  // Claude and MiniMax (R6: dedupe on message.id; subagent files carry the parent's sessionId, so they add tokens, not sessions).
  function claudeJob(job) {
    const st = entry(job);
    if (st.off > job.size) { st.off = 0; st.ids = []; st.own = undefined; }
    const seen = seenOf(st);
    const dirLogin = logins.find((l) => l.provider === "claude" && l.dir && path.resolve(l.dir) === path.resolve(job.dir));
    const dirLabel = dirLogin?.label ?? path.basename(job.dir).replace(/-[0-9a-f]{8}$/, "");
    const sidDefault = path.basename(job.file, ".jsonl");
    const done = readLines(job.file, st, job.size, (line) => {
      if (!line.includes('"usage"') && !line.includes('"session-owner"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      if (r?.type === "session-owner") {
        if (r.accountUuid) st.own = `${r.accountUuid}/${r.organizationUuid || ""}`;
        return true;
      }
      const m = r?.type === "assistant" ? r.message : null;
      const u = m?.usage;
      const ms = Date.parse(r?.timestamp);
      if (!u || m.model === SYNTHETIC_MODEL || !r.cwd || Number.isNaN(ms)) return true;
      const mid = typeof m.id === "string" && m.id ? m.id : null; // _dedup_key: message.id and nothing else
      if (mid && seen.has(mid)) return true;
      if (!canResolve(r.cwd)) return false;
      let a, b;
      if (String(m.model || "").startsWith("MiniMax-")) { a = minimaxAccount(); b = "k"; }
      else if (st.own) { a = accountFor("claude", st.own) ?? `cli:${loginLabel("claude", st.own) ?? "unknown"}`; b = "o"; }
      else { a = accountFor("claude", dirLogin?.identity) ?? `cli:${dirLabel}`; b = "l"; }
      charge({ ms, a, b, cwd: r.cwd, s: r.sessionId || sidDefault, i: num(u.input_tokens), o: num(u.output_tokens), cw: num(u.cache_creation_input_tokens), cr: num(u.cache_read_input_tokens) });
      if (mid) seen.add(mid);
      return true;
    }, over);
    keepIds(st, job);
    return done;
  }

  // Codex: last_token_usage of each token_count event, never the cumulative total (R6).
  function codexJob(job) {
    const st = entry(job);
    if (st.off > job.size) Object.assign(st, { off: 0, cwd: undefined, sid: undefined, lt: undefined });
    const ident = identityFromFile("chatgpt", readJson(path.join(roots.codex, "auth.json"))) || loginIdentity("chatgpt");
    const a = accountFor("chatgpt", ident) ?? `cli:${loginLabel("chatgpt", ident) ?? "codex"}`;
    return readLines(job.file, st, job.size, (line) => {
      if (!line.includes('"session_meta"') && !line.includes('"token_count"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      if (r?.type === "session_meta") { st.cwd = r.payload?.cwd; st.sid = r.payload?.id; return true; }
      const info = r?.type === "event_msg" && r.payload?.type === "token_count" ? r.payload.info : null;
      const last = info?.last_token_usage;
      const ms = Date.parse(r?.timestamp);
      if (!last || !st.cwd || Number.isNaN(ms)) return true;
      const total = info.total_token_usage?.total_tokens;
      if (total !== undefined && total === st.lt) return true; // the same event written twice
      if (!canResolve(st.cwd)) return false;
      st.lt = total;
      // OpenAI counts cached input inside input_tokens; the page shows them apart.
      charge({ ms, a, b: "l", cwd: st.cwd, s: st.sid || path.basename(job.file), i: Math.max(0, num(last.input_tokens) - num(last.cached_input_tokens)), o: num(last.output_tokens), cr: num(last.cached_input_tokens) });
      return true;
    }, over);
  }

  const grokAuth = new Map();
  const grokAccount = (home2) => {
    if (!grokAuth.has(home2)) grokAuth.set(home2, (home2 && identityFromFile("grok", readJson(path.join(home2, "auth.json")))) || loginIdentity("grok"));
    const ident = grokAuth.get(home2);
    return accountFor("grok", ident) ?? `cli:${loginLabel("grok", ident) ?? "grok"}`;
  };
  // Grok's inputTokens includes its cached reads (measured: cached is 93% of input over 307 sessions), so they are split like Codex's.
  // Grok: each turn by turnNumber from usage.json; with none, each prompt_id's usage in updates.jsonl.
  function grokJob(job) {
    const st = entry(job);
    const sdir = path.dirname(job.file);
    const summary = readJson(path.join(sdir, "summary.json"));
    const cwd = summary?.info?.cwd || (() => { try { return decodeURIComponent(path.basename(path.dirname(sdir))); } catch { return ""; } })();
    if (!cwd) return true;
    const a = grokAccount(summary?.grok_home || roots.grok);
    if (job.file.endsWith("usage.json")) {
      const usage = readJson(job.file);
      if (!usage) return true;
      st.turn ??= state.files[path.join(sdir, "updates.jsonl")]?.np ?? 0;
      const sid = summary?.info?.id || path.basename(sdir);
      for (const t of (usage.turns ?? []).filter((x) => x.turnNumber > st.turn).sort((x, y) => x.turnNumber - y.turnNumber)) {
        const ms = msOf(t.endedAt);
        if (Number.isNaN(ms)) { st.turn = t.turnNumber; continue; }
        if (!canResolve(cwd)) return false;
        charge({ ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(t.inputTokens) - num(t.cachedReadTokens)), o: num(t.outputTokens), cw: num(t.cacheCreationTokens), cr: num(t.cachedReadTokens) });
        st.turn = t.turnNumber;
      }
      st.size = job.size; st.mt = job.mt;
      return true;
    }
    const seen = seenOf(st);
    st.np ??= 0;
    const done = readLines(job.file, st, job.size, (line) => {
      if (!line.includes('"usage"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      const u = r?.params?.update?.usage;
      const pid = r?.params?.update?.prompt_id;
      const ms = msOf(r?.timestamp);
      if (!u || !pid || Number.isNaN(ms) || seen.has(pid)) return true;
      if (!canResolve(cwd)) return false;
      charge({ ms, a, b: "l", cwd, s: summary?.info?.id || path.basename(sdir), i: Math.max(0, num(u.inputTokens) - num(u.cachedReadTokens)), o: num(u.outputTokens), cw: num(u.cacheCreationTokens), cr: num(u.cachedReadTokens) });
      seen.add(pid); st.np += 1;
      return true;
    }, over);
    keepIds(st, job);
    return done;
  }

  // Gemini: each message by position in the rewritten-whole session file.
  function geminiJob(job) {
    const st = entry(job);
    const doc = readJson(job.file);
    if (!doc) return true;
    const project = path.basename(path.dirname(path.dirname(job.file)));
    const map = readJson(path.join(roots.gemini, "projects.json"))?.projects ?? {};
    const cwd = Object.keys(map).find((p) => map[p] === project) ?? `/gemini/${project}`;
    const ident = identityFromFile("gemini", readJson(path.join(roots.gemini, "oauth_creds.json"))) || loginIdentity("gemini");
    const a = accountFor("gemini", ident) ?? `cli:${loginLabel("gemini", ident) ?? "gemini"}`;
    const msgs = doc.messages ?? [];
    st.n ??= 0;
    for (; st.n < msgs.length; st.n++) {
      const m = msgs[st.n];
      const t = m?.tokens;
      const ms = Date.parse(m?.timestamp);
      if (!t || Number.isNaN(ms)) continue;
      if (!canResolve(cwd)) return false;
      charge({ ms, a, b: "l", cwd, s: doc.sessionId || path.basename(job.file), i: Math.max(0, num(t.input) - num(t.cached)) + num(t.tool), o: num(t.output) + num(t.thoughts), cr: num(t.cached) });
    }
    st.size = job.size; st.mt = job.mt;
    return true;
  }

  const jobs = [];
  for (const d of roots.claude ?? []) {
    for (const f of listFiles(path.join(d, "projects"), (n) => /^[^/]+\/[^/]+\.jsonl$/.test(n) || /^[^/]+\/[^/]+\/subagents\/[^/]+\.jsonl$/.test(n))) jobs.push({ ...f, dir: d, run: claudeJob, rewrite: false });
  }
  for (const f of listFiles(roots.codex && path.join(roots.codex, "sessions"), (n) => /(^|\/)rollout-[^/]*\.jsonl$/.test(n))) jobs.push({ ...f, run: codexJob, rewrite: false });
  {
    const bySession = new Map();
    for (const f of listFiles(roots.grok && path.join(roots.grok, "sessions"), (n) => /^[^/]+\/[^/]+\/(usage\.json|updates\.jsonl)$/.test(n))) {
      const k = path.dirname(f.file);
      if (!bySession.has(k) || f.file.endsWith("usage.json")) bySession.set(k, f);
    }
    for (const f of bySession.values()) jobs.push({ ...f, run: grokJob, rewrite: f.file.endsWith("usage.json") });
  }
  for (const f of listFiles(roots.gemini && path.join(roots.gemini, "tmp"), (n) => /^[^/]+\/chats\/session-[^/]*\.json$/.test(n))) jobs.push({ ...f, run: geminiJob, rewrite: true });

  jobs.sort((x, y) => y.mt - x.mt); // today's sessions first, so the backfill shows recent use soonest
  let done = true;
  let files = 0;
  for (const job of jobs) {
    const st = state.files[job.file];
    if (st && (job.rewrite ? st.size === job.size && st.mt === job.mt : st.off === job.size)) continue;
    if (worked && over()) { done = false; break; }
    files++;
    if (!job.run(job)) { done = false; break; }
    await new Promise((resolve) => setImmediate(resolve)); // the main process keeps painting while the backfill runs
  }
  if (jobs.length && done) {
    const live = new Set(jobs.map((j) => j.file));
    for (const f of Object.keys(state.files)) if (!live.has(f)) delete state.files[f];
  }

  // Lines first, cursors second: a crash between the two double-counts one pass at worst, never loses one.
  if (acc.size) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const byMonth = new Map();
    for (const e of acc.values()) {
      const month = e.h.slice(0, 7);
      const line = JSON.stringify({ h: e.h, a: e.a, r: e.r, s: e.s, b: e.b, l: new Date(e.l).toISOString(), in: e.in, out: e.out, cw: e.cw, cr: e.cr, n: e.n });
      byMonth.set(month, (byMonth.get(month) ?? "") + line + "\n");
    }
    for (const [month, text] of byMonth) fs.appendFileSync(path.join(dir, `tokens-${month}.jsonl`), text, { mode: 0o600 });
  }
  if (Number.isFinite(from)) state.from = from;
  resolver.save();
  writeAtomic(stateFile, state);
  return { done, files, ms: Math.round(performance.now() - t0) };
}

// E1: the other minion-watch accounts that have this account's identity now.
export async function sameLogin(accounts, accountId, identity = realIdentityOf) {
  const me = accounts.find((a) => a.id === accountId);
  if (!me) return [];
  const mine = await Promise.resolve(identity(me)).catch(() => "");
  if (!mine) return [];
  const out = [];
  for (const a of accounts) {
    if (a.id !== me.id && a.provider === me.provider && (await Promise.resolve(identity(a)).catch(() => "")) === mine) out.push({ id: a.id, name: a.name });
  }
  return out;
}
