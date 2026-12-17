// E49 (docs/specs/minion-skills.md S12-S14, S19): what the Skills page receives. Pure: scan result + tally join in, words and ids out.
// Paths cross as `~` strings only (S18); Reveal takes a skill id and a location index and main maps them back.
//
// See also: tray/skills/scan.mjs (coverage, classify, summarize), tray/skills/tally.mjs (joinNames), tray/main.mjs (Skills block).
import { MODELS } from "./roots.mjs";
import { classify, coverage, summarize } from "./scan.mjs";

const sourceWord = (l) => (l.source === "provided" ? "claude.ai sync" : l.source === "plugin" ? `plugin ${l.sourceName}` : l.source === "project" ? `project ${l.sourceName}` : l.source);

export function skillRow(s, byId, byName) {
  const use = byName.get(s.name);
  return {
    id: s.id, name: s.name, description: s.description, models: s.models, cov: coverage(s, byId), ...classify(s),
    sources: [...new Set(s.locations.flatMap((l) => (l.srcs ?? [l]).map(sourceWord)))], mtime: s.mtime, uses: use?.uses ?? 0, last: use?.last ?? "", variant: s.variants.length > 0,
  };
}

// rows (discovered), missing (tally names with no skill here, S19), summary (counts by distinct skill; uses once per tally name).
export function listShape(skills, tally) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const missing = [...tally.unmatched].map(([name, a]) => ({ id: "", name, description: "", models: [], cov: {}, shared: false, only: null, sources: [], mtime: 0, uses: a.uses, last: a.last, variant: false, notFound: true }));
  const uses = [...tally.byName.values(), ...tally.unmatched.values()].reduce((n, a) => n + a.uses, 0);
  return { skills: skills.map((s) => skillRow(s, byId, tally.byName)), missing, summary: { ...summarize(skills), uses, tallyFiles: tally.files ?? 0 } };
}

// projectsFor(projectName) -> {id, name} | null maps a tally project field to a Projects group (S20).
export function detailShape(s, skills, tally, { tilde, projectsFor }) {
  const byId = new Map(skills.map((x) => [x.id, x]));
  const use = tally.byName.get(s.name);
  const cov = coverage(s, byId);
  const usedIn = [...(use?.projects ?? [])].map(([project, v]) => { const g = projectsFor(project); return { project, projectId: g?.id ?? "", name: g?.name ?? project, uses: v.uses, last: v.last }; }).sort((a, b) => b.uses - a.uses);
  return {
    ...skillRow(s, byId, tally.byName), files: s.files, bytes: s.bytes, truncated: s.truncated,
    alsoOn: MODELS.map((m) => ({ model: m.id, state: cov[m.id], variantId: cov[m.id] === "variant" ? s.variants.find((v) => byId.get(v)?.models.includes(m.id)) : null })),
    locations: s.locations.map((l, i) => ({ i, path: tilde(l.path), models: l.models, source: l.source, sourceName: l.sourceName, link: l.link ? tilde(l.link) : null, also: l.also, alsoPaths: (l.alsoPaths ?? []).map(tilde), srcs: l.srcs ?? [{ source: l.source, sourceName: l.sourceName }] })),
    copies: s.folders.length > 1 ? s.folders.map(tilde) : [], provided: !!s.provided, differs: !!s.differs,
    variants: s.variants.map((v) => ({ id: v, name: byId.get(v)?.name, models: byId.get(v)?.models ?? [] })),
    usage: {
      uses: use?.uses ?? 0, last: use?.last ?? "", usedIn, split: use?.split ?? { ledger: 0, tally: 0 },
      byModel: [...(use?.models ?? [])].map(([model, uses]) => ({ model, uses })).sort((a, b) => b.uses - a.uses), older: use?.older ?? { uses: 0, last: "" },
      machines: use && use.machines.size > 1 ? use.rows.filter((r) => r.project !== "*").map((r) => ({ project: r.project, machine: r.machine, uses: r.count, last: r.date })) : [],
    },
  };
}
