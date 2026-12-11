// E49 (docs/specs/minion-skills.md S6, S7): skills.json, the operator's side of "where skills are": roots added by hand and found roots
// ignored. Plain node. Written atomically by main (tray/alerts.mjs writeJson), like projects.json.
//
// See also:
//   tray/skills/roots.mjs - the automatic roots these edit; tray/skills/scan.mjs - applies `mergeRoots` before scanning.
import path from "node:path";
import { ID_RE } from "./injectables.mjs";
import { MODEL_IDS } from "./roots.mjs";

export const LIMITS = { roots: 100, ignoredRoots: 200, injections: 500 };
const abs = (p) => typeof p === "string" && path.isAbsolute(p);
export const EMPTY = () => ({ version: 1, roots: [], ignoredRoots: [], injections: [], injectOptions: {} });
const num = (n) => (Number.isFinite(n) ? n : 0);

// `model` is one id or several (the operator picked "Shared / several"); anything else is dropped, a root with no known model too.
const modelsOf = (e) => [...new Set((Array.isArray(e?.models) ? e.models : [e?.model]).filter((m) => MODEL_IDS.includes(m)))];

const OPTION_KEYS = { placement: ["end", "top"], scripts: ["both", "sh", "ps1"] };
// injectOptions: {"*": defaults, <id>: that injectable's own}. The first shape was flat ({scripts, placement, backup}); those keys move to
// "*" (placement, backup) and to the tally (scripts), the only injectable that then existed.
export function cleanInjectOptions(raw) {
  const out = {};
  const one = (o) => {
    const c = {};
    if (OPTION_KEYS.placement.includes(o?.placement)) c.placement = o.placement;
    if (OPTION_KEYS.scripts.includes(o?.scripts)) c.scripts = o.scripts;
    if (typeof o?.backup === "boolean") c.backup = o.backup;
    return c;
  };
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const flat = one(src);
  if (flat.placement !== undefined || flat.backup !== undefined) out["*"] = { ...(flat.placement !== undefined ? { placement: flat.placement } : {}), ...(flat.backup !== undefined ? { backup: flat.backup } : {}) };
  if (flat.scripts !== undefined) out["skill-tally"] = { scripts: flat.scripts };
  for (const [k, v] of Object.entries(src)) {
    if (k !== "*" && !ID_RE.test(k)) continue;
    if (!v || typeof v !== "object") continue;
    const c = one(v);
    if (Object.keys(c).length) out[k] = { ...(out[k] ?? {}), ...c };
  }
  return out;
}
export const setInjectOption = (reg, id, key, value) => cleanInjectOptions({ ...reg.injectOptions, [id]: { ...(reg.injectOptions[id] ?? {}), [key]: value } });

// injections: [{id, path (the real file), at (ms)}]. The first shape had no id ({path, at}): those were all the tally.
export function cleanInjections(raw) {
  const out = [], seen = new Set();
  for (const e of Array.isArray(raw) ? raw : []) {
    const id = e?.id === undefined ? "skill-tally" : e.id;
    if (!ID_RE.test(id) || !abs(e?.path) || seen.has(`${id} ${e.path}`) || out.length >= LIMITS.injections) continue;
    seen.add(`${id} ${e.path}`);
    out.push({ id, path: e.path, at: num(e.at) });
  }
  return out;
}
export const recordInjection = (reg, id, p, at = Date.now()) => ({ ...reg, injections: cleanInjections([...reg.injections.filter((x) => !(x.id === id && x.path === p)), { id, path: p, at }]) });
export const dropInjection = (reg, id, p) => ({ ...reg, injections: reg.injections.filter((x) => !(x.id === id && x.path === p)) });

export function cleanSkillsRegistry(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = EMPTY();
  if (r.version !== 1) return out;
  const seen = new Set();
  for (const e of Array.isArray(r.roots) ? r.roots : []) {
    const models = modelsOf(e);
    if (!abs(e?.path) || !models.length || seen.has(e.path) || out.roots.length >= LIMITS.roots) continue;
    seen.add(e.path);
    out.roots.push({ path: e.path, models, added: num(e.added) });
  }
  const seenI = new Set();
  for (const e of Array.isArray(r.ignoredRoots) ? r.ignoredRoots : []) {
    const p = typeof e === "string" ? e : e?.path;
    if (!abs(p) || seenI.has(p) || out.ignoredRoots.length >= LIMITS.ignoredRoots) continue;
    seenI.add(p);
    out.ignoredRoots.push({ path: p, at: num(e?.at) });
  }
  out.injections = cleanInjections(r.injections);
  out.injectOptions = cleanInjectOptions(r.injectOptions);
  return out;
}

export function addRoot(reg, p, models, now = Date.now()) {
  const ms = modelsOf({ models });
  if (!abs(p) || !ms.length) return reg;
  const rest = reg.roots.filter((r) => r.path !== p);
  return { ...reg, roots: [...rest, { path: p, models: ms, added: now }], ignoredRoots: reg.ignoredRoots.filter((i) => i.path !== p) };
}
export const removeRoot = (reg, p) => ({ ...reg, roots: reg.roots.filter((r) => r.path !== p) });
export const ignoreRoot = (reg, p, now = Date.now()) => (abs(p) && !reg.ignoredRoots.some((i) => i.path === p) ? { ...reg, ignoredRoots: [...reg.ignoredRoots, { path: p, at: now }] } : reg);
export const restoreRoot = (reg, p) => ({ ...reg, ignoredRoots: reg.ignoredRoots.filter((i) => i.path !== p) });

// found: roots from foundRoots(); real: a realpath function. A registered root naming the same folder as a found one (same path, or
// the same real folder) is that root, now also "added" (models unioned): one root, never two. Ignored applies to found roots by path.
export function mergeRoots(found, reg, real = (p) => p) {
  const ignored = new Set(reg.ignoredRoots.map((i) => i.path));
  const out = found.filter((f) => !ignored.has(f.path)).map((f) => ({ ...f, added: false }));
  const ignoredOut = reg.ignoredRoots.map((i) => ({ path: i.path, at: i.at }));
  for (const a of reg.roots) {
    const ra = real(a.path);
    const hit = out.find((f) => f.path === a.path || f.dirs.includes(a.path) || f.dirs.some((d) => real(d) === ra) || (!f.path.includes("*") && real(f.path) === ra));
    if (hit) { hit.models = [...new Set([...hit.models, ...a.models])]; hit.added = true; hit.addedAt = a.added; continue; }
    out.push({ path: a.path, models: a.models, source: "user", basis: "added", found: false, added: true, addedAt: a.added, dirs: [a.path] });
  }
  return { roots: out, ignored: ignoredOut };
}
