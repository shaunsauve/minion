// Boot entry (package.json "main"). main.mjs imports usage/catalog.mjs, which throws at import when providers.json is unreadable or
// invalid (fail closed, minion-plans P2). A throw while Electron loads the main module shows its default "error during load" dialog,
// leaves the process alive and writes nothing to the debug log (T-CATALOG-EXIT, A392). Importing main.mjs here lets the failure be
// caught: log it, print it, exit non-zero. There is no fallback: the app does not boot on a failed import.
// See also:
//   tray/main.mjs - the real entry; its debug-log dir rule (line ~59) is repeated below because main.mjs cannot be imported yet.
//   tray/debuglog.mjs - createDebugLog, the file the failure is written to.
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createDebugLog } from "./debuglog.mjs";

const { app } = createRequire(import.meta.url)("electron");

try {
  await import("./main.mjs");
} catch (e) {
  const dir = process.env.MINION_USER_DATA ? path.join(process.env.MINION_USER_DATA, "Logs") : path.join(os.homedir(), "Library", "Logs", "Minion");
  try {
    const dlog = createDebugLog({ dir, level: "info" });
    dlog.error("app", "boot.failed", { err: e, stack: e?.stack?.split("\n").slice(0, 6).join(" | ") });
    dlog.flush();
  } catch { /* the log is a best effort: stderr and the exit code still report it */ }
  console.error(`Minion failed to start: ${e?.stack ?? e}`);
  app.exit(1);
}
