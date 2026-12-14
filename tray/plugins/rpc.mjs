// PLUG-1 (docs/specs/minion-plugins.md P4, P9): request/response over one message port, each request with a deadline.
// The port is {post(msg), on(fn)}; both ends of a plugin's channel (host.mjs, shim.mjs) use this, so a timer is injected for tests.
// See also:
//   tray/plugins/host.mjs - the main-process end.
//   tray/plugins/shim.mjs - the plugin-process end.

export function createRpc(port, { timeoutMs = 10_000, setTimer = setTimeout, clearTimer = clearTimeout, onRequest = async () => undefined, onEvent = () => {} } = {}) {
  let next = 1;
  let closed = null;
  const pending = new Map(); // id -> {resolve, reject, timer}

  port.on((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.k === "res") {
      const p = pending.get(msg.id);
      if (!p) return; // answered late, after its deadline
      pending.delete(msg.id);
      if (p.timer) clearTimer(p.timer);
      if (msg.ok) p.resolve(msg.r); else p.reject(new Error(String(msg.e ?? "failed")));
    } else if (msg.k === "req") {
      Promise.resolve().then(() => onRequest(msg.m, msg.a)).then(
        (r) => port.post({ k: "res", id: msg.id, ok: true, r: r === undefined ? null : r }),
        (e) => port.post({ k: "res", id: msg.id, ok: false, e: String(e?.message ?? e).slice(0, 500) }),
      );
    } else if (msg.k === "evt") onEvent(msg.n, msg.d);
  });

  // timeoutMs 0 means no deadline (the heartbeat counts its own misses).
  function call(m, a, { timeoutMs: ms = timeoutMs, message = "the plugin did not answer" } = {}) {
    if (closed) return Promise.reject(closed);
    const id = next++;
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };
      if (ms > 0) entry.timer = setTimer(() => { pending.delete(id); reject(new Error(message)); }, ms);
      pending.set(id, entry);
      try { port.post({ k: "req", id, m, a }); } catch (e) { pending.delete(id); if (entry.timer) clearTimer(entry.timer); reject(e); }
    });
  }
  const notify = (n, d) => { if (!closed) port.post({ k: "evt", n, d }); };
  function close(reason = "the plugin stopped") {
    closed = new Error(reason);
    for (const [id, p] of pending) { if (p.timer) clearTimer(p.timer); p.reject(closed); pending.delete(id); }
  }
  return { call, notify, close };
}
