// T-LIVE-EVENTS / E74 (docs/specs/minion-live.md): the one working-now fact. The host holds ONE list of agents working now, by detector (A): a live
// agent CLI whose matched AI session log recorded work in the last 30 s, or, with no matched log, CPU above 5% that round (AG5). The menu-bar icon,
// the Usage rows (activeIds), the Activity rows (the plugin is fed these rows) and the hover's working/idle all read it, so they cannot disagree:
// the operator saw a green Minion over an all-Zzz Activity tab (2026-12-18) because the icon read log mtimes and Activity read processes.
// A probe that did not run (failed, or the Mac is asleep) is unknown, not idle: the icon paints template, never the last green.
// One scheduler: one setTimeout re-armed from the last FINISHED round (10 s while the glance or the Activity page is open, 60 s otherwise), one round
// now on start / wake / glance-open / page-open / poke, none while asleep, and rounds never overlap. Wall clock decides, never a count of
// interval firings (a setInterval across display sleep is how last-green and last-Zzz diverged).
// Not heard: display-off / display-on. Electron 45 powerMonitor has no display sleep event (spec "Where the code differs"); nothing here aliases
// the lock or login-session events as the display.
// See also:
//   tray/plugins/agents/probe.mjs - one round's ps/lsof/tmux and buildRows (the detector).
//   tray/main.mjs - wires the events (powerMonitor, glanceShown, the Activity page) and paints the icon from iconGreen.
//   tray/plugins/host.mjs - liveChanged: the rows to the Activity plugin, and live.workingPids for the scheduler plugin.

export const FAST_MS = 10_000, SLOW_MS = 60_000;

const keyOf = (r) => `${r.harness}\0${r.place ?? r.cwd}`;
const flat = (rows) => rows.flatMap((r) => [r, ...(r.children ?? [])]);

// The working rows of one probe as the list: {account, harness, place, project, pid, since, lastWork}. `since` carries over from the last list while
// the same harness + place stays working.
export function workingList(rows, at, prev = []) {
  const before = new Map(prev.map((w) => [`${w.harness}\0${w.place}`, w.since]));
  return flat(rows).filter((r) => r.state === "working").map((r) => ({
    account: r.accountId ?? null, harness: r.harness, place: r.place ?? null, project: r.project ?? null, pid: r.pid,
    since: before.get(keyOf(r)) ?? at, lastWork: r.lastActive ?? at,
  }));
}

export const iconGreen = (s) => s?.status === "ok" && s.list.length > 0;
export const activeAccounts = (s) => new Set(s?.status === "ok" ? s.list.map((w) => w.account).filter(Boolean) : []);
export const workingPids = (s) => (s?.status === "ok" ? s.list.map((w) => w.pid).filter(Number.isFinite) : []);
// Hover working/idle for a row (an agent row of the probe): the same membership as the list.
export const rowWorking = (s, r) => s?.status === "ok" && s.list.some((w) => w.pid === r.pid || (w.harness === r.harness && w.place === (r.place ?? null) && r.place != null));

export function createLive({ probe, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, onRound = () => {} }) {
  let snap = { status: "unknown", list: [], rows: [], at: 0, error: "" };
  const open = { glance: false, page: false };
  let asleep = false, stopped = false, timer = null, inFlight = null;

  const publish = () => { try { onRound(snap); } catch { /* a consumer's failure is not the probe's */ } };
  function arm() {
    clearTimer(timer);
    timer = null;
    if (stopped || asleep) return;
    timer = setTimer(() => { timer = null; return round(); }, open.glance || open.page ? FAST_MS : SLOW_MS);
    timer?.unref?.();
  }
  async function doRound() {
    try {
      const rows = await probe();
      const at = now();
      if (asleep || stopped) return; // finished after sleep: the fact is unknown until wake, not this stale answer
      snap = { status: "ok", list: workingList(rows, at, snap.list), rows, at, error: "" };
    } catch (e) {
      if (asleep || stopped) return;
      snap = { status: "unknown", list: [], rows: snap.rows, at: now(), error: String(e?.message ?? e).slice(0, 120) };
    }
    publish();
  }
  // One round now unless one is in flight (AG6), then the one timer from its end.
  function round() {
    if (!inFlight) inFlight = doRound().finally(() => { inFlight = null; arm(); }).then(() => snap);
    return inFlight;
  }
  return {
    round,
    start: () => { stopped = false; asleep = false; return round(); },
    // glance-open / page-open: one round now; close re-arms at the slower cadence.
    setOpen: (kind, on) => {
      if (!(kind in open)) throw new Error(`unknown open flag ${kind}`);
      const was = open[kind];
      open[kind] = on === true;
      if (open[kind] && !was) return round();
      if (!inFlight) arm();
      return Promise.resolve(snap);
    },
    // log-write / process-change (and a page's refresh): one round now if none is in flight.
    poke: () => round(),
    sleep: () => {
      asleep = true;
      clearTimer(timer); timer = null;
      snap = { ...snap, status: "unknown", list: [] };
      publish();
    },
    wake: () => { asleep = false; return round(); },
    stop: () => { stopped = true; clearTimer(timer); timer = null; },
    snapshot: () => snap,
  };
}

// run(cmd, args) -> {code, out} over services.spawn (tray/plugins/exec.mjs), with a 5 s cap so a stuck ps cannot hold a round.
export const runVia = (spawn, ms = 5_000) => (cmd, args) => new Promise((resolve, reject) => {
  let out = "";
  let c;
  try { c = spawn(cmd, args, { timeoutMs: ms }); } catch (e) { reject(e); return; }
  c.onOutput((stream, d) => { if (stream === "stdout") out += d; });
  c.onExit((code, signal) => (code === -1 ? reject(new Error(`${cmd}: ${signal}`)) : resolve({ code, out })));
});
