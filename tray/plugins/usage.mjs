// PLUG-USAGE (docs/specs/minion-companion.md "Data that crosses", minion-modules.md): what a plugin holding `usage: "read"` is given. Main works out the
// levels, the pace word and the window class here, from the same rows the popover draws, so no plugin re-derives them or imports core code. Pure.
// Numbers, states, times and the operator's own account names only: never an email, a plan, a path, a token or a login folder (those are not on the rows).
// See also:
//   tray/refresh.mjs - glanceRows, the rows this reads. tray/sparkspan.mjs - paceLeft, paceMs, windowClass (U8's pace). tray/alerts.mjs - labelOf, the window's display name.
//   tray/plugins/host.mjs - hands this to a plugin on usage.get and usage.changed. tray/plugins/phone/allow.mjs - the allow list it is passed through next.
import { labelOf } from "../alerts.mjs";
import { paceLeft, paceMs, windowClass } from "../sparkspan.mjs";

// U8's words, as ids: more than 5 points past an even pace is usingFast, within 5 onTrack, more than 5 short roomToSpare, 100% used usedUp.
export function paceWord(left, key, resetsAt, now) {
  if (left === 0) return { paceLeft: paceLeft(paceMs(key), resetsAt, now), pace: "usedUp" };
  const pl = paceLeft(paceMs(key), resetsAt, now);
  if (pl == null) return { paceLeft: null, pace: null };
  const diff = (100 - left) - (100 - pl);
  return { paceLeft: pl, pace: diff > 5 ? "usingFast" : diff < -5 ? "roomToSpare" : "onTrack" };
}

const STATE = { ok: "fresh", signin: "signedOut", error: "error", checking: "checking" };

// rows: refresh.mjs glanceRows output. held: ids whose answer is held (retry-after in force). -> {asOf, minion, levels, accounts[]}
export function usageForPlugins({ rows, held = new Set(), levels, now, asOf = now, minion = "" }) {
  return {
    asOf, minion: String(minion), levels: { warn: levels.warn, bad: levels.bad },
    accounts: (rows ?? []).map((r) => ({
      id: r.id, provider: r.provider, name: r.name,
      state: held.has(r.id) && r.state === "ok" ? "held" : STATE[r.state] ?? "error",
      windows: (r.windows ?? []).filter((w) => !w.web && typeof w.left === "number" && Number.isFinite(w.left)).map((w) => ({
        window: w.key, label: labelOf(w.key), left: w.left, resetsAt: typeof w.resetsAt === "number" ? w.resetsAt : null,
        level: w.level, class: windowClass(w.key, w.resetsAt, now), ...paceWord(w.left, w.key, w.resetsAt, now),
      })),
    })),
  };
}
