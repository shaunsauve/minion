// E39 slice B (docs/specs/minion-hub.md H2, H3): what the app does with one request line from the socket.
// Reads are hub/ops.mjs with the refresher's held answers (live:true); the one write op goes through records.mjs.
// E50 (docs/specs/minion-plugins.md BR9-BR11): plus the ops a plugin declares (`contributes.hubOps`, answered by its hub.op handlers) and the
// standing links browsers keep open (`link`), down which the hub sends "open this address" and waits for the answer.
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
const BUILT_IN = new Set(["ping", "write", "link", ...READS]);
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

// BR9: the live downstream link per profile. One connection each; a newer one replaces the older. Nothing is queued: no link, no open.
export function createBrowserLinks({ setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = 5000 } = {}) {
  const byProfile = new Map(); // profile id -> {conn, pending: Map(reqId -> {resolve, reject, timer})}
  const byConn = new Map();    // conn -> profile id
  let next = 1;
  function failAll(entry, message) {
    for (const [, p] of entry.pending) { clearTimer(p.timer); p.reject(refusal(message)); }
    entry.pending.clear();
  }
  return {
    attach(profile, conn) {
      const old = byProfile.get(profile);
      const entry = { conn, pending: new Map() };
      byProfile.set(profile, entry);
      byConn.set(conn, profile);
      if (old && old.conn !== conn) { byConn.delete(old.conn); failAll(old, "the browser did not answer"); old.conn.destroy?.(); }
    },
    detach(conn) {
      const profile = byConn.get(conn);
      if (profile === undefined) return;
      byConn.delete(conn);
      const entry = byProfile.get(profile);
      if (entry?.conn === conn) { byProfile.delete(profile); failAll(entry, "the browser did not answer"); }
    },
    owns: (conn) => byConn.has(conn),
    connected: (profile) => byProfile.has(profile),
    // A reply line from the browser. Only the fields we know are read; its words never reach the agent.
    reply(conn, msg) {
      const entry = byProfile.get(byConn.get(conn));
      const p = entry?.pending.get(msg.reqId);
      if (!p) return;
      entry.pending.delete(msg.reqId);
      clearTimer(p.timer);
      if (msg.ok === true && Number.isInteger(msg.tabId) && Number.isInteger(msg.windowId)) p.resolve({ tabId: msg.tabId, windowId: msg.windowId });
      else p.reject(refusal("the browser could not open the tab"));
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

export function createHub({ records, live, env = {}, now = Date.now, levels, ops, links, services, userData }) {
  async function dispatch({ op, args, src, env: relayEnv, cwd: reqCwd }, conn) {
    if (op === "ping") return { pong: true };
    if (typeof src !== "string" || !SRC.test(src)) throw refusal("Refused: unknown source.");
    if (op === "write") return records.write(src, args);
    if (op === "link") {
      const id = typeof args?.profile === "string" ? args.profile.replace(/^profile:/, "") : "";
      if (!links || !conn) throw refusal("Refused: no link here.");
      if (!src.startsWith("ext:") || !PROFILE_ID.test(id)) throw refusal("Refused: a link is a browser extension's profile.");
      links.attach(id, conn);
      return { linked: true };
    }
    if (ops?.owner(op) !== undefined) {
      if (!src.startsWith("mcp:")) throw refusal("Refused: that op is for agents.");
      const cwd = typeof reqCwd === "string" ? reqCwd : (isObj(args) && typeof args.cwd === "string" ? args.cwd : undefined);
      const ctx = cwd ? { src, cwd } : { src };
      const { plugin, result } = await ops.call(op, isObj(args) ? args : {}, ctx);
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

  return { handle, closed: (conn) => links?.detach(conn) };
}
