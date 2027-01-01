// E49-U (docs/specs/minion-skills.md S45-S46): skill uses from the models' own session logs, READ ONLY. Never writes into any log folder.
// Parsers are pure (one line or one parsed doc in, events out); scanLedger() walks the files from their saved offsets.
// An event is {id, ms, skill, cwd, model, cwdFrom?}; `id` is the idempotence key the cache keeps (uses.mjs).
//
// See also:
//   tray/skills/uses.mjs - the cache the events land in, and the tally gap rule.
//   tray/history/logs.mjs - the token scan: the same log roots (defaultRoots) and the repo-name rules this borrows.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHUNK = 8 * 1024 * 1024;
const SAME_USE_MS = 2 * 60_000;
const FLUSH_AFTER_MS = 10 * 60_000; // a slash command with no assistant line after it this long is credited to the last model seen

// ---- model ids ----
export function modelOf(name, fallback = "claude") {
  const s = String(name ?? "");
  if (/^minimax/i.test(s)) return "minimax";
  if (/^claude/i.test(s)) return "claude";
  return fallback;
}

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x?.type === "text").map((x) => x.text).join("") : "");
const SLASH = /<command-name>\/?([^<\s]+)<\/command-name>/;

// ---- Claude (and MiniMax through a Claude Code launch with CLAUDE_CONFIG_DIR): Skill tool calls and slash commands ----
// -> {events: [...complete], pending: [...need the next assistant model]}
export function parseClaudeLine(d, known) {
  const events = [], pending = [];
  const ms = Date.parse(d?.timestamp);
  if (Number.isNaN(ms)) return { events, pending, model: null };
  if (d.type === "assistant") {
    const model = d.message?.model;
    for (const b of Array.isArray(d.message?.content) ? d.message.content : []) {
      if (b?.type === "tool_use" && b.name === "Skill" && typeof b.input?.skill === "string" && b.id) {
        events.push({ id: `c:${b.id}`, ms, skill: b.input.skill.replace(/^\//, ""), cwd: d.cwd ?? "", model: modelOf(model) });
      }
    }
    return { events, pending, model: model && model !== "<synthetic>" ? model : null };
  }
  if (d.type === "user" && d.uuid) {
    const m = SLASH.exec(textOf(d.message?.content));
    if (m && known(m[1])) pending.push({ id: `c:${d.uuid}`, ms, skill: m[1], cwd: d.cwd ?? "", model: null });
  }
  return { events, pending, model: null };
}

// ---- Codex: a pure read of one <dir>/<skill>/SKILL.md ----
const READER = /^\s*(?:cat|sed\s+-n\s+'[^']*'|head(?:\s+-n?\s*\d+)?|tail(?:\s+-n?\s*\d+)?|nl(?:\s+-ba)?|bat|less)\s+(?:"([^"]*\/SKILL\.md)"|'([^']*\/SKILL\.md)'|(\S*\/SKILL\.md))\s*(?:\|\s*(?:sed\s+-n\s+'[^']*'|head(?:\s+-n?\s*\d+)?))?\s*$/;
export function skillFromReadCmd(cmd) {
  const m = READER.exec(String(cmd ?? ""));
  const p = m && (m[1] ?? m[2] ?? m[3]);
  if (!p) return null;
  const name = p.split("/").slice(-2)[0];
  return name || null;
}
export function parseCodexLine(d, st) {
  if (d?.type === "session_meta") { st.cwd = d.payload?.cwd; st.sid = d.payload?.id; return []; }
  const p = d?.payload;
  if (d?.type !== "response_item" || p?.type !== "function_call" || p.name !== "exec_command") return [];
  let a; try { a = JSON.parse(p.arguments); } catch { return []; }
  const skill = skillFromReadCmd(a?.cmd);
  const ms = Date.parse(d.timestamp);
  if (!skill || Number.isNaN(ms)) return [];
  return [{ id: `x:${st.sid || st.file}:${skill}`, ms, skill, cwd: st.cwd ?? "", model: "chatgpt" }];
}

// ---- Grok: a read_file tool_call on <dir>/<skill>/SKILL.md ----
export function parseGrokLine(d, st) {
  const u = d?.params?.update;
  if (u?.sessionUpdate !== "tool_call" || u.title !== "read_file") return [];
  const t = u.rawInput?.target_file;
  if (typeof t !== "string" || !/\/SKILL\.md$/.test(t)) return [];
  const skill = t.split("/").slice(-2)[0];
  const ms = Number(d.timestamp) * 1000;
  if (!skill || !Number.isFinite(ms)) return [];
  return [{ id: `g:${d.params.sessionId || st.file}:${skill}`, ms, skill, cwd: st.cwd ?? "", model: "grok" }];
}

// ---- Gemini: activate_skill in the whole-file session JSON ----
export function parseGeminiDoc(doc, cwd) {
  const out = [];
  for (const m of doc?.messages ?? []) for (const tc of m.toolCalls ?? []) {
    if (tc?.name !== "activate_skill" || tc.status !== "success" || typeof tc.args?.name !== "string") continue;
    const ms = Date.parse(tc.timestamp || m.timestamp);
    if (!Number.isNaN(ms) && tc.id) out.push({ id: `m:${tc.id}`, ms, skill: tc.args.name, cwd, model: "gemini" });
  }
  return out;
}

// ---- Antigravity: read_file tool_calls on <dir>/<skill>/SKILL.md (AGY14) ----
// agy 1.5.30 stores tc.args.Path as a JSON-encoded string literal ('"/path/.../SKILL.md"'); unwrap before matching.
function unwrapAgyPath(raw) {
  let p = String(raw);
  if (p.length >= 2 && p.startsWith('"') && p.endsWith('"')) {
    try {
      const parsed = JSON.parse(p);
      p = typeof parsed === "string" ? parsed : p.slice(1, -1);
    } catch {
      p = p.slice(1, -1);
    }
  }
  return p;
}
export function parseAgyLine(d, st) {
  if (d?.type !== "PLANNER_RESPONSE" || !Array.isArray(d.tool_calls)) return [];
  const ms = Date.parse(d.created_at);
  if (Number.isNaN(ms)) return [];
  const out = [];
  for (const tc of d.tool_calls) {
    if (tc?.name !== "read_file" || typeof tc.args?.Path !== "string") continue;
    const m = /\/([^/]+)\/SKILL\.md$/i.exec(unwrapAgyPath(tc.args.Path));
    if (!m) continue;
    const skill = m[1];
    out.push({ id: `a:${st.convId}:${skill}`, ms, skill, cwd: st.cwd ?? "", model: "antigravity" });
  }
  return out;
}

function readAgyHistory(dir) {
  const map = new Map();
  let text = "";
  try { text = fs.readFileSync(path.join(dir, "history.jsonl"), "utf8"); } catch { return map; }
  for (const line of text.split("\n")) {
    if (!line || !line.includes("conversationId")) continue;
    let d; try { d = JSON.parse(line); } catch { continue; }
    if (typeof d?.conversationId === "string" && d.conversationId && typeof d.workspace === "string" && path.isAbsolute(d.workspace)) {
      map.set(d.conversationId, d.workspace);
    }
  }
  return map;
}

// ---- reading ----
// Calls fn(line, startOffset) for each whole line from `off`; returns the offset after the last whole line read.
function eachLine(file, off, size, fn) {
  let fd;
  try { fd = fs.openSync(file, "r"); } catch { return off; }
  try {
    let want = CHUNK;
    while (off < size) {
      const buf = Buffer.allocUnsafe(Math.min(want, size - off));
      const got = fs.readSync(fd, buf, 0, buf.length, off);
      const last = buf.lastIndexOf(10, got - 1);
      if (last < 0) { if (off + got >= size) return off; want *= 2; continue; }
      want = CHUNK;
      let start = 0;
      while (start <= last) {
        const end = buf.indexOf(10, start);
        fn(buf.toString("utf8", start, end), off + start);
        start = end + 1;
      }
      off += last + 1;
    }
    return off;
  } finally { fs.closeSync(fd); }
}

function walk(base, match, out = []) {
  let es = [];
  try { es = fs.readdirSync(base, { withFileTypes: true }); } catch { return out; }
  for (const e of es) {
    const f = path.join(base, e.name);
    if (e.isDirectory()) walk(f, match, out); else if (match(e.name, f)) out.push(f);
  }
  return out;
}

// roots: {claude: [dirs], codex, grok, gemini} as history/logs.mjs defaultRoots gives. known(name) -> bool for slash names.
// state.files[file] = {off, size, mt}. Returns {events, files} and updates state in place; the caller persists it only after it has
// saved the events (so a crash re-reads and the ids drop the repeats).
export function scanLedger({ roots, known, state, now = Date.now() }) {
  state.files ??= {};
  const events = [];
  let files = 0;
  const st = (f) => (state.files[f] ??= { off: 0 });
  // S51: when a model's logs last changed, kept so "active in the last 30 days" survives a pruned log
  state.activity ??= {};
  const note = (model, mt) => { if (mt > (state.activity[model] ?? 0)) state.activity[model] = mt; };

  for (const dir of roots.claude ?? []) for (const file of walk(path.join(dir, "projects"), (n) => n.endsWith(".jsonl"))) {
    let s; try { s = fs.statSync(file); } catch { continue; }
    const e = st(file);
    note("claude", s.mtimeMs);
    if (e.off > s.size) e.off = 0; // truncated or replaced
    if (e.off === s.size) continue;
    files++;
    const pend = [], slashAt = new Map(); let lastModel = null, firstPend = -1;
    const end = eachLine(file, e.off, s.size, (line, at) => {
      if (!line.includes('"name":"Skill"') && !line.includes("<command-name>") && !pend.length) return;
      let d; try { d = JSON.parse(line); } catch { return; }
      const r = parseClaudeLine(d, known);
      // a Skill call right after the same slash command is the harness expanding it: one use, the slash (never seen on this Mac's logs, kept for a harness that does)
      for (const x of r.events) if (!(x.ms - (slashAt.get(x.skill) ?? -Infinity) < SAME_USE_MS && x.ms >= (slashAt.get(x.skill) ?? Infinity))) events.push(x);
      if (r.model) {
        lastModel = r.model;
        for (const p of pend.splice(0)) events.push({ ...p, model: modelOf(r.model) });
        firstPend = -1;
      }
      for (const p of r.pending) { slashAt.set(p.skill, p.ms); pend.push(p); if (firstPend < 0) firstPend = at; }
    });
    let stop = end;
    if (pend.length) {
      if (now - Math.max(...pend.map((p) => p.ms)) > FLUSH_AFTER_MS) for (const p of pend) events.push({ ...p, model: modelOf(lastModel) });
      else stop = firstPend; // the session is live: read from that command again next time, the ids drop the repeats
    }
    e.off = stop;
  }

  for (const file of walk(path.join(roots.codex ?? "", "sessions"), (n) => /^rollout-.*\.jsonl$/.test(n))) {
    let s; try { s = fs.statSync(file); } catch { continue; }
    const e = st(file);
    note("chatgpt", s.mtimeMs);
    if (e.off > s.size) { e.off = 0; delete e.meta; }
    if (e.off === s.size) continue;
    files++;
    const ctx = e.meta ??= { file: path.basename(file) };
    e.off = eachLine(file, e.off, s.size, (line) => {
      if (!line.includes("SKILL.md") && !line.includes('"session_meta"')) return;
      let d; try { d = JSON.parse(line); } catch { return; }
      for (const x of parseCodexLine(d, ctx)) events.push(x);
    });
  }

  for (const file of walk(path.join(roots.grok ?? "", "sessions"), (n) => n === "updates.jsonl")) {
    let s; try { s = fs.statSync(file); } catch { continue; }
    const e = st(file);
    note("grok", s.mtimeMs);
    if (e.off > s.size) e.off = 0;
    if (e.off === s.size) continue;
    files++;
    const sdir = path.dirname(file);
    let cwd = "";
    try { cwd = JSON.parse(fs.readFileSync(path.join(sdir, "summary.json"), "utf8"))?.info?.cwd || ""; } catch { /* below */ }
    if (!cwd) try { cwd = decodeURIComponent(path.basename(path.dirname(sdir))); } catch { /* none */ }
    const ctx = { file: path.basename(sdir), cwd };
    e.off = eachLine(file, e.off, s.size, (line) => {
      if (!line.includes("SKILL.md")) return;
      let d; try { d = JSON.parse(line); } catch { return; }
      for (const x of parseGrokLine(d, ctx)) events.push(x);
    });
  }

  const gem = roots.gemini ? path.join(roots.gemini, "tmp") : "";
  let map = {};
  try { map = JSON.parse(fs.readFileSync(path.join(roots.gemini ?? "", "projects.json"), "utf8"))?.projects ?? {}; } catch { /* none */ }
  for (const file of walk(gem, (n) => /^session-.*\.json$/.test(n))) {
    let s; try { s = fs.statSync(file); } catch { continue; }
    const e = st(file);
    note("gemini", s.mtimeMs);
    if (e.off === s.size && e.mt === s.mtimeMs) continue; // the file is rewritten whole: size and mtime say it changed
    files++;
    let doc; try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch { continue; }
    const project = path.basename(path.dirname(path.dirname(file)));
    const cwd = Object.keys(map).find((p) => map[p] === project) ?? `/gemini/${project}`;
    for (const x of parseGeminiDoc(doc, cwd)) events.push(x);
    e.off = s.size; e.mt = s.mtimeMs;
  }

  if (roots.agy) {
    const hist = readAgyHistory(roots.agy);
    const brain = path.join(roots.agy, "brain");
    let convs = [];
    try { convs = fs.readdirSync(brain, { withFileTypes: true }); } catch { /* none */ }
    for (const ent of convs) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      const convId = ent.name;
      const file = path.join(brain, convId, ".system_generated", "logs", "transcript.jsonl");
      let s; try { s = fs.statSync(file); } catch { continue; }
      const e = st(file);
      note("antigravity", s.mtimeMs);
      if (e.off > s.size) { e.off = 0; delete e.parent; delete e.seen; }
      if (e.off === s.size) continue;
      files++;
      const seen = new Set(e.seen ?? []);
      const ctx = { convId, cwd: hist.get(convId) || (e.parent ? hist.get(e.parent) || "" : "") };
      e.off = eachLine(file, e.off, s.size, (line) => {
        if (!ctx.cwd && !e.parent && line.includes("sender=") && line.includes("SYSTEM_MESSAGE")) {
          let d; try { d = JSON.parse(line); } catch { return; }
          if (d?.type === "SYSTEM_MESSAGE") {
            const m = /\bsender=([A-Za-z0-9._-]+)/.exec(typeof d.content === "string" ? d.content : line);
            if (m) { e.parent = m[1]; ctx.cwd = hist.get(m[1]) || ""; }
            return;
          }
        }
        if (!line.includes("SKILL.md")) return;
        let d; try { d = JSON.parse(line); } catch { return; }
        for (const x of parseAgyLine(d, ctx)) {
          if (seen.has(x.skill)) continue;
          seen.add(x.skill);
          events.push(x);
        }
      });
      if (seen.size) e.seen = [...seen];
    }
  }
  return { events, files };
}

// ---- project name for a folder (S46) ----
function git(args, cwd) {
  try { return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim(); } catch { return ""; }
}
// The repo's main folder name, lowercased; cache is the persisted {cwd: name} map. A folder that is gone is read from its path.
export function projectOf(cwd, cache) {
  if (!cwd) return "-";
  if (cwd in cache) return cache[cwd];
  let name = "";
  const w = /^(.*)\/\.(?:claude|grok)\/worktrees\/[^/]+(?:\/.*)?$/.exec(cwd);
  let dir = w ? w[1] : cwd;
  let exists = false;
  try { exists = fs.statSync(dir).isDirectory(); } catch { /* gone */ }
  if (exists) {
    const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], dir);
    if (common) dir = path.basename(common) === ".git" ? path.dirname(common) : common;
  }
  name = path.basename(dir).toLowerCase() || "-";
  if (name === path.basename(os.homedir()).toLowerCase()) name = "-"; // sessions run in the home folder belong to no project
  cache[cwd] = name;
  return name;
}
