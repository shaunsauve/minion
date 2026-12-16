// E42 (docs/specs/minion-renewals.md): which login renews on which local day, for the six weeks the Accounts page draws.
// Pure: no Electron, no clock, no zone read except through Date's local fields. Days travel as "YYYY-MM-DD" strings.
// See also:
//   tray/usage/sources.mjs - setRenewal / clearRenewal write the entry this module projects.
//   tray/main.mjs - builds the answer for the page (app-renewals) from accounts.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lastOf = (y, m) => new Date(y, m + 1, 0).getDate(); // m is 0-based

// R1: by parts, never new Date("YYYY-MM-DD") (UTC midnight, one day early west of Greenwich). Returns null for a non-day.
export function parseDay(s) {
  const m = DAY.exec(String(s));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

// R2: calendar arithmetic. new Date(y, m, d + n) lands on the right local day whether that day had 23, 24 or 25 hours.
export function addDays(day, n) {
  const d = parseDay(day);
  return fmt(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

// Local calendar day of a Date.
export const localDay = fmt;

const refusal = (message) => Object.assign(new Error(message), { refusal: true });

// R7: the one gate for an entry, used by main before any write.
export function checkRenewal(date, cycle) {
  const d = parseDay(date);
  if (!d) throw refusal("That date does not exist.");
  if (d.getFullYear() < 2000 || d.getFullYear() > 2099) throw refusal("Choose a year from 2000 to 2099.");
  if (cycle !== "monthly" && cycle !== "yearly") throw refusal("Choose monthly or yearly.");
  return { date: fmt(d), cycle };
}

// Monday of today's week, then 42 days (six rows) ending on a Sunday.
export function spanOf(today) {
  const t = parseDay(today);
  const back = (t.getDay() + 6) % 7;
  const from = addDays(today, -back);
  return { from, to: addDays(from, 41) };
}

// R3: every renewal day in [from, to], projected from the stored date (never from the previous renewal), none before it.
export function occurrences({ date, cycle }, from, to) {
  const s = parseDay(date);
  const [f, t] = [parseDay(from), parseDay(to)];
  const out = [];
  const day = s.getDate();
  const step = cycle === "yearly" ? 12 : 1;
  // Walk month by month from the stored month; a yearly plan only stops on its own month.
  for (let i = 0; ; i += step) {
    const y = s.getFullYear() + Math.floor((s.getMonth() + i) / 12);
    const m = (s.getMonth() + i) % 12;
    const d = new Date(y, m, Math.min(day, lastOf(y, m)));
    if (d > t) break;
    if (d >= f) out.push(fmt(d));
  }
  return out;
}

// First renewal on or after `day`, or null. 400 days covers the longest gap (a yearly plan).
const nextOn = (renewal, day) => occurrences(renewal, day, addDays(day, 400))[0] ?? null;

function validEntry(stored) {
  if (!stored || typeof stored !== "object") return null;
  try { return checkRenewal(stored.date, stored.cycle); } catch { return null; }
}

// Every entry carries `kind` (spec "Source vocabulary"): set (operator entry), api (provider date as reported), inferred (projected from an API date by its interval),
// estimated (Claude guess from subscription start), ends (cancelled subscription end). Fixed words only, so R8 holds.
// R8: the answer the page draws, from the operator's own entries only (no provider supplies a date). accounts.json order is chip order.
// Operator 2026-12-15: "renewal estimates should consider the day of the week of the weekly reset, it likely coincides."
// A weekly window repeats from one anchor moment; a subscription start on that anchor sits a whole number of weeks from the reset.
// Within two hours of that (mod 7 days) the estimate agrees; otherwise the anchor moved (a plan change), so the billing day probably moved too.
const WEEK_MS = 7 * 864e5, SLACK_MS = 2 * 3600e3;
export function weekCheck(startIso, resetIso) {
  const [a, b] = [Date.parse(startIso), Date.parse(resetIso)];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const off = (((b - a) % WEEK_MS) + WEEK_MS) % WEEK_MS;
  const r = new Date(b);
  return { week: Math.min(off, WEEK_MS - off) <= SLACK_MS ? "agrees" : "differs", resetDay: r.getDay(), resetAt: `${pad(r.getHours())}:${pad(r.getMinutes())}` };
}

export function renewals(accounts, today, signals = {}, resets = []) {
  const { from, to } = spanOf(today);
  const out = { from, to, today, days: {}, later: [], unset: [], entries: {}, estimates: {}, fromApi: {} };
  // `entries` hands the editor each login's stored date and cycle (operator's own words, R8).
  const put = (day, entry) => (out.days[day] ||= []).push(entry);
  for (const { id, provider, name, renewal: stored } of accounts) {
    // R7 R8 for data already on disk: an entry that fails the write gate is no entry (never drawn, never sent to the page).
    const renewal = validEntry(stored);
    const who = { id, provider, name };
    if (renewal) {
      out.entries[id] = { date: renewal.date, cycle: renewal.cycle };
      const inSpan = occurrences(renewal, from, to);
      for (const day of inSpan) put(day, { ...who, cycle: renewal.cycle, kind: "set" });
      if (!inSpan.length) out.later.push({ ...who, next: nextOn(renewal, addDays(to, 1)), cycle: renewal.cycle, kind: "set" });
      continue;
    }
    // Operator 2026-12-10: an estimate stands in only where there is no entry; it is marked and never stored.
    const est = signals[id]?.source === "estimate" ? parseDay(signals[id].date) : null;
    if (est) {
      const guess = { date: fmt(est), cycle: "monthly" };
      const reset = resets.find((r) => r.id === id)?.at;
      const wk = signals[id].at && reset ? weekCheck(signals[id].at, reset) : null;
      out.estimates[id] = { date: guess.date, source: "estimate", ...(wk || {}) };
      const tag = wk ? { week: wk.week, resetDay: wk.resetDay } : {};
      const inSpan = occurrences(guess, from, to);
      for (const day of inSpan) put(day, { ...who, cycle: "monthly", source: "estimate", kind: "estimated", ...tag });
      if (!inSpan.length) out.later.push({ ...who, next: nextOn(guess, addDays(to, 1)), cycle: "monthly", source: "estimate", kind: "estimated", ...tag });
      continue;
    }
    // Grok's own period end of an active, uncancelled plan is the next renewal; only where there is no operator entry.
    // With a recognised billing interval (monthly/yearly) later renewals are projected from it by the R3 rule; otherwise just the one date.
    const rn = signals[id]?.renews ? parseDay(signals[id].renews) : null;
    if (rn && fmt(rn) >= today) {
      const first = fmt(rn);
      const iv = signals[id].interval === "monthly" || signals[id].interval === "yearly" ? signals[id].interval : null;
      const base = { ...who, cycle: "renews", source: "grok", kind: "api" };
      out.fromApi[id] = { date: first, interval: iv, source: "grok" };
      if (!iv) {
        if (first <= to) put(first, base);
        else out.later.push({ ...base, next: first });
        continue;
      }
      const proj = { date: first, cycle: iv };
      const inSpan = occurrences(proj, from, to);
      for (const day of inSpan) put(day, day === first ? { ...base, interval: iv } : { ...base, interval: iv, projected: true, from: first, kind: "inferred" });
      if (!inSpan.length) { const next = nextOn(proj, addDays(to, 1)); out.later.push({ ...base, next, interval: iv, ...(next === first ? {} : { projected: true, from: first, kind: "inferred" }) }); }
      continue;
    }
    out.unset.push(who);
  }
  // Grok says the plan ends (cancelAtPeriodEnd): one "ends" chip on that day, whatever the operator entered.
  for (const { id, provider, name } of accounts) {
    const ends = signals[id]?.ends;
    if (ends && parseDay(ends) && ends >= from && ends <= to) put(ends, { id, provider, name, cycle: "ends", source: "grok", kind: "ends" });
  }
  return out;
}
