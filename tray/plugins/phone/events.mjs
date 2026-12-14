// PHONE-EVENTS (docs/specs/minion-companion.md CP9, CP10, CP11, CP13): the Mac decides what is worth a notification and numbers it; the phone only asks for
// what came after the last number it showed. Two pure deciders (usage crossings, endings) and the numbered log on disk (events.jsonl, 48 h or 500, whichever is fewer).
// The usage rules are alerts R1-R4 (docs/specs/minion-alerts.md, tray/alerts.mjs) with Phone's own state, so the Mac's notification switches and mutes change nothing here:
// strict on the unrounded % left against the lines, once per level per period (a period is `resetsAt`, wobble under 10 minutes is the same one), the deeper level alone
// when a reading is already past both, fresh signed-in readings only, web windows never (the usage snapshot has none). Plus used up (0% left) once per period.
// See also:
//   tray/alerts.mjs - the Mac's own alerts, whose tests tray/plugins/phone/events.test.mjs mirrors. tray/plugins/phone/allow.mjs - the allow list events pass through.
import fs from "node:fs";
import path from "node:path";

export const KEEP_MS = 48 * 3_600_000, KEEP_MAX = 500, PAGE = 100;
const SAME_PERIOD_MS = 10 * 60_000, FORGET_MS = 30 * 86_400_000;
const NAMES = ["warn", "bad"];
const levelAt = (left, { warn, bad }) => (left < bad ? "bad" : left < warn ? "warn" : "ok");

// state: {windows: {"<account>|<window>": {R, left, sent: [names], used}}}. accounts: the usage snapshot's accounts. -> {events (no seq or at yet), state}
export function decideUsage({ state, accounts, levels, now }) {
  const next = { windows: { ...(state?.windows ?? {}) } };
  const events = [];
  if (!levels) return { events, state: next }; // main has not given the lines yet: nothing to decide against
  for (const a of accounts ?? []) {
    if (a.state !== "fresh") continue; // R4: held, erroring, checking and signed-out readings never alert
    for (const w of a.windows ?? []) {
      if (typeof w.left !== "number" || !Number.isFinite(w.left)) continue;
      const k = `${a.id}|${w.window}`;
      const R = typeof w.resetsAt === "number" ? w.resetsAt : null;
      let e = next.windows[k];
      let fresh = !e;
      if (e && e.R !== null && R !== e.R) {
        const moved = R !== null && Math.abs(R - e.R) > SAME_PERIOD_MS;
        const wasReset = now >= e.R && ((R !== null && R > e.R + SAME_PERIOD_MS) || (R === null && w.left > e.left));
        if (wasReset || moved) fresh = true;
      }
      if (fresh) e = { R, left: w.left, sent: [], used: false };
      const at = levelAt(w.left, levels);
      const crossed = at === "bad" ? ["warn", "bad"] : at === "warn" ? ["warn"] : [];
      if (e.R === null) { // no period end known: recovering above a line re-arms it
        e.sent = e.sent.filter((n) => crossed.includes(n));
        if (R !== null) e.R = R;
        if (w.left !== 0) e.used = false;
      }
      const newly = crossed.filter((n) => !e.sent.includes(n));
      const usedUp = w.left === 0 && !e.used; // the rows clamp to 0..100, so "none left" is exactly 0
      const base = { account: a.id, provider: a.provider, accountName: a.name, window: w.window, label: w.label, resetsAt: R };
      if (usedUp) { events.push({ kind: "usage.usedUp", ...base }); e.used = true; } // the deeper line is crossed too, but one note says it
      else if (newly.length) events.push({ kind: "usage.level", ...base, level: newly[newly.length - 1], left: w.left });
      if (newly.length) e.sent = [...new Set([...e.sent, ...newly])];
      e.left = w.left; e.seen = now;
      next.windows[k] = e;
    }
  }
  for (const [k, e] of Object.entries(next.windows)) if (now - (e.seen ?? 0) > FORGET_MS) delete next.windows[k];
  return { events, state: next };
}

// CP11: the first answer Activity gives is the baseline and makes no event; after that, each ended AI session that newly appears makes one, unless its class is unknown.
// `known` is null before the baseline. -> {events, known}
export function decideEndings({ known, activity }) {
  if (!activity) return { events: [], known: null }; // Activity off or silent: the next answer is a new baseline
  const ids = (activity.ended ?? []).map((x) => x.id);
  if (known === null) return { events: [], known: new Set(ids) };
  const events = (activity.ended ?? []).filter((x) => !known.has(x.id) && x.class !== "unknown" && ["finished", "stopped", "cut short"].includes(x.class))
    .map((x) => ({ kind: "agent.ended", agent: x.id, provider: x.provider, harness: x.harness, project: x.project, worktree: x.worktree, class: x.class }));
  return { events, known: new Set([...known, ...ids]) };
}

export function createEventLog({ file, now = Date.now }) {
  let events = [];
  try { events = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* none yet, or a torn last line: what parsed is kept */ }
  let seq = events.reduce((m, e) => Math.max(m, e.seq), 0);
  const rewrite = () => { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, events.map((e) => JSON.stringify(e)).join("\n") + (events.length ? "\n" : ""), { mode: 0o600 }); };
  // The newest event is always kept, so the numbering survives a quiet two days.
  const trim = () => {
    const t = now();
    const kept = events.filter((e, i) => i === events.length - 1 || t - e.at <= KEEP_MS).slice(-KEEP_MAX);
    if (kept.length !== events.length) { events = kept; rewrite(); }
  };
  trim();
  return {
    get seq() { return seq; },
    append(list) {
      if (!list.length) return [];
      const at = now();
      const made = list.map((e) => ({ seq: ++seq, at, ...e }));
      events.push(...made);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.appendFileSync(file, made.map((e) => JSON.stringify(e) + "\n").join(""), { mode: 0o600 });
      trim();
      return made;
    },
    // After `n`: oldest first, at most PAGE. gap: events the app has not seen were trimmed away (n is older than the log keeps).
    after(n) {
      const first = events[0]?.seq ?? seq + 1;
      const from = Math.max(0, Number.isInteger(n) ? n : 0);
      return { events: events.filter((e) => e.seq > from).slice(0, PAGE), gap: from < first - 1 && seq > from, seq };
    },
    trim,
  };
}
