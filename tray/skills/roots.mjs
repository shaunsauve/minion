// E49 (docs/specs/minion-skills.md S1-S5): the one table that says where each model keeps skills, and the expansion of its patterns.
// A location is one line of ROOTS. `*` stands for exactly one folder name (never a dotfolder). Nothing here reads a file's contents.
//
// See also:
//   tray/skills/scan.mjs - reads the skill folders under the roots this table yields; tray/skills/registry.mjs - skills.json (added / ignored roots).
//   tray/projects/registry.mjs - the approved-folder registry whose found projects feed `projectRoots`.
import fsp from "node:fs/promises";
import path from "node:path";

export const MODELS = [
  { id: "claude", name: "Claude", icon: "claude" },
  { id: "chatgpt", name: "ChatGPT", icon: "chatgpt" },
  { id: "gemini", name: "Gemini", icon: "gemini" },
  { id: "grok", name: "Grok", icon: "grok" },
  { id: "minimax", name: "MiniMax", icon: "minimax" },
];
export const MODEL_IDS = MODELS.map((m) => m.id);
export const modelName = (id) => MODELS.find((m) => m.id === id)?.name ?? id;

// basis: "disk" = seen on this machine and the tool documents it; "documented" = the tool's documented folder, may be absent here;
// "configured" = the operator's own config sends that model there. Grok scans ~/.claude/skills and every `.agents/skills` by default
// (its own docs, ~/.grok/docs/user-guide/08-skills.md, and [compat.claude] in 05-configuration.md); the same file is read here, not a CLI run.
// MiniMax runs through claudex (a Claude Code launch in ~/.claude-domains/<domain>), so every Claude config folder is also MiniMax's.
// plugin: names the plugin source from the folder above `skills`. Marketplace checkouts (~/.claude/plugins/marketplaces) are a catalogue
// of what could be installed, not what is, so they are not a root; the operator can Add folder... one.
export const ROOTS = [
  { path: "~/.claude/skills", models: ["claude", "minimax", "grok"], source: "user", basis: "disk" },
  { path: "~/.claude-domains/*/skills", models: ["claude", "minimax"], source: "user", basis: "disk" },
  { path: "~/.claude/plugins/synced/*/*/skills", models: ["claude", "minimax"], source: "plugin", basis: "disk" },
  { path: "~/.claude/plugins/cache/*/*/*/skills", models: ["claude", "minimax"], source: "plugin", basis: "documented" },
  { path: "~/.codex/skills", models: ["chatgpt"], source: "user", basis: "disk" },
  { path: "~/.agents/skills", models: ["chatgpt", "grok"], source: "user", basis: "disk" },
  { path: "~/.gemini/skills", models: ["gemini"], source: "user", basis: "documented" },
  { path: "~/.gemini/extensions/*/skills", models: ["gemini"], source: "plugin", basis: "documented" },
  { path: "~/.gemini/antigravity-cli/builtin/skills", models: ["gemini"], source: "built-in", basis: "disk" },
  { path: "~/.grok/skills", models: ["grok"], source: "user", basis: "documented" },
  { path: "~/.grok/bundled/skills", models: ["grok"], source: "built-in", basis: "disk" },
];

// Inside an approved project folder: <project>/<dir>.
export const PROJECT_ROOTS = [
  { rel: ".claude/skills", models: ["claude", "minimax", "grok"] },
  { rel: ".agents/skills", models: ["chatgpt", "grok"] },
  { rel: ".codex/skills", models: ["chatgpt"] },
  { rel: ".gemini/skills", models: ["gemini"] },
  { rel: ".grok/skills", models: ["grok"] },
];

export const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? path.join(home, p.slice(2)) : p);

const isDir = async (p) => { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } };

// Concrete folders a pattern names that exist now. Hidden names never match `*` (bucket and staging folders in synced plugins).
export async function expandPattern(pattern) {
  const segs = pattern.split(path.sep).filter(Boolean);
  let level = [path.sep];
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

// Every automatic root, as {path (the pattern or folder, absolute), models, source, basis, dirs (existing concrete folders)}.
export async function foundRoots({ home, projectPaths = [], table = ROOTS }) {
  const out = [];
  for (const r of table) {
    const p = expandHome(r.path, home);
    out.push({ ...r, path: p, found: true, dirs: await expandPattern(p) });
  }
  for (const proj of projectPaths) {
    for (const r of PROJECT_ROOTS) {
      const p = path.join(proj, r.rel);
      if (await isDir(p)) out.push({ path: p, models: r.models, source: "project", sourceName: path.basename(proj), projectPath: proj, basis: "disk", found: true, dirs: [p] });
    }
  }
  return out;
}

// E49 S22: the instructions file each model reads, by scope. user = a fixed file; project = a file at the project root. Claude and MiniMax
// read CLAUDE.md of the config folder the library sits in (`configDir`: the skills folder's parent). Grok's own docs list ~/.grok/AGENTS.md
// (global) and a project AGENTS.md; Codex's ~/.codex/AGENTS.md; Gemini's ~/.gemini/GEMINI.md. Those three are the tools' documented files
// (Grok's from its local docs); only Gemini's exists on this machine, which is why a missing one reads "no instructions file".
export const INSTRUCTIONS = {
  claude: { user: (dir, home) => path.join(path.dirname(dir), "CLAUDE.md"), project: (proj) => path.join(proj, "CLAUDE.md") },
  minimax: { user: (dir, home) => path.join(path.dirname(dir), "CLAUDE.md"), project: (proj) => path.join(proj, "CLAUDE.md") },
  chatgpt: { user: (dir, home) => path.join(home, ".codex", "AGENTS.md"), project: (proj) => path.join(proj, "AGENTS.md") },
  gemini: { user: (dir, home) => path.join(home, ".gemini", "GEMINI.md"), project: (proj) => path.join(proj, "GEMINI.md") },
  grok: { user: (dir, home) => path.join(home, ".grok", "AGENTS.md"), project: (proj) => path.join(proj, "AGENTS.md") },
};
