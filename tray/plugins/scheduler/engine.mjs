// PLUG-3 (docs/specs/minion-plugins.md SC1, SC4-SC11, SC17): the scheduler's whole behaviour with every outside thing injected (exec, projects, accounts,
// notify, a clock), so tests run it with a fake exec and a fake clock and never start a real agent.
// See also:
//   tray/plugins/scheduler/when.mjs - next-run arithmetic and the run/missed decision.
//   tray/plugins/scheduler/command.mjs - the command a run uses, and the one the preview shows.
//   tray/plugins/scheduler/index.mjs - wires this to the real `minion` object.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { attachPreviewText, buildCommand, CLIS, cliTable } from "./command.mjs";
import { FOOTER_V1, FOOTER_VERSION as DEFAULT_FOOTER_VERSION, RESULT_MARKER, parseResult, resultFooter as defaultFooter, resultRelPath, triggerRelPath } from "./result.mjs";
import { sourceTable } from "./triggers.mjs";
import { agentsFromPanes, attachSendKeys, parseTmuxPanes, TMUX_PANE_FORMAT } from "../tmux.mjs";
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
const JOB_ID = /^j[1-9][0-9]*$/;
const RUN_ID = /^j[1-9][0-9]*-[0-9]{3,}$/;
const CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
// T-SCHED-AGENT (docs/specs/minion-hub.md S1-S6): the agent door's limits.
const AGENT_JOBS_MAX = 10;
const AGENT_WRITES_MIN = 6;
const AGENT_WRITES_DAY = 50;
const AGENT_KEEP_MS = 7 * 86_400_000;
const AGENT_MIN_INTERVAL = 60;
const AGENT_KINDS = new Set(["once", "daily", "weekly", "monthly", "yearly", "interval"]);
// S2a: the allow list, at every depth. `when` keys are the ones checkWhen reads for that kind.
const AGENT_FIELDS = ["name", "project", "prompt", "agent", "timeoutMin", "when"];
const AGENT_AGENT = new Set(["cli", "account", "model"]);
const ENDS = ["until", "count"];
const AGENT_WHEN = {
  once: ["kind", "at", ...ENDS], interval: ["kind", "everyMin", ...ENDS],
  daily: ["kind", "time", "every", "from", ...ENDS], weekly: ["kind", "time", "days", "every", "from", ...ENDS],
  monthly: ["kind", "time", "every", "from", ...ENDS], yearly: ["kind", "time", "every", "from", ...ENDS],
};
const MSG = {
  door: "Refused: schedules are managed from an agent's MCP door.",
  operator: "Refused: that job was made in Minion; change it there.",
  jobs: `Refused: agents may keep at most ${AGENT_JOBS_MAX} jobs; remove one first.`,
  rate: `Refused: at most ${AGENT_WRITES_MIN} schedule changes a minute and ${AGENT_WRITES_DAY} a day from agents.`,
};
// S4: the programs the plugin host lets the Scheduler start (its manifest), read once so the allow list has one source.
const EXEC_ALLOWED = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")).minion.permissions.exec; } catch { return []; }
})();
const AGENT_CMDS = new Set(["claude", "grok", "codex", "gemini", "minimax", "pi", "opencode", "cursor-agent", "aider", "amp", "goose", "qwen", "crush", "agy"]);

const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? home + p.slice(1) : p);
const runHowOf = (s) => (s?.runHow?.kind === "attach" ? s.runHow : { kind: "new" });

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
    // Injectable so a test can reword the footer / bump its version without touching result.mjs.
    resultFooter = defaultFooter, footerVersion = DEFAULT_FOOTER_VERSION,
  } = deps;
  const jobsFile = path.join(dataDir, "jobs.json");
  const legacyFile = path.join(dataDir, "schedules.json");
  const runsDir = (id) => path.join(dataDir, "runs", id);

  let jobs = [];
  let schedules = [];
  let nextJobSeq = 1;
  const running = new Map(); // jobId -> {runId, kill, startedAt, cancelled, timedOut, finish, cwd, progress, mcpOutcome}
  const finishing = new Map(); // jobId -> same run, kept FINISH_WINDOW_MS after exit so schedule_result can land
  const queue = []; // {jobId, sid, dueAt, manual}: due (or Run now) while all slots were taken
  const previews = new Set(); // hashes of commands the operator was shown this session (SC1)
  const noted = new Set(); // "jobId:day:kind" skipped/missed notifications already sent today
  let agentWrites = []; // S4: times of accepted agent writes, every mcp: source together
  let sweptHour = null; // S6: the whole hour the last soft-removal sweep ran in
  let timer = null, stopped = false;

  function newId() {
    let n = BigInt(now());
    let time = "";
    for (let i = 0; i < 10; i++) { time = CROCK[Number(n % 32n)] + time; n /= 32n; }
    const b = crypto.randomBytes(10);
    let rest = "";
    for (let i = 0; i < 16; i++) rest += CROCK[b[i % 10] % 32];
    return time + rest;
  }
  function takeId(d, existing) {
    if (existing?.id) return existing.id;
    if (typeof d?.id === "string" && d.id) return d.id;
    return newId();
  }
  function nextFreeN(taken) {
    let n = Number.isInteger(nextJobSeq) && nextJobSeq >= 1 ? nextJobSeq : 1;
    while (taken.has(`j${n}`)) n += 1;
    return n;
  }
  function assignJobId(taken) {
    const n = nextFreeN(taken);
    const id = `j${n}`;
    taken.add(id);
    nextJobSeq = n + 1;
    return id;
  }
  function seedNextJobSeq(docVal) {
    const n = Number(docVal);
    if (Number.isInteger(n) && n >= 1) {
      nextJobSeq = n;
      return;
    }
    let max = 0;
    for (const j of jobs) {
      if (!JOB_ID.test(j.id)) continue;
      const k = Number(j.id.slice(1));
      if (k > max) max = k;
    }
    nextJobSeq = max + 1;
  }
  function jobIdFor(d, existing) {
    if (existing?.id) return existing.id;
    const taken = new Set(jobs.map((j) => j.id));
    return `j${nextFreeN(taken)}`;
  }
  function bumpJobSeq(id) {
    if (!JOB_ID.test(id)) return;
    const n = Number(id.slice(1));
    if (n + 1 > nextJobSeq) nextJobSeq = n + 1;
  }
  function nextRunId(job) {
    const n = (Number.isInteger(job.runSeq) ? job.runSeq : 0) + 1;
    job.runSeq = n;
    return `${job.id}-${String(n).padStart(3, "0")}`;
  }

  // ---- storage: one writer, atomic, 0600 ----
  function writeAtomic(f, text) {
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, f);
  }
  const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return dflt; } };
  const persist = () => writeAtomic(jobsFile, JSON.stringify({ version: 2, nextJobSeq, jobs, schedules }, null, 1));
  const runsFile = (id) => path.join(runsDir(id), "runs.json");
  const readRuns = (id) => readJson(runsFile(id), []);
  const writeRuns = (id, list) => writeAtomic(runsFile(id), JSON.stringify(list));
  const findJob = (id) => jobs.find((j) => j.id === id);
  const findSchedule = (id) => schedules.find((s) => s.id === id);
  const find = (id) => findJob(id) || findSchedule(id);
  function migrateV1(data) {
    const rows = Array.isArray(data?.schedules) ? data.schedules : [];
    const nextJobs = [];
    const nextSchedules = [];
    for (const row of rows) {
      if (!row?.id) { log("migrate skip missing id"); continue; }
      nextJobs.push({
        id: row.id, name: row.name ?? "", project: String(row.project ?? ""),
        agent: row.agent ?? { cli: "", account: null, model: "", permissionMode: "default" },
        prompt: row.prompt ?? "", runHow: checkRunHow(row.runHow, { loose: true }),
        timeoutMin: Number.isFinite(Number(row.timeoutMin)) ? Math.round(Number(row.timeoutMin)) : 30,
        lastRun: row.lastRun ?? null, approved: row.approved ?? null,
      });
      nextSchedules.push({
        id: newId(), jobId: row.id, enabled: row.enabled === true, when: row.when,
        nextRun: row.nextRun ?? null, occurred: Number.isInteger(row.occurred) ? row.occurred : 0,
      });
    }
    jobs = nextJobs;
    schedules = nextSchedules;
    persist();
  }
  function migrateShortIds() {
    const taken = new Set(jobs.filter((j) => JOB_ID.test(j.id)).map((j) => j.id));
    let dirty = false;
    for (const j of jobs) {
      if (JOB_ID.test(j.id)) continue;
      const oldId = j.id;
      const next = assignJobId(taken);
      j.id = next;
      for (const s of schedules) if (s.jobId === oldId) s.jobId = next;
      const oldDir = runsDir(oldId);
      const newDir = runsDir(next);
      if (fs.existsSync(oldDir) && oldId !== next) {
        if (!fs.existsSync(newDir)) fs.renameSync(oldDir, newDir);
        else log("migrate runs dest exists", next);
      }
      const list = readRuns(next);
      list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      let seq = 0;
      for (const r of list) {
        seq += 1;
        const oldRunId = r.id;
        const newRunId = `${next}-${String(seq).padStart(3, "0")}`;
        r.id = newRunId;
        r.jobId = next;
        const oldLog = path.join(runsDir(next), `${oldRunId}.log`);
        const newLog = path.join(runsDir(next), `${newRunId}.log`);
        if (fs.existsSync(oldLog) && oldRunId !== newRunId) fs.renameSync(oldLog, newLog);
      }
      j.runSeq = seq;
      if (list.length) {
        list.sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
        writeRuns(next, list);
      }
      dirty = true;
    }
    if (dirty) persist();
  }
  function loadStore() {
    if (fs.existsSync(jobsFile)) {
      const data = readJson(jobsFile, { jobs: [], schedules: [] });
      jobs = Array.isArray(data.jobs) ? data.jobs : [];
      schedules = Array.isArray(data.schedules) ? data.schedules : [];
      seedNextJobSeq(data.nextJobSeq);
      migrateShortIds();
      return;
    }
    if (fs.existsSync(legacyFile)) {
      const data = readJson(legacyFile, null);
      if (data && Array.isArray(data.schedules) && data.schedules.some((r) => r && ("prompt" in r || "project" in r) && "when" in r)) {
        migrateV1(data);
        seedNextJobSeq(undefined);
        migrateShortIds();
        return;
      }
    }
    jobs = [];
    schedules = [];
    nextJobSeq = 1;
  }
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
  async function commandFor(job, schedule) {
    const { project, account } = await resolve(job);
    const trigger = schedule?.when?.kind === "trigger";
    // A prompt that already holds the marker gets no footer (footer "" / hash tag null).
    const footer = job.prompt.includes(RESULT_MARKER) ? "" : resultFooter(job.id, { trigger });
    const prompt = job.prompt + footer;
    // SC1 approval rule (E79): the hash holds the operator-owned inputs and a footer version tag, never Minion's words.
    // id binds an approval to its own job (pre-E79 the id was inside the footer words).
    const tag = { prompt: job.prompt, footer: footer ? footerVersion : null, trigger: !!footer && trigger, id: job.id };
    const rh = runHowOf(job);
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
        env: {}, cwd, prompt, footer, text, warning: null,
        hash: sha({ runHow: { kind: "attach", tmuxSessionId: rh.tmuxSessionId, cwd }, ...tag, project: job.project, agent: job.agent }),
        // Pre-E79 hash: the full sent prompt with the old footer. Only for recognising old approvals.
        legacyHash: sha({ runHow: { kind: "attach", tmuxSessionId: rh.tmuxSessionId, cwd }, prompt: job.prompt + (footer ? FOOTER_V1(job.id, { trigger }) : ""), project: job.project, agent: job.agent }),
      };
    }
    const spec = buildCommand({ agent: job.agent, prompt, project, account, home, dataDir });
    const inArgs = (sent) => spec.args.map((a) => (a === prompt ? sent : a));
    return {
      kind: "new", ...spec, prompt, footer,
      hash: sha({ cmd: spec.cmd, args: inArgs(tag), env: spec.env, cwd: spec.cwd }),
      legacyHash: sha({ cmd: spec.cmd, args: inArgs(job.prompt + (footer ? FOOTER_V1(job.id, { trigger }) : "")), env: spec.env, cwd: spec.cwd }),
    };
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
  // E79: a stored pre-E79 hash still counts once, and is rewritten to the new-rule hash.
  function approved(job, spec) {
    if (job.approved === spec.hash || previews.has(spec.hash)) return true;
    if (job.approved && job.approved === spec.legacyHash) {
      job.approved = spec.hash;
      if (jobs.includes(job)) persist();
      return true;
    }
    return false;
  }

  // SC1: the command as data and as one line. Showing it is what allows enabling it.
  // S2b: only the page's own preview handler approves; the hub op passes {approve: false}.
  async function preview(draft, { approve = true } = {}) {
    const jobId = draft?.jobId || (findSchedule(draft?.id) ? findSchedule(draft.id).jobId : draft?.id);
    const job = normalizeJob(draft?.prompt != null || draft?.name != null || draft?.project != null || draft?.agent
      ? draft
      : { ...(findJob(jobId) ?? {}), ...draft }, findJob(jobId), { loose: true });
    const spec = await commandFor(job, draft?.when ? { when: draft.when } : null);
    // promptOnly: seeing the prompt is not seeing the command (SC1), so it never approves anything.
    if (approve && draft?.promptOnly !== true) previews.add(spec.hash);
    return { text: spec.text, cmd: spec.cmd, args: spec.args, env: spec.env, cwd: spec.cwd, warning: spec.warning, hash: spec.hash, id: job.id, prompt: spec.prompt, footer: spec.footer };
  }

  // ---- jobs and schedules ----
  function normalizeJob(d, existing, { loose = false } = {}) {
    if (!d || typeof d !== "object") throw new Error("no job");
    const name = String(d.name ?? existing?.name ?? "").trim();
    if (!loose && !name) throw new Error("give the job a name");
    if (name.length > 60) throw new Error("the name is at most 60 characters");
    const prompt = String(d.prompt ?? existing?.prompt ?? "");
    if (prompt.length > 20_000) throw new Error("the prompt is at most 20000 characters");
    const timeoutMin = d.timeoutMin === undefined || d.timeoutMin === ""
      ? (existing?.timeoutMin ?? 30) : Number(d.timeoutMin);
    if (!Number.isFinite(timeoutMin) || timeoutMin < 1 || timeoutMin > MAX_TIMEOUT_MIN) throw new Error(`timeout is 1 to ${MAX_TIMEOUT_MIN} minutes`);
    const a = d.agent ?? existing?.agent ?? {};
    return {
      id: jobIdFor(d, existing),
      name, project: String(d.project ?? existing?.project ?? ""),
      agent: { cli: String(a.cli ?? ""), account: a.account ? String(a.account) : null, model: a.model ? String(a.model) : "", permissionMode: a.permissionMode || "default" },
      prompt, timeoutMin: Math.round(timeoutMin), runHow: checkRunHow(d.runHow ?? existing?.runHow, { loose }),
      approved: existing?.approved ?? null, lastRun: existing?.lastRun ?? null,
      runSeq: Number.isInteger(existing?.runSeq) ? existing.runSeq : 0,
    };
  }
  function normalizeSchedule(d, existing) {
    if (!d || typeof d !== "object") throw new Error("no schedule");
    const jobId = String(d.jobId ?? existing?.jobId ?? "");
    if (!jobId || !findJob(jobId)) throw new Error("a schedule needs a job");
    const bad = checkWhen(d.when ?? existing?.when);
    if (bad) throw new Error(bad);
    const when = d.when ?? existing.when;
    const whenChanged = existing && JSON.stringify(existing.when) !== JSON.stringify(when);
    const occurred = whenChanged ? 0
      : (Number.isInteger(existing?.occurred) && existing.occurred >= 0 ? existing.occurred
        : (Number.isInteger(d.occurred) && d.occurred >= 0 ? d.occurred : 0));
    return {
      id: takeId(d, existing),
      jobId, enabled: d.enabled === true, when, occurred,
      nextRun: existing?.nextRun ?? null,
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

  async function requireJobCommand(job, schedule) {
    const spec = await commandFor(job, schedule);
    if (!approved(job, spec)) throw new Error("show the exact command before enabling this schedule");
    job.approved = spec.hash;
    return spec;
  }
  function armSchedule(s, existing) {
    const whenChanged = existing && JSON.stringify(existing.when) !== JSON.stringify(s.when);
    if (!s.enabled) s.nextRun = null;
    else if (!existing || !existing.enabled || whenChanged || !s.nextRun) {
      computeNext(s, now());
      disableIfExhausted(s);
    }
  }

  async function save(draft) {
    const existing = findJob(draft?.id);
    const job = normalizeJob(draft, existing);
    const creating = !existing && draft?.when != null;
    const anyOn = draft?.enabled === true || (existing && schedules.some((s) => s.jobId === existing.id && s.enabled));
    if (anyOn || (creating && draft.enabled === true)) {
      await requireJobCommand(job, creating ? { when: draft.when } : schedules.find((s) => s.jobId === job.id));
    }
    if (existing) Object.assign(existing, job);
    else {
      jobs.push(job);
      bumpJobSeq(job.id);
    }
    const t = existing ?? job;
    let created = null;
    if (creating) {
      created = normalizeSchedule({ ...draft, jobId: t.id, id: undefined }, null);
      schedules.push(created);
      armSchedule(created, null);
    }
    persist(); arm(); onChange();
    const v = viewJob(t);
    if (created) Object.assign(v, { enabled: created.enabled, nextRun: created.nextRun, when: created.when, whenLabel: formatWhen(created.when) });
    else {
      const one = schedules.filter((s) => s.jobId === t.id);
      if (one.length === 1) Object.assign(v, { enabled: one[0].enabled, nextRun: one[0].nextRun, when: one[0].when, whenLabel: formatWhen(one[0].when) });
    }
    return v;
  }

  async function saveSchedule(draft) {
    const jobId = draft?.jobId;
    if (!jobId || !findJob(jobId) || findJob(jobId).removedAt) throw new Error("a schedule needs a job");
    const existing = draft?.id ? findSchedule(draft.id) : null;
    const s = normalizeSchedule(draft, existing);
    if (s.enabled) await requireJobCommand(findJob(jobId));
    if (existing) Object.assign(existing, s); else schedules.push(s);
    const t = existing ?? s;
    armSchedule(t, existing);
    persist(); arm(); onChange();
    return viewSchedule(t);
  }

  function removeJob(id) {
    const job = findJob(id);
    if (!job) return false;
    if (running.has(id)) throw new Error("cancel the running run first");
    jobs = jobs.filter((j) => j.id !== id);
    schedules = schedules.filter((s) => s.jobId !== id);
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].jobId === id) queue.splice(i, 1);
    fs.rmSync(runsDir(id), { recursive: true, force: true });
    persist(); arm(); onChange();
    return true;
  }
  function removeSchedule(id) {
    const s = findSchedule(id);
    if (!s) return false;
    schedules = schedules.filter((x) => x.id !== id);
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].sid === id) queue.splice(i, 1);
    persist(); arm(); onChange();
    return true;
  }
  function remove(id) {
    if (findJob(id)) return removeJob(id);
    return false;
  }

  // ---- the due check (SC4-SC7) ----
  function jobOfSchedule(s) {
    return findJob(s.jobId);
  }
  async function tick() {
    if (stopped) return;
    const { graceMs, keepRuns } = await prefs();
    const t = now();
    if (sweptHour !== Math.floor(t / 3_600_000)) sweepRemoved();
    let dirty = false;
    for (const s of schedules) {
      if (!s.enabled) continue;
      const job = jobOfSchedule(s);
      if (!job || job.removedAt) continue;
      const due = dueOf(s);
      const what = decide(due, t, graceMs);
      if (what === "wait") continue;
      if (what === "missed") {
        addRun(job.id, { start: toLocalISO(due), result: "missed", detail: `missed ${toLocalISO(due)}`, log: false }, keepRuns);
        job.lastRun = { at: toLocalISO(t), result: `missed ${toLocalISO(due)}` };
        noteOnce(job, "missed", `${job.name} missed ${toLocalISO(due).slice(11, 16)}`);
        if (s.when?.kind === "once") { s.enabled = false; s.nextRun = null; dirty = true; continue; }
      } else if (running.has(job.id)) {
        addRun(job.id, { start: toLocalISO(t), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(job, "skipped", `${job.name} skipped: still running`);
      } else if (running.size >= MAX_CONCURRENT) {
        queue.push({ jobId: job.id, sid: s.id, dueAt: due });
      } else {
        startRun(job, { dueAt: due, schedule: s }).catch((e) => log("run threw", e?.message));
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
      const q = queue.shift();
      const job = findJob(q.jobId);
      const s = q.sid ? findSchedule(q.sid) : null;
      if (!job) continue;
      if (running.has(job.id)) {
        addRun(job.id, { start: toLocalISO(now()), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(job, "skipped", `${job.name} skipped: still running`, { send: false });
        continue;
      }
      if (now() - q.dueAt > graceMs) {
        addRun(job.id, { start: toLocalISO(q.dueAt), result: "missed", detail: `missed ${toLocalISO(q.dueAt)}: no free slot in time`, log: false }, keepRuns);
        noteOnce(job, "missed", `${job.name} missed ${toLocalISO(q.dueAt).slice(11, 16)}`, { send: false });
        continue;
      }
      startRun(job, q.manual ? { dueAt: null, manual: true } : { dueAt: q.dueAt, schedule: s }).catch((e) => log("run threw", e?.message));
    }
  }

  // SC11: every notify attempt is one jsonl line + log(), even when we do not send (once-per-day or drain).
  const WHY = ["agent", "finished", "failed", "timed_out", "cancelled", "missed", "skipped", "command_changed", "not_on_path", "project_missing", "login_missing", "other"];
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
    const rec = { at: toLocalISO(now()), why: WHY.includes(why) ? why : "other", sent: !!sent, scheduleId: s.id, jobId: s.id, name: s.name, body };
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
    const job = findJob(sid);
    const allocated = rec.id == null && job;
    const id = rec.id ?? (job ? nextRunId(job) : runIdOf(Date.parse(rec.start)));
    const at = list.findIndex((r) => r.id === id);
    const full = { ...rec, id, jobId: sid };
    if (at >= 0) list[at] = full; else list.unshift(full);
    list.sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
    const cutoff = now() - KEEP_DAYS * 86_400_000;
    const keep = [];
    for (const [i, r] of list.entries()) {
      if (running.get(sid)?.runId === r.id || (i < (keepRuns ?? 20) && Date.parse(r.start) >= cutoff)) keep.push(r);
      else if (r.log && RUN_ID.test(r.id)) fs.rmSync(path.join(runsDir(sid), `${r.id}.log`), { force: true });
    }
    writeRuns(sid, keep);
    if (allocated) persist();
  }

  function readOutcome(cwd, sid) {
    // Same H7 check as the MCP path; its refusal throws, so a secret-shaped file stores nothing.
    try {
      const o = parseResult(fs.readFileSync(path.join(cwd, resultRelPath(sid)), "utf8"));
      if (o?.data) noSecrets(o.data);
      return o;
    } catch { return null; }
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
    const rec = at >= 0 ? list[at] : { id: run.runId, jobId: sid, start: toLocalISO(run.startedAt), result: "running", log: run.fd !== undefined };
    rec.jobId = sid;
    Object.assign(rec, extra);
    if (at >= 0) list[at] = rec; else list.unshift(rec);
    writeRuns(sid, list);
  }
  function storeMcpOutcome(sid, run, outcome) {
    run.mcpOutcome = outcome;
    run.outcomeFrom = "mcp";
    const cur = findJob(sid);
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
    // E79: data that is not an object is dropped, the rest kept; an object still goes through H7.
    if (args.data && typeof args.data === "object" && !Array.isArray(args.data)) {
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

  function disableOnce(job, schedule, manual) {
    if (schedule?.when?.kind === "once") {
      schedule.enabled = false;
      schedule.nextRun = null;
      return;
    }
    if (!manual) return;
    for (const s of schedules) {
      if (s.jobId === job.id && s.when?.kind === "once") { s.enabled = false; s.nextRun = null; }
    }
  }

  async function startRun(job, { dueAt, manual = false, payload, schedule } = {}) {
    const sid = job.id;
    if (running.has(sid)) throw new Error("already running");
    const prevFin = finishing.get(sid);
    if (prevFin) { clearTimer(prevFin.finishTimer); finishing.delete(sid); }
    const startedAt = now();
    const runId = nextRunId(job);
    persist();
    const r = { runId, startedAt, cancelled: null, timedOut: false, kill: null, done: false };
    running.set(sid, r); // marked before any await: nothing else may start this job (SC4)
    onChange();
    const { keepRuns } = await prefs();
    addRun(sid, {
      id: runId, start: toLocalISO(startedAt), dueAt: dueAt ? toLocalISO(dueAt) : null,
      result: "running", log: false, manual,
    }, keepRuns);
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
      if (findJob(sid)) {
        addRun(sid, {
          id: runId, start: toLocalISO(startedAt), dueAt: dueAt ? toLocalISO(dueAt) : null, durationMs: ms,
          result, detail: detail ?? "", log: r.fd !== undefined, manual, outcome, ...extra,
          ...(r.progress ? { progress: r.progress } : {}),
          ...(outcomeFrom ? { outcomeFrom } : {}),
        }, keepRuns);
        const cur = findJob(sid);
        cur.lastRun = { at: toLocalISO(now()), result: text, summary: outcome?.summary || null, ok: outcome ? outcome.ok : null };
        disableOnce(cur, schedule, manual);
        persist();
      }
      const body = result === "ok" ? `${job.name} finished (${fmtDuration(ms)})`
        : result === "timed out" ? `${job.name} failed: timed out`
        : result === "cancelled" ? `${job.name} cancelled${detail ? `: ${detail}` : ""}`
        : result === "skipped" ? `${job.name} ${text}`
        : `${job.name} failed: ${detail}`;
      const why = whyOf(result, detail);
      if (result === "skipped") noteOnce(job, "skipped", body);
      else {
        recordNotify(job, why, true, body);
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
      const spec = await commandFor(job, schedule);
      if (r.done) return;
      if (!approved(job, spec)) throw new Error("the command changed since it was shown; open the schedule and show it again");
      const cliBin = which(job.agent.cli);
      if (!cliBin) throw new Error(`${job.agent.cli} is not on PATH`);
      r.cwd = spec.cwd;
      if (schedule?.when?.kind === "trigger") writeTriggerPayload(spec.cwd, sid, payload);
      if (spec.kind === "attach") {
        await runAttach(job, r, spec, { finish, sleep, openLog, startedAt, manual, cliBin });
        return;
      }
      const bin = which(spec.cmd) || cliBin;
      const shown = spec.args.map((a, i) => (spec.args[i - 1] === "-p" ? `<prompt, ${a.length} characters>` : a));
      openLog(`# ${job.name}\n# ${toLocalISO(startedAt)}${manual ? " (run now)" : ""}\n# ${bin} ${shown.join(" ")}\n# env: ${Object.keys(spec.env).join(", ") || "(none)"}\n# in ${spec.cwd}\n\n`);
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
        else if (r.timedOut) finish("timed out", `after ${job.timeoutMin} min`);
        else if (code === 0) finish("ok", "");
        else if (signal) finish("failed", `killed by ${signal}`);
        else finish("failed", code === null || code === -1 ? "could not start" : `exit ${code}`);
      });
      if (r.cancelled) killRun(r);
      else r.timer = setTimer(() => { r.timedOut = true; killRun(r); }, job.timeoutMin * 60_000);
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
    const names = [];
    const skippedJobs = new Set();
    for (const s of hits) {
      const job = jobOfSchedule(s);
      if (!job) continue;
      names.push(job.name);
      if (running.has(job.id) || skippedJobs.has(job.id)) {
        addRun(job.id, { start: toLocalISO(now()), result: "skipped", detail: "skipped: still running", log: false }, keepRuns);
        noteOnce(job, "skipped", `${job.name} skipped: still running`);
        skippedJobs.add(job.id);
        continue;
      }
      startRun(job, { dueAt: null, payload, schedule: s }).catch((e) => log("run threw", e?.message));
      skippedJobs.add(job.id);
      started += 1;
    }
    if (hits.length) onChange();
    return { matched: hits.length, started, names };
  }

  async function runNow(id) {
    const job = findJob(id);
    if (!job || job.removedAt) throw new Error("no such schedule");
    if (running.has(id)) throw new Error("already running");
    const c = await commandFor(job).catch(() => null);
    if (c && !approved(job, c)) throw new Error("show the exact command before running this schedule");
    if (queue.some((q) => q.jobId === id)) return true;
    if (running.size >= MAX_CONCURRENT) {
      queue.push({ jobId: id, sid: null, dueAt: now(), manual: true });
      onChange();
      return true;
    }
    startRun(job, { dueAt: null, manual: true }).catch((e) => log("run threw", e?.message));
    return true;
  }

  // The "Run next schedule now" menu item: the enabled schedule due soonest that is not already running.
  async function runNext() {
    const next = schedules.filter((s) => s.enabled && !running.has(s.jobId) && s.nextRun && !findJob(s.jobId)?.removedAt).sort((a, b) => dueOf(a) - dueOf(b))[0];
    if (!next) return null;
    const job = jobOfSchedule(next);
    if (!job) return null;
    await runNow(job.id);
    return job.name;
  }

  // ---- T-SCHED-AGENT: agents manage their own jobs through the hub (docs/specs/minion-hub.md S1-S6) ----
  // Promise 4: nothing written here can make Minion run anything until the operator approves it in the app.
  const isAgentJob = (j) => typeof j?.createdBy === "string" && j.createdBy.startsWith("mcp:");
  const plainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  function agentDoor(ctx) {
    if (typeof ctx?.src !== "string" || !ctx.src.startsWith("mcp:")) refuse(MSG.door);
    return ctx.src;
  }
  function onlyKeys(obj, allowed, what) {
    if (!plainObj(obj)) refuse(`Refused: ${what} must be an object.`);
    for (const k of Object.keys(obj)) if (!allowed.has(k)) refuse(`Refused: unknown field ${String(k).slice(0, 40)}.`);
  }
  function agentRate() {
    const t = now();
    agentWrites = agentWrites.filter((x) => t - x < 86_400_000);
    if (agentWrites.filter((x) => t - x < 60_000).length >= AGENT_WRITES_MIN || agentWrites.length >= AGENT_WRITES_DAY) refuse(MSG.rate);
  }
  const agentWrote = () => agentWrites.push(now());
  const liveAgentJobs = () => jobs.filter((j) => isAgentJob(j) && !j.removedAt).length;
  // S4 scope: the one place that decides which project an agent may name. Today: any registered project (open question to the operator);
  // a stricter "the caller's own project" rule replaces this body alone.
  async function agentProject(id, _ctx) {
    if (typeof id !== "string" || !(await projects()).some((p) => p.id === id)) refuse("Refused: project must be the id of a project registered in Minion.");
    return id;
  }
  function agentWhen(w) {
    if (!plainObj(w)) refuse("Refused: when must be an object.");
    if (!AGENT_KINDS.has(w.kind)) refuse(`Refused: when kind ${String(w.kind).slice(0, 20)} is not for agents; use once, daily, weekly, monthly, yearly or interval.`);
    onlyKeys(w, new Set(AGENT_WHEN[w.kind]), "when");
    if (w.kind === "interval" && !(Number.isInteger(w.everyMin) && w.everyMin >= AGENT_MIN_INTERVAL)) refuse(`Refused: an agent's interval is at least ${AGENT_MIN_INTERVAL} minutes.`);
    const bad = checkWhen(w);
    if (bad) refuse(`Refused: ${bad}.`);
    return w;
  }
  async function agentAgent(a) {
    onlyKeys(a, AGENT_AGENT, "agent");
    const cli = a.cli;
    const row = cliTable().find((c) => c.cli === cli);
    if (typeof cli !== "string" || cli === "tmux" || !EXEC_ALLOWED.includes(cli) || !row?.supported) refuse(`Refused: agent cli must be one of ${EXEC_ALLOWED.filter((c) => c !== "tmux" && cliTable().find((r) => r.cli === c)?.supported).join(", ")}.`);
    if (a.account !== undefined && a.account !== null) {
      const acc = (await accounts()).find((x) => x.id === a.account);
      if (typeof a.account !== "string" || !acc || acc.provider !== CLIS[cli]?.provider) refuse(`Refused: account must be a ${cli} account in Minion, or left out.`);
    }
    if (a.model !== undefined && (typeof a.model !== "string" || a.model.length > 60)) refuse("Refused: model is a string of at most 60 characters.");
    return { cli, account: a.account ?? null, model: a.model ?? "" };
  }
  // Checks the job fields an agent sent (all of them on add, any of them on update) and returns them in the engine's own shape.
  async function agentFields(args, ctx, { all }) {
    const out = {};
    for (const k of AGENT_FIELDS) if (all && k !== "timeoutMin" && args[k] === undefined) refuse(`Refused: ${k} is required.`);
    if (args.name !== undefined && (typeof args.name !== "string" || !args.name.trim())) refuse("Refused: name is a non-empty string.");
    if (args.prompt !== undefined && (typeof args.prompt !== "string" || !args.prompt.trim())) refuse("Refused: prompt is a non-empty string.");
    if (args.timeoutMin !== undefined && !Number.isInteger(args.timeoutMin)) refuse("Refused: timeoutMin is a whole number of minutes.");
    for (const k of ["name", "prompt", "timeoutMin"]) if (args[k] !== undefined) out[k] = args[k];
    if (args.project !== undefined) out.project = await agentProject(args.project, ctx);
    if (args.agent !== undefined) out.agent = await agentAgent(args.agent);
    if (args.when !== undefined) out.when = agentWhen(args.when);
    return out;
  }
  // An agent's own job, live (removed false) or soft-removed (removed true); an operator job is refused whatever its state.
  function agentJobOf(jobId, { removed = false } = {}) {
    const job = typeof jobId === "string" ? findJob(jobId) : null;
    if (!job || !!job.removedAt !== removed) refuse(removed ? "Refused: no removed job with that id." : "Refused: no such job.");
    if (!isAgentJob(job)) refuse(MSG.operator);
    return job;
  }
  function agentNotify(job, body) {
    const text = body.slice(0, 200);
    recordNotify(job, "agent", true, text);
    notify?.({ title: "Scheduler", body: text, open: true, why: "agent" });
  }
  function nextFive(when, prev, occurred) {
    const out = [];
    let after = now();
    let p = prev;
    let n = occurred ?? 0;
    while (out.length < 5) {
      const t = nextRun(when, after, p, n);
      if (t == null) break;
      out.push(toLocalISO(t));
      after = t; p = t; n += 1;
    }
    return out;
  }

  async function scheduleList(args = {}, ctx = {}) {
    agentDoor(ctx);
    onlyKeys(args ?? {}, new Set(), "arguments");
    return {
      jobs: jobs.filter((j) => !j.removedAt).map((j) => ({
        id: j.id, name: j.name, project: j.project, agent: { cli: j.agent.cli, account: j.agent.account, model: j.agent.model },
        prompt: j.prompt, timeoutMin: j.timeoutMin, createdBy: j.createdBy ?? null, approved: !!j.approved,
        schedules: schedules.filter((s) => s.jobId === j.id).map((s) => ({ id: s.id, when: s.when, whenLabel: formatWhen(s.when), enabled: s.enabled, nextRun: s.nextRun })),
      })),
    };
  }
  async function schedulePreview(args = {}, ctx = {}) {
    agentDoor(ctx);
    onlyKeys(args, new Set(["jobId", "draft"]), "arguments");
    if ((args.jobId === undefined) === (args.draft === undefined)) refuse("Refused: give jobId or draft.");
    let p, when, occurred;
    if (args.draft !== undefined) {
      onlyKeys(args.draft, new Set(AGENT_FIELDS), "draft");
      const d = await agentFields(args.draft, ctx, { all: true });
      p = await preview(d, { approve: false });
      when = d.when;
    } else {
      const job = typeof args.jobId === "string" ? findJob(args.jobId) : null;
      if (!job || job.removedAt) refuse("Refused: no such job.");
      p = await preview({ id: job.id }, { approve: false });
      const s = schedules.find((x) => x.jobId === job.id);
      when = s?.when; occurred = s?.occurred;
    }
    return { text: p.text, cmd: p.cmd, args: p.args, cwd: p.cwd, hash: p.hash, next: when ? nextFive(when, undefined, occurred) : [] };
  }
  async function scheduleAdd(args = {}, ctx = {}) {
    const src = agentDoor(ctx);
    onlyKeys(args, new Set(AGENT_FIELDS), "arguments");
    const d = await agentFields(args, ctx, { all: true });
    if (liveAgentJobs() >= AGENT_JOBS_MAX) refuse(MSG.jobs);
    agentRate();
    // S2a: the engine's own defaults for what an agent may not set; `approved` starts null.
    const job = normalizeJob({ name: d.name, project: d.project, prompt: d.prompt, agent: d.agent, timeoutMin: d.timeoutMin, runHow: { kind: "new" } }, null);
    if (job.agent.permissionMode !== "default" || job.approved !== null) refuse("Refused: the job could not be made safe.");
    Object.assign(job, { createdBy: src, createdAt: toLocalISO(now()) });
    jobs.push(job);
    let s;
    try { s = normalizeSchedule({ jobId: job.id, when: d.when, enabled: false }, null); } catch (e) { jobs.pop(); throw e; }
    bumpJobSeq(job.id);
    schedules.push(s);
    armSchedule(s, null);
    agentWrote();
    persist(); arm(); onChange();
    agentNotify(job, `${src} added job ${job.id} “${job.name}”. It stays off until you approve it.`);
    return { jobId: job.id, scheduleId: s.id, approved: false, enabled: false };
  }
  async function scheduleUpdate(args = {}, ctx = {}) {
    const src = agentDoor(ctx);
    if (plainObj(args) && args.restore !== undefined) {
      onlyKeys(args, new Set(["jobId", "restore"]), "arguments");
      if (args.restore !== true) refuse("Refused: restore is true.");
      const job = agentJobOf(args.jobId, { removed: true });
      if (liveAgentJobs() >= AGENT_JOBS_MAX) refuse(MSG.jobs);
      agentRate();
      delete job.removedAt;
      for (const s of schedules) if (s.jobId === job.id) { s.enabled = false; s.nextRun = null; }
      agentWrote();
      persist(); arm(); onChange();
      agentNotify(job, `${src} changed job ${job.id}. It is off until you turn it on again.`); // S5 has three bodies; a restore is an update
      return { jobId: job.id, restored: true, enabled: false };
    }
    onlyKeys(args, new Set(["jobId", ...AGENT_FIELDS]), "arguments");
    const job = agentJobOf(args.jobId);
    const { jobId: _j, ...rest } = args;
    const d = await agentFields(rest, ctx, { all: false });
    agentRate();
    const { when, ...fields } = d;
    // S2c: a change to anything the command is built from clears the approval; any update turns the schedule off.
    const changed = Object.entries(fields).some(([k, v]) => JSON.stringify(k === "agent" ? { cli: job.agent.cli, account: job.agent.account, model: job.agent.model } : job[k]) !== JSON.stringify(v));
    if (Object.keys(fields).length) {
      const next = normalizeJob({ ...fields, agent: fields.agent ? { ...fields.agent, permissionMode: "default" } : undefined, runHow: { kind: "new" } }, job);
      Object.assign(job, next, { runHow: { kind: "new" } });
      job.agent.permissionMode = "default";
    }
    if (changed) job.approved = null;
    const s = schedules.find((x) => x.jobId === job.id);
    if (s) {
      const ns = normalizeSchedule({ jobId: job.id, when: when ?? s.when, enabled: false }, s);
      Object.assign(s, ns);
      armSchedule(s, s);
    }
    agentWrote();
    persist(); arm(); onChange();
    agentNotify(job, `${src} changed job ${job.id}. It is off until you turn it on again.`);
    return { jobId: job.id, approved: !!job.approved, enabled: false };
  }
  async function scheduleRemove(args = {}, ctx = {}) {
    const src = agentDoor(ctx);
    onlyKeys(args, new Set(["jobId"]), "arguments");
    const job = agentJobOf(args.jobId);
    agentRate();
    job.removedAt = toLocalISO(now());
    for (const s of schedules) if (s.jobId === job.id) { s.enabled = false; s.nextRun = null; }
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].jobId === job.id) queue.splice(i, 1);
    agentWrote();
    persist(); arm(); onChange();
    agentNotify(job, `${src} removed job ${job.id}. It is kept 7 days.`);
    return { jobId: job.id, removed: true, keptDays: 7 };
  }
  // S6: at start and on the first tick of each whole hour, a job soft-removed more than 7 days ago goes for good (removeJob).
  function sweepRemoved() {
    sweptHour = Math.floor(now() / 3_600_000);
    for (const j of [...jobs]) {
      const at = j.removedAt ? Date.parse(j.removedAt) : NaN;
      if (!Number.isFinite(at) || now() - at <= AGENT_KEEP_MS || running.has(j.id)) continue;
      removeJob(j.id);
    }
  }

  // ---- lifecycle ----
  async function start() {
    stopped = false;
    loadStore();
    sweepRemoved();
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
  function viewJob(j) {
    const run = running.get(j.id);
    return {
      ...j, running: !!run, progress: run?.progress ?? null,
      queued: queue.some((q) => q.jobId === j.id), lastRun: j.lastRun,
    };
  }
  function viewSchedule(s) {
    const job = findJob(s.jobId);
    const run = job ? running.get(job.id) : null;
    return {
      id: s.id, jobId: s.jobId, enabled: s.enabled, when: s.when, whenLabel: formatWhen(s.when),
      nextRun: s.nextRun, occurred: s.occurred ?? 0, name: job?.name ?? "",
      running: !!run, progress: run?.progress ?? null, queued: job ? queue.some((q) => q.jobId === job.id) : false,
    };
  }
  async function list() {
    const ps = await projects().catch(() => []);
    const as = await accounts().catch(() => []);
    return {
      jobs: jobs.filter((j) => !j.removedAt).map((j) => ({
        ...viewJob(j),
        projectName: ps.find((p) => p.id === j.project)?.name ?? null,
        accountName: as.find((a) => a.id === j.agent.account)?.name ?? null,
      })),
      schedules: schedules.filter((s) => !findJob(s.jobId)?.removedAt).map(viewSchedule),
      projects: ps.map((p) => ({ id: p.id, name: p.name, path: p.path })),
      accounts: as.map((a) => ({ id: a.id, name: a.name, provider: a.provider })),
      clis: cliTable(),
      sources: sourceTable(),
    };
  }
  const runsOf = (id) => (findJob(id) ? readRuns(id) : []);
  function logOf(id, runId) {
    if (!findJob(id) || !RUN_ID.test(String(runId))) throw new Error("no such run");
    const f = path.join(runsDir(id), `${runId}.log`);
    try { const b = fs.readFileSync(f); return b.length > 200_000 ? `[showing the last 200 KB]\n${b.subarray(b.length - 200_000).toString()}` : b.toString(); } catch { return ""; }
  }
  function glance() {
    const rows = [];
    const on = schedules.filter((s) => s.enabled);
    for (const id of running.keys()) {
      const summary = (running.get(id)?.progress ?? "").trim();
      rows.push({ label: findJob(id)?.name ?? id, value: summary || "working", level: "ok", open: id });
    }
    const next = on.filter((s) => s.nextRun).sort((a, b) => dueOf(a) - dueOf(b))[0];
    if (next) {
      const job = jobOfSchedule(next);
      rows.push({ label: "Next", value: `${job?.name ?? next.jobId} in ${fmtIn(dueOf(next) - now())}` });
    }
    for (const s of on) {
      if (s.when?.kind !== "trigger" || running.has(s.jobId)) continue;
      const job = jobOfSchedule(s);
      rows.push({ label: job?.name ?? s.jobId, value: formatWhen(s.when) });
    }
    if (!rows.length) rows.push({ label: on.length ? "Nothing scheduled" : "No schedules", value: "" });
    return { rows: rows.slice(0, 8) };
  }
  const fmtIn = (ms) => (ms < 60_000 ? "under a minute" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`);

  return { start, stop, wake, tick, list, runsOf, logOf, preview, save, saveSchedule, remove, removeJob, removeSchedule, runNow, runNext, fireTrigger, cancel, glance, tmuxSessions, tmuxAgents, scheduleProgress, scheduleResult, scheduleList, schedulePreview, scheduleAdd, scheduleUpdate, scheduleRemove, _running: running, _finishing: finishing };
}
