// E49 (docs/specs/minion-skills.md S8-S14): find the skills under a set of roots and fold them into distinct skills.
// A skill is a folder holding SKILL.md (any case), directly under a root or one or two real category folders down. Identity is the
// folder's realpath (S9); same name with identical SKILL.md bytes is one skill with copies, a different SKILL.md is a variant (S10).
// Only SKILL.md's frontmatter name and description are read (first 4 KB); every other file is counted, never opened.
//
// See also:
//   tray/skills/roots.mjs - the roots table and pattern expansion; tray/skills/registry.mjs - added/ignored roots (`mergeRoots`).
//   tray/skills/worker.mjs - runs `scanSkills` off the main thread; tray/skills/tally.mjs - usage counts joined by name.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { MODEL_IDS, pluginName } from "./roots.mjs";

export const LIMITS = { files: 2000, nestDepth: 3, headBytes: 4096, hashBytes: 2_000_000 };
// Harness-managed copies (T-SKILLS-MANAGED, operator 2026-12-16): Claude Code's claude.ai sync writes skills/synced/<org>_<account>/<skill> and
// plugins/synced/<bucket>/<plugin>~gN; it loads them (as anthropic-skills:<name> / <plugin>@synced) and overwrites any edit on the next sync
// (code.claude.com/docs/en/skills). Only Claude Code (and MiniMax, which runs as it) loads them, whatever link reaches the folder.
const BUCKET = /^[0-9a-f-]{36}_[0-9a-f-]{36}$/i;
const SYNC_MODELS = ["claude", "minimax"];
const isSyncedSkill = (rel) => { const g = rel.split(path.sep); return g[0] === "synced" && BUCKET.test(g[1] ?? ""); };
const isSyncedPlugin = (dir) => dir.split(path.sep).join("/").includes("/plugins/synced/");
const SKIP = (n) => n === ".git" || n === "node_modules" || n === ".staging" || n.startsWith(".bucket-");

const unquote = (s) => {
  const t = s.trim();
  if (t.length >= 2 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'")))) {
    const inner = t.slice(1, -1);
    return t[0] === "'" ? inner.replace(/''/g, "'") : inner.replace(/\\(["\\nt])/g, (_m, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
  }
  return t;
};

// YAML frontmatter, only the keys we show. Handles plain, quoted, folded (>) and literal (|) scalars and indented plain continuations.
export function parseFrontmatter(text) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return {};
  const out = {};
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---" || lines[i].trim() === "...") break;
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!m || (m[1] !== "name" && m[1] !== "description")) continue;
    let [, key, val] = m;
    const block = /^([>|])[+-]?\d*$/.exec(val.trim());
    const cont = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || (block && lines[i + 1].trim() === ""))) cont.push(lines[++i]);
    if (block) {
      const parts = cont.map((l) => l.trim());
      out[key] = (block[1] === ">" ? parts.join(" ").replace(/\s+/g, " ") : parts.join("\n")).trim();
    } else {
      out[key] = unquote([val, ...cont.map((l) => l.trim())].join(" ").trim());
    }
  }
  return out;
}

async function readHead(file) {
  const fh = await fsp.open(file, "r");
  try { const b = Buffer.alloc(LIMITS.headBytes); const { bytesRead } = await fh.read(b, 0, b.length, 0); return b.subarray(0, bytesRead).toString("utf8"); } finally { await fh.close(); }
}
async function hashOf(file) {
  const fh = await fsp.open(file, "r");
  try {
    const b = Buffer.alloc(LIMITS.hashBytes);
    const { bytesRead } = await fh.read(b, 0, b.length, 0);
    const body = b.subarray(0, bytesRead);
    // the one other thing SKILL.md is read for: whether it names a skill-tally script (S22, "tallying" status); nothing of it is kept
    return { hash: crypto.createHash("sha1").update(body).digest("hex"), mentions: body.includes("skill-tally.") };
  } finally { await fh.close(); }
}

// files and bytes in a skill folder; symlinks count as one file by their own size and are not followed.
export async function folderStats(dir, max = LIMITS.files) {
  let files = 0, bytes = 0, mtime = 0, truncated = false;
  const stack = [dir];
  while (stack.length && !truncated) {
    const d = stack.pop();
    let ents = [];
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (SKIP(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      if (files >= max) { truncated = true; break; }
      try { const st = await fsp.lstat(p); files++; bytes += st.size; if (st.mtimeMs > mtime) mtime = st.mtimeMs; } catch { /* vanished */ }
    }
  }
  return { files, bytes, mtime, truncated };
}

async function skillFile(dir) {
  try { const n = (await fsp.readdir(dir)).find((x) => x.toLowerCase() === "skill.md"); return n ? path.join(dir, n) : null; } catch { return null; }
}

const real = async (p) => { try { return await fsp.realpath(p); } catch { return p; } };

// Skill folders under one concrete root folder: [{full, depth, rel}].
async function candidates(rootDir, out = [], depth = 1, rel = "") {
  let ents = [];
  try { ents = await fsp.readdir(rootDir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (SKIP(e.name)) continue;
    const full = path.join(rootDir, e.name);
    const isLink = e.isSymbolicLink();
    if (!e.isDirectory() && !isLink) continue;
    const sf = await skillFile(full); // follows a symlink; a dangling one has none
    if (sf) out.push({ full, rel: path.join(rel, e.name), skillFile: sf });
    else if (e.isDirectory() && depth < LIMITS.nestDepth) await candidates(full, out, depth + 1, path.join(rel, e.name));
  }
  return out;
}

// roots: from mergeRoots(): {path, models, source, sourceName?, dirs[]}. Returns {skills, roots} (see the spec for the shapes).
export async function scanSkills(roots, { home = "" } = {}) {
  const t0 = Date.now();
  const byReal = new Map(); // realpath -> info
  const rootSets = new Map(); // root path -> Set(realpath)
  for (const root of roots) {
    const set = new Set();
    rootSets.set(root.path, set);
    for (const dir of root.dirs) {
      for (const c of await candidates(dir)) {
        const rp = await real(c.full);
        let info = byReal.get(rp);
        if (!info) {
          const fm = parseFrontmatter(await readHead(c.skillFile).catch(() => ""));
          const st = await folderStats(rp);
          const h = await hashOf(c.skillFile).catch(() => ({ hash: "", mentions: false }));
          info = { real: rp, name: fm.name || path.basename(rp), description: fm.description || "", hash: h.hash, mentions: h.mentions, ...st, locs: new Map() };
          byReal.set(rp, info);
        }
        set.add(rp);
        // DEDUP-1: one location per real skill folder, whichever roots and links reach it; models and sources union.
        const synced = isSyncedSkill(c.rel), syncedPlugin = isSyncedPlugin(dir);
        if (synced || syncedPlugin) info.provided = true;
        const source = c.rel.split(path.sep).includes(".system") ? "built-in" : synced ? "provided" : root.source;
        const sourceName = source === "plugin" ? pluginName(dir) : synced ? "claude.ai" : root.sourceName || "";
        const models = synced || syncedPlugin ? root.models.filter((m) => SYNC_MODELS.includes(m)) : root.models;
        const prev = info.locs.get(rp);
        if (prev) {
          if (!prev.paths.includes(c.full)) prev.paths.push(c.full);
          prev.models = [...new Set([...prev.models, ...models])];
          if (!prev.srcs.some((x) => x.source === source && x.sourceName === sourceName)) prev.srcs.push({ source, sourceName });
          continue;
        }
        info.locs.set(rp, { paths: [c.full], models: [...models], source, sourceName, srcs: [{ source, sourceName }], root: root.path });
      }
    }
  }
  for (const info of byReal.values()) {
    for (const [rp, l] of info.locs) {
      const underHome = home && rp.startsWith(home + path.sep);
      const canon = underHome ? rp : [...l.paths].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];
      const others = [...new Set([...l.paths, rp])].filter((x) => x !== canon).sort();
      Object.assign(l, { path: canon, link: rp !== canon ? rp : null, alsoPaths: others.filter((x) => x !== rp), also: others.filter((x) => x !== rp).length });
      delete l.paths;
    }
  }
  // group: name -> hash -> folders
  const byName = new Map();
  for (const info of byReal.values()) {
    if (!byName.has(info.name)) byName.set(info.name, new Map());
    const byHash = byName.get(info.name);
    // Every synced copy of a name is one skill: each account's bucket may hold another version, which is the sync's, not a variant anyone made.
    const key = info.provided ? "\0provided" : info.hash;
    if (!byHash.has(key)) byHash.set(key, []);
    byHash.get(key).push(info);
  }
  const skills = [];
  const idOfReal = new Map();
  for (const [name, byHash] of byName) {
    const group = [];
    for (const [key, folders] of byHash) {
      const provided = key === "\0provided";
      folders.sort((a, b) => (provided ? b.mtime - a.mtime : 0) || b.locs.size - a.locs.size || (a.real < b.real ? -1 : 1));
      const prim = folders[0], hash = prim.hash;
      const locations = folders.flatMap((f) => [...f.locs.values()].map((l) => ({ ...l, folder: f.real })));
      const models = MODEL_IDS.filter((m) => locations.some((l) => l.models.includes(m)));
      const id = crypto.createHash("sha1").update(name + "\0" + hash + "\0" + prim.real).digest("hex").slice(0, 12);
      const s = { id, name, description: prim.description, hash, models, locations, folders: folders.map((f) => f.real), files: prim.files, bytes: prim.bytes, mtime: Math.max(...folders.map((f) => f.mtime)), truncated: prim.truncated, variants: [], ...(provided ? { provided: true, differs: new Set(folders.map((f) => f.hash)).size > 1 } : {}) };
      for (const f of folders) idOfReal.set(f.real, id);
      group.push(s);
    }
    for (const s of group) s.variants = group.filter((o) => o !== s).map((o) => o.id);
    skills.push(...group);
  }
  skills.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0));
  const rootInfo = roots.map((r) => ({ path: r.path, models: r.models, source: r.source, basis: r.basis, found: !!r.found, added: !!r.added, folders: r.dirs.length, linkSet: r.linkSet, paths: r.paths ?? [r.path], alsoPaths: r.alsoPaths ?? [], count: new Set([...rootSets.get(r.path)].map((rp) => idOfReal.get(rp))).size, tallies: [...rootSets.get(r.path)].some((rp) => byReal.get(rp)?.mentions), projectPath: r.projectPath, dirs: r.dirs, sourceName: r.sourceName }));
  return { skills, roots: rootInfo, ms: Date.now() - t0 };
}

// S11 coverage per model: "has" (this skill or an identical copy), "variant" (a same-named skill with other bytes), "none".
export function coverage(skill, byId) {
  const out = {};
  for (const m of MODEL_IDS) {
    out[m] = skill.models.includes(m) ? "has" : skill.variants.some((v) => byId.get(v)?.models.includes(m)) ? "variant" : "none";
  }
  return out;
}
export const classify = (skill) => (skill.models.length > 1 ? { shared: true, only: null } : { shared: false, only: skill.models[0] ?? null });

// Counts by distinct skill (S12): total, shared, only-<model>, can-use per model, and the shared overlap of each model pair.
export function summarize(skills) {
  const per = Object.fromEntries(MODEL_IDS.map((m) => [m, { uses: 0, only: 0, shared: 0 }]));
  const pairs = {};
  let shared = 0;
  for (const s of skills) {
    if (s.models.length > 1) shared++;
    for (const m of s.models) { per[m].uses++; s.models.length > 1 ? per[m].shared++ : per[m].only++; }
    for (let i = 0; i < s.models.length; i++) for (let j = i + 1; j < s.models.length; j++) { const k = s.models[i] + "+" + s.models[j]; pairs[k] = (pairs[k] ?? 0) + 1; }
  }
  return { total: skills.length, shared, modelOnly: skills.length - shared, per, pairs };
}
