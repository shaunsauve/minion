// ACT-SERVICE (docs/specs/minion-companion.md CP8, minion-modules.md "Service"): what Activity answers to `activity.now`, built field by field and stripped.
// No cwd, no folder, no AI session id, no resume command, no pid, no model, no command line: an agent is named by an opaque 8-hex id of its pid and start
// time, and a project that fell back to a path is only that path's last folder name. The caller (the Phone plugin) applies its own allow list on top.
// See also:
//   tray/plugins/agents/index.mjs - answers this service each time it is asked. tray/plugins/agents/ended.mjs - the ended rows whose cwd and resume are dropped here.
//   tray/plugins/phone/allow.mjs - the second filter, the one that decides what leaves the Mac.
import crypto from "node:crypto";
import { agentKey, agentView } from "./history.mjs";

const hash8 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 8);

// "~/Downloads/tmp" or "/Users/x/tmp" -> "tmp"; a registered project's name (no slash) passes unchanged.
export const nameOnly = (p) => {
  const s = String(p ?? "").trim();
  if (!s.includes("/")) return s || "unknown";
  return s.split("/").filter(Boolean).pop() || "unknown";
};

export function activityNow({ last, hist, now }) {
  const at = last.at || now;
  return {
    asOf: last.at || null, stale: last.stale === true, running: true,
    agents: last.rows.map((r) => {
      const v = agentView(hist, { key: agentKey(r.pid, r.started), range: "24h", at });
      return {
        id: hash8(`${r.pid}@${r.started}`), provider: r.provider || "unknown", harness: r.harnessName || r.harness || "unknown", project: nameOnly(r.project),
        worktree: r.worktree?.short ?? null, state: r.state, active: v.found ? v.active : null, startedAt: r.started || null,
      };
    }),
    ended: (last.ended ?? []).map((e) => ({
      id: hash8(`ended:${e.aiSession}`), provider: e.provider || "claude", harness: "Claude Code", project: nameOnly(e.project), worktree: e.worktree ?? null, class: e.class, endedAt: e.endedAt,
    })),
  };
}
