// The bundled provider-type catalog (docs/specs/minion-plans.md): one card per provider in providers.json, read once at module load.
// Fails closed (P2): a missing or invalid file throws at import, so the app never boots with an empty type list and there is no JS fallback table.
//
// See also:
//   tray/usage/providers.json - the cards: windows, periods, class, glance defaults, glance template.
//   tray/usage/sources.mjs - re-exports PROVIDERS from here; tray/skills/roots.mjs - MODELS shares id/name/icon.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CATALOG_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "providers.json");
const TEMPLATES = ["standard-bars", "grok-split", "gemini-models"];
const isStr = (v) => typeof v === "string" && v !== "";

export function parseCatalog(text, file = CATALOG_FILE) {
  const bad = (why) => { throw new Error(`provider catalog ${file}: ${why}`); };
  let cat;
  try { cat = JSON.parse(text); } catch (e) { bad("not valid JSON (" + e.message + ")"); }
  if (!cat || typeof cat !== "object" || Array.isArray(cat)) bad("must be an object");
  if (cat.version !== 1) bad("version must be 1");
  if (!Array.isArray(cat.providers) || !cat.providers.length) bad("providers must be a non-empty array");
  const seen = new Set();
  for (const p of cat.providers) {
    if (!p || typeof p !== "object") bad("a provider card is not an object");
    for (const k of ["id", "name", "icon", "glanceTemplate"]) if (!isStr(p[k])) bad(`card ${p.id ?? "?"} is missing ${k}`);
    if (seen.has(p.id)) bad(`duplicate id ${p.id}`);
    seen.add(p.id);
    if (!TEMPLATES.includes(p.glanceTemplate)) bad(`card ${p.id}: glanceTemplate must be one of ${TEMPLATES.join(", ")}`);
    if (!Array.isArray(p.glanceDefault) || !p.glanceDefault.every(isStr)) bad(`card ${p.id}: glanceDefault must be an array of window keys`);
    if (!Array.isArray(p.windows)) bad(`card ${p.id}: windows must be an array`);
    for (const w of p.windows) {
      if (!w || !isStr(w.key)) bad(`card ${p.id}: a window is missing key`);
      if (w.class !== "short" && w.class !== "week") bad(`card ${p.id}: window ${w.key} class must be short or week`);
      if (!isStr(w.label)) bad(`card ${p.id}: window ${w.key} is missing label`);
      if (w.periodMs !== null && !(typeof w.periodMs === "number" && Number.isFinite(w.periodMs))) bad(`card ${p.id}: window ${w.key} periodMs must be a finite number or null`);
    }
  }
  return cat.providers;
}

export const PROVIDERS = parseCatalog(fs.readFileSync(CATALOG_FILE, "utf8"));
