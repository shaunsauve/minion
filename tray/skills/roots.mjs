// E49 (docs/specs/minion-skills.md S1-S5): the one table that says where each model keeps skills, and the expansion of its patterns.
// A location is one line of ROOTS. `*` stands for exactly one folder name (never a dotfolder). Nothing here reads a file's contents.
//
// See also:
//   tray/skills/scan.mjs - reads the skill folders under the roots this table yields; tray/skills/registry.mjs - skills.json (added / ignored roots).
//   tray/projects/registry.mjs - the approved-folder registry whose found projects feed `projectRoots`.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { PROVIDERS } from "../usage/catalog.mjs";

// id/name/icon come from the provider catalog (spec P7, AGY11).
// Skills says ChatGPT where the usage catalog says Codex.
const SKILL_NAME = { chatgpt: "ChatGPT" };
// The skills page keeps its own order (the catalog's is the usage page's); a provider added to the catalog lands after these, in catalog order.
const SKILL_ORDER = ["claude", "chatgpt", "gemini", "grok", "minimax", "antigravity"];
const rank = (id) => (SKILL_ORDER.includes(id) ? SKILL_ORDER.indexOf(id) : SKILL_ORDER.length);
export const MODELS = PROVIDERS.slice().sort((a, b) => rank(a.id) - rank(b.id)).map((p) => ({ id: p.id, name: SKILL_NAME[p.id] ?? p.name, icon: p.icon.replace(/\.svg$/, "") }));
export const MODEL_IDS = MODELS.map((m) => m.id);
export const modelName = (id) => MODELS.find((m) => m.id === id)?.name ?? id;

// basis: "disk" = seen on this machine and the tool documents it; "documented" = the tool's documented folder, may be absent here;
// "configured" = the operator's own config sends that model there. Grok scans ~/.claude/skills and every `.agents/skills` by default
// (its own docs, ~/.grok/docs/user-guide/08-skills.md, and [compat.claude] in 05-configuration.md); the same file is read here, not a CLI run.
// MiniMax runs through a Claude Code launch with CLAUDE_CONFIG_DIR (e.g. ~/.claude-domains/<domain>), so every Claude config folder is also MiniMax's.
// plugin: names the plugin source from the folder above `skills`. Marketplace checkouts (~/.claude/plugins/marketplaces) are a catalogue
// of what could be installed, not what is, so they are not a root; the operator can Add folder... one.
export const ROOTS = [
  { path: "~/.claude/skills", models: ["claude", "minimax", "grok"], source: "user", basis: "disk" },
  { path: "~/.claude-domains/*/skills", models: ["claude", "minimax"], source: "user", basis: "disk" },
  { path: "~/.claude/plugins/synced/*/*/skills", models: ["claude", "minimax"], source: "plugin", basis: "disk" },
  { path: "~/.claude/plugins/cache/*/*/*/skills", models: ["claude", "minimax"], source: "plugin", basis: "documented", latest: true },
  { path: "~/.codex/skills", models: ["chatgpt"], source: "user", basis: "disk" },
  { path: "~/.agents/skills", models: ["chatgpt", "grok", "antigravity"], source: "user", basis: "disk" },
  { path: "~/.gemini/skills", models: ["gemini"], source: "user", basis: "documented" },
  { path: "~/.gemini/extensions/*/skills", models: ["gemini"], source: "plugin", basis: "documented" },
  { path: "~/.gemini/antigravity-cli/builtin/skills", models: ["antigravity"], source: "built-in", basis: "disk" },
  { path: "~/.gemini/config/skills", models: ["antigravity"], source: "user", basis: "documented" },
  { path: "~/.grok/skills", models: ["grok"], source: "user", basis: "documented" },
  { path: "~/.grok/bundled/skills", models: ["grok"], source: "built-in", basis: "disk" },
];

// Inside an approved project folder: <project>/<dir>.
export const PROJECT_ROOTS = [
  { rel: ".claude/skills", models: ["claude", "minimax", "grok"] },
  { rel: ".agents/skills", models: ["chatgpt", "grok", "antigravity"] },
  { rel: ".codex/skills", models: ["chatgpt"] },
  { rel: ".gemini/skills", models: ["gemini"] },
  { rel: ".grok/skills", models: ["grok"] },
];

export const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? path.join(home, p.slice(2)) : p);

const isDir = async (p) => { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } };

// Concrete folders a pattern names that exist now. Hidden names never match `*` (bucket and staging folders in synced plugins).
export async function expandPattern(pattern) {
  // Segments come from a table written with "/" and from path.join, so both separators are split on; the walk starts at the
  // pattern's own root, because joining a drive letter onto path.sep gives "\C:" and matches nothing.
  const root = path.parse(pattern).root || path.sep;
  const segs = pattern.slice(root.length).split(/[\\/]/).filter(Boolean);
  let level = [root];
  for (const seg of segs) {
    const next = [];
    for (const base of level) {
      if (seg !== "*") { const p = path.join(base, seg); if (await isDir(p)) next.push(p); continue; }
      let names = [];
      try { names = await fsp.readdir(base); } catch { /* unreadable: no matches */ }
      for (const n of names.sort()) if (!n.startsWith(".")) { const p = path.join(base, n); if (await isDir(p)) next.push(p); }
    }
    level = next;
    if (!level.length) break;
  }
  return level;
}

// The plugin a `skills` folder belongs to: its parent's name without the "~g2" copy suffix.
export const pluginName = (skillsDir) => path.basename(path.dirname(skillsDir)).replace(/~g\d+$/, "");

// plugins/cache/<marketplace>/<plugin>/<version>/skills keeps every version an install or update wrote; Claude Code loads one and marks the others
// with .orphaned_at, and does not always clean them up (anthropics/claude-code#61855, #93426). So per plugin: drop orphaned versions, keep the
// newest of the rest (T-SKILLS-MANAGED, operator 2026-12-16 "also handle the plugins/cache old versions"). Sync, stat only.
export function latestVersions(dirs) {
  const best = new Map();
  for (const d of dirs) {
    const ver = path.dirname(d);
    if (fs.existsSync(path.join(ver, ".orphaned_at"))) continue;
    let mt = 0; try { mt = fs.statSync(ver).mtimeMs; } catch { continue; }
    const k = path.dirname(ver);
    if (!best.has(k) || mt > best.get(k).mt) best.set(k, { d, mt });
  }
  return dirs.filter((d) => [...best.values()].some((b) => b.d === d));
}

// Every automatic root, as {path (the pattern or folder, absolute), models, source, basis, dirs (existing concrete folders)}.
export async function foundRoots({ home, projectPaths = [], table = ROOTS }) {
  const out = [];
  for (const r of table) {
    const p = expandHome(r.path, home);
    const dirs = await expandPattern(p);
    out.push({ ...r, path: p, found: true, dirs: r.latest ? latestVersions(dirs) : dirs });
  }
  for (const proj of projectPaths) {
    for (const r of PROJECT_ROOTS) {
      const p = path.join(proj, r.rel);
      if (await isDir(p)) out.push({ path: p, models: r.models, source: "project", sourceName: path.basename(proj), projectPath: proj, basis: "disk", found: true, dirs: [p] });
    }
  }
  return out;
}

// E49 S22 (amended S55): the instructions file each model reads. Global files come from AGENTS, one row per agent CLI, so adding an agent is
// adding a row; `project` is the file a project folder holds. Each row's doc source, checked on this Mac:
//   Claude Code (claude, minimax): ~/.claude/CLAUDE.md and each config folder's CLAUDE.md (`~/.claude-domains/<x>`); MiniMax runs as the
//     model behind Claude Code (skills/accounts.mjs), so it reads exactly these files.
//   Codex (chatgpt): ~/.codex/AGENTS.md, Codex's documented global instructions file (missing here).
//   Gemini CLI (gemini): ~/.gemini/GEMINI.md (present here).
//   Grok (grok): ~/.grok/AGENTS.md, ~/.grok/docs/user-guide/01-getting-started.md "Global rules (apply to all projects)" (missing here).
// `dirs(home)` are the agent's config folders, the first is the primary one (listed, and created on inject, once it exists); a later folder is
// listed only when it already holds the file. An agent whose primary folder is absent is not installed and has no row.
const isDirSync = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const claudeDirs = (home) => {
  const out = [path.join(home, ".claude")];
  try { for (const d of fs.readdirSync(path.join(home, ".claude-domains")).sort()) out.push(path.join(home, ".claude-domains", d)); } catch { /* none */ }
  return out;
};
export const AGENTS = [
  { id: "claude", name: "Claude Code", models: ["claude", "minimax"], file: "CLAUDE.md", dirs: claudeDirs },
  { id: "codex", name: "Codex", models: ["chatgpt"], file: "AGENTS.md", dirs: (home) => [path.join(home, ".codex")] },
  { id: "gemini", name: "Gemini CLI", models: ["gemini"], file: "GEMINI.md", dirs: (home) => [path.join(home, ".gemini")] },
  { id: "grok", name: "Grok", models: ["grok"], file: "AGENTS.md", dirs: (home) => [path.join(home, ".grok")] },
  // Gated on ~/.gemini/antigravity-cli so a Gemini-only machine sharing ~/.gemini does not list Antigravity as installed (AGY13).
  { id: "antigravity", name: "Antigravity CLI", models: ["antigravity"], file: "GEMINI.md", dirs: (home) => [path.join(home, ".gemini")], present: (home) => isDirSync(path.join(home, ".gemini", "antigravity-cli")) },
];
export const INSTRUCTIONS = Object.fromEntries(MODEL_IDS.map((m) => { const a = AGENTS.find((x) => x.models.includes(m)); return [m, { project: (proj) => path.join(proj, a?.file ?? "AGENTS.md") }]; }));
const agentOf = (model) => AGENTS.find((a) => a.models.includes(model));
// The file of a skills library for a model: Claude's family reads the CLAUDE.md of the config folder the library sits in, the others their one global file.
export function libraryFile(model, dir, home) {
  const a = agentOf(model);
  if (!a) return null;
  return a.id === "claude" ? path.join(path.dirname(dir), a.file) : path.join(a.dirs(home)[0], a.file);
}
// The agent's global file for a provider (its primary folder), whether or not the folder exists.
export const globalFile = (provider, home) => { const a = agentOf(provider); return a ? path.join(a.dirs(home)[0], a.file) : null; };
// -> [{file, models, agent, name}] one per installed agent folder (see above).
export function globalTargets(home) {
  const out = [];
  for (const a of AGENTS) {
    if (a.present && !a.present(home)) continue;
    a.dirs(home).forEach((d, i) => {
      let isDir = false; try { isDir = fs.statSync(d).isDirectory(); } catch { /* absent */ }
      const f = path.join(d, a.file);
      let has = false; try { fs.lstatSync(f); has = true; } catch { /* absent */ }
      if (i === 0 ? isDir : isDir && has) out.push({ file: f, models: a.models, agent: a.id, name: a.name });
    });
  }
  return out;
}
