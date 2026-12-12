// Worker-thread entry for tray/projects/codestats.mjs (spec R10): the scan runs here so the window never waits on it.
// main.mjs starts one worker per scan with {root, knownKey, force} and gets one message back: the stats, or {error}.
import { parentPort, workerData } from "node:worker_threads";
import { statsFor } from "./codestats.mjs";

try {
  parentPort.postMessage(statsFor(workerData.root, { knownKey: workerData.knownKey, force: workerData.force }));
} catch (e) {
  parentPort.postMessage({ error: String(e?.message ?? e).slice(0, 200) });
}
