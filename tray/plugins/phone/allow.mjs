// PHONE-ALLOW (docs/specs/minion-companion.md CP7 and "Data that crosses"): every /v1/state and /v1/events answer is assembled here, field by field, from the
// spec's list, and then walked once more by the hub's H7 checks (tray/hub/records.mjs: keys named like a credential, JWT-shaped strings, @-addresses), plus a
// guard for the things the phone must never get whatever a bug upstream hands over: a path and an AI session id. A hit drops that value and is reported, never sent.
// A field that is not built below cannot cross, however much an upstream answer carries.
// See also:
//   tray/plugins/phone/server.mjs - sends only what these return. tray/plugins/agents/service.mjs - the first strip, on Activity's side.
//   tray/hub/records.mjs - H7's own checks, which the regexes here repeat (a plugin does not import core code).
const SECRET_KEY = /cookie|token|secret|password|authorization|bearer|session|key/i;
const JWT = /eyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]*/;
const EMAIL = /\S+@\S+\.\S+/;
const PATHLIKE = /^~(\/|$)|^\/[\w.@ -]+\/|\/Users\/|\/home\/|[A-Za-z]:\\/;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

const clean = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : null);
const str = (v, max = 80) => { const s = clean(v, max); return s ? s : null; };
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ms = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const oneOf = (v, set) => (set.includes(v) ? v : null);
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

const STATES = ["fresh", "held", "error", "signedOut", "checking"], LEVELS = ["ok", "warn", "bad"], CLASSES = ["short", "week"], PACES = ["usingFast", "onTrack", "roomToSpare", "usedUp"];
// An agent's state is null when the host's round is unknown: never coerced to idle (A321).
const AGENT_STATES = ["working", "idle"], ENDED = ["finished", "stopped", "cut short", "unknown"];

// H7 repeated over a finished answer: returns a copy with every offending key or value removed. `report(path, why)` is told what was dropped.
export function scrub(value, report = () => {}, at = "$") {
  if (Array.isArray(value)) return value.map((v, i) => scrub(v, report, `${at}[${i}]`)).filter((v) => v !== undefined);
  if (isObj(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) { report(`${at}.${k}`, "key"); continue; }
      const s = scrub(v, report, `${at}.${k}`);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }
  if (typeof value === "string") {
    const n = value.normalize("NFKC");
    const why = JWT.test(value) || JWT.test(n) ? "jwt" : EMAIL.test(value) || EMAIL.test(n) ? "address" : PATHLIKE.test(n) ? "path" : UUID.test(n) ? "ai session id" : null;
    if (why) { report(at, why); return undefined; }
  }
  return value;
}

const window_ = (w) => (isObj(w) && typeof w.window === "string" && /^[\w .-]{1,24}$/.test(w.window) && num(w.left) !== null ? {
  window: w.window, label: str(w.label, 40) ?? w.window, left: w.left, resetsAt: ms(w.resetsAt), level: oneOf(w.level, LEVELS) ?? "ok",
  class: oneOf(w.class, CLASSES) ?? "week", paceLeft: num(w.paceLeft), pace: oneOf(w.pace, PACES),
} : null);

export const allowUsage = (u) => (isObj(u) ? {
  asOf: ms(u.asOf),
  accounts: list(u.accounts, 40).filter((a) => isObj(a) && str(a.id, 64)).map((a) => ({
    id: str(a.id, 64), provider: str(a.provider, 24) ?? "unknown", name: str(a.name, 60) ?? "", state: oneOf(a.state, STATES) ?? "error",
    windows: list(a.windows, 12).map(window_).filter(Boolean),
  })),
} : { asOf: null, accounts: [] });

// A project that fell back to a folder path is only its last folder (Activity strips it too; a bug on either side must not be the only guard).
export const projectName = (v) => { const s = str(v, 200); return s && s.includes("/") ? str(s.split("/").filter(Boolean).pop(), 60) : s?.slice(0, 60) ?? null; };
const agentBase = (a) => ({ id: str(a.id, 16), provider: str(a.provider, 24) ?? "unknown", harness: str(a.harness, 40) ?? "unknown", project: projectName(a.project) ?? "unknown", worktree: str(a.worktree, 24) });
export const allowActivity = (a) => (isObj(a) ? {
  asOf: ms(a.asOf), stale: a.stale === true, running: true,
  agents: list(a.agents, 100).filter((x) => isObj(x) && str(x.id, 16)).map((x) => ({ ...agentBase(x), state: oneOf(x.state, AGENT_STATES), active: num(x.active) === null ? null : Math.max(0, Math.min(100, Math.round(x.active))), startedAt: ms(x.startedAt) })),
  ended: list(a.ended, 100).filter((x) => isObj(x) && str(x.id, 16)).map((x) => ({ ...agentBase(x), class: oneOf(x.class, ENDED) ?? "unknown", endedAt: ms(x.endedAt) })),
} : null);

// -> the /v1/state body. `activityRunning` false means Activity is not running (off), as opposed to slow: only then does the app say it is off.
export function buildState({ mac, usage, activity, activityRunning, seq }, report) {
  const body = {
    seq: Number.isInteger(seq) ? seq : 0,
    mac: { name: str(mac?.name, 60) ?? "Mac", minion: str(mac?.minion, 24) ?? "", addresses: list(mac?.addresses, 8).map((x) => str(x, 64)).filter(Boolean), levels: { warn: num(mac?.levels?.warn), bad: num(mac?.levels?.bad) } },
    usage: allowUsage(usage),
    // Activity off: {running: false}. Activity there but silent: null. Answering: the object with running: true (docs/specs/minion-companion.md, settled 2026-12-14).
    activity: activityRunning === false ? { running: false } : allowActivity(activity),
  };
  return scrub(body, report);
}

export function allowEvent(e) {
  const base = { seq: Number.isInteger(e?.seq) ? e.seq : 0, at: ms(e?.at), kind: e?.kind };
  if (e?.kind === "usage.level") return { ...base, account: str(e.account, 64), provider: str(e.provider, 24) ?? "unknown", accountName: str(e.accountName, 60) ?? "", window: str(e.window, 24), label: str(e.label, 40) ?? "", level: oneOf(e.level, ["warn", "bad"]), left: num(e.left), resetsAt: ms(e.resetsAt) };
  if (e?.kind === "usage.usedUp") return { ...base, account: str(e.account, 64), provider: str(e.provider, 24) ?? "unknown", accountName: str(e.accountName, 60) ?? "", window: str(e.window, 24), label: str(e.label, 40) ?? "", resetsAt: ms(e.resetsAt) };
  if (e?.kind === "agent.ended") return { ...base, agent: str(e.agent, 16), provider: str(e.provider, 24) ?? "unknown", harness: str(e.harness, 40) ?? "unknown", project: projectName(e.project) ?? "unknown", worktree: str(e.worktree, 24), class: oneOf(e.class, ["finished", "stopped", "cut short"]) };
  return null;
}
export const buildEvents = ({ events, gap, seq }, report) => scrub({ seq, gap: gap === true, events: events.map(allowEvent).filter(Boolean) }, report);
