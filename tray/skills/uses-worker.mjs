// E49-U (docs/specs/minion-skills.md S49): the skill-use ingest runs here, in a worker thread, so reading session logs never stalls the window.
// workerData: {home, dir?, tallyFiles, known: [[name, n]], machine}. Posts {ledger, tally, files} or {error}.
//
// See also: tray/skills/uses.mjs (ingest), tray/skills/ledger.mjs (the log readers), tray/main.mjs (Skills block starts it after a scan).
import { parentPort, workerData } from "node:worker_threads";
import { defaultRoots } from "../history/logs.mjs";
import { ingest, usesDir } from "./uses.mjs";
import { readTallyFiles } from "./tally.mjs";

try {
  const { home, dir, tallyFiles, known, machine } = workerData;
  const { merged } = await readTallyFiles(tallyFiles ?? []);
  const r = ingest({ dir: dir || usesDir(), roots: defaultRoots(home), known: new Map(known), tally: merged, machine });
  parentPort.postMessage(r);
} catch (e) {
  parentPort.postMessage({ error: String(e?.message ?? e) });
}
