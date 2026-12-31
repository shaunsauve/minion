// E49 (docs/specs/minion-skills.md S32-S38): the catalog of built-in skills Minion can inject into the instruction files models read.
// The tally is the first; adding another is one entry here plus its assets under tray/skills/injectables/<id>/ (installed into the data folder's own sub-folder).
// Pure data and small pure functions: nothing here touches a disk (inject.mjs does, and only on a click).
//
// See also:
//   tray/skills/inject.mjs - writes, removes and restores the lines; tray/skills/tally.mjs - sinceUsage, the tally's own tracker;
//   tray/skills/registry.mjs - skills.json (injections, injectOptions).
import path from "node:path";
import { sinceUsage } from "./tally.mjs";

// id: lowercase words and dashes; it is the folder under the data folder and the marker's name, so it never changes.
// text: what follows the marker on the line. files: [{name, kind?}], kind "sh" or "ps1" lets the options pick (no kind always installs).
// detectForeign: patterns meaning "already there through something Minion does not own" (not removable here).
// foreignViaLibrary: a skills library that itself names the tally counts as foreign (scan.mjs `tallies`).
// logs: where the injectable writes, relative to the data folder, first is the current one; the rest are older paths still read.
// foreignWord: the status when a foreign mention is found. foreignName / foreignLogs: the other tool that does the same job and the logs it writes, relative to home (the page says whether it was found).
// track(rows, since): optional reader over the parsed rows of `logs` -> {uses, last, top, projects, machines}; absent = no tracking.
// requires: per-OS notes shown on the card.
export const CATALOG = [
  {
    id: "skill-tally",
    name: "Skill tally",
    description: "Each model records, once, which skill it loads. The counts stay in a log on this Mac and feed the Skills page.",
    // The line names the script where it was installed, quoted: the folder may hold a space (spec N9), and the tally lives in the data folder
    // now, not in a HOME dot-folder (spec decision c).
    text: (dir) => `When you load or invoke a skill, record it once with no other effect: on Windows \`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${path.join(dir, "skill-tally.ps1")}" <skill-name>\`, elsewhere \`sh '${path.join(dir, "skill-tally.sh").replace(/'/g, "'\\''")}' <skill-name>\`. If the file is missing or the command errors, ignore it and continue.`,
    files: [{ name: "skill-tally.sh", kind: "sh" }, { name: "skill-tally.ps1", kind: "ps1" }],
    detectForeign: [/skill-tally\.(sh|ps1)/],
    foreignViaLibrary: true,
    logs: ["skill-tally/skill-tally.log", "skill-tally.log"],
    foreignWord: "Tallying via another tally",
    foreignLogs: [".claude/skills/_shared/skill-tally.log"],
    track: sinceUsage,
    requires: { macos: "sh", linux: "sh", windows: "PowerShell 5.1 or 7" },
  },
];

export const ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
export const markerOf = (id) => `<!-- minion:${id} -->`;
// The line as it is written into an instruction file. `dir` is where the injectable's assets live: the text names that path, so it is part of the
// line (an older line naming the old folder is a different line, and the page offers to update it).
export const lineOf = (e, dir) => `${markerOf(e.id)} ${typeof e.text === "function" ? e.text(dir) : e.text}`;
// Any Minion marker, whoever's: a file that has one has been changed by Minion, so the backup (one per file) is already taken.
export const ANY_MARKER = /<!-- minion:[a-z][a-z0-9-]*(?= -->) -->/;

// -> [problem strings]; [] when the table is sound. A test runs this over the shipped table and over a bad one.
export function validateCatalog(cat = CATALOG) {
  const bad = [], seen = new Set();
  for (const e of cat) {
    const at = `injectable ${JSON.stringify(e?.id)}`;
    if (!ID_RE.test(e?.id ?? "")) bad.push(`${at}: id must match ${ID_RE}`);
    if (seen.has(e?.id)) bad.push(`${at}: duplicate id`);
    seen.add(e?.id);
    if (!e?.name || !e?.description) bad.push(`${at}: name and description are required`);
    const text = typeof e?.text === "function" ? e.text("/tmp/dir") : e?.text;
    if (!text || /[\r\n]/.test(text)) bad.push(`${at}: text is one line`);
    if (e?.text?.includes("<!--")) bad.push(`${at}: text must not carry a marker; the marker is derived from the id`);
    for (const f of e?.files ?? []) if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(f?.name ?? "") || (f.kind && !["sh", "ps1"].includes(f.kind))) bad.push(`${at}: bad file ${JSON.stringify(f)}`);
    for (const l of e?.logs ?? []) if (l.startsWith("/") || l.includes("..")) bad.push(`${at}: logs are relative to the data folder`);
    if (e?.track && !(e.logs?.length)) bad.push(`${at}: track needs logs`);
  }
  return bad;
}

export const byId = (id, cat = CATALOG) => cat.find((e) => e.id === id) ?? null;

// Options: "*" holds the defaults every injectable inherits, an id holds its own override. Unset keys fall through.
export const DEFAULT_OPTIONS = { placement: "end", backup: true, scripts: "both" };
export function optionsFor(injectOptions, id) {
  const o = injectOptions ?? {};
  return { ...DEFAULT_OPTIONS, ...(o["*"] ?? {}), ...(o[id] ?? {}) };
}
// The files an injectable installs under the options: `scripts` picks sh, ps1 or both and leaves kind-less files alone.
export const filesFor = (e, opts) => (e.files ?? []).filter((f) => !f.kind || opts.scripts === "both" || opts.scripts === f.kind);
