// PLUG-3 (docs/specs/minion-plugins.md SC1, SC4-SC11, SC17): the scheduler's whole behaviour with every outside thing injected (exec, projects, accounts,
// notify, a clock), so tests run it with a fake exec and a fake clock and never start a real agent.
// See also:
//   tray/plugins/scheduler/when.mjs - next-run arithmetic and the run/missed decision.
//   tray/plugins/scheduler/command.mjs - the command a run uses, and the one the preview shows.
//   tray/plugins/scheduler/index.mjs - wires this to the real `minion` object.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { attachPreviewText, attachSendKeys, buildCommand, CLIS, cliTable } from "./command.mjs";
import { parseResult, resultRelPath, triggerRelPath, withResultFooter } from "./result.mjs";
import { sourceTable } from "./triggers.mjs";
import { checkWhen, formatWhen, nextRun, toLocalISO, decide } from "./when.mjs";

const MAX_CONCURRENT = 3;
const LOG_CAP = 5 * 1024 * 1024;
const KEEP_DAYS = 30;
const MAX_TIMEOUT_MIN = 240;
const KILL_GRACE_MS = 10_000;
const TICK_CAP_MS = 60_000;
const BUSY_WAIT_MS = 15_000;
const FINISH_WINDOW_MS = 60_000;
const PROGRESS_PER_MIN = 12;
const SECRET_KEY = /cookie|token|secret|password|authorization|bearer|session|key/i;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/;
const RUN_ID = /^[0-9TZ.-]+$/;
const TMUX_PANE_FORMAT = "#{session_id}\t#{session_name}\t#{pane_id}\t#{pane_current_path}\t#{pane_current_command}\t#{pane_pid}";
const AGENT_CMDS = new Set(["claude", "grok", "codex", "gemini", "minimax", "pi", "opencode", "cursor-agent", "aider", "amp", "goose", "qwen", "crush", "agy"]);

const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? home + p.slice(1) : p);
const runHowOf = (s) => (s?.runHow?.kind === "attach" ? s.runHow : { kind: "new" });

// Listing helper the editor calls (via tmuxSessions). Two panes, project `/p`: keep the session whose cwd is `/p`.
export function parseTmuxPanes(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const [sessionId, sessionName, paneId, cwd, command, pid] = line.split("\t");
    if (!sessionId || !paneId) continue;
    out.push({
      sessionId: sessionId.trim(),
      sessionName: sessionName ?? "",
      paneId: paneId.trim(),
      cwd: cwd ?? "",
      command: command ?? "",
      pid: Number(pid) || 0,
    });
  }
  return out;
}

const AG3_CMDS = new Set(["claude", "codex", "gemini", "grok"]);

export function agentsFromPanes(panes, realpath = (p) => p) {
  const seen = new Map();
  for (const p of panes ?? []) {
    const base = String(p.command || "").trim().split(/\s+/)[0].split("/").pop();
    if (!AG3_CMDS.has(base)) continue;
    if (seen.has(p.sessionId)) continue;
    let cwd;
    try { cwd = realpath(p.cwd); } catch { continue; }
    if (!cwd) continue;
    seen.set(p.sessionId, { sessionId: p.sessionId, sessionName: p.sessionName || p.sessionId, cwd });
  }
  return [...seen.values()];
}

export function sessionsForProject(panes, projectRealpath, realpath = (p) => p) {
  let want;
  try { want = realpath(projectRealpath); } catch { return []; }
  const seen = new Map();
  for (const p of panes ?? []) {
    let cwd;
    try { cwd = realpath(p.cwd); } catch { continue; }
    if (cwd !== want) continue;
    if (!seen.has(p.sessionId)) seen.set(p.sessionId, { id: p.sessionId, name: p.sessionName || p.sessionId, cwd: want });
  }
  return [...seen.values()];
}

function paneCommandIsAgent(command) {
  const base = String(command || "").trim().split(/\s+/)[0].split("/").pop();
  return AGENT_CMDS.has(base);
}

function paneIsWorking(pane, workingPids) {
  if (workingPids.has(Number(pane.pid))) return true;
  if (paneCommandIsAgent(pane.command) && workingPids.has(Number(pane.pid))) return true;
  return false;
}

function checkRunHow(r, { loose = false } = {}) {
  if (!r || r.kind === "new" || r.kind == null) return { kind: "new" };
  if (r.kind !== "attach") {
    if (loose) return { kind: "new" };
    throw new Error(`unknown runHow "${String(r.kind).slice(0, 30)}"`);
  }
  const tmuxSessionId = String(r.tmuxSessionId ?? "").trim();
  const cwd = String(r.cwd ?? "").trim();
  if (!tmuxSessionId || !cwd) {
    if (loose) return { kind: "attach", tmuxSessionId, cwd };
    throw new Error("pick a tmux session in this project");
  }
  return { kind: "attach", tmuxSessionId, cwd };
}

const sha = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const runIdOf = (ms) => new Date(ms).toISOString().replace(/:/g, "-");
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export function fmtDuration(ms) {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function createEngine(deps) {
  const {
    dataDir, now, setTimer, clearTimer, exec, projects, accounts, notify, getPrefs,
    which = () => null, dirExists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
    onChange = () => {}, log = () => {}, home = process.env.HOME ?? "",
    realpath = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } },
    workingNow = () => [],
  } = deps;
  const file = path.join(dataDir, "schedules.json");
  const runsDir = (sid) => path.join(dataDir, "runs", sid);

  let schedules = [];
  const running = new Map(); // sid -> {runId, kill, startedAt, cancelled, timedOut, finish, cwd, progress, mcpOutcome}
  const finishing = new Map(); // sid -> same run, kept FINISH_WINDOW_MS after exit so schedule_result can land
  const queue = []; // {sid, dueAt, manual}: due (or Run now) while all slots were taken
  const previews = new Set(); // hashes of commands the operator was shown this session (SC1)
  const noted = new Set(); // "sid:day:kind" skipped/missed notifications already sent today
  let timer = null, stopped = false;

  // ---- storage: one writer, atomic, 0600 ----
  function writeAtomic(f, text) {
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, f);
  }
  const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return dflt; } };
  const persist = () => writeAtomic(file, JSON.stringify({ version: 1, schedules }, null, 1));
  const runsFile = (sid) => path.join(runsDir(sid), "runs.json");
  const readRuns = (sid) => readJson(runsFile(sid), []);
  const writeRuns = (sid, list) => writeAtomic(runsFile(sid), JSON.stringify(list));
  const find = (id) => schedules.find((s) => s.id === id);
  const prefs = async () => {
    const p = (await getPrefs?.()) ?? {};
    const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
    return { graceMs: num(p.graceHours, 2, 0, 24) * 3_600_000, keepRuns: Math.round(num(p.keepRuns, 20, 1, 200)) };
  };

  // ---- resolving what a schedule names, now (SC8) ----
  async function resolve(s) {
    const project = (await projects()).find((p) => p.id === s.project);
    if (!project) throw new Error("project not found");
    if (!dirExists(project.path.startsWith("~/") ? home + project.path.slice(1) : project.path)) throw new Error("project folder missing");
    let account = null;
    if (s.agent.account) {
      account = (await accounts()).find((a) => a.id === s.agent.account);
      if (!account) throw new Error("login not found");
      const want = CLIS[s.agent.cli]?.provider;
      if (want && account.provider !== want) throw new Error(`login "${account.name}" is not a ${s.agent.cli} login`);
    }
    return { project, account };
  }
  function projectCwd(project) {
    return realpath(expandHome(project.path, home));
  }
  async function workingPids() {
    const list = await Promise.resolve(workingNow());
    return new Set((list ?? []).map((x) => Number(x?.pid ?? x)).filter(Number.isFinite));
  }
  function capture(cmd, args, opts = {}) {
    const ms = opts.timeoutMs ?? 5_000;
    return new Promise((resolve, reject) => {
      let out = "", done = false;
      const end = (fn, v) => { if (!done) { done = true; clearTimer(t); fn(v); } };
      const t = setTimer(() => end(reject, new Error(`${cmd} did not finish`)), ms);
      exec(cmd, args, opts).then((h) => {
        h.onOutput((d) => {
          const stream = typeof d === "object" ? d.stream : undefined;
          const data = typeof d === "object" && d && "data" in d ? d.data : d;
          if (stream !== "stderr") out += data ?? "";
        });
        h.onExit((e) => end(resolve, { code: e?.code ?? null, out }));
      }, (e) => end(reject, e));
    });
  }
  async function listPanes() {
    const r = await capture("tmux", ["list-panes", "-a", "-F", TMUX_PANE_FORMAT]);
    return parseTmuxPanes(r.out);
  }
  async function commandFor(s) {
    const { project, account } = await resolve(s);
    const prompt = withResultFooter(s.prompt, s.id, { trigger: s.when?.kind === "trigger" });
    const rh = runHowOf(s);
    if (rh.kind === "attach") {
      const cwd = rh.cwd || projectCwd(project);
      let sessionName = "";
      if (which("tmux")) {
        try {
          const hit = (await listPanes()).find((p) => p.sessionId === rh.tmuxSessionId);
          sessionName = hit?.sessionName ?? "";
        } catch { /* preview still shows the stored id */ }
      }
      const text = attachPreviewText({ sessionName, sessionId: rh.tmuxSessionId, cwd });
      return {
        kind: "attach", cmd: "tmux", args: ["send-keys", "-t", sessionName || rh.tmuxSessionId, "-l", "--", prompt],
        env: {}, cwd, prompt, text, warning: null,
        hash: sha({ runHow: { kind: "attach", tmuxSessionId: rh.tmuxSessionId, cwd }, prompt, project: s.project, agent: s.agent }),
      };
    }
    const spec = buildCommand({ agent: s.agent, prompt, project, account, home, dataDir });
    return { kind: "new", ...spec, prompt, hash: sha({ cmd: spec.cmd, args: spec.args, env: spec.env, cwd: spec.cwd }) };
  }
  async function tmuxSessions(projectPath) {
    if (!projectPath) return [];
    if (!which("tmux")) return [];
    try {
      return sessionsForProject(await listPanes(), realpath(expandHome(projectPath, home)), realpath);
    } catch { return []; }
  }
  async function tmuxAgents() {
    if (!which("tmux")) return [];
    try { return agentsFromPanes(await listPanes(), realpath); } catch { return []; }
  }
  const approved = (s, hash) => s.approved === hash || previews.has(hash);

  // SC1: the command as data and as one line. Showing it is what allows enabling it.
  async function preview(draft) {
    const s = normalize(draft, find(draft?.id), { loose: true });
    const spec = await commandFor(s);
    previews.add(spec.hash);
    return { text: spec.text, cmd: spec.cmd, args: spec.args, env: spec.env, cwd: spec.cwd, warning: spec.warning, hash: spec.hash, id: s.id };
  }

  // ---- schedules ----
  function normalize(d, existing, { loose = false } = {}) {
    if (!d || typeof d !== "object") throw new Error("no schedule");
    const name = String(d.name ?? "").trim();
    if (!loose && !name) throw new Error("give the schedule a name");
    if (name.length > 60) throw new Error("the name is at most 60 characters");
    const prompt = String(d.prompt ?? "");
    if (prompt.length > 20_000) throw new Error("the prompt is at most 20000 characters");
    const bad = checkWhen(d.when);
    if (bad && !loose) throw new Error(bad);
    const timeoutMin = d.timeoutMin === undefined || d.timeoutMin === "" ? 30 : Number(d.timeoutMin);
    if (!Number.isFinite(timeoutMin) || timeoutMin < 1 || timeoutMin > MAX_TIMEOUT_MIN) throw new Error(`timeout is 1 to ${MAX_TIMEOUT_MIN} minutes`);
    const a = d.agent ?? {};
    const whenChanged = existing && JSON.stringify(existing.when) !== JSON.stringify(d.when);
    const occurred = whenChanged ? 0
      : (Number.isInteger(existing?.occurred) && existing.occurred >= 0 ? existing.occurred
        : (Number.isInteger(d.occurred) && d.occurred >= 0 ? d.occurred : 0));
    return {
      id: existing?.id ?? (typeof d.id === "string" && /^[0-9a-f]{16}$/.test(d.id) ? d.id : crypto.randomBytes(8).toString("hex")),
      name, enabled: d.enabled === true, project: String(d.project ?? ""),
      agent: { cli: String(a.cli ?? ""), account: a.account ? String(a.account) : null, model: a.model ? String(a.model) : "", permissionMode: a.permissionMode || "default" },
      prompt, when: d.when, timeoutMin: Math.round(timeoutMin), occurred, runHow: checkRunHow(d.runHow, { loose }),
      approved: existing?.approved ?? null, nextRun: existing?.nextRun ?? null, lastRun: existing?.lastRun ?? null,
    };
  }

  function computeNext(s, after, prev) {
    const t = s.enabled ? nextRun(s.when, after, prev, s.occurred ?? 0) : null;
    s.nextRun = t === null ? null : toLocalISO(t);
  }
  function seriesExhausted(s) {
    const w = s.when;
    if (!w || w.kind === "trigger") return false;
    if (Number.isInteger(w.count) && (s.occurred ?? 0) >= w.count) return true;
    return !!(w.until && s.nextRun === null);
  }
  function disableIfExhausted(s) {
    if (!s.enabled || !seriesExhausted(s)) return;
    s.enabled = false;
    s.nextRun = null;
  }
  function consumeDue(s, after, prev) {
    if (Number.isInteger(s.when?.count)) s.occurred = (s.occurred ?? 0) + 1;
    computeNext(s, after, prev);
    disableIfExhausted(s);
  }
  const dueOf = (s) => (s.nextRun ? Date.parse(s.nextRun) : NaN);

  async function save(draft) {
    const existing = find(draft?.id);
    const s = normalize(draft, existing);
    if (s.enabled) {
      const spec = await commandFor(s); // a schedule that cannot be built cannot be enabled
      if (!approved(s, spec.hash)) throw new Error("show the exact command before enabling this schedule");
      s.approved = spec.hash;
    }
    const whenChanged = existing && JSON.stringify(existing.when) !== JSON.stringify(s.when);
    if (existing) Object.assign(existing, s); else schedules.push(s);
    const t = existing ?? s;
    if (!t.enabled) t.nextRun = null;
    else if (!existing || !existing.enabled || whenChanged || !t.nextRun) {
      computeNext(t, now());
      disableIfExhausted(t);
    }
    persist(); arm(); onChange();
    return view(t);
  }

  function remove(id) {
    const s = find(id);
    if (!s) return false;
    if (running.has(id)) throw new Error("cancel the running run first");
    schedules = schedules.filter((x) => x.id !== id);
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].sid === id) queue.splice(i, 1);
    fs.rmSync(runsDir(id), { recursive: true, force: true });
    persist(); arm(); onChange();
    return true;
  }

  // ---- the due check (SC4-SC7) ----
  async function tick() {
    if (stopped) return;
    const { graceMs, keepRuns } = await prefs();
    const t = now();
    let dirty = false;
    for (const s of schedules) {
      if (!s.enabled) continue;
      const due = dueOf(s);
      const what = decide(due, t, graceMs);
      if (what === "wait") continue;
      if (what === "missed") {
        addRun(s.id, { start: toLocalISO(due), result: "missed", detail: `missed ${toLocalISO(due)}`, log: false }, keepRuns);
        s.lastRun = { at: toLocalISO(t), result: `missed ${toLocalISO(due)}` };
        noteOnce(s, "missed", `${s.name} missed ${toLocalISO(due).slice(11, 16)}`);
        if (s.when?.kind === "once") { s.enabled = false; s.nextRun = null; dirty = true; continue; }
      } else if (running.has(s.id)) {
        addRun(s.id, { start: toLocalISO(t), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(s, "skipped", `${s.name} skipped: still running`);
      } else if (running.size >= MAX_CONCURRENT) {
        queue.push({ sid: s.id, dueAt: due });
      } else {
        startRun(s, { dueAt: due }).catch((e) => log("run threw", e?.message));
      }
      consumeDue(s, t, due);
      dirty = true;
    }
    if (dirty) { persist(); onChange(); }
    arm();
  }

  async function drain() {
    const { graceMs, keepRuns } = await prefs();
    while (queue.length && running.size < MAX_CONCURRENT && !stopped) {
      const q = queue.shift(), s = find(q.sid);
      if (!s) continue;
      if (running.has(s.id)) {
        addRun(s.id, { start: toLocalISO(now()), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(s, "skipped", `${s.name} skipped: still running`, { send: false });
        continue;
      }
      if (now() - q.dueAt > graceMs) {
        addRun(s.id, { start: toLocalISO(q.dueAt), result: "missed", detail: `missed ${toLocalISO(q.dueAt)}: no free slot in time`, log: false }, keepRuns);
        noteOnce(s, "missed", `${s.name} missed ${toLocalISO(q.dueAt).slice(11, 16)}`, { send: false });
        continue;
      }
      // Run now: dueAt was now() at enqueue so grace does not fire; start as a manual with no due.
      startRun(s, q.manual ? { dueAt: null, manual: true } : { dueAt: q.dueAt }).catch((e) => log("run threw", e?.message));
    }
  }

  // SC11: every notify attempt is one jsonl line + log(), even when we do not send (once-per-day or drain).
  const WHY = ["finished", "failed", "timed_out", "cancelled", "missed", "skipped", "command_changed", "not_on_path", "project_missing", "login_missing", "other"];
  function whyOf(result, detail) {
    if (result === "ok") return "finished";
    if (result === "timed out") return "timed_out";
    if (result === "cancelled") return "cancelled";
    const d = String(detail ?? "");
    if (d.includes("command changed")) return "command_changed";
    if (d.includes("is not on PATH")) return "not_on_path";
    if (d === "project not found" || d === "project folder missing") return "project_missing";
    if (d === "login not found" || / is not a .+ login$/.test(d)) return "login_missing";
    return result === "failed" ? "failed" : "other";
  }
  function recordNotify(s, why, sent, body, detail) {
    const rec = { at: toLocalISO(now()), why: WHY.includes(why) ? why : "other", sent: !!sent, scheduleId: s.id, name: s.name, body };
    if (detail) rec.detail = detail;
    try {
      const f = path.join(dataDir, "notify.jsonl");
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      const fd = fs.openSync(f, "a", 0o600);
      try { fs.writeSync(fd, `${JSON.stringify(rec)}\n`); } finally { fs.closeSync(fd); }
      fs.chmodSync(f, 0o600);
    } catch { /* notify still goes out */ }
    log("notify", rec.why, rec.sent, s.id, body);
  }
  function noteOnce(s, kind, body, { send = true } = {}) {
    const k = `${s.id}:${dayKey(now())}:${kind}`;
    if (noted.has(k)) {
      recordNotify(s, kind, false, body, "already-notified-today");
      return;
    }
    if (!send) {
      recordNotify(s, kind, false, body);
      return;
    }
    noted.add(k);
    recordNotify(s, kind, true, body);
    notify?.({ title: "Scheduler", body, open: true, why: kind });
  }

  // SC6: one timer to the earliest nextRun, never more than 60 s away, re-armed after every tick.
  function arm() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (stopped) return;
    const dues = schedules.filter((s) => s.enabled).map(dueOf).filter(Number.isFinite);
    const delay = Math.min(TICK_CAP_MS, Math.max(1, dues.length ? Math.min(...dues) - now() : TICK_CAP_MS));
    timer = setTimer(() => { timer = null; tick().catch((e) => log("tick threw", e?.message)); }, delay);
  }

  // ---- one run (SC8-SC11) ----
  function addRun(sid, rec, keepRuns) {
    fs.mkdirSync(runsDir(sid), { recursive: true, mode: 0o700 });
    const list = readRuns(sid);
    const id = rec.id ?? runIdOf(Date.parse(rec.start));
    const at = list.findIndex((r) => r.id === id);
    const full = { id, ...rec };
    if (at >= 0) list[at] = full; else list.unshift(full);
    list.sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
    const cutoff = now() - KEEP_DAYS * 86_400_000;
    const keep = [];
    for (const [i, r] of list.entries()) {
      if (running.get(sid)?.runId === r.id || (i < (keepRuns ?? 20) && Date.parse(r.start) >= cutoff)) keep.push(r);
      else if (r.log && RUN_ID.test(r.id)) fs.rmSync(path.join(runsDir(sid), `${r.id}.log`), { force: true });
    }
    writeRuns(sid, keep);
  }

  function readOutcome(cwd, sid) {
    try { return parseResult(fs.readFileSync(path.join(cwd, resultRelPath(sid)), "utf8")); } catch { return null; }
  }
  function refuse(message) {
    throw Object.assign(new Error(message), { refusal: true });
  }
  function clipSummary(v) {
    return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  }
  function noSecrets(v) {
    if (typeof v === "string") { if (JWT.test(v)) refuse("Refused: a value looks like a credential (secret shaped)."); return; }
    if (Array.isArray(v)) { v.forEach(noSecrets); return; }
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (SECRET_KEY.test(k)) refuse(`Refused: the key "${k}" looks like a credential (secret shaped).`);
        noSecrets(x);
      }
    }
  }
  function callerCwd(args, ctx) {
    const c = (typeof ctx?.cwd === "string" && ctx.cwd) || (typeof args?.cwd === "string" && args.cwd) || "";
    return c;
  }
  function liveRun(sid, cwd) {
    if (!cwd) refuse("Refused: missing cwd.");
    const run = running.get(sid) || finishing.get(sid);
    if (!run || (run.until && now() > run.until)) refuse("Refused: that schedule is not running.");
    let cwdReal, projReal;
    try { cwdReal = realpath(cwd); projReal = realpath(run.cwd); } catch { refuse("Refused: cwd mismatch."); }
    if (!projReal || cwdReal !== projReal) refuse("Refused: cwd mismatch.");
    return run;
  }
  function rateProgress(run) {
    const t = now();
    run.progressAt = (run.progressAt ?? []).filter((x) => t - x < 60_000);
    if (run.progressAt.length >= PROGRESS_PER_MIN) refuse("Refused: too many progress reports.");
    run.progressAt.push(t);
  }
  function enterFinishWindow(sid, r) {
    clearTimer(r.finishTimer);
    r.until = now() + FINISH_WINDOW_MS;
    finishing.set(sid, r);
    r.finishTimer = setTimer(() => { if (finishing.get(sid) === r) finishing.delete(sid); }, FINISH_WINDOW_MS);
  }
  function patchStoredRun(sid, run, extra) {
    if (!run?.runId) return;
    fs.mkdirSync(runsDir(sid), { recursive: true, mode: 0o700 });
    const list = readRuns(sid);
    const at = list.findIndex((x) => x.id === run.runId);
    const rec = at >= 0 ? list[at] : { id: run.runId, start: toLocalISO(run.startedAt), result: "running", log: run.fd !== undefined };
    Object.assign(rec, extra);
    if (at >= 0) list[at] = rec; else list.unshift(rec);
    writeRuns(sid, list);
  }
  function storeMcpOutcome(sid, run, outcome) {
    run.mcpOutcome = outcome;
    run.outcomeFrom = "mcp";
    const cur = find(sid);
    if (!cur) return;
    if (run.done) {
      const list = readRuns(sid);
      const rec = list.find((x) => x.id === run.runId) ?? list[0];
      if (rec) {
        rec.outcome = outcome;
        rec.outcomeFrom = "mcp";
        if (run.progress) rec.progress = run.progress;
        writeRuns(sid, list);
      }
      cur.lastRun = { ...(cur.lastRun ?? {}), summary: outcome.summary || null, ok: outcome.ok };
      persist();
    } else {
      patchStoredRun(sid, run, { outcome, outcomeFrom: "mcp", ...(run.progress ? { progress: run.progress } : {}) });
    }
    onChange();
  }
  function scheduleProgress(args = {}, ctx = {}) {
    const sid = typeof args.scheduleId === "string" ? args.scheduleId : "";
    if (!sid) refuse("Refused: scheduleId is required.");
    const run = liveRun(sid, callerCwd(args, ctx));
    rateProgress(run);
    run.progress = clipSummary(args.summary);
    patchStoredRun(sid, run, { progress: run.progress });
    onChange();
    return { ok: true };
  }
  function scheduleResult(args = {}, ctx = {}) {
    const sid = typeof args.scheduleId === "string" ? args.scheduleId : "";
    if (!sid) refuse("Refused: scheduleId is required.");
    if (typeof args.ok !== "boolean") refuse("Refused: ok must be a boolean.");
    const run = liveRun(sid, callerCwd(args, ctx));
    const summary = clipSummary(args.summary);
    const outcome = { ok: args.ok, summary };
    if (args.data !== undefined) {
      if (!args.data || typeof args.data !== "object" || Array.isArray(args.data)) refuse("Refused: data must be an object.");
      noSecrets(args.data);
      outcome.data = args.data;
    }
    storeMcpOutcome(sid, run, outcome);
    return { ok: true };
  }
  function writeTriggerPayload(cwd, sid, payload) {
    const f = path.join(cwd, triggerRelPath(sid));
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    writeAtomic(f, JSON.stringify({ at: toLocalISO(now()), payload: payload ?? {} }));
  }

  async function startRun(s, { dueAt, manual = false, payload } = {}) {
    const sid = s.id;
    if (running.has(sid)) throw new Error("already running");
    const prevFin = finishing.get(sid);
    if (prevFin) { clearTimer(prevFin.finishTimer); finishing.delete(sid); }
    const startedAt = now();
    const runId = runIdOf(startedAt);
    const r = { runId, startedAt, cancelled: null, timedOut: false, kill: null, done: false };
    running.set(sid, r); // marked before any await: nothing else may start this schedule (SC4)
    onChange();
    const { keepRuns } = await prefs();
    const finish = (result, detail, extra = {}) => {
      if (r.done) return;
      r.done = true;
      clearTimer(r.timer); clearTimer(r.killTimer);
      if (r.fd !== undefined) { try { fs.writeSync(r.fd, `\n[${result}${detail ? `: ${detail}` : ""}]\n`); fs.closeSync(r.fd); } catch { /* disk gone */ } }
      const ms = now() - startedAt;
      running.delete(sid);
      enterFinishWindow(sid, r);
      const text = detail ? `${result}: ${detail}` : result;
      const outcome = r.mcpOutcome ?? (r.cwd ? readOutcome(r.cwd, sid) : null);
      const outcomeFrom = r.mcpOutcome ? "mcp" : outcome ? "file" : undefined;
      if (find(sid)) {
        addRun(sid, {
          id: runId, start: toLocalISO(startedAt), dueAt: dueAt ? toLocalISO(dueAt) : null, durationMs: ms,
          result, detail: detail ?? "", log: r.fd !== undefined, manual, outcome, ...extra,
          ...(r.progress ? { progress: r.progress } : {}),
          ...(outcomeFrom ? { outcomeFrom } : {}),
        }, keepRuns);
        const cur = find(sid);
        cur.lastRun = { at: toLocalISO(now()), result: text, summary: outcome?.summary || null, ok: outcome ? outcome.ok : null };
        if (cur.when?.kind === "once") { cur.enabled = false; cur.nextRun = null; }
        persist();
      }
      const body = result === "ok" ? `${s.name} finished (${fmtDuration(ms)})`
        : result === "timed out" ? `${s.name} failed: timed out`
        : result === "cancelled" ? `${s.name} cancelled${detail ? `: ${detail}` : ""}`
        : result === "skipped" ? `${s.name} ${text}`
        : `${s.name} failed: ${detail}`;
      const why = whyOf(result, detail);
      if (result === "skipped") noteOnce(s, "skipped", body);
      else {
        recordNotify(s, why, true, body);
        notify?.({ title: "Scheduler", body, open: true, why });
      }
      onChange();
      if (!stopped) drain().catch(() => {});
    };
    r.finish = finish;
    const sleep = (ms) => new Promise((resolve) => setTimer(resolve, ms));
    const openLog = (header) => {
      fs.mkdirSync(runsDir(sid), { recursive: true, mode: 0o700 });
      r.fd = fs.openSync(path.join(runsDir(sid), `${runId}.log`), "w", 0o600);
      r.bytes = 0;
      fs.writeSync(r.fd, header);
    };
    try {
      const spec = await commandFor(s);
      if (r.done) return;
      if (!approved(s, spec.hash)) throw new Error("the command changed since it was shown; open the schedule and show it again");
      const cliBin = which(s.agent.cli);
      if (!cliBin) throw new Error(`${s.agent.cli} is not on PATH`);
      r.cwd = spec.cwd;
      if (s.when?.kind === "trigger") writeTriggerPayload(spec.cwd, sid, payload);
      if (spec.kind === "attach") {
        await runAttach(s, r, spec, { finish, sleep, openLog, startedAt, manual, cliBin });
        return;
      }
      const bin = which(spec.cmd) || cliBin;
      const shown = spec.args.map((a, i) => (spec.args[i - 1] === "-p" ? `<prompt, ${a.length} characters>` : a));
      openLog(`# ${s.name}\n# ${toLocalISO(startedAt)}${manual ? " (run now)" : ""}\n# ${bin} ${shown.join(" ")}\n# env: ${Object.keys(spec.env).join(", ") || "(none)"}\n# in ${spec.cwd}\n\n`);
      const child = await exec(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env });
      if (r.done) { try { child.kill("SIGKILL"); } catch { /* gone */ } return; }
      r.kill = (sig) => { try { return child.kill(sig); } catch { return null; } };
      child.onOutput((stream, data) => {
        if (r.done || r.fd === undefined) return;
        const text = typeof stream === "object" ? stream.data : data;
        const room = LOG_CAP - r.bytes;
        if (room <= 0) { if (!r.truncated) { r.truncated = true; fs.writeSync(r.fd, "\n[truncated]\n"); } return; }
        const buf = Buffer.from(text);
        if (buf.length > room) { fs.writeSync(r.fd, buf.subarray(0, room)); fs.writeSync(r.fd, "\n[truncated]\n"); r.bytes = LOG_CAP; r.truncated = true; return; }
        fs.writeSync(r.fd, buf); r.bytes += buf.length;
      });
      child.onExit((e) => {
        const code = e?.code ?? null, signal = e?.signal ?? null;
        if (r.cancelled) finish("cancelled", r.cancelled);
        else if (r.timedOut) finish("timed out", `after ${s.timeoutMin} min`);
        else if (code === 0) finish("ok", "");
        else if (signal) finish("failed", `killed by ${signal}`);
        else finish("failed", code === null || code === -1 ? "could not start" : `exit ${code}`);
      });
      if (r.cancelled) killRun(r);
      else r.timer = setTimer(() => { r.timedOut = true; killRun(r); }, s.timeoutMin * 60_000);
    } catch (e) {
      finish("failed", String(e?.message ?? e).slice(0, 160));
    }
  }

  async function runAttach(s, r, spec, { finish, sleep, openLog, startedAt, manual }) {
    // SC17: never fall back to `-p`. Timeout/Cancel stop waiting only — no SIGTERM/C-c/pkill of the pane.
    if (!which("tmux")) throw new Error("tmux is not on PATH");
    const rh = runHowOf(s);
    let panes;
    try { panes = await listPanes(); }
    catch { throw new Error("session gone"); }
    if (!panes.some((p) => p.sessionId === rh.tmuxSessionId)) throw new Error("session gone");
    let projectReal;
    try { projectReal = realpath(spec.cwd); } catch { throw new Error("pane cwd mismatch"); }
    let storedReal;
    try { storedReal = realpath(rh.cwd); } catch { throw new Error("pane cwd mismatch"); }
    if (storedReal !== projectReal) throw new Error("pane cwd mismatch");
    const matching = panes.filter((p) => {
      try { return realpath(p.cwd) === storedReal; } catch { return false; }
    });
    if (!matching.length) throw new Error("pane cwd mismatch");
    const busy = async () => {
      const pids = await workingPids();
      return matching.filter((p) => paneIsWorking(p, pids));
    };
    const idleOf = async () => {
      const pids = await workingPids();
      return matching.filter((p) => !paneIsWorking(p, pids)).sort((a, b) => a.paneId.localeCompare(b.paneId, undefined, { numeric: true }));
    };
    const deadline = now() + BUSY_WAIT_MS;
    while (now() < deadline && !r.cancelled && !r.done) {
      if ((await idleOf()).length) break;
      await sleep(1000);
    }
    if (r.done) return;
    if (r.cancelled) { finish("cancelled", r.cancelled); return; }
    const idle = await idleOf();
    if (!idle.length) { finish("skipped", "session busy"); return; }
    const pane = idle[0];
    openLog(`# ${s.name}\n# ${toLocalISO(startedAt)}${manual ? " (run now)" : ""}\n# ${spec.text}\n# inject ${pane.paneId} session ${rh.tmuxSessionId} in ${spec.cwd}\n\n`);
    for (const args of attachSendKeys(pane.paneId, spec.prompt)) {
      const sent = await capture("tmux", args);
      if (sent.code) throw new Error("session gone");
    }
    r.timer = setTimer(() => { r.timedOut = true; }, s.timeoutMin * 60_000);
    while (!r.done && !r.cancelled && !r.timedOut) {
      const pids = await workingPids();
      if (!paneIsWorking(pane, pids)) break;
      await sleep(1000);
    }
    if (r.done) return;
    if (r.cancelled) finish("cancelled", r.cancelled);
    else if (r.timedOut) finish("timed out", `after ${s.timeoutMin} min`);
    else finish("ok", "");
  }

  // SC10: New session SIGTERM then SIGKILL 10 s later. Attach: stop waiting only.
  function killRun(r) {
    r.kill?.("SIGTERM");
    clearTimer(r.killTimer);
    r.killTimer = setTimer(() => { if (!r.done) r.kill?.("SIGKILL"); }, KILL_GRACE_MS);
  }
  function cancel(id, why = "by you") {
    const r = running.get(id);
    if (!r) return false;
    r.cancelled = why;
    if (r.kill) killRun(r);
    else if (typeof r.finish === "function" && !r.done) r.finish("cancelled", why);
    return true;
  }

  async function fireTrigger({ source, event, payload } = {}) {
    if (!source || !event) throw new Error("source and event are required");
    const hits = schedules.filter((s) => s.enabled && s.when?.kind === "trigger" && s.when.source === source && s.when.event === event);
    const { keepRuns } = await prefs();
    let started = 0;
    for (const s of hits) {
      if (running.has(s.id)) {
        addRun(s.id, { start: toLocalISO(now()), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(s, "skipped", `${s.name} skipped: still running`);
        continue;
      }
      startRun(s, { dueAt: null, payload }).catch((e) => log("run threw", e?.message));
      started += 1;
    }
    if (hits.length) onChange();
    return { matched: hits.length, started, names: hits.map((s) => s.name) };
  }

  async function runNow(id) {
    const s = find(id);
    if (!s) throw new Error("no such schedule");
    if (running.has(id)) throw new Error("already running");
    // A schedule that cannot be resolved (project gone, CLI unsupported) still starts so the failure is recorded and notified (SC8).
    const c = await commandFor(s).catch(() => null);
    if (c && !approved(s, c.hash)) throw new Error("show the exact command before running this schedule");
    if (queue.some((q) => q.sid === id)) return true;
    if (running.size >= MAX_CONCURRENT) {
      queue.push({ sid: id, dueAt: now(), manual: true });
      onChange();
      return true;
    }
    startRun(s, { dueAt: null, manual: true }).catch((e) => log("run threw", e?.message));
    return true;
  }

  // The "Run next schedule now" menu item: the enabled schedule due soonest that is not already running.
  async function runNext() {
    const next = schedules.filter((s) => s.enabled && !running.has(s.id) && s.nextRun).sort((a, b) => dueOf(a) - dueOf(b))[0];
    if (!next) return null;
    await runNow(next.id);
    return next.name;
  }

  // ---- lifecycle ----
  async function start() {
    stopped = false;
    const data = readJson(file, { schedules: [] });
    schedules = Array.isArray(data.schedules) ? data.schedules : [];
    for (const s of schedules) {
      if (!s.enabled) continue;
      if (!s.nextRun) computeNext(s, now());
      disableIfExhausted(s);
    }
    await tick(); // SC7: a nextRun in the past runs once within grace, or is recorded missed
    onChange();
  }
  const wake = () => tick();
  async function stop() {
    stopped = true;
    for (const [id, r] of [...running]) { cancel(id, "Minion quit"); r.finish("cancelled", "Minion quit"); }
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  // ---- what the page and glance see ----
  function view(s) {
    const run = running.get(s.id);
    return { ...s, running: !!run, progress: run?.progress ?? null, queued: queue.some((q) => q.sid === s.id), lastRun: s.lastRun, whenLabel: formatWhen(s.when) };
  }
  async function list() {
    const ps = await projects().catch(() => []);
    const as = await accounts().catch(() => []);
    return {
      schedules: schedules.map((s) => ({ ...view(s), projectName: ps.find((p) => p.id === s.project)?.name ?? null, accountName: as.find((a) => a.id === s.agent.account)?.name ?? null })),
      projects: ps.map((p) => ({ id: p.id, name: p.name, path: p.path })),
      accounts: as.map((a) => ({ id: a.id, name: a.name, provider: a.provider })),
      clis: cliTable(),
      sources: sourceTable(),
    };
  }
  const runsOf = (sid) => (find(sid) ? readRuns(sid) : []);
  function logOf(sid, runId) {
    if (!find(sid) || !RUN_ID.test(String(runId))) throw new Error("no such run");
    const f = path.join(runsDir(sid), `${runId}.log`);
    try { const b = fs.readFileSync(f); return b.length > 200_000 ? `[showing the last 200 KB]\n${b.subarray(b.length - 200_000).toString()}` : b.toString(); } catch { return ""; }
  }
  function glance() {
    const rows = [];
    const on = schedules.filter((s) => s.enabled);
    for (const id of running.keys()) {
      const summary = (running.get(id)?.progress ?? "").trim();
      rows.push({ label: find(id)?.name ?? id, value: summary || "working", level: "ok", open: id });
    }
    const next = on.filter((s) => s.nextRun).sort((a, b) => dueOf(a) - dueOf(b))[0];
    if (next) rows.push({ label: "Next", value: `${next.name} in ${fmtIn(dueOf(next) - now())}` });
    for (const s of on) {
      if (s.when?.kind !== "trigger" || running.has(s.id)) continue;
      rows.push({ label: s.name, value: formatWhen(s.when) });
    }
    if (!rows.length) rows.push({ label: on.length ? "Nothing scheduled" : "No schedules", value: "" });
    return { rows: rows.slice(0, 8) };
  }
  const fmtIn = (ms) => (ms < 60_000 ? "under a minute" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`);

  return { start, stop, wake, tick, list, runsOf, logOf, preview, save, remove, runNow, runNext, fireTrigger, cancel, glance, tmuxSessions, tmuxAgents, scheduleProgress, scheduleResult, _running: running, _finishing: finishing };
}
