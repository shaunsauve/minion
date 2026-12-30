// PLUG-1 (docs/specs/minion-plugins.md P1-P13, Lifecycle): finds plugins, keeps what the operator consented to, runs each enabled one in its own
// process, and owns the list of everything a plugin registered so cleanup never depends on the plugin's own code (P5).
// Pure of Electron: the process launcher, clock, timers, folders and the services a plugin may use are all injected, so tests drive it with a
// fake clock and fake or forked processes (main.mjs passes utilityProcess; see launch.mjs).
// See also:
//   tray/plugins/manifest.mjs - validation, permission words and the permission hash.
//   tray/plugins/rpc.mjs, shim.mjs - the channel and the plugin-side `minion` object this host answers.
//   tray/plugins/launch.mjs - the two process adapters.
//   tray/hub/records.mjs - registerKind: the hub hands accepted plugin records to onRecord() here.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { createRpc } from "./rpc.mjs";
import { OPEN_ID, cleanGlanceRows, cleanPref, text } from "./clean.mjs";
import { installFromDir } from "./install.mjs";
import { SERVICE_TIMEOUT, describePermissions, permsHash, readPlugin, safeIconShapes, topicsOf } from "./manifest.mjs";

export { cleanGlanceRows, OPEN_ID, ICON_ID } from "./clean.mjs"; // the cleaning lives in clean.mjs; imports of it from here keep working

export const TIMING = {
  startMs: 10_000, pingMs: 15_000, missedPings: 3, stopMs: 5_000, callMs: 10_000, answerMs: 2_000, opMs: 8_000,
  opSlowMs: { browser_act: 25_000 }, // E80 S3a: the browser's own answer is allowed 20 s (AP12), so this op's whole budget is longer than the 8 s others get
  backoffMs: [1_000, 5_000, 30_000, 120_000, 600_000], crashWindowMs: 600_000, crashMax: 5,
};
const MAX_MENU = 6;

// Atomic JSON write: a unique temp in the same folder, then rename, so a reader never sees half a file.
export function writeJsonAtomic(file, value, mode = 0o600) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), { mode });
  fs.renameSync(tmp, file);
}
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };

export function createPluginHost({
  bundledDir, userDir, dataRoot, stateFile, shimPath, fork, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  timing = {}, services = {}, onChange = () => {},
}) {
  const T = { ...TIMING, ...timing };
  const log = (id, ...a) => (services.log ?? console.log)(`[plugin ${id}]`, ...a);
  // Breadcrumbs for the debug log (docs/specs/minion-debuglog.md): lifecycle and what a plugin hands the host, never its data.
  const trace = (event, fields) => { try { services.trace?.(event, fields); } catch { /* a log must never break the host */ } };
  let state = {}; // id -> {version, permsHash, perms, enabled}
  let plugins = new Map(); // id -> record (see discover)
  let started = false;

  const saveState = () => { fs.mkdirSync(path.dirname(stateFile), { recursive: true }); writeJsonAtomic(stateFile, state); };
  const changed = () => { try { onChange(); } catch { /* a listener must not break the host */ } };

  // ---- discovery (P1, P2, P3): bundled first, then user; a bundled id wins ----
  // P2: when bundledDir has ship.json, skip bundled folder names not in `bundled`. Missing file = every folder (host tests). MINION_ALL_PLUGINS=1 skips the filter. User plugins are never filtered.
  function bundledShip(root) {
    if (process.env.MINION_ALL_PLUGINS === "1") return null;
    const data = readJson(path.join(root, "ship.json"), null);
    return data && Array.isArray(data.bundled) ? new Set(data.bundled) : null;
  }
  function discover() {
    const found = new Map();
    for (const [root, bundled] of [[bundledDir, true], [userDir, false]]) {
      let names = [];
      try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[_.]/.test(d.name)).map((d) => d.name).sort(); } catch { /* no such folder is no plugins */ }
      const ship = bundled ? bundledShip(root) : null;
      for (const name of names) {
        if (ship && !ship.has(name)) continue;
        const r = { ...readPlugin(path.join(root, name), name), bundled };
        if (found.has(name)) {
          // The same id twice: the user's copy is listed as shadowed and never runs; its slot keeps the bundled one.
          shadowed.push({ ...r, status: "shadowed", reason: `a built-in plugin has the id "${name}"` });
          continue;
        }
        found.set(name, blank(r));
      }
    }
    return found;
  }
  let shadowed = [];
  const blank = (r) => ({
    id: r.id, dir: r.dir, bundled: r.bundled, ok: r.ok, manifest: r.manifest ?? null, invalid: r.ok ? null : r.reason,
    enabled: false, status: r.ok ? "disabled" : "invalid", reason: r.ok ? "" : r.reason,
    proc: null, rpc: null, gen: 0, exits: [], restartTimer: null, pingTimer: null, pingPending: false, missed: 0,
    stopping: false, ready: null, lastError: "", reg: freshReg(), prefs: null,
  });
  const freshReg = () => ({ subs: new Set(), handles: new Set(), commands: new Set(), recordKinds: new Set(), answerKinds: new Set(), opNames: new Set(), serviceNames: new Set(), items: new Map(), menu: null, glance: null, fills: new Map(), execs: new Map() });

  // ---- consent (P7) ----
  function reconcile(p) {
    if (!p.ok) return;
    const m = p.manifest;
    const h = permsHash(m.permissions);
    const st = state[p.id];
    if (!st || st.permsHash == null) { // no entry, or one that only records where the plugin came from
      // A bundled plugin that is on by default is part of Minion, so its first run records the consent for it.
      if (p.bundled && m.defaultEnabled) { state[p.id] = { ...st, version: m.version, permsHash: h, perms: m.permissions, enabled: true, source: st?.source ?? { kind: "bundled" } }; p.enabled = true; }
      return;
    }
    if (st.permsHash !== h) {
      const before = new Set(describePermissions(st.perms));
      const added = describePermissions(m.permissions).filter((w) => !before.has(w));
      p.enabled = false; p.needsConsent = true;
      p.reason = "needs your OK for new permissions"; // the list itself is on the consent sheet shown when it is turned on
      p.newPermissions = added.length ? added : ["a different set of permissions"];
      return;
    }
    if (st.version !== m.version) st.version = m.version;
    p.enabled = st.enabled === true;
  }

  function dataDirOf(id) {
    const d = path.join(dataRoot, id);
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(d, 0o700); } catch { /* best effort */ }
    return d;
  }

  // ---- hub kinds (P12): registered while enabled, so the hub can name which plugin takes a kind even when it is idle ----
  const kindsOf = (p) => p.manifest?.contributes?.hubKinds ?? [];
  // E50 (BR11): the op names a plugin declared. They make no record kind and do not touch the hub's write allow-list.
  const opsOf = (p) => p.manifest?.contributes?.hubOps ?? [];
  const registerKinds = (p) => {
    kindsOf(p).forEach((k) => services.registerKind?.(k, p.id));
    opsOf(p).forEach((o) => services.registerOp?.(o, p.id));
  };
  const unregisterKinds = (p) => { kindsOf(p).forEach((k) => services.unregisterKind?.(k, p.id)); opsOf(p).forEach((o) => services.unregisterOp?.(o, p.id)); };

  // ---- process lifecycle (P4, P8) ----
  const wants = (p, ev) => p.manifest.activation.includes(ev);

  function startProc(p) {
    if (p.ready) return p.ready;
    clearTimer(p.restartTimer); p.restartTimer = null;
    p.status = "starting"; p.reason = "";
    const gen = ++p.gen;
    trace("start", { plugin: p.id, gen });
    const proc = fork({ id: p.id, modulePath: shimPath });
    p.proc = proc;
    p.gone = new Promise((r) => { p.goneResolve = r; });
    const rpc = createRpc({ post: (m) => proc.postMessage(m), on: (fn) => proc.onMessage(fn) }, {
      timeoutMs: T.callMs, setTimer, clearTimer, onRequest: (m, a) => onRequest(p, m, a),
    });
    p.rpc = rpc;
    proc.onExit((code) => onExit(p, gen, code));
    p.ready = (async () => {
      try {
        await rpc.call("init", { id: p.id, version: p.manifest.version, dataDir: dataDirOf(p.id), main: pathToFileURL(p.manifest.main).href }, { timeoutMs: T.startMs, message: "did not start within 10 s" });
      } catch (e) {
        if (gen === p.gen) { p.lastError = e.message; log(p.id, "failed to start:", e.message); proc.kill(); }
        throw e;
      }
      if (gen !== p.gen) throw new Error("the plugin stopped");
      p.status = "running";
      trace("running", { plugin: p.id, gen });
      armPing(p, gen);
      emit(p, "start");
      if (p.manifest?.permissions.processes === "read" && liveSnap.at) emit(p, "live", liveSnap); // a plugin started after a round draws it now, not a round late
      changed();
    })();
    p.ready.catch(() => {}); // callers that care await it; an unhandled rejection must not
    changed();
    return p.ready;
  }

  function armPing(p, gen) {
    p.pingPending = false; p.missed = 0;
    const tick = () => {
      if (gen !== p.gen || !p.rpc) return;
      if (p.pingPending) p.missed++;
      if (p.missed >= T.missedPings) { p.lastError = `did not answer ${T.missedPings} pings`; log(p.id, "hung; killed"); p.proc?.kill(); return; }
      p.pingPending = true;
      p.rpc.call("ping", null, { timeoutMs: 0 }).then(() => { if (gen === p.gen) { p.pingPending = false; p.missed = 0; } }, () => {});
      p.pingTimer = setTimer(tick, T.pingMs);
    };
    tick(); // the first ping goes out at once, so three misses land at 45 s
  }

  // P5: the dispose list. Runs for any exit, so it never needs the plugin's cooperation.
  function teardown(p) {
    clearTimer(p.pingTimer); p.pingTimer = null;
    for (const e of p.reg.execs.values()) { try { e.kill(); } catch { /* already gone */ } }
    p.rpc?.close("the plugin stopped");
    p.rpc = null; p.proc = null; p.ready = null;
    p.reg = freshReg();
    p.goneResolve?.(); p.goneResolve = null;
  }

  function onExit(p, gen, code) {
    trace("exit", { plugin: p.id, gen, code, stopping: !!p.stopping, stale: gen !== p.gen });
    if (gen !== p.gen) return;
    teardown(p);
    if (p.stopping) { p.stopping = false; p.status = p.enabled ? "idle" : "disabled"; changed(); return; }
    const t = now();
    p.exits = [...p.exits.filter((x) => t - x < T.crashWindowMs), t];
    const n = p.exits.length;
    const why = p.lastError || `exited with code ${code}`;
    if (n >= T.crashMax) {
      p.status = "stopped"; p.reason = `Stopped: crashed ${n} times in ${T.crashWindowMs / 60_000} minutes (${why})`;
    } else {
      const wait = T.backoffMs[Math.min(n - 1, T.backoffMs.length - 1)];
      p.status = "restarting"; p.reason = `${why}; restarting in ${wait / 1000} s`;
      p.restartTimer = setTimer(() => { p.restartTimer = null; if (p.enabled) startProc(p); }, wait);
    }
    log(p.id, p.reason);
    changed();
  }

  // Emit `stop`, wait up to stopMs, then kill; the dispose list runs when the process is gone.
  async function stopProc(p) {
    clearTimer(p.restartTimer); p.restartTimer = null;
    if (!p.proc) { if (p.status === "restarting" || p.status === "stopped") p.status = p.enabled ? "idle" : "disabled"; p.reason = ""; return; }
    p.stopping = true;
    const proc = p.proc;
    try { await p.rpc.call("stop", null, { timeoutMs: T.stopMs, message: "did not stop in time" }); } catch { /* killed below */ }
    const gone = p.gone;
    proc.kill();
    await gone; // the exit handler has run the dispose list
  }

  // ---- what a plugin may ask of the host (P7, P13) ----
  const deny = (what) => { throw new Error(`permission denied: ${what}`); };
  const projectsRead = (perms) => perms.projects === "read" || perms.projects === "write";
  function onRequest(p, m, a = {}) {
    const c = p.manifest.contributes, perms = p.manifest.permissions;
    switch (m) {
      case "reg": return register(p, a, c);
      case "unreg": { const it = p.reg.items.get(a.regId); if (it) { p.reg.items.delete(a.regId); drop(p, it); } return null; }
      case "log": log(p.id, ...(Array.isArray(a.args) ? a.args.map((x) => text(String(x), 500)) : [])); return null;
      case "ui.post": if (!topicsOf(c).length) deny("topic"); services.post?.(p.id, text(a.topic, 80), a.data); return null;
      case "ui.openTopic": {
        const t = topicsOf(c).find((x) => x.id === a?.topic);
        if (!t) throw new Error(`unknown topic "${text(a?.topic, 24)}"`);
        if (a.open !== undefined && !(typeof a.open === "string" && OPEN_ID.test(a.open))) throw new Error("open is 1 to 64 of A-Z a-z 0-9 _ . : -");
        services.openTopic?.({ id: p.id, topic: t.id, open: a.open });
        return null;
      }
      // The core Projects topic: its list (id null) or one project's page. Needs projects:"read", the same right that lets a plugin name a project id.
      case "ui.openProject": {
        if (!projectsRead(perms)) deny("projects");
        const id = a?.id ?? null;
        if (id !== null && !(typeof id === "string" && OPEN_ID.test(id))) throw new Error("project id is 1 to 64 of A-Z a-z 0-9 _ . : -");
        services.openProject?.(id);
        return null;
      }
      case "ui.setGlance": {
        if (!c.glance) deny("glance");
        const rows = cleanGlanceRows(a?.rows, { accounts: perms.accounts === "read" });
        if (p.reg.glance?.length !== rows.length) trace("glance", { plugin: p.id, rows: rows.length });
        p.reg.glance = rows; changed(); return null;
      }
      // docs/specs/minion-modules.md: fill a slot another module draws, for one subject (an account id for account.card). Empty rows clear it.
      case "ui.fill": {
        if (!(c.fills ?? []).includes(a?.slot)) deny("fills");
        if (a.slot === "account.card" && perms.accounts !== "read") deny("accounts"); // a filler names only subjects it can read (minion-modules.md)
        if (a.slot === "project.page" && !projectsRead(perms)) deny("projects");
        if (typeof a.subject !== "string" || !OPEN_ID.test(a.subject)) throw new Error("fill needs a subject id");
        const rows = cleanGlanceRows(a.rows).slice(0, 10);
        const m = p.reg.fills.get(a.slot) ?? new Map();
        if (rows.length) m.set(a.subject, rows); else m.delete(a.subject);
        p.reg.fills.set(a.slot, m);
        changed(); return null;
      }
      case "ui.setMenu": {
        if (!c.menu) deny("menu");
        const declared = new Set((c.commands ?? []).map((x) => x.id));
        p.reg.menu = (Array.isArray(a) ? a : []).filter((x) => declared.has(x?.command)).slice(0, MAX_MENU).map((x) => ({ command: x.command, title: text(x.title, 60), enabled: x.enabled !== false }));
        changed(); return null;
      }
      case "prefs.get": return prefsOf(p);
      case "store.get": return readJson(path.join(dataDirOf(p.id), "store.json"), {})[a.key] ?? null;
      case "store.set": { const f = path.join(dataDirOf(p.id), "store.json"); const s = readJson(f, {}); s[a.key] = a.value; writeJsonAtomic(f, s); return null; }
      case "notify": {
        if (perms.notify !== true) deny("notify");
        services.notify?.(p.id, { title: text(a.title, 80), body: text(a.body, 200), open: a.open === true });
        return null;
      }
      // docs/specs/minion-companion.md: the usage rows main worked out (levels, pace, window class). A plugin never imports core code to get them.
      case "usage.get": if (perms.usage !== "read") deny("usage"); return services.usage?.() ?? null;
      // docs/specs/minion-modules.md "Service": absent, off, slow and failing providers all answer null, so a caller never has to catch.
      case "services.call": if (!(perms.services ?? []).includes(a?.name)) deny("services"); return callService(a.name, a.args);
      // Is a provider running right now? Lets a caller tell "turned off" (say so) from "slow" (say nothing), which `call` deliberately cannot.
      case "services.has": if (!(perms.services ?? []).includes(a?.name)) deny("services"); return [...plugins.values()].some((q) => running(q) && q.enabled && q.reg.serviceNames.has(a.name));
      case "projects.list": if (!projectsRead(perms)) deny("projects"); return (services.projects?.() ?? []).map(({ lastBy, ...row }) => (perms.accounts === "read" && lastBy ? { ...row, lastBy } : row)); // lastBy (account id -> last-used ms, T-LAST-ACCOUNT) names accounts: only with accounts: "read"
      case "projects.add": {
        if (perms.projects !== "write") deny("projects");
        if (!services.projectsAdd) throw new Error("projects.add is not available");
        return services.projectsAdd(a);
      }
      case "ui.pickFolder": {
        if (perms.projects !== "write") deny("projects");
        if (!services.pickFolder) return null;
        return services.pickFolder(a);
      }
      case "accounts.list": if (perms.accounts !== "read") deny("accounts"); return services.accounts?.() ?? [];
      // E50 (BR9): a plugin that declared hub ops may ask the hub to open an https address in a browser profile's own window.
      case "hub.open": {
        // Opening tabs is its own consented permission (E50), not implied by declaring hub ops: a plugin without it cannot reach a browser. "drive" includes it.
        if (perms.tabs !== "open" && perms.tabs !== "drive") deny("tabs");
        if (typeof a?.profile !== "string" || typeof a?.url !== "string") throw new Error("hub.open needs a profile and an address");
        if (!services.linkOpen) throw new Error("opening tabs is not available");
        return services.linkOpen(a.profile, a.url);
      }
      // E80 S3a: driving a browser the operator handed over is a stronger consent than opening a tab (`tabs: "drive"`): one tool call down a profile's link
      // and its answer, and a line down the same link that waits for none (grantEnded, log).
      case "hub.ask": {
        if (perms.tabs !== "drive") deny("tabs");
        if (typeof a?.profile !== "string" || !a.msg || typeof a.msg !== "object") throw new Error("hub.ask needs a profile and a message");
        if (!services.linkAsk) throw new Error("asking the browser is not available");
        // A refusal is returned as a value, not thrown: the rpc would flatten it to a message, and the plugin needs to know whether the browser said it (it logs its own refusals only).
        return Promise.resolve().then(() => services.linkAsk(a.profile, a.msg)).then((result) => ({ ok: true, result }), (e) => ({ ok: false, error: String(e?.message ?? e).slice(0, 300), fromBrowser: e?.fromBrowser === true }));
      }
      case "hub.push": {
        if (perms.tabs !== "drive") deny("tabs");
        if (typeof a?.profile !== "string" || !a.msg || typeof a.msg !== "object") throw new Error("hub.push needs a profile and a message");
        return services.linkPush ? services.linkPush(a.profile, a.msg) === true : false;
      }
      case "exec": return execFor(p, a, perms);
      case "exec.kill": p.reg.execs.get(a.execId)?.kill(a.signal === "SIGKILL" ? "SIGKILL" : "SIGTERM"); return null;
      // Core: AG5 working pids from the host's one list (liveChanged). No permissions.services; empty while unknown.
      case "live.workingPids": return liveWorkingPids();
      default: throw new Error(`unknown call ${m}`);
    }
  }

  function register(p, { type, key, regId }, c) {
    if (typeof key !== "string" || !Number.isInteger(regId)) throw new Error("bad registration");
    const it = { type, key };
    switch (type) {
      case "on": p.reg.subs.add(key); break;
      case "handle": if (!topicsOf(c).length) deny("topic"); p.reg.handles.add(key); break;
      case "command": if (!(c.commands ?? []).some((x) => x.id === key)) deny("commands"); p.reg.commands.add(key); break;
      case "hubRecord": if (!kindsOf(p).includes(key)) deny("hubKinds"); p.reg.recordKinds.add(key); break;
      case "hubAnswer": if (!kindsOf(p).includes(key)) deny("hubKinds"); p.reg.answerKinds.add(key); break;
      case "hubOp": if (!opsOf(p).includes(key)) deny("hubOps"); p.reg.opNames.add(key); break;
      case "service": if (!(c.services ?? []).some((x) => x.name === key)) deny("services"); p.reg.serviceNames.add(key); break;
      default: throw new Error(`unknown registration ${type}`);
    }
    p.reg.items.set(regId, it);
    return null;
  }
  function drop(p, it) {
    const set = { on: p.reg.subs, handle: p.reg.handles, command: p.reg.commands, hubRecord: p.reg.recordKinds, hubAnswer: p.reg.answerKinds, hubOp: p.reg.opNames, service: p.reg.serviceNames }[it.type];
    set?.delete(it.key);
  }

  function execFor(p, { cmd, args = [], opts = {} }, perms) {
    const ok = typeof cmd === "string" && ((perms.exec ?? []).includes(cmd) || (perms.processes === "read" && (cmd === "ps" || cmd === "lsof")));
    if (!ok) deny("exec");
    if (!Array.isArray(args) || !args.every((x) => typeof x === "string")) throw new Error("exec args are a list of strings");
    if (!services.spawn) throw new Error("exec is not available");
    const execId = crypto.randomBytes(6).toString("hex");
    const child = services.spawn(cmd, args, { cwd: typeof opts.cwd === "string" ? opts.cwd : undefined, env: opts.env && typeof opts.env === "object" ? opts.env : undefined, timeoutMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : undefined });
    p.reg.execs.set(execId, child);
    const send = (d) => { try { p.rpc?.notify("exec", { execId, ...d }); } catch { /* the channel is gone */ } };
    child.onOutput((stream, data) => send({ stream, data }));
    child.onExit((code, signal) => { p.reg.execs.delete(execId); send({ exit: { code, signal } }); });
    return { execId, pid: child.pid };
  }

  function emit(p, event, data) { if (p.rpc && p.reg.subs.has(event)) { try { p.rpc.notify(event, data); } catch { /* channel closing */ } } }

  // ---- preferences (the form is drawn by app.html from the manifest) ----
  const prefsFile = (id) => path.join(dataRoot, id, "prefs.json");
  function prefsOf(p) {
    const stored = readJson(prefsFile(p.id), {});
    const out = {};
    for (const d of p.manifest.contributes.preferences ?? []) out[d.id] = cleanPref(d, stored[d.id]) ?? d.default ?? null;
    return out;
  }

  // ---- the public surface ----
  function discoverAll() {
    clearAll();
    shadowed = [];
    plugins = discover();
    for (const p of plugins.values()) reconcile(p);
    saveState();
  }
  function clearAll() { for (const p of plugins.values()) { clearTimer(p.restartTimer); unregisterKinds(p); } }

  function enabledStart(p) {
    if (!p.ok || !p.enabled) return;
    registerKinds(p);
    p.status = "idle";
    if (wants(p, "onStartup")) startProc(p).catch(() => {});
  }

  async function start() {
    started = true;
    state = readJson(stateFile, {});
    discoverAll();
    for (const p of plugins.values()) enabledStart(p);
    changed();
  }

  async function stopAll() {
    await Promise.all([...plugins.values()].map((p) => stopProc(p)));
  }
  async function reload() { await stopAll(); await start(); }

  const get = (id) => { const p = plugins.get(id); if (!p) throw new Error(`no plugin "${id}"`); return p; };

  async function enable(id, { consent = false } = {}) {
    const p = get(id);
    if (!p.ok) throw new Error(`cannot enable: ${p.invalid}`);
    const h = permsHash(p.manifest.permissions);
    if (state[id]?.permsHash !== h && consent !== true) {
      throw Object.assign(new Error("consent required"), { needsConsent: true, permissions: describePermissions(p.manifest.permissions) });
    }
    state[id] = { ...state[id], version: p.manifest.version, permsHash: h, perms: p.manifest.permissions, enabled: true };
    saveState();
    p.enabled = true; p.needsConsent = false; p.reason = ""; p.exits = [];
    enabledStart(p);
    changed();
  }

  async function disable(id) {
    const p = get(id);
    if (state[id]) { state[id].enabled = false; saveState(); }
    p.enabled = false;
    unregisterKinds(p);
    await stopProc(p);
    p.status = p.ok ? "disabled" : "invalid";
    changed();
  }

  async function restart(id) {
    const p = get(id);
    if (!p.enabled) throw new Error("the plugin is not enabled");
    await stopProc(p);
    p.exits = []; p.reason = "";
    enabledStart(p);
    changed();
  }

  // The operator's "Remove data" button: the data folder only, never the code (P6).
  async function removeData(id) {
    const p = get(id);
    if (p.proc) throw new Error("turn the plugin off before removing its data");
    fs.rmSync(path.join(dataRoot, p.id), { recursive: true, force: true });
  }

  // Activation (Lifecycle 4): a declared event starts an idle plugin and resolves when it is ready.
  async function activate(id, ev) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled || !wants(p, ev)) return false;
    if (p.status === "stopped" || p.status === "restarting") return false;
    await startProc(p);
    return true;
  }
  const running = (p) => p.status === "running" && p.rpc;

  function setPrefs(id, values) {
    const p = get(id);
    const defs = p.manifest.contributes.preferences ?? [];
    const cur = readJson(prefsFile(id), {});
    for (const d of defs) if (values && d.id in values) { const v = cleanPref(d, values[d.id]); if (v !== undefined) cur[d.id] = v; }
    dataDirOf(id);
    writeJsonAtomic(prefsFile(id), cur);
    emit(p, "prefs", prefsOf(p));
    try { services.prefsChanged?.(id, prefsOf(p)); } catch { /* a page listener must not break the host */ }
    changed();
  }

  // A plugin's own page reads and changes ITS preferences (2026-12-15). The id is the sender's, decided in main; the value goes through the same cleanPref
  // as the host form, but a bad value or an id the manifest does not list is refused here, where the form would have dropped it silently.
  function pagePrefs(id) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled) throw new Error("that plugin is off");
    return { values: prefsOf(p), preferences: p.manifest.contributes.preferences ?? [] };
  }
  function pageSetPref(id, prefId, value) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled) throw new Error("that plugin is off");
    const d = (p.manifest.contributes.preferences ?? []).find((x) => x.id === prefId);
    if (!d) throw new Error(`the plugin has no preference "${text(prefId, 40)}"`);
    const v = cleanPref(d, value);
    if (v === undefined) throw new Error(`that is not a valid value for "${d.id}"`);
    setPrefs(id, { [d.id]: v });
    return prefsOf(p);
  }

  // The host's one working-now list (tray/live.mjs, docs/specs/minion-live.md): main hands each round here. The working pids answer
  // live.workingPids (the scheduler's busy-skip) whether or not Activity is on; the rows go as `live` to plugins that may read processes (Activity draws them).
  let liveSnap = { status: "unknown", rows: [], list: [], at: 0 };
  function liveChanged(s) {
    liveSnap = s ?? liveSnap;
    for (const p of plugins.values()) if (p.manifest?.permissions.processes === "read") emit(p, "live", liveSnap);
  }
  const liveWorkingPids = () => (liveSnap.status === "ok" ? (liveSnap.list ?? []).map((w) => w.pid).filter(Number.isFinite) : []);

  // P9: a page's call. 10 s and an error, never an unbounded wait.
  async function callPlugin(id, method, args) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled) throw new Error("that plugin is off");
    if (!running(p)) await activate(id, "onPageOpen").catch(() => {});
    if (!running(p)) throw new Error("the plugin is not running");
    if (!p.reg.handles.has(method)) throw new Error(`the plugin has no "${text(method, 40)}"`);
    // docs/specs/minion-live.md: a plugin that reads processes is a view of the host's one working-now round and runs none of its own, so its
    // page's refresh is that round now (tray/live.mjs poke; one in flight is shared). The round's `live` event is sent before this call.
    if (method === "refresh" && p.manifest?.permissions.processes === "read") await (async () => services.livePoke?.())().catch(() => {});
    return p.rpc.call("handle", { method, args });
  }

  async function runCommand(id, command) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled) return;
    if (!running(p)) await activate(id, `onCommand:${command}`).catch(() => {});
    if (!running(p) || !p.reg.commands.has(command)) return;
    try { await p.rpc.call("command", { id: command }); } catch (e) { log(id, `command ${command}:`, e.message); }
  }

  // The hub's calls (P12, BR7). A record for an idle plugin that declared onHubRecord:<kind> starts it first.
  async function onRecord(id, kind, stored) {
    const p = plugins.get(id);
    if (!p || !p.ok || !p.enabled) return false;
    if (!running(p)) await activate(id, `onHubRecord:${kind}`).catch(() => {});
    if (!running(p) || !p.reg.recordKinds.has(kind)) return false;
    try { await p.rpc.call("record", { kind, stored }); return true; } catch (e) { log(id, `record ${kind}:`, e.message); return false; }
  }
  async function answer(id, kind, args) {
    const p = plugins.get(id);
    if (!p || !running(p) || !p.reg.answerKinds.has(kind)) return [];
    try { const r = await p.rpc.call("answer", { kind, args }, { timeoutMs: T.answerMs, message: "did not answer in time" }); return Array.isArray(r) ? r : []; } catch { return []; }
  }

  // E50 (BR9, BR11): the hub's call to a plugin's declared op. The answer is an object; 8 s is the whole budget (the browser link inside it waits 5).
  async function op(id, name, args, { src, cwd, pid } = {}) {
    const p = plugins.get(id);
    if (!p || !running(p) || !p.reg.opNames.has(name)) throw new Error(`the ${p?.manifest?.title ?? id} plugin is not running`);
    const r = await p.rpc.call("op", { name, args, src, cwd, pid }, { timeoutMs: T.opSlowMs[name] ?? T.opMs, message: "the plugin did not answer in time" });
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("the plugin gave no answer");
    return r;
  }

  // The first plugin-to-plugin link (docs/specs/minion-modules.md): whichever running, enabled plugin declared `name` answers it, never found by id.
  // The caller's answer is an object or null: a missing provider, a timeout, an error and an oversized answer are the same null.
  const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  async function callService(name, args) {
    for (const p of plugins.values()) {
      if (!running(p) || !p.enabled || !p.reg.serviceNames.has(name)) continue;
      const decl = (p.manifest.contributes.services ?? []).find((x) => x.name === name);
      try {
        const r = await p.rpc.call("service", { name, args: isPlain(args) ? args : null }, { timeoutMs: decl?.timeout ?? SERVICE_TIMEOUT.default, message: "the service did not answer in time" });
        return isPlain(r) && JSON.stringify(r).length <= 256 * 1024 ? r : null;
      } catch { return null; }
    }
    return null;
  }

  // Host-level has: same predicate as RPC services.has, without a plugin permission check — the hub is the host.
  function hasService(name) {
    return [...plugins.values()].some((q) => running(q) && q.enabled && q.reg.serviceNames.has(name));
  }

  // Main tells plugins that hold `usage: "read"` when a round finished; the data itself is asked for (usage.get) or carried here.
  function usageChanged(snapshot) {
    for (const p of plugins.values()) if (p.manifest?.permissions.usage === "read") emit(p, "usage.changed", snapshot);
  }

  // Power and window events (Lifecycle, events table). Only running plugins that subscribed hear them.
  const broadcast = (ev) => { for (const p of plugins.values()) emit(p, ev); };
  async function glanceOpened() { await Promise.all([...plugins.values()].map((p) => activate(p.id, "onGlanceOpen").catch(() => {}))); broadcast("glanceOpen"); }
  const glanceClosed = () => broadcast("glanceClose");
  async function pageOpened(id) { await activate(id, "onPageOpen").catch(() => {}); emit(plugins.get(id), "pageOpen"); }
  const pageClosed = (id) => { const p = plugins.get(id); if (p) emit(p, "pageClose"); };

  // Contributions the host draws (P11). Static manifest items show while the plugin is enabled and not stopped; ui.setMenu replaces them while it runs.
  const live = (p) => p.ok && p.enabled && (p.status === "idle" || p.status === "starting" || p.status === "running");
  function menuItems() {
    const out = [];
    for (const p of plugins.values()) {
      if (!live(p)) continue;
      const items = p.reg.menu ?? (p.manifest.contributes.menu ?? []).map((x) => ({ command: x.command, title: x.title, enabled: true }));
      for (const x of items.slice(0, MAX_MENU)) out.push({ plugin: p.id, ...x });
    }
    return out;
  }
  // The popover's tabs (opt-in, 2026-12-13): a plugin is offered there only while the operator turned "Show in popover" on for it.
  // Stored beside consent in plugins.json (state[id].showInPopover), so it survives restarts and rides the same atomic save.
  function setShowInPopover(id, on) {
    const p = get(id);
    if (!p.manifest?.contributes.glance) throw new Error("that plugin has nothing to show in the popover");
    state[id] = { ...(state[id] ?? { permsHash: null, enabled: false }), showInPopover: on === true };
    saveState();
    changed();
  }
  // What fills a slot for a subject: running, enabled plugins only (a stopped plugin's fills went with its reg, P5). Owners draw this or nothing.
  function filled(slot, subject) {
    const out = [];
    for (const p of plugins.values()) {
      const rows = live(p) ? p.reg.fills?.get(slot)?.get(subject) : null;
      if (rows?.length) out.push({ plugin: p.id, title: text(p.manifest.contributes.glance?.title || p.manifest.title, 60), rows });
    }
    return out;
  }
  function sections() {
    const out = [];
    for (const p of plugins.values()) if (live(p) && state[p.id]?.showInPopover === true && p.reg.glance?.length) out.push({ plugin: p.id, title: text(p.manifest.contributes.glance?.title || p.manifest.title, 60), rows: p.reg.glance });
    return out;
  }

  function iconOf(p, t) {
    const f = t?.icon;
    if (!f) return "";
    try { return safeIconShapes(fs.readFileSync(path.resolve(p.dir, f), "utf8")); } catch { return ""; }
  }
  function describe(p) {
    const m = p.manifest;
    const ts = topicsOf(m?.contributes);
    const status = p.needsConsent ? "disabled" : p.status;
    return {
      id: p.id, bundled: p.bundled, source: state[p.id]?.source ?? (p.bundled ? { kind: "bundled" } : { kind: "folder" }), title: m?.title ?? p.id, description: m?.description ?? "", version: m?.version ?? "",
      status, reason: p.needsConsent || p.status !== "disabled" ? p.reason : "", enabled: p.enabled, needsConsent: !!p.needsConsent,
      permissions: m ? describePermissions(m.permissions) : [], tools: m?.tools ?? [],
      topics: ts.map((t) => ({ id: t.id, label: t.label, color: /^#[0-9a-f]{6}$/i.test(t.color ?? "") ? t.color : "#8e8e93", icon: iconOf(p, t), page: !!t.page, prefs: t.prefs, ownHeader: t.header === "own", sidebar: t.sidebar !== false, ...(t.parent ? { parent: t.parent } : {}) })),
      preferences: m?.contributes.preferences ?? [], prefs: m && p.enabled ? prefsOf(p) : {},
      glance: m?.contributes.glance ? { title: m.contributes.glance.title ?? "", topic: m.contributes.glance.topic ?? ts[0]?.id ?? "" } : null, showInPopover: state[p.id]?.showInPopover === true,
    };
  }
  const list = () => [...[...plugins.values()].map(describe), ...shadowed.map((s) => ({ id: s.id, bundled: false, title: s.id, description: "", version: s.manifest?.version ?? "", status: "shadowed", reason: s.reason, enabled: false, needsConsent: false, permissions: [], tools: [], topics: [], preferences: [], prefs: {} }))];

  // "Add plugin…" (v1: a local folder only). The copy is install.mjs; the source is recorded beside the consent state so a catalog
  // install ({kind: "catalog", version, sha256}) fits the same entry later.
  async function install(srcDir, source = { kind: "folder" }) {
    await stopAll();
    const r = installFromDir(srcDir, { dir: userDir, bundledIds: [...plugins.values()].filter((p) => p.bundled).map((p) => p.id) });
    if (r.error) { await start(); throw new Error(r.error); }
    state[r.id] = { ...(state[r.id] ?? { permsHash: null, enabled: false }), version: r.version, source };
    saveState();
    await start();
    return r.id;
  }

  return {
    start, stop: stopAll, reload, list, enable, disable, restart, removeData, setPrefs, setShowInPopover, install,
    callPlugin, pagePrefs, pageSetPref, runCommand, onRecord, answer, op, callService, hasService, usageChanged, liveChanged, activate, pageOpened, pageClosed, glanceOpened, glanceClosed,
    sleep: () => broadcast("sleep"), wake: () => broadcast("wake"),
    glanceTopic: (id) => { const p = plugins.get(id); return p?.ok && p.enabled ? p.manifest.contributes.glance?.topic ?? topicsOf(p.manifest.contributes)[0]?.id ?? null : null; },
    menuItems, sections, filled, topicsOf: (id) => { const p = plugins.get(id); return p?.ok && p.enabled ? topicsOf(p.manifest.contributes) : []; },
    pageFile: (id, rel) => { const p = plugins.get(id); return p?.ok && p.enabled ? path.resolve(p.dir, rel) : null; },
    // where a plugin lives, even when it is off: the tools row may reveal a path inside it
    dirOf: (id) => plugins.get(id)?.dir ?? null,
    pluginDir: (id) => { const p = plugins.get(id); return p?.ok && p.enabled ? p.dir : null; },
    // A topic's colour and icon shapes, as describe() gives the sidebar (protocol.mjs serves them as the topic's icon).
    topicIcon: (id, tid) => { const p = plugins.get(id); if (!p?.ok || !p.enabled) return null; const t = topicsOf(p.manifest?.contributes).find((x) => x.id === tid); return t ? { color: t.color, shapes: iconOf(p, t) } : null; },
    isStarted: () => started,
    // exposed for tests: how many registrations of each kind a plugin currently holds
    _reg: (id) => plugins.get(id)?.reg,
  };
}
