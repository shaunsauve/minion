// E39 slice B (docs/specs/minion-hub.md H2, H3): what the app does with one request line from the socket.
// Reads are hub/ops.mjs with the refresher's held answers (live:true); the one write op goes through records.mjs.
// E50 (docs/specs/minion-plugins.md BR9-BR11): plus the ops a plugin declares (`contributes.hubOps`, answered by its hub.op handlers) and the
// standing links browsers keep open (`link`), down which the hub sends "open this address" and waits for the answer.
// E80 S1 (docs/specs/agent-proxy.md): the same link carries the side panel's requests up (`panel`, answered by the Browser plugin's browser_panel op)
// and pane frames down. The hub keeps the beat for a watched pane; the plugin says, each beat, whether the text changed.
// E80 S3a (docs/specs/agent-proxy.md): `browser_act`, the one op that carries the browser tools, reaches the Browser plugin with the caller's pid in ctx
// (the plugin binds it to a tmux session); `links.ask` is the 20 s tool call down a profile's link and its answer.
// See also:
//   tray/hub/socket.mjs - the unix socket and NDJSON framing that calls handle().
//   tray/hub/records.mjs - validation, rate limits and the append.
//   tray/hub/host.mjs - the native host that opens the link for a browser profile.
import { call } from "./ops.mjs";

const SRC = /^(mcp|ext):[a-z0-9._-]{1,40}$/;
const READS = new Set(["usage", "history", "repos", "whoami", "records", "activity", "events"]);
// The relay may lend its own login hints for whoami and nothing else from its environment.
const ENV_HINTS = ["CLAUDE_CONFIG_DIR", "CODEX_HOME"];

const OP_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const BUILT_IN = new Set(["ping", "write", "link", "panel", ...READS]);
// E80: the op the side panel's requests are answered by. Declared by the Browser plugin, called only by this hub for a linked browser, never by an agent.
const PANEL_OP = "browser_panel";
// S1 and S2 know these requests; each is checked here, before the plugin hears it, so the plugin's tmux argv never comes from an unchecked frame.
const PANEL_REQS = {
  sessions: () => true,
  resend: () => true,
  clis: () => true,
  start: (a) => typeof a.cli === "string" && a.cli.length <= 20 && typeof a.project === "string" && a.project.length >= 1 && a.project.length <= 1024 && (a.account === undefined || a.account === null || (typeof a.account === "string" && a.account.length <= 100)) && (a.windowId === undefined || (Number.isInteger(a.windowId) && a.windowId >= 0)) && (a.allowScripts === undefined || typeof a.allowScripts === "boolean"),
  keys: (a) => typeof a.sessionId === "string" && a.sessionId.length <= 20 && ((typeof a.text === "string" && a.text.length >= 1 && a.text.length <= 4000 && a.key === undefined) || (typeof a.key === "string" && a.key.length <= 12 && a.text === undefined)),
  attach: (a) => typeof a.sessionId === "string" && a.sessionId.length <= 20 && Number.isInteger(a.windowId) && a.windowId >= 0 && (a.move === undefined || typeof a.move === "boolean"),
  stop: (a) => typeof a.grantId === "string" && a.grantId.length <= 20 && (a.reason === undefined || ["stop", "panel", "window", "cancel"].includes(a.reason)),
  view: (a) => (a.sessionId === null || (typeof a.sessionId === "string" && a.sessionId.length <= 20)) && (a.visible === undefined || typeof a.visible === "boolean"),
};
const TOOL_MS = 20_000;
const LINK_LINE = 1_572_864; // 1.5 MB: a 1 MB answer plus its envelope
const MAX_TOOL_ANSWER = 1_048_576; // AP12: a reply is at most 1 MB on the wire
const MAX_PANEL_ANSWER = 60_000; // an answer to the extension is at most this many characters; the host re-checks it
const FRAME_FIELDS = (r) => (r.ended === true ? { ended: true } : { cols: r.cols, rows: r.rows, text: r.text });
const PROFILE_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;
const refusal = (message) => Object.assign(new Error(message), { refusal: true });
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// BR11: the op names plugins declared, each owned by one plugin. `call(plugin, name, args, {src, cwd?})` asks that plugin; whatever it says is for the caller.
export function createOpTable({ call: ask = async () => { throw new Error("no plugin host"); } } = {}) {
  const owners = new Map();
  return {
    register(name, plugin) {
      if (typeof name !== "string" || !OP_NAME.test(name) || BUILT_IN.has(name)) throw new Error(`"${String(name).slice(0, 40)}" is not a name a plugin may give an op`);
      if (owners.has(name) && owners.get(name) !== plugin) throw new Error(`op ${name} belongs to another plugin`);
      owners.set(name, plugin);
    },
    unregister(name, plugin) { if (owners.get(name) === plugin) owners.delete(name); },
    owner: (name) => owners.get(name),
    async call(name, args, ctx) {
      const plugin = owners.get(name);
      try { return { plugin, result: await ask(plugin, name, args, ctx) }; } catch (e) { throw refusal(String(e?.message ?? e).slice(0, 300)); }
    },
  };
}

// BR9: the live downstream link per profile. One connection each; the first live link wins and a second is refused (T-HUB-LINK, L1). Nothing is queued: no link, no open.
export function createBrowserLinks({ setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = 5000 } = {}) {
  const byProfile = new Map(); // profile id -> {conn, pending: Map(reqId -> {resolve, reject, timer})}
  const byConn = new Map();    // conn -> profile id
  let next = 1;
  function failAll(entry, message) {
    for (const [, p] of entry.pending) { clearTimer(p.timer); p.reject(refusal(p.tool ? "The browser did not answer." : message)); }
    entry.pending.clear();
  }
  return {
    // true when conn now holds the profile (a repeat on the same conn changes nothing); false when another live conn holds it or conn holds another profile.
    attach(profile, conn) {
      const old = byProfile.get(profile);
      if (old) return old.conn === conn;
      if (byConn.has(conn)) return false;
      byProfile.set(profile, { conn, pending: new Map() });
      byConn.set(conn, profile);
      return true;
    },
    detach(conn) {
      const profile = byConn.get(conn);
      if (profile === undefined) return;
      byConn.delete(conn);
      const entry = byProfile.get(profile);
      if (entry?.conn === conn) { byProfile.delete(profile); failAll(entry, "the browser did not answer"); }
    },
    owns: (conn) => byConn.has(conn),
    profileOf: (conn) => byConn.get(conn),
    // E80: a line down a profile's link that waits for no answer (a pane frame).
    push(profile, obj) {
      const entry = byProfile.get(profile);
      if (!entry || entry.conn.destroyed) return false;
      try { entry.conn.write(JSON.stringify(obj) + "\n"); return true; } catch { return false; }
    },
    connected: (profile) => byProfile.has(profile),
    // A reply line from the browser. Only the fields we know are read. An open's words never reach the agent; a tool's refusal is a sentence the
    // extension wrote for the agent (fromBrowser, so the plugin does not log it a second time) and a tool's result goes to the plugin to be bounded.
    reply(conn, msg) {
      const entry = byProfile.get(byConn.get(conn));
      const p = entry?.pending.get(msg.reqId);
      if (!p) return;
      entry.pending.delete(msg.reqId);
      clearTimer(p.timer);
      if (p.tool) {
        if (msg.ok === true && isObj(msg.result)) p.resolve(msg.result);
        else if (msg.ok === true) p.reject(refusal("The browser sent an answer Minion could not read."));
        else p.reject(Object.assign(refusal(typeof msg.error === "string" && msg.error ? msg.error.slice(0, 300) : "The browser could not do that."), { fromBrowser: true }));
        return;
      }
      if (msg.ok === true && Number.isInteger(msg.tabId) && Number.isInteger(msg.windowId)) p.resolve({ tabId: msg.tabId, windowId: msg.windowId });
      else p.reject(refusal("the browser could not open the tab"));
    },
    // E80 S3a: one tool call down the profile's link, answered within 20 s. Only a `tool` message of known fields is sent; a result over 1 MB is refused here too.
    ask(profile, msg) {
      const id = String(profile).replace(/^profile:/, "");
      if (!isObj(msg) || msg.op !== "tool" || typeof msg.grantId !== "string" || msg.grantId.length > 20 || typeof msg.tool !== "string" || !/^[a-z_]{1,32}$/.test(msg.tool) || !isObj(msg.args)) return Promise.reject(refusal("That is not a tool call."));
      const entry = byProfile.get(id);
      if (!entry || entry.conn.destroyed) return Promise.reject(refusal("That profile is not connected."));
      const reqId = `r${next++}`;
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => { entry.pending.delete(reqId); reject(refusal("The browser did not answer.")); }, TOOL_MS);
        const fit = (v) => { if (JSON.stringify(v).length > MAX_TOOL_ANSWER) throw refusal("The browser's answer was too large."); return v; };
        entry.pending.set(reqId, { tool: true, timer, reject, resolve: (v) => { try { resolve(fit(v)); } catch (e) { reject(e); } } });
        try { entry.conn.write(JSON.stringify({ op: "tool", reqId, grantId: msg.grantId, tool: msg.tool, args: msg.args }) + "\n"); } catch { entry.pending.delete(reqId); clearTimer(timer); reject(refusal("That profile is not connected.")); }
      });
    },
    open(profile, url) {
      const id = String(profile).replace(/^profile:/, "");
      if (typeof url !== "string" || url.length > 2000 || !/^https:\/\//i.test(url)) return Promise.reject(refusal("an https: address of at most 2,000 characters"));
      const entry = byProfile.get(id);
      if (!entry || entry.conn.destroyed) return Promise.reject(refusal("that profile is not connected"));
      const reqId = `r${next++}`;
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => { entry.pending.delete(reqId); reject(refusal("the browser did not answer")); }, timeoutMs);
        entry.pending.set(reqId, { resolve, reject, timer });
        try { entry.conn.write(JSON.stringify({ op: "open", reqId, url }) + "\n"); } catch { entry.pending.delete(reqId); clearTimer(timer); reject(refusal("that profile is not connected")); }
      });
    },
  };
}

const SCHEDULE_OPS = new Set(["schedule_list", "schedule_preview", "schedule_add", "schedule_update", "schedule_remove"]);

export function createHub({ records, live, env = {}, now = Date.now, levels, ops, links, services, userData, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const watching = new Map(); // profile -> {timer, src}: the panes a panel is watching, one per browser profile
  async function dispatch({ op, args, src, env: relayEnv, cwd: reqCwd }, conn) {
    if (op === "ping") return { pong: true };
    if (typeof src !== "string" || !SRC.test(src)) throw refusal("Refused: unknown source.");
    if (op === "write") return records.write(src, args);
    if (op === "link") {
      const id = typeof args?.profile === "string" ? args.profile.replace(/^profile:/, "") : "";
      if (!links || !conn) throw refusal("Refused: no link here.");
      if (!src.startsWith("ext:") || !PROFILE_ID.test(id)) throw refusal("Refused: a link is a browser extension's profile.");
      // L1, L2: the first live link wins. A second conn for the profile is refused and the live link, its pending opens, watch and grants are left alone.
      const mine = links.profileOf(conn);
      if (mine !== undefined && mine !== id) throw refusal("Refused: one link is one profile.");
      if (!links.attach(id, conn)) throw refusal("Refused: that browser profile is already linked.");
      return { linked: true };
    }
    if (op === "panel") return panel(args, src, conn);
    if (ops?.owner(op) !== undefined) {
      if (op === PANEL_OP) throw refusal("Refused: that op is for the browser's side panel.");
      const sched = SCHEDULE_OPS.has(op);
      if (!src.startsWith("mcp:")) throw refusal(sched ? "Refused: schedules are managed from an agent's MCP door." : "Refused: that op is for agents.");
      // The schedule ops never use the caller's pid, so a pid argument is an unknown field there (the engine's own sentence).
      if (sched && isObj(args) && "pid" in args) throw refusal("Refused: unknown field pid.");
      const cwd = typeof reqCwd === "string" ? reqCwd : (isObj(args) && typeof args.cwd === "string" ? args.cwd : undefined);
      // The caller's own pid (the relay's, or the `minion browser` command's) goes to the plugin as ctx.pid and not as an argument it could mistake for its own.
      const { pid: argPid, ...plain } = isObj(args) ? args : {};
      const pid = Number.isInteger(argPid) && argPid > 1 ? argPid : undefined;
      const ctx = { src, ...(cwd ? { cwd } : {}), ...(pid ? { pid } : {}) };
      const { plugin, result } = await ops.call(op, plain, ctx);
      return { src: `plugin:${plugin}`, kind: op, untrusted: true, p: result }; // H8: reported by another process, so data
    }
    if (!READS.has(op)) throw Object.assign(new Error(`unknown op: ${String(op).slice(0, 40)}`), { refusal: true });
    const ctx = { live, now: now(), levels: levels?.(), answer: records.answer, services, userData, env };
    if (op === "whoami") {
      const hints = Object.fromEntries(ENV_HINTS.filter((k) => typeof relayEnv?.[k] === "string").map((k) => [k, relayEnv[k]]));
      ctx.env = { ...env, ...hints };
    }
    return call(op, args, ctx);
  }

  // ---- E80 S1: the side panel ----
  const askPanel = (req, args, profile, src) => ops.call(PANEL_OP, { req, args, profile }, { src }).then((r) => r.result);

  function stopWatch(profile) {
    const w = watching.get(profile);
    if (w) { clearTimer(w.timer); watching.delete(profile); }
  }
  // One beat after another (never two at once): ask the plugin for a frame, send it down if there is one, then wait the interval again.
  function startWatch(profile, ms, src) {
    stopWatch(profile);
    if (!Number.isInteger(ms) || ms < 100 || ms > 5000) return;
    const w = { timer: null };
    watching.set(profile, w);
    const beat = async () => {
      try {
        const f = await askPanel("frame", {}, profile, src);
        if (!f || typeof f.sessionId !== "string" || f.sessionId.length > 20) return;
        // A frame the plugin counted as sent but this hub will not send: have the plugin send the screen again (the next beat, if the watch is still ours).
        const dropped = () => { askPanel("resend", {}, profile, src).catch(() => {}); };
        if (watching.get(profile) !== w) { dropped(); return; }
        const body = FRAME_FIELDS(f);
        if (!body.ended && !(Number.isInteger(body.cols) && Number.isInteger(body.rows) && typeof body.text === "string" && body.text.length <= MAX_PANEL_ANSWER)) { dropped(); return; }
        if (!links.push(profile, { op: "pane", sessionId: f.sessionId, ...body })) dropped();
        if (body.ended) stopWatch(profile);
      } catch { /* the next beat asks again */ }
      finally { if (watching.get(profile) === w) w.timer = setTimer(beat, ms); }
    };
    w.timer = setTimer(beat, ms);
  }
  async function panel(args, src, conn) {
    const profile = conn ? links?.profileOf(conn) : undefined;
    if (!profile || !src.startsWith("ext:")) throw refusal("Refused: a panel request comes over a browser's link.");
    if (ops?.owner(PANEL_OP) === undefined) throw refusal("Minion's Browser plugin is off, so the side panel has nothing to show.");
    const req = isObj(args) ? args.req : undefined;
    const a = isObj(args?.args) ? args.args : {};
    if (typeof req !== "string" || !Object.hasOwn(PANEL_REQS, req)) throw refusal("That request is not available in this version.");
    if (!PANEL_REQS[req](a)) throw refusal("That request is not well formed.");
    const result = await askPanel(req, a, profile, src);
    if (JSON.stringify(result ?? null).length > MAX_PANEL_ANSWER) throw refusal("The answer was too large to send to the browser.");
    if (req === "view") startWatch(profile, result?.intervalMs, src);
    return result ?? null;
  }

  // Refusals and bad arguments carry sentences meant for the caller; anything else is logged here and answered plainly.
  async function handle(req, conn) {
    const id = req.id ?? null;
    // A line from a linked browser that answers an open: it resolves the waiting call and gets no reply of its own.
    if (conn && links?.owns(conn) && req.op === undefined && req.reqId !== undefined) { links.reply(conn, req); return null; }
    try {
      return { id, ok: true, result: await dispatch(req, conn) };
    } catch (e) {
      if (e?.refusal || e?.badArgs) return { id, ok: false, error: e.message };
      console.error("minion hub:", e?.stack ?? e);
      return { id, ok: false, error: "Minion could not do that." };
    }
  }

  return {
    handle,
    // The longest line a connection may send: a browser's link carries a tool answer of up to 1 MB (AP12) and every other connection stays at the socket's 64 KB.
    // undefined asks socket.mjs for its own default. Wiring this into claimHub is socket.mjs's and main.mjs's part (E80 S3a, pending approval).
    lineLimit: (conn) => (links?.owns(conn) ? LINK_LINE : undefined),
    closed(conn) {
      const profile = links?.profileOf(conn);
      if (profile && watching.has(profile)) {
        stopWatch(profile); // the panel's port is gone: stop looking, and let the plugin forget (the session itself is untouched)
        askPanel("view", { sessionId: null }, profile, "ext:hub").catch(() => {});
      }
      // AP5: the browser's link dropping ends every grant on it. Asked before detach so in-flight tool calls fail "did not answer" and the plugin answers them "taken back".
      if (profile && ops?.owner(PANEL_OP) !== undefined) askPanel("linkDown", {}, profile, "ext:hub").catch(() => {});
      links?.detach(conn);
    },
  };
}
