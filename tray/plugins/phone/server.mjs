// PHONE-SERVER (docs/specs/minion-companion.md CP3, CP4, CP6, CP13 and "Routes"): the one HTTPS listener. Four routes and nothing else; TLS only (no plain-HTTP port, not
// even a redirect); every route but pairing needs a device token and answers a bad one with the same 401; no CORS headers; request bodies at most 4 KB, answers at most
// 256 KB. The only state a route changes is the device list and a device's lastSeen. What the state and events routes send is built elsewhere (allow.mjs), not here.
// See also:
//   tray/plugins/phone/devices.mjs - tokens, the pairing secret and the rate limits this applies. tray/plugins/phone/allow.mjs - what the answers are made of.
//   tray/plugins/phone/index.mjs - the plugin that wires a certificate, the data and this together.
import https from "node:https";

export const MAX_BODY = 4096, MAX_ANSWER = 256 * 1024;

export function createPhoneServer({ cert, key, devices, pairing, failures, getState, getEvents, getSeq = () => 0, onPair = () => {}, onUnpair = () => {}, onSeen = () => {}, log = () => {} }) {
  const server = https.createServer({ cert, key, minVersion: "TLSv1.2" }, (req, res) => { handle(req, res).catch((e) => { log("request failed:", e?.message ?? e); if (!res.headersSent) send(res, 500, { error: "failed" }); else res.destroy(); }); });
  server.headersTimeout = 10_000; server.requestTimeout = 15_000; server.keepAliveTimeout = 5_000; server.maxConnections = 64;
  const sockets = new Set(), byDevice = new Map(); // raw sockets; device id -> its TLS sockets
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  server.on("tlsClientError", () => {}); // a client that fails the handshake is nothing to log
  server.on("clientError", (_e, s) => { try { s.destroy(); } catch { /* gone */ } });

  function send(res, status, body, headers = {}) {
    let out = JSON.stringify(body);
    if (Buffer.byteLength(out) > MAX_ANSWER) { status = 500; out = JSON.stringify({ error: "too_large" }); }
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Length": Buffer.byteLength(out), ...headers });
    res.end(out);
  }
  const unauthorized = (res) => send(res, 401, { error: "unauthorized" });

  function readBody(req) {
    return new Promise((resolve, reject) => {
      if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return reject(Object.assign(new Error("too big"), { status: 413 }));
      let size = 0; const chunks = [];
      req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error("too big"), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  async function handle(req, res) {
    const addr = req.socket.remoteAddress ?? "?";
    let url;
    try { url = new URL(req.url, "https://phone.invalid"); } catch { return send(res, 404, { error: "not_found" }); }
    const route = `${req.method} ${url.pathname}`;
    if (!["POST /v1/pair", "GET /v1/state", "GET /v1/events", "DELETE /v1/device"].includes(route)) return send(res, 404, { error: "not_found" });
    if (failures.blocked(addr)) return send(res, 429, { error: "too_many_requests" }, { "Retry-After": "60" });
    let body = "";
    try { body = await readBody(req); } catch (e) { return send(res, e.status ?? 400, { error: "bad_request" }, { Connection: "close" }); }

    if (route === "POST /v1/pair") {
      let j = null;
      try { j = JSON.parse(body); } catch { /* not JSON: a wrong try */ }
      // 410: no live secret (expired, already used or closed); 403: a live sheet and the wrong secret. Both count against the address (CP13).
      const verdict = j && typeof j === "object" ? pairing.attempt(j.secret) : pairing.isOpen() ? "wrong" : "gone";
      if (verdict !== "ok") { failures.fail(addr); return send(res, verdict === "gone" ? 410 : 403, { error: verdict === "gone" ? "gone" : "wrong_secret" }); }
      const made = devices.add(j.name); // the one answer that carries a token: the token, the phone's id and where the event log is now (its cursor starts there)
      onPair(made.deviceId);
      return send(res, 200, { deviceId: made.deviceId, token: made.token, seq: getSeq() });
    }

    const m = /^Bearer ([A-Za-z0-9_-]{1,200})$/.exec(req.headers.authorization ?? "");
    const d = m ? devices.find(m[1]) : null;
    if (!d) { failures.fail(addr); return unauthorized(res); }
    if (!devices.allow(d)) return send(res, 429, { error: "too_many_requests" }, { "Retry-After": "60" });
    devices.touch(d); onSeen(d.id);
    const set = byDevice.get(d.id) ?? new Set();
    set.add(req.socket); byDevice.set(d.id, set);
    req.socket.once("close", () => set.delete(req.socket));

    if (route === "GET /v1/state") return send(res, 200, await getState());
    if (route === "GET /v1/events") { const after = Number(url.searchParams.get("after") ?? 0); return send(res, 200, await getEvents(Number.isInteger(after) && after >= 0 ? after : 0)); }
    // DELETE /v1/device: the phone unpairs itself
    devices.remove(d.id); onUnpair(d.id);
    send(res, 200, { ok: true });
  }

  return {
    listen: (port, host = "0.0.0.0") => new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, host, () => { server.off("error", reject); resolve(server.address().port); }); }),
    // Removing a phone cuts its open connections at once (CP4); its next request would be a 401 anyway.
    drop(id) { for (const s of byDevice.get(id) ?? []) s.destroy(); byDevice.delete(id); },
    close: () => new Promise((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }),
    address: () => (server.listening ? server.address() : null),
  };
}
