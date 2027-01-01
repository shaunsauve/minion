// Session-log scan (docs/specs/minion-history.md R5-R9, E1-E8): reads Claude, MiniMax, Codex, Grok and
// Gemini session logs READ-ONLY and appends token lines to history/tokens-YYYY-MM.jsonl. Only time, directory,
// model, ids and token counters are kept (R5); prompts and replies are parsed past and dropped.
// Ported from icebox/server/server_agentstate.py (Python, left in the icebox): _config_roots,
// USAGE_KEYS, _dedup_key, _SYNTHETIC_MODEL; the --git-common-dir call is server_sessions.py _pane_is_engaged.
//
// See also:
//   tray/history/store.mjs - repos(range, account) reads these lines back; trim/compact own the files' lifecycle.
//   tray/usage/sources.mjs - identityFromFile / identityOf / cliLogins: how a login becomes an account (R7).
//   tray/main.mjs - queues scan() after each refresh round, chained and never overlapping (R9).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { historyDir } from "./store.mjs";
import { sandboxedEnv } from "../plugins/agents/logs.mjs"; // the one isolation rule (T-SANDBOX-LEAKS); that file imports only node builtins
import { identityFromFile, identityOf as realIdentityOf } from "../usage/sources.mjs";

const BUDGET_MS = 1000;           // R9
const CHUNK = 4 * 1024 * 1024;
const KEEP_MONTHS = 13;           // R14: a record in a month older than this is in a day-compacted month and is not added
const UPGRADE_TRIES = 3;          // R18: upgrade passes a rewritten file may fail to read before it leaves the phase unmarked
const SYNTHETIC_MODEL = "<synthetic>";
const RANK = { k: 0, l: 1, o: 2 };
// Account providers by log family: Codex logs belong to a ChatGPT account.
export const KIND_PROVIDER = { claude: "claude", codex: "chatgpt", grok: "grok", gemini: "gemini", agy: "antigravity" };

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

// Where the logs are. MINION_LOG_ROOTS names a JSON file of the same shape, so a live check can be pointed at a copy.
export function defaultRoots(home = os.homedir(), env = sandboxedEnv()) {
  const claude = [];
  if (env.CLAUDE_CONFIG_DIR) claude.push(env.CLAUDE_CONFIG_DIR);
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
  const base = { claude: dirs, codex: env.CODEX_HOME || path.join(home, ".codex"), grok: path.join(home, ".grok"), gemini: path.join(home, ".gemini"), agy: path.join(home, ".gemini", "antigravity-cli"), home };
  const file = process.env.MINION_LOG_ROOTS;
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
    // DEDUP-1: a folder with no git history is keyed by its real path, so a link and its target are one repo from now on
    const shown0 = tail?.path ?? dir ?? cwd;
    let shown = shown0;
    if (shown0 !== home) try { shown = fs.realpathSync(shown0); } catch { /* gone: keep the spelling */ }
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
    // Folders Minion already knows: every cwd any harness ran in, and each repo's path and main checkout.
    knownDirs() {
      const out = new Set(Object.keys(data.cwds));
      for (const r of Object.values(data.repos)) { if (r?.path) out.add(r.path); if (r?.main) out.add(r.main); }
      return out;
    },
    // Older Gemini CLIs name a project's folder sha256(cwd) (GEMINI-NAME-1). A record charged before the cwd was known sits
    // under path:/gemini/<hash>; once the hash is matched it takes the real folder's name, and an unmatched one a short label.
    nameGeminiHashes(pathOfHash) {
      for (const r of Object.values(data.repos)) {
        const m = /^\/gemini\/([0-9a-f]{64})$/.exec(r?.path ?? "");
        if (!m) continue;
        const real = pathOfHash(m[1]);
        r.name = real ? nameOf(real) : geminiLabel(m[1]);
      }
    },
    save() { writeAtomic(file, data); },
  };
}

const geminiLabel = (hash) => `Gemini folder ${hash.slice(0, 6)}`;
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

// GEMINI-NAME-1: hash -> folder over the candidates (and their sibling folders, one level), built once per scan.
const ROOTED = /^(?:\/|\\\\|[A-Za-z]:[\\/])/;
export function geminiHashIndex(candidates) {
  const all = new Set();
  for (const c of candidates) {
    if (typeof c !== "string" || !ROOTED.test(c)) continue; // a candidate is an absolute folder, on either platform
    all.add(c);
    const parent = path.dirname(c);
    if (all.has(`\0${parent}`)) continue;
    all.add(`\0${parent}`);
    try { for (const d of fs.readdirSync(parent, { withFileTypes: true })) if (d.isDirectory()) all.add(path.join(parent, d.name)); } catch { /* gone */ }
  }
  const index = new Map();
  for (const c of all) if (!c.startsWith("\0")) index.set(sha256(c), c);
  return index;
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
// Returns true when it reached the end of the file, null when the file could not be opened.
function readLines(file, st, size, handle, over) {
  let fd;
  try { fd = fs.openSync(file, "r"); } catch { return null; }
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
// Which account a log belongs to, shared with usage/activity.mjs so "in use now" and "charged" agree.
// ids[i] is the identity of accounts[i]; claudeDir is the account for a Claude config folder's logs when a file names no owner.
export function attribution(accounts, ids, logins) {
  const accountFor = (provider, ident) => (ident ? accounts.find((a, i) => a.provider === provider && ids[i] === ident)?.id : undefined);
  const loginIdentity = (provider) => logins.find((l) => l.provider === provider)?.identity ?? "";
  const loginLabel = (provider, ident) => logins.find((l) => l.provider === provider && l.identity === ident)?.label;
  const minimaxAccount = () => {
    const mm = accounts.filter((a) => a.provider === "minimax");
    if (mm.length === 1) return mm[0].id;
    const want = loginIdentity("minimax");
    return (want && accountFor("minimax", want)) || "cli:minimax";
  };
  const claudeDir = (dir) => {
    const dirLogin = logins.find((l) => l.provider === "claude" && l.dir && path.resolve(l.dir) === path.resolve(dir));
    const dirLabel = dirLogin?.label ?? path.basename(dir).replace(/-[0-9a-f]{8}$/, "");
    return accountFor("claude", dirLogin?.identity) ?? `cli:${dirLabel}`;
  };
  return { accountFor, loginIdentity, loginLabel, minimaxAccount, claudeDir };
}

export async function scan(accounts, cliLogins, opts = {}) {
  const t0 = performance.now();
  const budget = opts.budgetMs ?? BUDGET_MS;
  const over = () => performance.now() - t0 > budget;
  const home = opts.roots?.home ?? os.homedir();
  // Given roots replace the defaults whole: a family left out is not read, so a fixture never reaches a real log folder.
  const roots = opts.roots ? { claude: [], codex: "", grok: "", gemini: "", agy: "", ...opts.roots } : defaultRoots(home);
  const dir = historyDir();
  const identity = opts.identityOf ?? realIdentityOf;
  const ids = await Promise.all(accounts.map((a) => Promise.resolve(identity(a)).catch(() => "")));
  const logins = cliLogins ?? [];

  const { accountFor, loginIdentity, loginLabel, minimaxAccount, claudeDir } = attribution(accounts, ids, logins);

  const stateFile = path.join(dir, "scan.json");
  const state = readJson(stateFile) ?? {};
  state.files ??= {};
  const resolver = makeResolver(path.join(dir, "repos.json"), home);
  // GEMINI-NAME-1: built on first use from what this scan already knows plus Gemini's own folder lists (keys only).
  let gIndex = null;
  const geminiIndex = () => {
    if (gIndex) return gIndex;
    const cands = new Set([home, ...resolver.knownDirs()]);
    if (roots.gemini) {
      for (const k of Object.keys(readJson(path.join(roots.gemini, "projects.json"))?.projects ?? {})) cands.add(k);
      for (const k of Object.keys(readJson(path.join(roots.gemini, "trustedFolders.json")) ?? {})) cands.add(k);
    }
    return (gIndex = geminiHashIndex(cands));
  };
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

  // SUBONLY (operator, 2026-12-15): `sub` marks a record from a sub-agent log (<session>/subagents/*.jsonl); it is part of the line's key, so a sub-agent's
  // tokens never fold into its parent's line, and the account page can tell "used here only by sub-agents". Old lines have no `sub`: not sub-agent.
  function charge({ k, ms, a, cwd, s, b, i = 0, o = 0, cw = 0, cr = 0, sub = 0 }) {
    mark(k, ms);
    const r = resolver.root(cwd, ms);
    const h = hourKey(ms);
    const key = `${h}|${a}|${r}|${s}${sub ? "|sub" : ""}`;
    let e = acc.get(key);
    if (!e) acc.set(key, (e = { h, a, r, s, b, l: ms, in: 0, out: 0, cw: 0, cr: 0, n: 0, ...(sub ? { sub: 1 } : {}) }));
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
  // R18: a cursor written before E40 has no inode, and the records it counted were never put in a counted list, so a
  // resume copying them into another file would count them again. While any such cursor is left, a pass is an
  // upgrade pass (job.old): it only marks what the old cursor counted and charges nothing, so no file can be charged
  // before the file it copied is marked. An appended log is read again from 0 up to st.seed, its old offset (the whole
  // file when it shrank); st.seed is the upgrade marker and stays until that read is finished, through a budget stop
  // and through a new inode or a shrink (then what is there now is marked up to min(seed, size)). A rewritten file
  // marks its first old st.n messages or st.turn turns in one read.
  // The phase always ends, and never charges what an old cursor counted; where the two conflict one file loses its
  // dedupe instead. An appended log that cannot be opened leaves at its old offset, unmarked. A rewritten file keeps
  // its old n/turn and no inode until a read succeeds; after UPGRADE_TRIES failed passes (st.fails) it takes its inode
  // and keeps n/turn, so the first normal read marks those messages or turns and charges only the rest. A Grok
  // session with no cwd can never be charged, so it leaves the phase at once.
  const upgrading = (st) => st.ino === undefined || st.seed !== undefined;
  const entry = (job) => {
    if (job.old) {
      const st = state.files[job.file];
      if (st.ino === undefined) {
        for (const k of ["ids", "lt", "np", "pids", "size", "mt"]) delete st[k]; // pre-E40 dedup state, replaced by R13
        if (job.rewrite) return st; // converted by rewriteRead once a read succeeds
        st.ino = job.ino;
        st.seed = Math.min(st.off ?? 0, job.size);
        st.off = 0;
      } else if (st.ino !== job.ino || st.off > job.size) {
        delete st.pids; delete st.own;
        Object.assign(st, { off: 0, ino: job.ino, seed: Math.min(st.seed, job.size) });
      }
      return st;
    }
    const st = (state.files[job.file] ??= { off: 0, ino: job.ino });
    if (st.ino !== job.ino || st.off > job.size) {
      const { n, turn } = st; // a rewritten file that left the upgrade unread (R18): still to be marked, whatever its inode
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, { off: 0, ino: job.ino });
      if (n !== undefined) st.n = n;
      if (turn !== undefined) st.turn = turn;
    }
    return st;
  };
  // R18: a rewritten file read whole. Its old count is marked; an upgrade pass leaves size/mt unset so the next pass
  // reads it again and charges the rest.
  const rewriteRead = (job, st) => {
    delete st.n; delete st.turn; delete st.fails;
    if (job.old) st.ino = job.ino;
    else { st.size = job.size; st.mt = job.mt; }
  };
  const rewriteUnread = (job, st) => {
    if (!job.old) return; // the normal path tries again next pass, as it always has
    st.fails = (st.fails ?? 0) + 1;
    if (st.fails >= UPGRADE_TRIES) { delete st.fails; st.ino = job.ino; }
  };
  // An upgrade read stops at st.seed and drops it once there; until then the cursor is still upgrading.
  const readAppend = (job, st, handle) => {
    if (st.seed === undefined) return readLines(job.file, st, job.size, handle, over) !== false;
    const done = readLines(job.file, st, st.seed, handle, over);
    if (done === null) st.off = st.seed; // R18: unopenable: leave the phase past what the old cursor counted
    if (done !== false) delete st.seed;
    return done !== false;
  };

  // Claude and MiniMax (R6: dedupe on message.id; subagent files carry the parent's sessionId, so they add tokens, not sessions).
  function claudeJob(job) {
    const st = entry(job);
    const dirAccount = claudeDir(job.dir);
    const sidDefault = path.basename(job.file, ".jsonl");
    const sub = /[\\/]subagents[\\/]/.test(job.file) ? 1 : 0;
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
      if (st.seed !== undefined) { mark(k, ms); return true; }
      if (!canResolve(r.cwd)) return false;
      let a, b;
      if (String(m.model || "").startsWith("MiniMax-")) { a = minimaxAccount(); b = "k"; }
      else if (st.own) { a = accountFor("claude", st.own) ?? `cli:${loginLabel("claude", st.own) ?? "unknown"}`; b = "o"; }
      else { a = dirAccount; b = "l"; }
      charge({ k, ms, a, b, cwd: r.cwd, s: r.sessionId || sidDefault, i: num(u.input_tokens), o: num(u.output_tokens), cw: num(u.cache_creation_input_tokens), cr: num(u.cache_read_input_tokens), sub });
      return true;
    });
  }

  // Codex: last_token_usage of each token_count event, never the cumulative total (R6).
  function codexJob(job) {
    const st = entry(job);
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
      if (st.seed !== undefined) { mark(k, ms); return true; }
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
    if (!cwd) {
      // R18: nothing in this session can ever be charged, so its upgrade ends here (see upgrading above).
      if (job.old && job.rewrite) { delete st.fails; st.ino = job.ino; }
      else if (job.old && st.seed !== undefined) { st.off = st.seed; delete st.seed; }
      return true;
    }
    const a = grokAccount(summary?.grok_home || roots.grok);
    if (job.file.endsWith("usage.json")) {
      const usage = readJson(job.file);
      if (!usage) { rewriteUnread(job, st); return true; }
      const before = st.turn ?? 0; // R18: turns a pre-E40 cursor charged are marked, never charged
      const sid = summary?.info?.id || path.basename(sdir);
      for (const t of (usage.turns ?? []).slice().sort((x, y) => x.turnNumber - y.turnNumber)) {
        const ms = msOf(t.endedAt);
        const k = `g:${sid}:${t.turnNumber}`;
        if (Number.isNaN(ms) || !isNew(k, ms)) continue;
        // R18: an upgrade pass marks the turns a pre-E40 cursor charged and leaves the rest to the next normal pass.
        if (t.turnNumber <= before) { mark(k, ms); continue; }
        if (job.old) continue;
        if (!canResolve(cwd)) return false;
        charge({ k, ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(t.inputTokens) - num(t.cachedReadTokens)), o: num(t.outputTokens), cw: num(t.cacheCreationTokens), cr: num(t.cachedReadTokens) });
      }
      rewriteRead(job, st);
      return true;
    }
    // R13: the nth distinct prompt_id is turn n, so a session read here and later from usage.json has the same keys.
    // st.pids is that order (a few per turn of one session). A pre-E40 cursor kept only a count and recent ids, so
    // entry() has it read the file again from 0 and the order is rebuilt. A pre-E40 updates.jsonl cursor is marked
    // from this file even when usage.json now leads the session: the keys are the same (R18).
    if (!Array.isArray(st.pids)) st.pids = [];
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
      if (st.seed !== undefined) { if (at < 0) st.pids.push(pid); mark(k, ms); return true; }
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
    if (!doc) { rewriteUnread(job, st); return true; }
    const before = st.n ?? 0; // R18: messages a pre-E40 cursor counted are marked, never charged
    const project = path.basename(path.dirname(path.dirname(job.file)));
    const map = readJson(path.join(roots.gemini, "projects.json"))?.projects ?? {};
    const cwd = Object.keys(map).find((p) => map[p] === project) ?? geminiIndex().get(project) ?? `/gemini/${project}`;
    const ident = identityFromFile("gemini", readJson(path.join(roots.gemini, "oauth_creds.json"))) || loginIdentity("gemini");
    const a = accountFor("gemini", ident) ?? `cli:${loginLabel("gemini", ident) ?? "gemini"}`;
    const msgs = doc.messages ?? [];
    const sid = doc.sessionId || path.basename(job.file);
    for (let j = 0; j < msgs.length; j++) {
      const m = msgs[j];
      const t = m?.tokens;
      const ms = Date.parse(m?.timestamp);
      if (!t || Number.isNaN(ms)) continue;
      const k = m.id ? `m:${sid}:${m.id}` : `m:${sid}:t:${m.timestamp}`;
      if (!isNew(k, ms)) continue;
      // R18: an upgrade pass marks the first messages a pre-E40 cursor counted by position, and charges nothing.
      if (j < before) { mark(k, ms); continue; }
      if (job.old) continue;
      if (!canResolve(cwd)) return false;
      charge({ k, ms, a, b: "l", cwd, s: sid, i: Math.max(0, num(t.input) - num(t.cached)) + num(t.tool), o: num(t.output) + num(t.thoughts), cr: num(t.cached) });
    }
    rewriteRead(job, st);
    return true;
  }

  // Antigravity (AGY6-AGY7): brain/<convId>/.system_generated/logs/transcript.jsonl.
  // Workspace resolves from history.jsonl (metadata only; display dropped, never opens .db) -> early SYSTEM_MESSAGE sender=<parentUuid> -> home.
  let agyHist = null;
  const agyWorkspaces = () => {
    if (agyHist) return agyHist;
    agyHist = new Map();
    if (!roots.agy) return agyHist;
    let raw = "";
    try { raw = fs.readFileSync(path.join(roots.agy, "history.jsonl"), "utf8"); } catch { return agyHist; }
    for (const line of raw.split("\n")) {
      if (!line.includes('"conversationId"')) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      if (typeof r?.conversationId === "string" && r.conversationId && typeof r.workspace === "string" && ROOTED.test(r.workspace)) {
        agyHist.set(r.conversationId, r.workspace);
      }
    }
    return agyHist;
  };
  const agyParentFromHead = (file) => {
    let fd;
    try {
      fd = fs.openSync(file, "r");
      const buf = Buffer.allocUnsafe(256 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      const head = buf.toString("utf8", 0, n);
      const lines = head.split("\n");
      for (let i = 0; i < Math.min(lines.length, 12); i++) {
        const l = lines[i];
        if (!l.includes('"SYSTEM_MESSAGE"') || !l.includes("sender=")) continue;
        let r = null;
        try { r = JSON.parse(l); } catch { /* huge line truncated at head boundary */ }
        if (r && r.type !== "SYSTEM_MESSAGE") continue;
        const text = r?.type === "SYSTEM_MESSAGE" && typeof r.content === "string" ? r.content : l;
        const m = /\bsender=([A-Za-z0-9_-]+)/.exec(text);
        if (m) return m[1];
      }
    } catch { /* unreadable */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
    return "";
  };
  function agyJob(job) {
    const st = entry(job);
    const convId = job.convId;
    const ws = agyWorkspaces();
    let cwd = ws.get(convId) || "";
    let sid = convId;
    let sub = 0;
    if (!cwd) {
      if (st.parent === undefined && job.size > 0) st.parent = agyParentFromHead(job.file);
      const parentWs = st.parent ? ws.get(st.parent) : "";
      if (parentWs) { cwd = parentWs; sid = st.parent; sub = 1; }
      else { cwd = home; }
    }
    const ident = roots.agy && fs.existsSync(roots.agy) ? "agy" : "";
    const a = accountFor("antigravity", ident) ?? "cli:antigravity";
    return readAppend(job, st, (line) => {
      if (!line.includes('"PLANNER_RESPONSE"')) return true;
      let r;
      try { r = JSON.parse(line); } catch { return true; }
      if (r?.type !== "PLANNER_RESPONSE") return true;
      const ms = Date.parse(r.created_at);
      const hasTokens = Number.isFinite(r.input_tokens) || Number.isFinite(r.output_tokens) || Number.isFinite(r.cache_read_tokens);
      if (Number.isNaN(ms) || !hasTokens) return true;
      const k = Number.isInteger(r.step_index) ? `a:${convId}:${r.step_index}` : `a:${convId}:t:${r.created_at}:${num(r.output_tokens)}`;
      if (!isNew(k, ms)) return true;
      if (st.seed !== undefined) { mark(k, ms); return true; }
      if (!canResolve(cwd)) return false;
      // agy 1.5.30 reports cache_read_tokens separately from input_tokens (AGY6).
      charge({ k, ms, a, b: "l", cwd, s: sid, i: num(r.input_tokens), o: num(r.output_tokens), cw: 0, cr: num(r.cache_read_tokens), sub });
      return true;
    });
  }

  const all = []; // every log file; a Grok session lists both of its files here
  for (const d of roots.claude ?? []) {
    for (const f of listFiles(path.join(d, "projects"), (n) => /^[^/]+\/[^/]+\.jsonl$/.test(n) || /^[^/]+\/[^/]+\/subagents\/[^/]+\.jsonl$/.test(n))) all.push({ ...f, dir: d, run: claudeJob, rewrite: false });
  }
  for (const f of listFiles(roots.codex && path.join(roots.codex, "sessions"), (n) => /(^|\/)rollout-[^/]*\.jsonl$/.test(n))) all.push({ ...f, run: codexJob, rewrite: false });
  for (const f of listFiles(roots.grok && path.join(roots.grok, "sessions"), (n) => /^[^/]+\/[^/]+\/(usage\.json|updates\.jsonl)$/.test(n))) all.push({ ...f, run: grokJob, rewrite: f.file.endsWith("usage.json") });
  for (const f of listFiles(roots.gemini && path.join(roots.gemini, "tmp"), (n) => /^[^/]+\/chats\/session-[^/]*\.json$/.test(n))) all.push({ ...f, run: geminiJob, rewrite: true });
  if (roots.agy) {
    const brain = path.join(roots.agy, "brain");
    let convs = [];
    try { convs = fs.readdirSync(brain); } catch { /* none */ }
    for (const convId of convs) {
      const file = path.join(brain, convId, ".system_generated", "logs", "transcript.jsonl");
      try {
        const s = fs.statSync(file);
        if (s.isFile()) all.push({ file, size: s.size, mt: s.mtimeMs, ino: s.ino, convId, run: agyJob, rewrite: false });
      } catch { /* no transcript */ }
    }
  }

  // R18: the upgrade phase. Only cursors still upgrading run, oldest file first, and a cursor whose file is gone has
  // nothing left to mark. A pass that ends the phase still reports not done: the normal scan is the next pass.
  const upgrade = Object.values(state.files).some(upgrading);
  let jobs;
  if (upgrade) {
    const live = new Set(all.map((j) => j.file));
    for (const [f, st] of Object.entries(state.files)) if (upgrading(st) && !live.has(f)) delete state.files[f];
    jobs = all.filter((j) => state.files[j.file] && upgrading(state.files[j.file])).map((j) => ({ ...j, old: true }));
    jobs.sort((x, y) => x.mt - y.mt);
  } else {
    // A Grok session is read from usage.json once it has one (turns), else from updates.jsonl (prompts).
    const withUsage = new Set(all.filter((j) => j.file.endsWith("usage.json")).map((j) => path.dirname(j.file)));
    jobs = all.filter((j) => !(j.run === grokJob && !j.rewrite && withUsage.has(path.dirname(j.file))));
    jobs.sort((x, y) => y.mt - x.mt); // today's sessions first, so the backfill shows recent use soonest
  }
  let done = true;
  let files = 0;
  for (const job of jobs) {
    const st = state.files[job.file];
    if (!job.old && st && st.ino === job.ino && (job.rewrite ? st.size === job.size && st.mt === job.mt : st.off === job.size)) continue;
    if (worked && over()) { done = false; break; }
    files++;
    const finished = job.run(job);
    if (job.old) worked = true; // marking is reading too (R9): an upgrade pass stops on the budget like any other
    if (!finished) { done = false; break; }
    await new Promise((resolve) => setImmediate(resolve)); // the main process keeps painting while the backfill runs
  }
  if (upgrade) done = false;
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
      const line = JSON.stringify({ h: e.h, a: e.a, r: e.r, s: e.s, b: e.b, l: new Date(e.l).toISOString(), in: e.in, out: e.out, cw: e.cw, cr: e.cr, n: e.n, ...(e.sub ? { sub: 1 } : {}) });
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
  if (roots.gemini) resolver.nameGeminiHashes((h) => geminiIndex().get(h));
  resolver.save();
  writeAtomic(stateFile, state);
  return { done, files, ms: Math.round(performance.now() - t0) };
}

// E1: the other minion accounts that have this account's identity now.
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
