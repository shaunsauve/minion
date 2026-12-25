// PLUG-1 (docs/specs/minion-plugins.md P4, P8): the program a plugin's process runs. It imports the plugin's main, calls its default-export
// factory with the `minion` object, and turns every call on that object into a message to the host. It answers pings from its own event
// loop, so a busy loop in plugin code stops the answers (P8). It runs under Electron's utilityProcess (parentPort) and, for tests, a forked node.
// See also:
//   tray/plugins/rpc.mjs - the message framing both ends share.
//   tray/plugins/host.mjs - the other end: what each request below is allowed to do.
import { createRpc } from "./rpc.mjs";

const port = process.parentPort
  ? { post: (m) => process.parentPort.postMessage(m), on: (fn) => process.parentPort.on("message", (e) => fn(e.data)) }
  : { post: (m) => process.send(m), on: (fn) => process.on("message", fn) };

let minion = null;
let nextReg = 1;
const listeners = new Map(); // event -> Set(fn)
const handlers = new Map(); // method -> fn
const commands = new Map(); // id -> fn
const recordFns = new Map(); // kind -> fn
const answerFns = new Map(); // kind -> fn
const opFns = new Map(); // hub op name -> fn
const serviceFns = new Map(); // service name -> fn
const execs = new Map(); // execId -> {out: Set, exit: Set}

const rpc = createRpc(port, {
  timeoutMs: 10_000,
  onRequest: async (m, a) => {
    switch (m) {
      case "ping": return "pong";
      case "init": return init(a);
      case "stop": await emit("stop"); return null;
      // A page's window.minion.call(method, x, y) reaches the handler as fn(x, y), the arguments as the page passed them (operator 2026-12-15:
      // "changing the time window doesn't change the graph": the handler got [x] and read x.range off the list, so every page argument was lost).
      case "handle": { const fn = handlers.get(a.method); if (!fn) throw new Error(`no method "${a.method}"`); return fn(...(Array.isArray(a.args) ? a.args : [a.args])); }
      case "command": return call(commands, a.id, a.args, "command");
      case "record": return call(recordFns, a.kind, a.stored, "hub kind");
      case "answer": return call(answerFns, a.kind, a.args, "hub kind");
      case "op": return call(opFns, a.name, a.args, "hub op", { src: a.src, cwd: a.cwd, pid: a.pid });
      case "service": return call(serviceFns, a.name, a.args, "service");
      default: throw new Error(`unknown request ${m}`);
    }
  },
  onEvent: (n, d) => {
    if (n === "exec") { const e = execs.get(d.execId); if (e) { for (const f of d.exit ? e.exit : e.out) f(d.exit ?? d); if (d.exit) execs.delete(d.execId); } return; }
    emit(n, d);
  },
});

async function call(map, key, arg, what, extra) {
  const fn = map.get(key);
  if (!fn) throw new Error(`no ${what} "${key}"`);
  return fn(arg, extra);
}
async function emit(name, data) {
  for (const fn of [...(listeners.get(name) ?? [])]) {
    try { await fn(data); } catch (e) { rpc.call("log", { args: [`${name} listener threw: ${e?.message ?? e}`] }).catch(() => {}); }
  }
}

// Registration is told to the host (which keeps the dispose list, P5) and kept here with the function. A refusal removes it again.
function register(type, key, map, fn) {
  const regId = nextReg++;
  map.set(key, fn);
  rpc.call("reg", { type, key, regId }).catch((e) => {
    map.delete(key);
    rpc.call("log", { args: [`${type} "${key}" refused: ${e.message}`] }).catch(() => {});
  });
  return () => { map.delete(key); rpc.call("unreg", { regId }).catch(() => {}); };
}
function onEvent(event, fn) {
  const set = listeners.get(event) ?? new Set();
  listeners.set(event, set);
  set.add(fn);
  const regId = nextReg++;
  rpc.call("reg", { type: "on", key: event, regId }).catch(() => {});
  return () => { set.delete(fn); rpc.call("unreg", { regId }).catch(() => {}); };
}

async function init({ id, version, dataDir, main }) {
  const ask = (m, a) => rpc.call(m, a);
  minion = {
    id, version, dataDir,
    on: onEvent,
    handle: (method, fn) => register("handle", method, handlers, fn),
    ui: {
      post: (topic, data) => ask("ui.post", { topic, data }),
      setGlance: (v) => ask("ui.setGlance", v),
      setMenu: (v) => ask("ui.setMenu", v),
      fill: (slot, subject, rows) => ask("ui.fill", { slot, subject, rows }),
      openTopic: (v) => ask("ui.openTopic", v),
      openProject: (id = null) => ask("ui.openProject", { id }),
      pickFolder: (v) => ask("ui.pickFolder", v),
    },
    commands: { register: (cid, fn) => register("command", cid, commands, fn) },
    prefs: { get: () => ask("prefs.get") },
    store: { get: (key) => ask("store.get", { key }), set: (key, value) => ask("store.set", { key, value }) },
    notify: (note) => ask("notify", note),
    async exec(cmd, args = [], opts = {}) {
      const { execId, pid } = await ask("exec", { cmd, args, opts });
      const e = { out: new Set(), exit: new Set() };
      execs.set(execId, e);
      return { pid, onOutput: (fn) => { e.out.add(fn); }, onExit: (fn) => { e.exit.add(fn); }, kill: (signal) => ask("exec.kill", { execId, signal }) };
    },
    projects: { list: () => ask("projects.list"), add: (v) => ask("projects.add", v) },
    accounts: { list: () => ask("accounts.list") },
    // usage: "read": the rows main worked out; `usage.changed` (minion.on) carries the same after each round.
    usage: { get: () => ask("usage.get") },
    // Host AG5 working pids. No extra permission; empty when Activity is off.
    live: { workingPids: () => ask("live.workingPids") },
    // docs/specs/minion-modules.md: answer(name, fn) provides a declared service; call(name, args) asks one (permissions.services) and
    // gets an object or null, never a rejection for an absent provider, a timeout or a provider's error.
    services: {
      answer: (name, fn) => register("service", name, serviceFns, fn),
      has: (name) => ask("services.has", { name }),
      call: (name, args) => ask("services.call", { name, args }).catch((e) => { if (/^permission denied/.test(e?.message)) throw e; return null; }),
    },
    hub: {
      onRecord: (kind, fn) => register("hubRecord", kind, recordFns, fn),
      answer: (kind, fn) => register("hubAnswer", kind, answerFns, fn),
      // E50: answer a declared op (`hubOps`): fn(args, {src}) returns an object. open(profile, url) asks the hub to open an https tab in that browser profile.
      op: (name, fn) => register("hubOp", name, opFns, fn),
      open: (profile, url) => ask("hub.open", { profile, url }),
      // E80 S3a (tabs: "drive"): ask(profile, {op:"tool", ...}) is one tool call to the browser, answered within 20 s; push(profile, msg) is a line that waits for no answer.
      ask: async (profile, msg) => {
        const r = await rpc.call("hub.ask", { profile, msg }, { timeoutMs: 22_000, message: "The browser did not answer." });
        if (r?.ok === true) return r.result;
        throw Object.assign(new Error(r?.error ?? "The browser could not do that."), { refusal: true, fromBrowser: r?.fromBrowser === true });
      },
      push: (profile, msg) => ask("hub.push", { profile, msg }),
    },
    log: (...args) => { rpc.call("log", { args: args.map((x) => (typeof x === "string" ? x : JSON.stringify(x))) }).catch(() => {}); },
  };
  const mod = await import(main);
  if (typeof mod.default !== "function") throw new Error("main has no default-export function");
  await mod.default(minion);
  // start is emitted by the host once this reply is delivered, so a listener registered in the factory sees it.
  return null;
}

process.on("uncaughtException", (e) => { console.error("[plugin] uncaught:", e?.stack ?? e); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error("[plugin] unhandled rejection:", e?.stack ?? e); process.exit(1); });
