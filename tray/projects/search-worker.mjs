// Worker-thread entry for the recursive search (spec R21) and the git identity facts (R22): main.mjs starts one worker per search with
// {folders:[path], identities:{path:{...}}} and gets one message back: {found:{[folder]:{at, partial, projects}}, identities}, or {error}.
// Nothing here runs in main's thread or a window.
import { parentPort, workerData } from "node:worker_threads";
import { identityOf, searchFolder } from "./finder.mjs";

try {
  const found = {};
  const all = new Set();
  for (const folder of workerData.folders) {
    const r = searchFolder(folder);
    found[folder] = { at: Date.now(), partial: r.partial, projects: r.projects };
    for (const p of r.projects) all.add(p);
  }
  const identities = {};
  const old = workerData.identities || {};
  const t0 = Date.now();
  for (const p of all) {
    if (Date.now() - t0 > 120_000) { identities[p] = old[p] ?? {}; continue; } // out of time: keep what was known
    identities[p] = identityOf(p, old[p] ?? null);
  }
  parentPort.postMessage({ found, identities });
} catch (e) {
  parentPort.postMessage({ error: String(e?.message ?? e).slice(0, 200) });
}
