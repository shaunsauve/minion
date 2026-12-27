// PHONE test helpers (imported only by *.test.mjs): an in-process `minion` for createPhone, a client that trusts exactly one certificate the way the app pins its fingerprint,
// and a walk over a JSON answer that looks for anything that must never cross.
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";

export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "minion-phone-"));

export function fakeMinion({ usage = null, activity = undefined, running = activity !== undefined, dataDir = tmpDir() } = {}) {
  const handlers = new Map(), listeners = new Map(), store = new Map(), posts = [], notes = [], logs = [];
  const m = {
    id: "phone", version: "1.0.0", dataDir, state: { usage, activity, running },
    handle: (k, fn) => handlers.set(k, fn),
    on: (k, fn) => { listeners.set(k, [...(listeners.get(k) ?? []), fn]); },
    ui: { post: async (t, d) => { posts.push([t, d]); } },
    notify: async (n) => { notes.push(n); },
    store: { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } },
    usage: { get: async () => m.state.usage },
    services: { has: async () => m.state.running, call: async () => (typeof m.state.activity === "function" ? m.state.activity() : m.state.activity ?? null) },
    log: (...a) => logs.push(a.join(" ")),
  };
  return Object.assign(m, { handlers, listeners, store, posts, notes, logs, fire: async (ev, d) => { for (const fn of listeners.get(ev) ?? []) await fn(d); }, call: (k, a) => handlers.get(k)(a) });
}

// `ca` is the one certificate this client trusts (the app trusts only the fingerprint it scanned): any other certificate fails the handshake, before a request is written.
// -> {status, headers, json, text}
export function request({ port, method = "GET", path: p, token, body, ca, host = "127.0.0.1", rawBody }) {
  return new Promise((resolve, reject) => {
    const data = rawBody ?? (body === undefined ? null : JSON.stringify(body));
    const req = https.request({
      host, port, method, path: p, ca, checkServerIdentity: () => undefined, agent: false,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}) },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const text = Buffer.concat(chunks).toString("utf8"); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, json, text }); });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

// Everything in an answer that must never cross: key names and string values. -> a list of what was found ("path: why")
export function leaks(value, at = "$", out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => leaks(v, `${at}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) {
    if (/cwd|resume|pid|token|secret|session|cookie|password|authorization|bearer|key|model|path|dirs|launchenv|email|command|args/i.test(k)) out.push(`${at}.${k}: key`);
    leaks(v, `${at}.${k}`, out);
  } else if (typeof value === "string") {
    if (/^~(\/|$)|\/Users\/|\/home\/|^\/[\w.-]+\/|[A-Za-z]:\\/.test(value)) out.push(`${at}: path`);
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value)) out.push(`${at}: ai session id`);
    if (/\S+@\S+\.\S+/.test(value)) out.push(`${at}: address`);
    if (/eyJ[\w-]{4,}\.[\w-]{4,}\./.test(value)) out.push(`${at}: jwt`);
    if (/claude --resume|--resume /.test(value)) out.push(`${at}: resume command`);
  }
  return out;
}
