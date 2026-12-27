// E49 (docs/specs/minion-skills.md S39): which instruction files a Minion account's CLI reads. Minion already ties an account to a CLI login by
// identity (tray/usage/sources.mjs identityOf and cliLogins: the same uuid pair, JWT claim or key hash), and a Claude login to its config folder
// (`dir`: ~/.claude or ~/.claude-domains/<x>). This turns that link into a file, never guessing: an account with no matching login, and MiniMax
// (a saved key, no folder of its own), have no file and say why.
//
// See also: tray/skills/roots.mjs (AGENTS, the global file per agent), tray/skills/inject.mjs (targetsFor, the library side of the same targets).
import path from "node:path";
import { globalFile, MODEL_IDS } from "./roots.mjs";

// accounts: [{id, provider, name}], ids: the identity of each (parallel, "" = unknown), logins: cliLogins() output.
// -> [{id, provider, name, files: [{file, models}], why}] (why only when there are no files)
export function linkAccounts(accounts, ids, logins, home) {
  return accounts.map((a, i) => {
    const base = { id: a.id, provider: a.provider, name: a.name, files: [], why: "" };
    if (!MODEL_IDS.includes(a.provider)) return { ...base, why: "No instructions file is known for this provider." };
    if (a.provider === "minimax") return { ...base, why: "MiniMax uses a saved key, not a login folder, so no instructions file is tied to it." };
    if (!ids[i]) return { ...base, why: "Not signed in, so Minion cannot tell which login folder it is." };
    const mine = logins.filter((l) => l.provider === a.provider && l.identity === ids[i]);
    if (!mine.length) return { ...base, why: "No login folder on this Mac matches this account." };
    // Claude: one CLAUDE.md per config folder it is signed in at; a Claude Code launch with CLAUDE_CONFIG_DIR in that folder also runs MiniMax, so the file is MiniMax's too.
    if (a.provider === "claude") {
      const dirs = [...new Set(mine.map((l) => l.dir).filter(Boolean))];
      if (!dirs.length) return { ...base, why: "No config folder found for this login." };
      return { ...base, files: dirs.map((d) => ({ file: path.join(d, "CLAUDE.md"), models: ["claude", "minimax"] })) };
    }
    return { ...base, files: [{ file: globalFile(a.provider, home), models: [a.provider] }] };
  });
}

// The same files as injection targets, tagged with the account that reads them.
export const accountTargets = (links) => links.flatMap((l) => l.files.map((f) => ({ file: f.file, models: f.models, libraries: [], libraryTallies: false, accounts: [l.id] })));
