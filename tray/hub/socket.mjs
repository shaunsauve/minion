// E39 slice B (docs/specs/minion-hub.md H1): the hub's one unix socket, newline-delimited JSON.
// Request {"id","op","args","src"}, reply {"id","ok","result"|"error"}. Moved from icebox/tray.archive/instance.mjs;
// the listen -> EADDRINUSE -> ping -> unlink-stale -> listen-again sequence is kept, the argv hand-off is replaced.
// On Windows the address is a named pipe from tray/platform.mjs hubAddress. A pipe is not a file:
// chmod is not mode 0600, and there is nothing to unlink. restrictHubPipe is that boundary.
// A dead holder releases the name itself.
// See also:
//   tray/platform.mjs - hubAddress builds the pipe name. restrictHubPipe replaces the public pipe DACL.
//   tray/hub/server.mjs - the handler this socket calls for each request line.
//   tray/hub/mcp.mjs - the relay that calls askHub for each tool call.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { restrictHubPipe } from "../platform.mjs";

const MAX_SOCKET_PATH = 104; // macOS sun_path
const MAX_LINE = 64 * 1024;  // a request is at most 4 KB of record; anything bigger is not ours

// A \\.\pipe\ name is not a sun_path. The 104-byte check stays for every filesystem path,
// including one the caller built by hand, so a long root still fails before listen.
function pipeAddress(sock) {
  return typeof sock === "string" && sock.startsWith("\\\\.\\pipe\\");
}

function checkPath(sock) {
  if (pipeAddress(sock)) return;
  if (Buffer.byteLength(sock) > MAX_SOCKET_PATH) {
    throw new Error(`Minion hub socket path is over ${MAX_SOCKET_PATH} bytes (${sock}); use a shorter MINION_DATA_DIR.`);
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
    const unreachable = (why) => Object.assign(new Error(`Minion hub: ${why}`), { unreachable: true });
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

// handler(req, conn) -> reply object, or null for "no reply" (a linked browser's answer to an open). Never throws out of a connection:
// a line that fails gets an error reply. onClose(conn) hears every connection end, so a standing link can be forgotten.
function serveConn(conn, handler, onClose, lineLimit) {
  let buf = "";
  conn.setEncoding("utf8");
  conn.on("error", () => {});
  conn.on("close", () => { try { onClose?.(conn); } catch (e) { console.error(e); } });
  conn.on("data", (chunk) => {
    buf += chunk;
    if (buf.length > (lineLimit?.(conn) ?? MAX_LINE) && !buf.includes("\n")) { conn.destroy(); return; }
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let req = null;
      try { req = JSON.parse(line); } catch { /* answered below */ }
      const run = req && typeof req === "object" ? Promise.resolve().then(() => handler(req, conn)) : Promise.resolve({ id: null, ok: false, error: "not a JSON request line" });
      run.catch((e) => { console.error(e); return { id: req?.id ?? null, ok: false, error: "Minion could not do that." }; })
        .then((reply) => { if (reply && !conn.destroyed) conn.write(JSON.stringify(reply) + "\n"); });
    }
  });
}

export async function claimHub(sock, handler, { onClose, lineLimit } = {}) {
  checkPath(sock);
  const pipe = pipeAddress(sock);
  // A pipe has no directory. mkdir on \\.\pipe would try to create a device path.
  if (!pipe) fs.mkdirSync(path.dirname(sock), { recursive: true, mode: 0o700 });

  const listen = () => new Promise((resolve, reject) => {
    const conns = new Set(); // net.Server has no closeAllConnections: a standing link would hold close() open forever
    const server = net.createServer((conn) => {
      conns.add(conn);
      conn.on("close", () => conns.delete(conn));
      if (pipe) {
        try { restrictHubPipe(sock); }
        catch (e) { console.error("minion hub: " + (e?.message ?? e)); }
      }
      serveConn(conn, handler, onClose, lineLimit);
    });
    server.once("error", reject);
    server.listen(sock, () => {
      // H1: darwin is mode 0600. A null pipe descriptor also grants Everyone and Anonymous.
      if (!pipe) {
        try { fs.chmodSync(sock, 0o600); } catch (e) { server.close(); reject(e); return; }
      } else {
        try { restrictHubPipe(sock); }
        catch (e) { server.close(); reject(e); return; }
      }
      resolve({
        role: "primary",
        async close() {
          // Closing the server releases a pipe. Unlink does not, and must not be tried.
          if (!pipe) {
            try { fs.unlinkSync(sock); } catch { /* already gone */ }
          }
          await new Promise((done) => { server.close(() => done()); for (const c of conns) c.destroy(); });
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
  // EADDRINUSE with no ping on a pipe is still a live holder. A dead one has already
  // released the name, so the retry below becomes the primary. There is no file to remove.
  if (!pipe) {
    try { fs.unlinkSync(sock); } catch { /* stale socket already gone */ }
  }

  try {
    return await listen();
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err;
    return { role: "second", async close() {} }; // lost a race to a copy that bound it just now
  }
}
