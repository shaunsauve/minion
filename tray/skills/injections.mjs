// E49 (docs/specs/minion-skills.md S32-S42): what the Injections screen receives. Targets (instruction files) come from the libraries and
// from the Minion accounts' own CLIs, are deduped by real path, and carry a state per injectable. Pure given its inputs plus read-only file
// reads; it writes nothing (inject.mjs does, main.mjs calls it on a click).
//
// See also:
//   tray/skills/inject.mjs (fileState, targetsFor, assetStatus), tray/skills/accounts.mjs (account -> file), tray/skills/injectables.mjs (the catalog),
//   tray/skills/registry.mjs (injections, injectOptions), tray/main.mjs (Skills block: the IPC that calls this).
import fs from "node:fs";
import path from "node:path";
import { idOf, tilde } from "../projects/registry.mjs";
import { accountTargets, linkAccounts } from "./accounts.mjs";
import { assetStatus, fileState, targetsFor } from "./inject.mjs";
import { CATALOG, lineOf, optionsFor } from "./injectables.mjs";
import { INSTRUCTIONS, MODELS } from "./roots.mjs";
import { readTallyFiles } from "./tally.mjs";

const DAY = 86_400_000;
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// -> {payload, index: Map(targetId -> {file, real, marks, states, backup, exists})}
// ctx: {home, roots (scan roots, `dirs` filled), accounts:[{id,provider,name}], ids (identity per account), logins, reg (skills.json), catalog,
//       assetsDir, logFiles(entry) -> absolute paths of its logs (new first), foreignFiles(entry) -> absolute paths, now}
export async function injectionsState(ctx) {
  const { home, roots, accounts = [], ids = [], logins = [], reg, assetsDir, now = Date.now() } = ctx;
  const catalog = ctx.catalog ?? CATALOG;
  const links = linkAccounts(accounts, ids, logins, home);
  // A model whose own folder is on this Mac (~/.codex, ~/.gemini, ~/.grok) has its instructions file listed even with no skills folder or
  // account to lead to it; Claude's files come from its config folders (libraries and accounts), MiniMax rides on those.
  const homeTargets = ["chatgpt", "gemini", "grok"].map((m) => ({ file: INSTRUCTIONS[m].user(null, home), models: [m], libraries: [], libraryTallies: false }))
    .filter((t) => { try { return fs.statSync(path.dirname(t.file)).isDirectory(); } catch { return false; } });
  const raw = [...targetsFor(roots.map((r) => ({ ...r, dirs: r.dirs ?? [r.path] })), home), ...accountTargets(links), ...homeTargets];

  const byReal = new Map();
  for (const t of raw) {
    const st = await fileState(t.file, catalog);
    const e = byReal.get(st.real) ?? { file: t.file, real: st.real, st, models: new Set(), libraries: new Set(), libraryTallies: false, accounts: new Set() };
    t.models.forEach((m) => e.models.add(m)); t.libraries.forEach((l) => e.libraries.add(l)); (t.accounts ?? []).forEach((a) => e.accounts.add(a));
    if (t.libraryTallies) e.libraryTallies = true;
    byReal.set(st.real, e);
  }
  const at = new Map(reg.injections.map((x) => [`${x.id} ${x.path}`, x.at]));
  const index = new Map(), targets = [];
  for (const e of [...byReal.values()].sort((a, b) => tilde(a.file, home).localeCompare(tilde(b.file, home)))) {
    const id = idOf(e.real), st = e.st, marks = {}, states = {};
    for (const c of catalog) {
      const m = st.marks[c.id] ?? {};
      const state = m.injected ? "injected" : m.foreign || (c.foreignViaLibrary && e.libraryTallies) ? "foreign"
        : st.notFile || st.error ? "unknown" : !st.exists ? "no-file" : "not-injected";
      const rec = at.get(`${c.id} ${e.real}`);
      states[c.id] = state;
      marks[c.id] = { state, stale: !!m.stale, at: state === "injected" ? (rec ?? Math.round(st.mtimeMs ?? 0)) : 0, atKnown: state === "injected" && rec !== undefined, via: state === "foreign" ? (m.foreign ? "file" : "library") : "" };
    }
    index.set(id, { id, file: e.file, real: e.real, marks: states, backup: !!st.backup, exists: !!st.exists, libraries: [...e.libraries] });
    targets.push({
      id, path: tilde(e.file, home), link: st.link ? tilde(st.link, home) : null, models: MODELS.map((m) => m.id).filter((m) => e.models.has(m)),
      accounts: [...e.accounts], libraries: e.libraries.size, exists: !!st.exists, backup: !!st.backup, marks,
    });
  }

  // tracking: only for an injectable that declares track(); it reads its own log (and older paths), not the other tallies
  const track = {}, items = [];
  for (const c of catalog) {
    const opts = optionsFor(reg.injectOptions, c.id);
    const injected = targets.filter((t) => t.marks[c.id].state === "injected");
    const item = {
      id: c.id, name: c.name, description: c.description, line: lineOf(c), requires: c.requires ?? {}, foreignWord: c.foreignWord ?? "", hasFiles: (c.files ?? []).length > 0, tracks: !!c.track,
      options: opts, own: reg.injectOptions[c.id] ?? {}, assets: await assetStatus(home, c, assetsDir, opts),
      counts: { injected: injected.length, foreign: targets.filter((t) => t.marks[c.id].state === "foreign").length, total: targets.length },
      log: c.logs?.length ? tilde(ctx.logFiles(c)[0], home) : "", scriptsDir: (c.files ?? []).length ? `~/.minion/${c.id}` : "",
      foreign: c.foreignLogs ? { name: c.foreignName ?? "another tool", found: false, uses: 0 } : null,
    };
    if (c.track && c.logs?.length) {
      const logs = await readTallyFiles(ctx.logFiles(c));
      const rows = [...logs.merged.values()];
      const one = (ts) => {
        const since = ts.length ? ymd(Math.min(...ts.map((t) => t.marks[c.id].at || now))) : "";
        const s = ts.length ? c.track(rows, since) : { uses: 0, last: "", top: [], projects: 0, machines: 0 };
        return { ...s, since, targets: ts.length, quiet: ts.length > 0 && s.uses === 0 && ts.every((t) => now - (t.marks[c.id].at || now) >= 7 * DAY) };
      };
      const t = { total: c.track(rows, "").uses, logFound: logs.files > 0, perTarget: {}, groups: { all: one(injected) } };
      for (const x of injected) t.perTarget[x.id] = one([x]);
      for (const m of MODELS) { const ts = injected.filter((x) => x.models.includes(m.id)); if (ts.length) t.groups[`model:${m.id}`] = one(ts); }
      for (const a of accounts) { const ts = injected.filter((x) => x.accounts.includes(a.id)); if (ts.length) t.groups[`account:${a.id}`] = one(ts); }
      const other = injected.filter((x) => !x.accounts.length); if (other.length) t.groups.other = one(other);
      track[c.id] = t; item.usesTotal = t.total;
    }
    if (c.foreignLogs && ctx.foreignFiles) {
      const f = await readTallyFiles(ctx.foreignFiles(c));
      item.foreign = { name: c.foreignName ?? "another tool", found: f.files > 0, uses: [...f.merged.values()].reduce((n, e) => n + e.count, 0) };
    }
    items.push(item);
  }

  const accountRows = links.map((l) => ({ id: l.id, provider: l.provider, name: l.name, why: l.why, targets: targets.filter((t) => t.accounts.includes(l.id)).map((t) => t.id) }));
  return { payload: { models: MODELS, catalog: items, targets, accounts: accountRows, track, options: { "*": optionsFor(reg.injectOptions, "*") }, at: now }, index };
}
