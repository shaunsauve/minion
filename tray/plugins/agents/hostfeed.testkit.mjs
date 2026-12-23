// Test kit, not shipped code: the plugin is a view of the host's one working-now round (docs/specs/minion-live.md), so this folder's tests play the
// host. fed(minion, deps) starts the plugin on a fake `minion` and returns it with round(): one probe (probe.mjs) over a stubbed `run`, handed to the
// plugin as the host's `live` event, as tray/live.mjs + tray/plugins/host.mjs do. A failed probe is an unknown round, as in live.mjs.
// See also:
//   tray/live.mjs - the host's list and scheduler. tray/plugins/agents/index.mjs - createAgents, the view.
import { createAgents } from "./index.mjs";
import { probeAgents } from "./probe.mjs";

export function fed(minion, { run, uid = 1, home = "/h", now = Date.now, rootsOf = () => [], ...rest } = {}) {
  let live = null;
  const m = { ...minion, on: (e, fn) => { if (e === "live") live = fn; return minion.on(e, fn); } };
  const a = createAgents(m, { home, now, rootsOf, ...rest });
  const round = async () => {
    let s;
    try {
      const prefs = await minion.prefs?.get().catch(() => ({})) ?? {};
      const [projects, accounts] = await Promise.all([minion.projects?.list().catch(() => []) ?? [], minion.accounts?.list().catch(() => []) ?? []]);
      let t = 0;
      const rows = await probeAgents({ run, uid, home, now: () => (t = now()), accounts, projects, prefs, rootsOf });
      s = { status: "ok", rows, list: [], at: t };
    } catch (e) { s = { status: "unknown", rows: [], list: [], at: now(), error: String(e?.message ?? e) }; }
    await live(s);
    return a.round();
  };
  return { ...a, round };
}
