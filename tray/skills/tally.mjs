// E49 (docs/specs/minion-skills.md S15-S19): skill-use counts from the library's tally log (iahp _shared/skill-tally.sh). Read only; this
// code never writes a tally file. One line per key: `<skill> <project> <machine> <count> <YYYY-MM-DD>`; project `*` is an aged summary.
//
// See also:
//   tray/skills/scan.mjs - the discovered skills the names are matched to; tray/main.mjs (Skills block) - which files are read and when.
import fsp from "node:fs/promises";
import path from "node:path";

export const LIMITS = { lines: 50_000, bytes: 8_000_000 };
const NAME = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Malformed lines are skipped; at most `cap` lines per file are looked at. Returns Map(key -> {skill, project, machine, count, date}).
export function parseTally(text, cap = LIMITS.lines) {
  const out = new Map();
  const lines = String(text).split("\n");
  for (let i = 0; i < Math.min(lines.length, cap); i++) {
    const f = lines[i].trim().split(/\s+/);
    if (f.length !== 5 || !NAME.test(f[0]) || !(f[1] === "*" || f[1] === "-" || NAME.test(f[1])) || !NAME.test(f[2]) || !/^\d+$/.test(f[3]) || !DATE.test(f[4])) continue;
    const e = { skill: f[0], project: f[1], machine: f[2], count: Number(f[3]), date: f[4] };
    const k = `${e.skill} ${e.project} ${e.machine}`;
    const prev = out.get(k);
    // a git union merge can leave two lines for one key: the larger count and the later date win
    out.set(k, prev ? { ...e, count: Math.max(prev.count, e.count), date: prev.date > e.date ? prev.date : e.date } : e);
  }
  return out;
}

// Every file shares one key space, so the same key in several files (a repo reached through two copies) is one key: max count, latest date.
export function mergeTallies(maps) {
  const out = new Map();
  for (const m of maps) for (const [k, e] of m) {
    const prev = out.get(k);
    out.set(k, prev ? { ...e, count: Math.max(prev.count, e.count), date: prev.date > e.date ? prev.date : e.date } : e);
  }
  return out;
}

// Reads each distinct file once (by realpath); unreadable or oversized files are skipped.
export async function readTallyFiles(files) {
  const seen = new Set(), maps = [];
  for (const f of files) {
    let rp;
    try { rp = await fsp.realpath(f); } catch { continue; }
    if (seen.has(rp)) continue;
    seen.add(rp);
    try {
      const st = await fsp.stat(rp);
      if (!st.isFile() || st.size > LIMITS.bytes) continue;
      maps.push(parseTally(await fsp.readFile(rp, "utf8")));
    } catch { /* skip */ }
  }
  return { merged: mergeTallies(maps), files: seen.size };
}

// -> Map(name -> {uses, last, projects: Map(project -> {uses, last}), machines:Set, older:{uses, last}})
export function aggregate(merged) {
  const out = new Map();
  for (const e of merged.values()) {
    let s = out.get(e.skill);
    if (!s) out.set(e.skill, (s = { uses: 0, last: "", projects: new Map(), machines: new Set(), rows: [], older: { uses: 0, last: "" } }));
    s.uses += e.count;
    if (e.date > s.last) s.last = e.date;
    s.machines.add(e.machine);
    s.rows.push({ project: e.project, machine: e.machine, count: e.count, date: e.date });
    if (e.project === "*") { s.older.uses += e.count; if (e.date > s.older.last) s.older.last = e.date; continue; }
    const p = s.projects.get(e.project) ?? { uses: 0, last: "" };
    p.uses += e.count; if (e.date > p.last) p.last = e.date;
    s.projects.set(e.project, p);
  }
  return out;
}

// A tally name matches a discovered skill by its own name; `plugin:skill` matches the plain `skill` when exactly one skill has it.
export function matchName(tallyName, skillNames) {
  if (skillNames.has(tallyName)) return tallyName;
  const i = tallyName.lastIndexOf(":");
  if (i < 0) return null;
  const plain = tallyName.slice(i + 1);
  return skillNames.has(plain) ? plain : null;
}

// Fold tally names onto discovered names. skillCounts: Map(name -> how many discovered skills carry that name). A plain name that is
// carried by several (variants) still counts as exactly one for the `plugin:skill` rule, since they are one name.
// -> {byName: Map(name -> aggregate entry), unmatched: Map(tallyName -> aggregate entry)}
export function joinNames(agg, skillCounts) {
  const byName = new Map(), unmatched = new Map();
  for (const [t, a] of agg) {
    const n = matchName(t, skillCounts);
    if (!n) { unmatched.set(t, a); continue; }
    const cur = byName.get(n);
    byName.set(n, cur ? mergeAgg(cur, a) : a);
  }
  return { byName, unmatched };
}
function mergeAgg(x, y) {
  const projects = new Map(x.projects);
  for (const [k, v] of y.projects) { const p = projects.get(k); projects.set(k, p ? { uses: p.uses + v.uses, last: p.last > v.last ? p.last : v.last } : v); }
  const models = new Map(x.models ?? []);
  for (const [k, n] of y.models ?? []) models.set(k, (models.get(k) ?? 0) + n);
  const split = { ledger: (x.split?.ledger ?? 0) + (y.split?.ledger ?? 0), tally: (x.split?.tally ?? 0) + (y.split?.tally ?? 0) };
  return { models, split, uses: x.uses + y.uses, last: x.last > y.last ? x.last : y.last, projects, machines: new Set([...x.machines, ...y.machines]), rows: [...x.rows, ...y.rows], older: { uses: x.older.uses + y.older.uses, last: x.older.last > y.older.last ? x.older.last : y.older.last } };
}

// The tally's project field is the basename of a git toplevel. A Projects group matches it by the group's name or any copy's folder name.
export function projectKeys(group) {
  return new Set([group.name, ...group.copies.map((c) => path.basename(c.path))].map((s) => String(s).toLowerCase()));
}
// -> [{name, uses, last}] biggest first, for one Projects group.
export function skillsUsedBy(group, byName, unmatched = new Map()) {
  const keys = projectKeys(group);
  const rows = [];
  const add = (name, a) => {
    let uses = 0, last = "";
    for (const [proj, v] of a.projects) if (keys.has(proj.toLowerCase())) { uses += v.uses; if (v.last > last) last = v.last; }
    if (uses) rows.push({ name, uses, last });
  };
  for (const [n, a] of byName) add(n, a);
  for (const [n, a] of unmatched) add(n, a);
  return rows.sort((a, b) => b.uses - a.uses || (a.name < b.name ? -1 : 1));
}

// E49 S36: use since an injection, from rows of Minion's own log (the one the injected line writes). The log keeps one count per
// skill+project+machine and the day of its latest use, so a key counts when that day is on or after `since`; it carries earlier use of the
// same key too only if the script was run by hand before the injection, which is why this reads Minion's log and no one else's.
// The tally has no model field: the answer is by project and machine, never by model.
// -> {uses, last, top: [{name, uses}] (3), projects: n, machines: n}
export function sinceUsage(rows, since) {
  const per = new Map(), projects = new Set(), machines = new Set();
  let uses = 0, last = "";
  for (const e of rows) {
    if (since && e.date < since) continue;
    uses += e.count;
    if (e.date > last) last = e.date;
    per.set(e.skill, (per.get(e.skill) ?? 0) + e.count);
    if (e.project !== "*" && e.project !== "-") projects.add(e.project);
    machines.add(e.machine);
  }
  const top = [...per].map(([name, n]) => ({ name, uses: n })).sort((a, b) => b.uses - a.uses || (a.name < b.name ? -1 : 1)).slice(0, 3);
  return { uses, last, top, projects: projects.size, machines: machines.size };
}
