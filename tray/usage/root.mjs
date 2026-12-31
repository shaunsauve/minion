// Where Minion keeps accounts, plans, history and the hub socket: ~/.minion.
// IAHP_USAGE_ROOT is the test override. Nothing here looks at ~/.config/iahp-usage.
import os from "node:os";
import path from "node:path";

export function usageRoot(home = os.homedir()) {
  if (process.env.IAHP_USAGE_ROOT) return process.env.IAHP_USAGE_ROOT;
  return path.join(home, ".minion");
}
