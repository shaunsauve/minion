// T-EXT-EASY (docs/specs/minion-hub.md H15): the native messaging host's entry when the app's own binary runs it. The wrapper register.mjs writes is
// `ELECTRON_RUN_AS_NODE=1 exec '<the app's binary>' '<this file>' --browser <name> "$@"`, so a packaged app needs no system node and no bin/minion.
// See also:
//   tray/hub/host.mjs - runHost, the host itself; `tray/bin/minion host` calls the same function.
//   tray/hub/register.mjs - writes the wrapper that names this file.
import { retiredEnv } from "../places.mjs";

// N5: refuse a retired variable before host.mjs (and the usage module it imports) is loaded. The browser sees a non-zero exit and retries.
const retired = retiredEnv(process.env);
if (retired) { process.stderr.write(retired + "\n"); process.exit(1); }
const { runHost } = await import("./host.mjs");
process.exit(await runHost({ args: process.argv.slice(2) }));
