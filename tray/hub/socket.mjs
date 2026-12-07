// E39 slice B (docs/specs/minion-watch-hub.md H1): the hub's one unix socket, newline-delimited JSON.
// Request {"id","op","args","src"}, reply {"id","ok","result"|"error"}. Moved from icebox/tray.archive/instance.mjs;
// the listen -> EADDRINUSE -> ping -> unlink-stale -> listen-again sequence is kept, the argv hand-off is replaced.
// See also:
//   minion-watch/tray/hub/server.mjs - the handler this socket calls for each request line.
//   minion-watch/tray/hub/mcp.mjs - the relay that calls askHub for each tool call.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const MAX_SOCKET_PATH = 104; // macOS sun_path
const MAX_LINE = 64 * 1024;  // a request is at most 4 KB of record; anything bigger is not ours

function checkPath(sock) {
  if (Buffer.byteLength(sock) > MAX_SOCKET_PATH) {
    throw new Error(`Minion Watch hub socket path is over ${MAX_SOCKET_PATH} bytes (${sock}); use a shorter IAHP_USAGE_ROOT.`);
  }
}

// One request, one reply. Rejects with .unreachable when nothing answers (no file, refused, silent past the timeout).
export function askHub(sock, { op, args = {}, src, env }, { timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const client = net.connect(sock);
    let buf = "";
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      client.destroy();
      if (err) reject(err); else resolve(value);
    };
    const unreachable = (why) => Object.assign(new Error(`Minion Watch hub: ${why}`), { unreachable: true });
    const timer = setTimeout(() => finish(unreachable("no answer")), timeoutMs);
    client.on("error", (e) => finish(unreachable(e.code ?? e.message)));
    client.on("close", () => finish(unreachable("closed before answering")));
    client.on("connect", () => client.write(JSON.stringify({ id: 1, op, args, src, ...(env ? { env } : {}) }) + "\n"));
    client.on("data", (d) => {
      buf += d;
      const i = buf.indexOf("\n");
      if (i < 0) return;
      let reply;
      try { reply = JSON.parse(buf.slice(0, i)); } catch { return finish(unreachable("bad reply")); }
      if (reply.ok) finish(null, reply.result);
      else finish(Object.assign(new Error(String(reply.error ?? "refused")), { refusal: true }));
    });
  });
}

// handler(req) -> reply object. Never throws out of a connection: a line that fails gets an error reply.
function serveConn(conn, handler) {
  let buf = "";
  conn.setEncoding("utf8");
  conn.on("error", () => {});
  conn.on("data", (chunk) => {
    buf += chunk;
    if (buf.length > MAX_LINE && !buf.includes("\n")) { conn.destroy(); return; }
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let req = null;
      try { req = JSON.parse(line); } catch { /* answered below */ }
      const run = req && typeof req === "object" ? Promise.resolve().then(() => handler(req)) : Promise.resolve({ id: null, ok: false, error: "not a JSON request line" });
      run.catch((e) => { console.error(e); return { id: req?.id ?? null, ok: false, error: "Minion Watch could not do that." }; })
        .then((reply) => { if (!conn.destroyed) conn.write(JSON.stringify(reply) + "\n"); });
    }
  });
}

export async function claimHub(sock, handler) {
  checkPath(sock);
  fs.mkdirSync(path.dirname(sock), { recursive: true, mode: 0o700 });

  const listen = () => new Promise((resolve, reject) => {
    const server = net.createServer((conn) => serveConn(conn, handler));
    server.once("error", reject);
    server.listen(sock, () => {
      try { fs.chmodSync(sock, 0o600); } catch (e) { server.close(); reject(e); return; } // H1: this user only
      resolve({
        role: "primary",
        async close() {
          try { fs.unlinkSync(sock); } catch { /* already gone */ }
          await new Promise((done) => { server.close(() => done()); server.closeAllConnections?.(); });
        },
      });
    });
  });

  const answering = () => askHub(sock, { op: "ping", args: {}, src: "mcp:ping" }, { timeoutMs: 1000 }).then(() => true, () => false);

  try {
    return await listen();
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err;
  }

  if (await answering()) return { role: "second", async close() {} };
  try { fs.unlinkSync(sock); } catch { /* stale socket already gone */ }

  try {
    return await listen();
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err;
    return { role: "second", async close() {} }; // lost a race to a copy that bound it just now
  }
}
