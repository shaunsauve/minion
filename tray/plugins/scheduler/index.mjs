// PLUG-3 (docs/specs/minion-plugins.md "Plugin: scheduler"): wires the engine to the real `minion` object. All behaviour lives in engine.mjs.
// See also:
//   tray/plugins/scheduler/engine.mjs - the schedule, run and log logic.
//   tray/plugins/scheduler/page.js - the page that calls the handlers registered here.
import fs from "node:fs";
import path from "node:path";
import { createEngine } from "./engine.mjs";

// SC8: the CLI must be on PATH; the absolute path is what the log records.
function which(cmd, env = process.env) {
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, cmd);
    try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f; } catch { /* next */ }
  }
  return null;
}

export default async function (minion) {
  const engine = createEngine({
    dataDir: minion.dataDir,
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h),
    exec: (cmd, args, opts) => minion.exec(cmd, args, opts),
    projects: () => minion.projects.list(),
    accounts: () => minion.accounts.list(),
    notify: (n) => minion.notify(n).catch(() => {}),
    getPrefs: () => minion.prefs.get(),
    // Host AG5 working pids (not Phone; scheduler has no services permission).
    workingNow: () => minion.live.workingPids(),
    which,
    log: (...a) => minion.log(...a),
    onChange: () => {
      minion.ui.setGlance(engine.glance()).catch(() => {});
      minion.ui.post("changed", null).catch(() => {});
    },
  });

  minion.handle("list", () => engine.list());
  minion.handle("runs", (a) => engine.runsOf(a?.id));
  minion.handle("log", (a) => engine.logOf(a?.id, a?.run));
  minion.handle("openJob", (a) => {
    const id = typeof a === "string" ? a : a?.id;
    if (id) minion.ui.openTopic({ topic: "job", open: String(id) });
    return null;
  });
  minion.handle("openJobs", () => { minion.ui.openTopic({ topic: "jobs" }); return null; });
  minion.handle("preview", (a) => engine.preview(a));
  minion.handle("tmuxSessions", (a) => engine.tmuxSessions(a?.path));
  minion.handle("tmuxAgents", () => engine.tmuxAgents());
  minion.handle("pickFolder", (a) => minion.ui.pickFolder(a));
  minion.handle("projectsAdd", (a) => minion.projects.add(a));
  minion.handle("save", (a) => engine.save(a));
  minion.handle("saveSchedule", (a) => engine.saveSchedule(a));
  minion.handle("remove", (a) => engine.remove(a?.id));
  minion.handle("removeJob", (a) => engine.removeJob(a?.id));
  minion.handle("removeSchedule", (a) => engine.removeSchedule(a?.id));
  minion.handle("runNow", (a) => engine.runNow(a?.id));
  minion.handle("fire", (a) => engine.fireTrigger(a));
  minion.handle("cancel", (a) => engine.cancel(a?.id));
  minion.commands.register("scheduler.runNext", () => engine.runNext());
  minion.hub.op("schedule_progress", (args, ctx) => engine.scheduleProgress(args, ctx));
  minion.hub.op("schedule_result", (args, ctx) => engine.scheduleResult(args, ctx));
  // T-SCHED-AGENT (docs/specs/minion-hub.md S1-S6): agents manage their own jobs; nothing they write runs until approved on the page.
  minion.hub.op("schedule_list", (args, ctx) => engine.scheduleList(args, ctx));
  minion.hub.op("schedule_preview", (args, ctx) => engine.schedulePreview(args, ctx));
  minion.hub.op("schedule_add", (args, ctx) => engine.scheduleAdd(args, ctx));
  minion.hub.op("schedule_update", (args, ctx) => engine.scheduleUpdate(args, ctx));
  minion.hub.op("schedule_remove", (args, ctx) => engine.scheduleRemove(args, ctx));

  minion.on("start", async () => {
    minion.ui.setMenu([{ command: "scheduler.runNext", title: "Run next schedule now" }]);
    await engine.start();
  });
  minion.on("wake", () => engine.wake()); // a timer is never trusted across sleep (SC6)
  minion.on("stop", () => engine.stop()); // running runs are cancelled: "cancelled: Minion quit" (SC10)
}
