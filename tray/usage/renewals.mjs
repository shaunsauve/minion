// E42 (docs/specs/minion-renewals.md): which login renews on which local day, for the six weeks the Accounts page draws.
// Pure: no Electron, no clock, no zone read except through Date's local fields. Days travel as "YYYY-MM-DD" strings.
// See also:
//   tray/usage/sources.mjs - setRenewal / clearRenewal write the entry this module projects.
//   tray/main.mjs - builds the answer for the page (app-renewals) from accounts and Grok's period ends.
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

// Local calendar day of an instant in ms.
export const dayOfMs = (ms) => fmt(new Date(ms));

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

// R4 R5 R8: the answer the page draws. grokEnds is {accountId: ms}; accounts.json order is chip order.
export function renewals(accounts, grokEnds, today) {
  const { from, to } = spanOf(today);
  // `grok` carries every Grok period end (ms) so the editor can still name it when an entry overrides it (R4, R8).
  const out = { from, to, today, days: {}, later: [], unset: [], grok: {}, entries: {} };
  // `entries` hands the editor each login's stored date and cycle (operator's own words, R8).
  const put = (day, entry) => (out.days[day] ||= []).push(entry);
  for (const { id, provider, name, renewal: stored } of accounts) {
    // R7 R8 for data already on disk: an entry that fails the write gate is no entry (never drawn, never sent to the page).
    const renewal = validEntry(stored);
    const who = { id, provider, name };
    if (provider === "grok" && Number.isFinite(Number(grokEnds?.[id]))) out.grok[id] = Number(grokEnds[id]);
    if (renewal) {
      out.entries[id] = { date: renewal.date, cycle: renewal.cycle };
      const inSpan = occurrences(renewal, from, to);
      for (const day of inSpan) put(day, { ...who, cycle: renewal.cycle });
      if (!inSpan.length) out.later.push({ ...who, next: nextOn(renewal, addDays(to, 1)), cycle: renewal.cycle });
      continue;
    }
    const ms = provider === "grok" ? Number(grokEnds?.[id]) : NaN;
    const day = Number.isFinite(ms) ? dayOfMs(ms) : null;
    if (day && day >= today) {
      if (day <= to) put(day, { ...who, cycle: "grok", at: ms });
      else out.later.push({ ...who, next: day, cycle: "grok", at: ms });
    } else {
      out.unset.push(provider === "grok" ? { ...who, grokPending: !day } : who);
    }
  }
  return out;
}
