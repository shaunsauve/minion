// E49 (docs/specs/minion-skills.md S16): the skills scan runs here, in a worker thread, so a slow disk never stalls the window.
// workerData: {home, added, ignored, projectPaths}. Posts {roots, ignoredRoots, skills, ms} or {error}.
//
// See also: tray/skills/scan.mjs (the scan itself), tray/skills/registry.mjs (merge), tray/main.mjs (Skills block starts and caches it).
import fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { mergeRoots } from "./registry.mjs";
import { foundRoots } from "./roots.mjs";
import { scanSkills } from "./scan.mjs";

try {
  const { home, reg, projectPaths } = workerData;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const found = await foundRoots({ home, projectPaths });
  const { roots, ignored } = mergeRoots(found, reg, real, home);
  const res = await scanSkills(roots, { home });
  parentPort.postMessage({ ...res, ignoredRoots: ignored });
} catch (e) {
  parentPort.postMessage({ error: String(e?.message ?? e) });
}
