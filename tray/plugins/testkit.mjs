// PLUG-1 test helpers (not shipped: *.test.mjs excluded, this one is only imported by them): a fake clock and fake plugin processes
// that speak the real rpc protocol, so host.mjs is driven without Electron or a real child.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRpc } from "./rpc.mjs";

export function makeClock(t0 = 1_000_000) {
  let t = t0, id = 0;
  const timers = new Map();
  const tick = () => new Promise((r) => setImmediate(r));
  return {
    now: () => t,
    setTimer: (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        await tick();
        const due = [...timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); t = Math.max(t, due[1].at); due[1].fn();
      }
      t = end; await tick();
    },
  };
}

// Each fork() makes a fake process whose plugin side is a real rpc endpoint. proc.plugin.call(...) is the plugin talking to the host.
export function makeWorld() {
  const procs = [];
  const fork = ({ id }) => {
    const p = { id, exited: false, answerPing: true, answerStop: true, failInit: null, hangInit: false, exitFns: [], toHost: null, toPlugin: null, killed: 0 };
    p.exit = (code = 1) => { if (p.exited) return; p.exited = true; p.exitFns.forEach((f) => f(code)); };
    p.plugin = createRpc({ post: (m) => p.toHost?.(m), on: (fn) => { p.toPlugin = fn; } }, {
      onRequest: async (m) => {
        if (m === "init") { if (p.hangInit) return new Promise(() => {}); if (p.failInit) throw new Error(p.failInit); return null; }
        if (m === "ping") return p.answerPing ? "pong" : new Promise(() => {});
        if (m === "stop") return p.answerStop ? null : new Promise(() => {});
        return p.onRequest?.(m) ?? null;
      },
    });
    p.proc = { postMessage: (m) => p.toPlugin?.(m), onMessage: (fn) => { p.toHost = fn; }, onExit: (fn) => p.exitFns.push(fn), kill: () => { p.killed++; p.exit(null); } };
    procs.push(p);
    return p.proc;
  };
  return { procs, fork, last: () => procs[procs.length - 1] };
}

// A temp tree: bundled/, user/, data/, state file. `plugins` is {folder: package.json object}; each gets an index.mjs that throws on import.
export function makeTree(bundled = {}, user = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "minion-plug-"));
  const put = (base, files) => {
    for (const [folder, pkg] of Object.entries(files)) {
      const d = path.join(root, base, folder);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
      if (pkg.main) fs.writeFileSync(path.join(d, pkg.main), 'throw new Error("plugin code must not run during discovery");\n');
    }
  };
  put("bundled", bundled); put("user", user);
  return { root, bundledDir: path.join(root, "bundled"), userDir: path.join(root, "user"), dataRoot: path.join(root, "data"), stateFile: path.join(root, "plugins.json") };
}
export const pkg = (id, minion = {}, extra = {}) => ({ name: `minion-${id}`, version: "1.0.0", main: "index.mjs", minion: { id, apiVersion: 1, title: id, ...minion }, ...extra });
