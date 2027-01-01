// PLUG-2 (docs/specs/minion-plugins.md AG4): find the AI session logs a running agent could be writing, and read only their metadata: the cwd, when the
// first entry was written, the AI session id and the model. A log's text (prompts, replies, tool output) is parsed past and dropped, never kept (AG7).
// Roots follow tray/history/logs.mjs defaultRoots, plus every <data dir>/homes/<id>; that file is not imported because it pulls in the usage module.
// The data dir comes from tray/places.mjs, which imports only node:os and node:path.
// See also:
//   tray/history/logs.mjs - where each family keeps its logs and what a record looks like (read, not shared).
//   tray/plugins/agents/match.mjs - picks one candidate per process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dataDir } from "../../places.mjs";

const HEAD = 256 * 1024;
const TAIL = 256 * 1024;
const DAY = 86_400_000;
const hexSuffix = /-[0-9a-f]{8}$/;

const dirs = (p) => { try { return fs.readdirSync(p); } catch { return []; } };
const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
const json = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const realOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

function readHead(file, max = HEAD) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.allocUnsafe(max);
    const n = fs.readSync(fd, buf, 0, max, 0);
    return buf.toString("utf8", 0, n);
  } catch { return ""; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}
export function readTail(file, size, max = TAIL) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const from = Math.max(0, size - max);
    const buf = Buffer.allocUnsafe(size - from);
    const n = fs.readSync(fd, buf, 0, buf.length, from);
    const s = buf.toString("utf8", 0, n);
    return from > 0 ? s.slice(s.indexOf("\n") + 1) : s; // the first line of a tail is cut
  } catch { return ""; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}
const parseLine = (l) => { try { return JSON.parse(l); } catch { return null; } };

// When a Claude Code log last recorded work: the newest top-level `timestamp` in its tail. Not the file's mtime: Claude Code appends untimestamped
// bookkeeping (last-prompt, ai-title, mode, permission-mode, session-owner, ...) to idle sessions, e.g. when the Mac wakes, which made agents idle since
// last night read "idle 50 min" (operator 2026-12-16). An away_summary is written because the operator came back, not because the agent worked, so it
// does not count either. No timestamp in the tail -> `fallback` (the mtime).
export function claudeLastAt(tail, fallback) {
  let last = 0;
  for (const l of tail.split("\n")) {
    const at = l.indexOf('"timestamp":"');
    if (at === -1) continue;
    const r = parseLine(l);
    if (!r || typeof r.timestamp !== "string" || r.subtype === "away_summary") continue;
    const t = Date.parse(r.timestamp);
    if (t > last) last = t;
  }
  return last ? Math.min(last, fallback) : fallback;
}

// An isolated launch (MINION_DATA_DIR set) must not read the operator's logs through folder variables its shell exported: the swapped HOME
// moves every default, but CLAUDE_CONFIG_DIR / CODEX_HOME / XDG_DATA_HOME would still name real folders (T-SANDBOX-LEAKS).
export const sandboxedEnv = (env = process.env) => {
  if (!env.MINION_DATA_DIR) return env;
  const { CLAUDE_CONFIG_DIR, CODEX_HOME, XDG_DATA_HOME, ANTIGRAVITY_APP_DATA_DIR, ...rest } = env;
  return rest;
};

// Every place a family's logs can be: [{family, dir, login}]. `accounts` is minion.accounts.list() ({id, name, provider, launchEnv}); a root belonging to
// one of them is shown under its name, the way the Usage page names it. A home that is not an account's is shown by its folder name.
// usageRoot is tray/places.mjs dataDir() for this env and home. sandboxedEnv() keeps MINION_DATA_DIR, so an isolated launch reads its own homes
// (T-AGENTS-USAGEROOT).
export function logRoots({ home = os.homedir(), env = sandboxedEnv(), usageRoot = dataDir({ env, home }), accounts = [] } = {}) {
  const out = [];
  const seen = new Set();
  // Minion tells us which login folders are each account's (accounts[].dirs, matched by identity in core); a CLAUDE_CONFIG_DIR an account
  // is started with is the other way to know. No match: no account, never a guess from the folder's name.
  const sameDir = (x, d) => realOr(x) === realOr(d);
  // T-LAST-ACCOUNT: a folder can be several accounts' (a shared login). Each lookup answers every candidate, in accounts.json order; the
  // first is the default and match.mjs picks the one last used on the project.
  const accountsOfDir = (provider, d) => accounts.filter((a) => a.provider === provider && (a.dirs ?? []).some((x) => sameDir(x, d)));
  const accountsOfConfigDir = (d) => { const by = accountsOfDir("claude", d); return by.length ? by : accounts.filter((a) => a.provider === "claude" && a.launchEnv?.CLAUDE_CONFIG_DIR && sameDir(a.launchEnv.CLAUDE_CONFIG_DIR, d)); };
  const nameOfConfigDir = (d) => accountsOfConfigDir(d)[0]?.name;
  // The account a default folder (~/.claude, ~/.codex, …) belongs to: the one account of that provider with no folder of its own (no
  // CLAUDE_CONFIG_DIR / CODEX_HOME, no homes/<id>); none when there are several. An id, never a name, is what other modules join on
  // (docs/specs/minion-modules.md "Subjects").
  const homeIds = new Set(dirs(path.join(usageRoot, "homes")));
  const defaultsOf = (provider) => accounts.filter((a) => a.provider === provider && !homeIds.has(a.id) && !a.launchEnv?.CLAUDE_CONFIG_DIR && !a.launchEnv?.CODEX_HOME);
  const orDefaults = (by, provider) => (by.length ? by : defaultsOf(provider));
  // `who`: a list of accounts (candidates), an account id, or null. With one candidate the root is as before; with several it also
  // carries `candidates: [{id, name}]` and defaults to the first.
  const add = (family, dir, login, who = null) => {
    const key = `${family}:${realOr(dir)}`;
    if (seen.has(key) || !stat(dir)?.isDirectory()) return;
    seen.add(key);
    const list = Array.isArray(who) ? who : who ? [accounts.find((a) => a.id === who) ?? { id: who }] : [];
    const first = list[0] ?? null;
    // A folder that belongs to an account is shown by that account's name, as Usage shows it (operator, 2026-12-13).
    out.push({ family, dir, login: first?.name || login, accountId: first?.id ?? null, ...(list.length > 1 ? { candidates: list.map((a) => ({ id: a.id, name: a.name })) } : {}) });
  };
  if (env.CLAUDE_CONFIG_DIR) add("claude", env.CLAUDE_CONFIG_DIR, nameOfConfigDir(env.CLAUDE_CONFIG_DIR) ?? path.basename(env.CLAUDE_CONFIG_DIR).replace(hexSuffix, ""), accountsOfConfigDir(env.CLAUDE_CONFIG_DIR));
  add("claude", path.join(home, ".claude"), nameOfConfigDir(path.join(home, ".claude")) ?? "default", orDefaults(accountsOfConfigDir(path.join(home, ".claude")), "claude"));
  for (const d of dirs(path.join(home, ".claude-domains")).sort()) {
    const dir = path.join(home, ".claude-domains", d);
    add("claude", dir, nameOfConfigDir(dir) ?? d.replace(hexSuffix, ""), accountsOfConfigDir(dir));
  }
  const codexDir = env.CODEX_HOME || path.join(home, ".codex");
  add("codex", codexDir, "codex", orDefaults(accountsOfDir("chatgpt", codexDir), "chatgpt"));
  add("grok", path.join(home, ".grok"), "grok", orDefaults(accountsOfDir("grok", path.join(home, ".grok")), "grok"));
  add("gemini", path.join(home, ".gemini"), "gemini", orDefaults(accountsOfDir("gemini", path.join(home, ".gemini")), "gemini"));
  // The Antigravity CLI keeps its state under ~/.gemini/antigravity-cli. Its login is the Usage account of provider antigravity.
  add("agy", path.join(home, ".gemini", "antigravity-cli"), "Antigravity", orDefaults(accountsOfDir("antigravity", path.join(home, ".gemini", "antigravity-cli")), "antigravity"));
  add("pi", path.join(home, ".pi", "agent"), "pi");
  add("opencode", path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "opencode"), "opencode");
  for (const id of dirs(path.join(usageRoot, "homes")).sort()) {
    const h = path.join(usageRoot, "homes", id);
    const acct = accounts.find((a) => a.id === id);
    const name = acct?.name ?? id, aid = acct ? id : null;
    add("claude", path.join(h, ".claude"), name, aid);
    // Minion starts the account's CLI with CLAUDE_CONFIG_DIR / CODEX_HOME / GROK_HOME set to the home itself (usage/sources.mjs
    // signInSpec), so its logs are in the home, not a dot folder inside it. Only the account's own family: the layouts differ.
    const fam = { claude: "claude", chatgpt: "codex", grok: "grok" }[acct?.provider];
    if (fam) add(fam, h, name, aid);
    add("codex", path.join(h, ".codex"), name, aid);
    add("grok", path.join(h, ".grok"), name, aid);
    add("gemini", path.join(h, ".gemini"), name, aid);
  }
  return out;
}

// Claude names a project folder after its cwd with every character outside [A-Za-z0-9] turned into "-".
export const claudeDirName = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");

const SUB_RECENT_MS = 10 * 60_000; // sub-agent logs older than this are finished work: not read
const lastModel = (tail, pick) => {
  let model = "";
  for (const l of tail.split("\n")) {
    if (!pick.test(l)) continue;
    const r = parseLine(l);
    const m = r && pick.get(r);
    if (typeof m === "string" && m && m !== "<synthetic>") model = m;
  }
  return model;
};
const claudePick = Object.assign(/"type":"assistant"/, { get: (r) => r?.message?.model });
const codexPick = Object.assign(/"turn_context"/, { get: (r) => r?.payload?.model });
const agyPick = Object.assign(/"PLANNER_RESPONSE"/, { get: (r) => (r?.type === "PLANNER_RESPONSE" ? r.model : "") });

// pi names a session folder after its cwd: the leading "/" dropped, "/" "\" ":" turned into "-", wrapped in "--" ("/Users/u/src/p" -> "--Users-u-src-p--").
export const piDirName = (cwd) => "--" + cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--";

// The Antigravity CLI's prompt history -> [{id, workspace, timestamp}] from the last 256 KB, cached by mtime and size. `display` (the prompt) is dropped.
const agyCache = new Map();
function agyHistory(dir) {
  const file = path.join(dir, "history.jsonl");
  const st = stat(file);
  if (!st?.isFile()) return [];
  const key = `${st.mtimeMs}:${st.size}`;
  const hit = agyCache.get(file);
  if (hit?.key === key) return hit.rows;
  const rows = [];
  for (const l of readTail(file, st.size).split("\n")) {
    const r = parseLine(l);
    if (typeof r?.conversationId === "string" && typeof r.workspace === "string" && Number.isFinite(r.timestamp)) rows.push({ id: r.conversationId, workspace: r.workspace, timestamp: r.timestamp });
  }
  agyCache.set(file, { key, rows });
  return rows;
}
// The model an Antigravity CLI process runs, from log/: an ACP server's log carries its pid (acp-server-<time>-<pid>.log), an interactive start's is
// cli-<local time>.log, the newest at or before the process start. Matches both legacy "model <id>" and agy 1.5.30 label="..." lines (last match).
const agyModelRe = /\bmodel ([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9.]+)+)/;
const agyLabelRe = /Propagating selected model override to backend:\s*label="([^"]+)"/;
export function agyModel(dir, proc) {
  if (!proc) return "";
  const names = dirs(path.join(dir, "log"));
  let pick = null;
  if (/(^|\s)acp(\s|$)/.test(String(proc.args))) pick = names.find((n) => /^acp-server-.*-(\d+)\.log$/.exec(n)?.[1] === String(proc.pid)) ?? null;
  else {
    let best = -1;
    for (const n of names) {
      const m = /^cli-(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)\.log$/.exec(n);
      if (!m) continue;
      const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
      if (t <= proc.started + 10_000 && t > best) { best = t; pick = n; }
    }
    if (!pick) {
      let bestMt = -1;
      for (const n of names) {
        if (!/^cli-.*\.log$/.test(n)) continue;
        const st = stat(path.join(dir, "log", n));
        if (!st?.isFile()) continue;
        // Active logs advance mtime past proc.started; gate creation time against proc.started when birthtime is available, else require mtime near/after start.
        if (proc.started && (st.birthtimeMs > 0 ? st.birthtimeMs > proc.started + 10_000 : st.mtimeMs < proc.started - 10_000)) continue;
        if (st.mtimeMs > bestMt) { bestMt = st.mtimeMs; pick = n; }
      }
    }
  }
  if (!pick) return "";
  const file = path.join(dir, "log", pick);
  let model = "";
  for (const l of readTail(file, stat(file)?.size ?? 0).split("\n")) {
    const m = agyLabelRe.exec(l) ?? agyModelRe.exec(l);
    if (m) model = m[1];
  }
  return model;
}

// Candidates for one process: logs of `family` under `root` whose recorded cwd is `cwds` (the lsof path and its realpath) and that were written at or
// after `sinceMs`. -> [{file, root, family, login, mtime, startMs, model}] ; the first entry's time is `startMs`.
export function candidates(root, cwds, sinceMs, proc = null) {
  const cwdSet = new Set(cwds);
  const out = [];
  // `written` (when given) is the file's own mtime: whether the log was written since the process started. `mtime` is when it last recorded work.
  const keep = (c) => { if ((c.written ?? c.mtime) >= sinceMs) out.push({ root: root.dir, family: root.family, login: root.login, accountId: root.accountId ?? null, ...(root.candidates ? { candidates: root.candidates } : {}), ...c }); };
  if (root.family === "claude") {
    for (const cwd of cwdSet) {
      const d = path.join(root.dir, "projects", claudeDirName(cwd));
      for (const n of dirs(d)) {
        if (!n.endsWith(".jsonl")) continue;
        const file = path.join(d, n);
        const st = stat(file);
        if (!st?.isFile() || st.mtimeMs < sinceMs) continue;
        let logCwd = "", startMs = NaN;
        for (const l of readHead(file).split("\n")) {
          const r = parseLine(l);
          if (!r) continue;
          if (Number.isNaN(startMs) && typeof r.timestamp === "string") startMs = Date.parse(r.timestamp);
          if (!logCwd && typeof r.cwd === "string") logCwd = r.cwd;
          if (logCwd && !Number.isNaN(startMs)) break;
        }
        if (!cwdSet.has(logCwd) || Number.isNaN(startMs)) continue;
        // In-process sub-agents (the Agent tool) write <session>/subagents/*.jsonl, not the session's own log: while they run the parent's
        // log can sit still, so their newest write counts as the agent's (operator 2026-12-15: "how do we account for subagent activity?").
        // Each recent one also gives its model, which is how Claude delegating to MiniMax shows (a MiniMax-* model under a Claude agent).
        const subagents = [];
        const sd = path.join(file.slice(0, -6), "subagents");
        for (const sn of dirs(sd)) {
          if (!sn.endsWith(".jsonl")) continue;
          const sf = path.join(sd, sn), ss = stat(sf);
          if (!ss?.isFile() || ss.mtimeMs < Date.now() - SUB_RECENT_MS) continue;
          const stail = readTail(sf, ss.size);
          subagents.push({ mtime: claudeLastAt(stail, ss.mtimeMs), model: lastModel(stail, claudePick) });
        }
        const tail = readTail(file, st.size);
        const mtime = Math.max(claudeLastAt(tail, st.mtimeMs), ...subagents.map((x) => x.mtime));
        keep({ file, mtime, written: Math.max(st.mtimeMs, ...subagents.map((x) => x.mtime)), startMs, model: lastModel(tail, claudePick), ...(subagents.length ? { subagents } : {}) });
      }
    }
  } else if (root.family === "codex") {
    for (let t = sinceMs - DAY; t <= Date.now() + DAY; t += DAY) {
      const day = new Date(t);
      const d = path.join(root.dir, "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
      for (const n of dirs(d)) {
        if (!/^rollout-.*\.jsonl$/.test(n)) continue;
        const file = path.join(d, n);
        const st = stat(file);
        if (!st?.isFile() || st.mtimeMs < sinceMs) continue;
        const r = parseLine(readHead(file).split("\n")[0]);
        if (r?.type !== "session_meta" || !cwdSet.has(r.payload?.cwd)) continue;
        const startMs = Date.parse(r.payload.timestamp ?? r.timestamp);
        if (Number.isNaN(startMs)) continue;
        keep({ file, mtime: st.mtimeMs, startMs, model: lastModel(readTail(file, st.size), codexPick) });
      }
    }
  } else if (root.family === "grok") {
    for (const cwd of cwdSet) {
      const d = path.join(root.dir, "sessions", encodeURIComponent(cwd));
      for (const id of dirs(d)) {
        const sum = path.join(d, id, "summary.json");
        const st = stat(sum);
        if (!st) continue;
        const live = stat(path.join(d, id, "updates.jsonl"));
        const mtime = Math.max(st.mtimeMs, live?.mtimeMs ?? 0);
        if (mtime < sinceMs) continue;
        const s = json(sum);
        const startMs = Date.parse(s?.created_at);
        if (!s || s.info?.cwd !== cwd || Number.isNaN(startMs)) continue;
        keep({ file: sum, mtime, startMs, model: typeof s.current_model_id === "string" ? s.current_model_id : "" });
      }
    }
  } else if (root.family === "pi") {
    // <root>/sessions/<piDirName(cwd)>/<start>_<uuid>.jsonl; line 1 is {type:"session", timestamp, cwd}; an assistant entry carries message.model and
    // message.provider. Only those keys are kept.
    for (const cwd of cwdSet) {
      const d = path.join(root.dir, "sessions", piDirName(cwd));
      for (const n of dirs(d)) {
        if (!n.endsWith(".jsonl")) continue;
        const file = path.join(d, n);
        const st = stat(file);
        if (!st?.isFile() || st.mtimeMs < sinceMs) continue;
        const r = parseLine(readHead(file, 8192).split("\n")[0]);
        const startMs = Date.parse(r?.timestamp);
        if (r?.type !== "session" || r.cwd !== cwd || Number.isNaN(startMs)) continue;
        let model = "", provider = "";
        for (const l of readTail(file, st.size).split("\n")) {
          if (!l.includes('"role":"assistant"')) continue;
          const m = parseLine(l)?.message;
          if (typeof m?.model === "string" && m.model) { model = m.model; provider = typeof m.provider === "string" ? m.provider : ""; }
        }
        keep({ file, mtime: st.mtimeMs, startMs, model, provider });
      }
    }
  } else if (root.family === "opencode") {
    // The older opencode layout: <root>/storage/session/<projectId>/ses_*.json {directory, time.created} and storage/message/<sessionId>/msg_*.json
    // {role, modelID, providerID}. opencode 1.x keeps sessions in opencode.db (SQLite) instead; nothing here reads that, so those stay unmatched
    // (login and model "unknown") rather than guessed.
    const sdir = path.join(root.dir, "storage", "session");
    for (const proj of dirs(sdir)) {
      for (const n of dirs(path.join(sdir, proj))) {
        if (!/^ses_.*\.json$/.test(n)) continue;
        const file = path.join(sdir, proj, n);
        const st = stat(file);
        if (!st?.isFile()) continue;
        const s = json(file);
        const startMs = Number(s?.time?.created);
        if (!s || !cwdSet.has(s.directory) || !Number.isFinite(startMs)) continue;
        const mdir = path.join(root.dir, "storage", "message", n.replace(/\.json$/, ""));
        const msgs = dirs(mdir).filter((f) => f.endsWith(".json")).sort(); // ids ascend with time
        const newest = msgs.length ? stat(path.join(mdir, msgs.at(-1))) : null;
        const mtime = Math.max(st.mtimeMs, Number(s.time?.updated) || 0, newest?.mtimeMs ?? 0);
        if (mtime < sinceMs) continue;
        let model = "", provider = "";
        for (const f of msgs.slice(-8).reverse()) {
          const m = json(path.join(mdir, f));
          if (m?.role === "assistant" && typeof m.modelID === "string" && m.modelID) { model = m.modelID; provider = typeof m.providerID === "string" ? m.providerID : ""; break; }
        }
        keep({ file, mtime, startMs, model, provider });
      }
    }
  } else if (root.family === "agy") {
    // history.jsonl: one line per prompt; only workspace, timestamp and conversationId are kept (the prompt text, `display`, is never read out of the
    // parsed line). Activity mtime is max(db, db-wal, transcript.jsonl); .db is never opened. Model comes from transcript PLANNER_RESPONSE first, then agyModel.
    const first = new Map(); // conversationId -> earliest prompt time seen in the tail, for the conversations whose workspace is one of cwds
    for (const h of agyHistory(root.dir)) if (cwdSet.has(h.workspace) && (!first.has(h.id) || h.timestamp < first.get(h.id))) first.set(h.id, h.timestamp);
    for (const [id, startMs] of first) {
      const db = path.join(root.dir, "conversations", `${id}.db`);
      const st = stat(db);
      const walSt = stat(`${db}-wal`);
      const transcript = path.join(root.dir, "brain", id, ".system_generated", "logs", "transcript.jsonl");
      const trSt = stat(transcript);
      if (!st?.isFile() && !trSt?.isFile()) continue;
      const mtime = Math.max(st?.isFile() ? st.mtimeMs : 0, walSt?.isFile() ? walSt.mtimeMs : 0, trSt?.isFile() ? trSt.mtimeMs : 0);
      if (mtime < sinceMs) continue;
      const model = (trSt?.isFile() ? lastModel(readTail(transcript, trSt.size), agyPick) : "") || agyModel(root.dir, proc);
      keep({ file: db, mtime, startMs, model });
    }
  } else if (root.family === "gemini") {
    const projects = json(path.join(root.dir, "projects.json"))?.projects ?? {};
    for (const cwd of cwdSet) {
      const proj = projects[cwd];
      if (!proj) continue;
      const d = path.join(root.dir, "tmp", proj, "chats");
      for (const n of dirs(d)) {
        if (!/^session-.*\.json$/.test(n)) continue;
        const file = path.join(d, n);
        const st = stat(file);
        if (!st?.isFile() || st.mtimeMs < sinceMs || st.size > 8 * 1024 * 1024) continue;
        const doc = json(file);
        const startMs = Date.parse(doc?.startTime);
        if (!doc || Number.isNaN(startMs)) continue;
        const model = [...(doc.messages ?? [])].reverse().find((m) => typeof m?.model === "string")?.model ?? "";
        keep({ file, mtime: st.mtimeMs, startMs, model });
      }
    }
  }
  return out;
}
