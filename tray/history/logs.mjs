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
const KEEP_MONTHS = 13;           // R14: a record in a month older than this is in a day-compacted month and is not added
const SYNTHETIC_MODEL = "<synthetic>";
const RANK = { k: 0, l: 1, o: 2 };
// Account providers by log family: Codex logs belong to a ChatGPT account.
const KIND_PROVIDER = { claude: "claude", codex: "chatgpt", grok: "grok", gemini: "gemini" };

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const hourKey = (ms) => new Date(ms).toISOString().slice(0, 13) + "Z";
const monthIdx = (ms) => { const d = new Date(ms); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

// R13: counted-YYYY-MM.txt per history dir, loaded on first use and held for the life of the process. Only scan
// writes these files, and it adds to the held set only after the keys are on disk.
const countedHeld = new Map(); // file -> Set of keys
function countedSet(file) {
  let set = countedHeld.get(file);
  if (!set) {
    set = new Set();
    try { for (const k of fs.readFileSync(file, "utf8").split("\n")) if (k) set.add(k); } catch { /* none yet */ }
    countedHeld.set(file, set);
  }
  return set;
}

// R16: cached cwds checked again this launch (history file + cwd), so a different repo cloned into an old path is seen.
const recheckedCwds = new Set();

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
  // R16: a known repo's name, path and main change only for a record newer than its lastSeen, so an old log read
  // late never renames it.
  const put = (key, entry) => {
    const old = data.repos[key];
    if (old && !(entry.lastSeen > (old.lastSeen ?? 0))) return;
    data.repos[key] = { ...old, ...entry };
  };
  const checkedKey = (cwd) => `${file}\0${cwd}`;
  // A cached cwd is trusted once rechecked this launch, or when its folder is gone (nothing to check against).
  const trusted = (cwd) => {
    const k = checkedKey(cwd);
    if (recheckedCwds.has(k)) return true;
    if (!exists(cwd)) { recheckedCwds.add(k); return true; }
    return false;
  };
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
    has: (cwd) => cwd in data.cwds && trusted(cwd),
    root(cwd, ms) {
      let root = data.cwds[cwd];
      if (!root || !trusted(cwd)) {
        root = data.cwds[cwd] = resolveFresh(cwd, ms);
        recheckedCwds.add(checkedKey(cwd));
      }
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
    try { const s = fs.statSync(file); if (s.isFile()) out.push({ file, size: s.size, mt: s.mtimeMs, ino: s.ino }); } catch { /* gone */ }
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
  const pending = new Map(); // month -> keys counted by this pass, written after the token lines (R13)
  const oldest = monthIdx(opts.now ?? Date.now()) - KEEP_MONTHS;
  const countedFile = (month) => path.join(dir, `counted-${month}.txt`);
  // R13/R14: false for a key already counted, or for a record in a day-compacted month (its counted list is gone).
  const isNew = (k, ms) => {
    if (monthIdx(ms) < oldest) return false;
    const month = new Date(ms).toISOString().slice(0, 7);
    return !countedSet(countedFile(month)).has(k) && !pending.get(month)?.has(k);
  };
  const mark = (k, ms) => {
    const month = new Date(ms).toISOString().slice(0, 7);
    if (!pending.has(month)) pending.set(month, new Set());
    pending.get(month).add(k);
  };
  let from = state.from ?? Infinity;
  let worked = false; // a pass always makes some progress, even with no budget left

  function charge({ k, ms, a, cwd, s, b, i = 0, o = 0, cw = 0, cr = 0 }) {
    mark(k, ms);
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
  // R14: a cursor keeps its file's inode. A new inode, or a size below the offset, reads the file again from 0; the
  // counted keys let only new records add.
  // An entry written before E40 has no inode, and the records it counted were never put in a counted list, so a
  // resume copying them into another file would count them again. Its first E40 run keys them without adding them:
  // an appended log is read again from 0 with st.seed at the old offset (lines before it are only marked), and a
  // rewritten one marks its first st.n messages or st.turn turns. Those position counts survive a new inode, since
  // they describe the session, not the file's bytes.
  const entry = (job) => {
    const st = (state.files[job.file] ??= { off: 0, ino: job.ino });
    if (st.ino === undefined) {
      st.ino = job.ino;
      if (!job.rewrite) {
        if ((st.off ?? 0) <= job.size) st.seed = st.off ?? 0; // a shrunk file is read as new, like any other
        st.off = 0;
      }
    } else if (st.ino !== job.ino || (st.off ?? 0) > job.size) {
      const keep = job.rewrite ? { n: st.n, turn: st.turn } : {};
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, { off: 0, ino: job.ino });
      for (const [k, v] of Object.entries(keep)) if (v !== undefined) st[k] = v;
    }
    delete st.ids; // pre-E40 per-file ids (R13 replaces them)
    return st;
  };
  // True while a pre-E40 appended log is re-read up to its old offset (see entry): the record was counted then.
  const seeding = (st) => st.seed !== undefined && st.off < st.seed;
  const readAppend = (job, st, handle) => {
    const done = readLines(job.file, st, job.size, handle, over);
    if (st.seed !== undefined && st.off >= st.seed) delete st.seed;
    return done;
  };

  // Claude and MiniMax (R6: dedupe on message.id; subagent files carry the parent's sessionId, so they add tokens, not sessions).
  function claudeJob(job) {
    const st = entry(job);
    const dirLogin = logins.find((l) => l.provider === "claude" && l.dir && path.resolve(l.dir) === path.resolve(job.dir));
    const dirLabel = dirLogin?.label ?? path.basename(job.dir).replace(/-[0-9a-f]{8}$/, "");
    const sidDefault = path.basename(job.file, ".jsonl");
    return readAppend(job, st, (line) => {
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
      const k = mid ? `c:${mid}` : `c:${r.sessionId || sidDefault}:${r.timestamp}:${num(u.output_tokens)}`;
      if (!isNew(k, ms)) return true;
      if (seeding(st)) { mark(k, ms); return true; }
      if (!canResolve(r.cwd)) return false;
      let a, b;
      if (String(m.model || "").startsWith("MiniMax-")) { a = minimaxAccount(); b = "k"; }
      else if (st.own) { a = accountFor("claude", st.own) ?? `cli:${loginLabel("claude", st.own) ?? "unknown"}`; b = "o"; }
      else { a = accountFor("claude", dirLogin?.identity) ?? `cli:${dirLabel}`; b = "l"; }
      charge({ k, ms, a, b, cwd: r.cwd, s: r.sessionId || sidDefault, i: num(u.input_tokens), o: num(u.output_tokens), cw: num(u.cache_creation_input_tokens), cr: num(u.cache_read_input_tokens) });
      return true;
    });
  }

  // Codex: last_token_usage of each token_count event, never the cumulative total (R6).
  function codexJob(job) {
    const st = entry(job);
    delete st.lt; // pre-E40: the previous total (R13 keys on the total instead)
    const ident = identityFromFile("chatgpt", readJson(path.join(roots.codex, "auth.json"))) || loginIdentity("chatgpt");
    const a = accountFor("chatgpt", ident) ?? `cli:${loginLabel("chatgpt", ident) ?? "codex"}`;
    return readAppend(job, st, (line) => {
      if (!line.includes('"session_meta"') && !line.includes('"token_count"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      if (r?.type === "session_meta") { st.cwd = r.payload?.cwd; st.sid = r.payload?.id; return true; }
      const info = r?.type === "event_msg" && r.payload?.type === "token_count" ? r.payload.info : null;
      const last = info?.last_token_usage;
      const ms = Date.parse(r?.timestamp);
      if (!last || !st.cwd || Number.isNaN(ms)) return true;
      const total = info.total_token_usage?.total_tokens;
      const sid = st.sid || path.basename(job.file);
      // The cumulative total names the event: the same event written twice, or copied by a resume, has the same one.
      const k = total !== undefined ? `x:${sid}:${total}` : `x:${sid}:t:${r.timestamp}`;
      if (!isNew(k, ms)) return true;
      if (seeding(st)) { mark(k, ms); return true; }
      if (!canResolve(st.cwd)) return false;
      // OpenAI counts cached input inside input_tokens; the page shows them apart.
      charge({ k, ms, a, b: "l", cwd: st.cwd, s: st.sid || path.basename(job.file), i: Math.max(0, num(last.input_tokens) - num(last.cached_input_tokens)), o: num(last.output_tokens), cr: num(last.cached_input_tokens) });
      return true;
    });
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
      const sid = summary?.info?.id || path.basename(sdir);
      // A pre-E40 cursor's turns up to st.turn were charged then: they are counted now without being added again.
      // With no usage.json cursor, a pre-E40 updates.jsonl cursor's np prompts were charged from there (turn n is the
      // nth prompt, R13); an E40 one already put its turns' keys in the counted list.
      const sib = state.files[path.join(sdir, "updates.jsonl")];
      const before = st.turn ?? (sib && sib.ino === undefined ? sib.np ?? sib.ids?.length ?? 0 : 0);
      for (const t of (usage.turns ?? []).slice().sort((x, y) => x.turnNumber - y.turnNumber)) {
        const ms = msOf(t.endedAt);
        const k = `g:${sid}:${t.turnNumber}`;
        if (Number.isNaN(ms) || !isNew(k, ms)) continue;
        if (t.turnNumber <= before) { mark(k, ms); continue; }
        if (!canResolve(cwd)) return false;
        charge({ k, ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(t.inputTokens) - num(t.cachedReadTokens)), o: num(t.outputTokens), cw: num(t.cacheCreationTokens), cr: num(t.cachedReadTokens) });
      }
      delete st.turn;
      st.size = job.size; st.mt = job.mt;
      return true;
    }
    // R13: the nth distinct prompt_id is turn n, so a session read here and later from usage.json has the same keys.
    // st.pids is that order (a few per turn of one session). A pre-E40 cursor kept only a count and recent ids, so
    // entry() has it read the file again from 0 and the order is rebuilt.
    if (!Array.isArray(st.pids)) st.pids = [];
    delete st.np;
    const sid = summary?.info?.id || path.basename(sdir);
    return readAppend(job, st, (line) => {
      if (!line.includes('"usage"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      const u = r?.params?.update?.usage;
      const pid = r?.params?.update?.prompt_id;
      const ms = msOf(r?.timestamp);
      if (!u || !pid || Number.isNaN(ms)) return true;
      const at = st.pids.indexOf(pid);
      const k = `g:${sid}:${at < 0 ? st.pids.length + 1 : at + 1}`;
      if (!isNew(k, ms)) { if (at < 0) st.pids.push(pid); return true; }
      if (seeding(st)) { if (at < 0) st.pids.push(pid); mark(k, ms); return true; }
      if (!canResolve(cwd)) return false;
      if (at < 0) st.pids.push(pid);
      charge({ k, ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(u.inputTokens) - num(u.cachedReadTokens)), o: num(u.outputTokens), cw: num(u.cacheCreationTokens), cr: num(u.cachedReadTokens) });
      return true;
    });
  }

  // Gemini: each message by its id (R6, R13) in the rewritten-whole session file.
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
    const sid = doc.sessionId || path.basename(job.file);
    // A pre-E40 cursor counted the first st.n messages by position: they are counted now without being added again.
    const before = st.n ?? 0;
    for (let j = 0; j < msgs.length; j++) {
      const m = msgs[j];
      const t = m?.tokens;
      const ms = Date.parse(m?.timestamp);
      if (!t || Number.isNaN(ms)) continue;
      const k = m.id ? `m:${sid}:${m.id}` : `m:${sid}:t:${m.timestamp}`;
      if (!isNew(k, ms)) continue;
      if (j < before) { mark(k, ms); continue; }
      if (!canResolve(cwd)) return false;
      charge({ k, ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(t.input) - num(t.cached)) + num(t.tool), o: num(t.output) + num(t.thoughts), cr: num(t.cached) });
    }
    delete st.n;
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
    // A pre-E40 cursor (no inode) always runs once, unchanged or not, so its counted records get keys (see entry).
    if (st && st.ino === job.ino && (job.rewrite ? st.size === job.size && st.mt === job.mt : st.off === job.size)) continue;
    if (worked && over()) { done = false; break; }
    files++;
    if (!job.run(job)) { done = false; break; }
    await new Promise((resolve) => setImmediate(resolve)); // the main process keeps painting while the backfill runs
  }
  if (jobs.length && done) {
    const live = new Set(jobs.map((j) => j.file));
    for (const f of Object.keys(state.files)) if (!live.has(f)) delete state.files[f];
  }

  // Lines first, counted keys second, cursors last: a crash between them double-counts one pass at worst, never loses one.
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
  // R13: keys after the lines they count, cursors last.
  for (const [month, keys] of pending) {
    if (!keys.size) continue;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(countedFile(month), [...keys].join("\n") + "\n", { mode: 0o600 });
    const held = countedSet(countedFile(month));
    for (const k of keys) held.add(k);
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
