// Boot entry (package.json "main"). main.mjs imports usage/catalog.mjs, which throws at import when providers.json is unreadable or
// invalid (fail closed, minion-plans P2). A throw while Electron loads the main module shows its default "error during load" dialog,
// leaves the process alive and writes nothing to the debug log (T-CATALOG-EXIT, A392). Importing main.mjs here lets the failure be
// caught: log it, print it, exit non-zero. There is no fallback: the app does not boot on a failed import.
// See also:
//   tray/main.mjs - the real entry. Both take the debug-log folder from tray/places.mjs logsDir().
//   tray/debuglog.mjs - createDebugLog, the file the failure is written to.
import { createRequire } from "node:module";
import { createDebugLog } from "./debuglog.mjs";
import { logsDir } from "./places.mjs";

const { app } = createRequire(import.meta.url)("electron");

try {
  await import("./main.mjs");
} catch (e) {
  try {
    const dlog = createDebugLog({ dir: logsDir(), level: "info" });
    dlog.error("app", "boot.failed", { err: e, stack: e?.stack?.split("\n").slice(0, 6).join(" | ") });
    dlog.flush();
  } catch { /* the log is a best effort: stderr and the exit code still report it */ }
  console.error(`Minion failed to start: ${e?.stack ?? e}`);
  app.exit(1);
}
