// E39 slice C (docs/specs/minion-watch-hub.md "Browser extension -> hub"): the native messaging host.
// The browser launches it (through the wrapper `minion-watch install --browser` writes) and speaks 4-byte
// little-endian length-prefixed JSON on stdio. Each message is one record; it is relayed to the app's socket as a
// write with src "ext:<browser>", and the app's answer goes back framed. It never writes a file (H2) and relays
// writes only: the browser cannot read through it.
// See also:
//   minion-watch/tray/hub/socket.mjs - askHub, the one request-and-reply on the hub socket.
//   minion-watch/tray/hub/records.mjs - what the app checks on each relayed record.
//   minion-watch/extension/manifest.json - the key (Chromium id) and gecko id this host lets in.
//   minion-watch/tray/bin/minion-watch - `host --browser <name>` and `install --browser <name>`.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { usageRoot } from "../usage/sources.mjs";
import { askHub } from "./socket.mjs";

export const BROWSERS = ["chrome", "arc", "brave", "edge", "firefox"];
const MAX_FRAME = 64 * 1024; // a record is at most 16 KB; anything far bigger is not ours and is not read
const NOT_RUNNING = "Minion Watch is not running; nothing was recorded.";

const manifestFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension", "manifest.json");

// Chromium's id for an unpacked extension with a `key`: the first 32 hex of SHA-256 over the DER public key, 0-f -> a-p.
export function extensionId(keyBase64) {
  return [...crypto.createHash("sha256").update(Buffer.from(keyBase64, "base64")).digest("hex").slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

// The callers this host accepts, read from the extension's own manifest so there is one source for the id.
export function callers() {
  const m = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  return { origin: `chrome-extension://${extensionId(m.key)}/`, gecko: m.browser_specific_settings.gecko.id };
}

// Chromium passes the caller's origin as argv[1]; Firefox passes its manifest path as argv[1] and the add-on id as argv[2].
export function callerOk(browser, positional) {
  const { origin, gecko } = callers();
  if (browser === "firefox") return positional[1] === gecko;
  return positional[0] === origin;
}

const frame = (obj) => {
  const body = Buffer.from(JSON.stringify(obj));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
};

async function relay(msg, { browser, sock }) {
  const id = msg && typeof msg === "object" ? msg.id ?? null : null;
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return { id, ok: false, error: "A message is one record object." };
  // Only the record's own fields travel on; src comes from --browser, never from the message (spec Decisions).
  const rec = { kind: msg.kind, p: msg.p };
  if (msg.subj !== undefined) rec.subj = msg.subj;
  if (msg.at !== undefined) rec.at = msg.at;
  if (msg.kind === "tabs") rec.subj = `browser:${browser}`; // Arc and Brave present as Chrome; the wrapper knows which it is
  try {
    return { id, ok: true, result: await askHub(sock, { op: "write", args: rec, src: `ext:${browser}` }) };
  } catch (e) {
    return { id, ok: false, error: e.unreachable ? NOT_RUNNING : String(e.message ?? e) };
  }
}

// Resolves with the exit code. stdin end is the browser closing the port.
export function runHost({ args, input = process.stdin, output = process.stdout, log = (s) => process.stderr.write(s + "\n") }) {
  const bi = args.indexOf("--browser");
  const browser = bi >= 0 ? args[bi + 1] : undefined;
  const positional = args.filter((_, i) => bi < 0 || (i !== bi && i !== bi + 1));
  if (!BROWSERS.includes(browser)) { log(`minion-watch host: --browser must be one of ${BROWSERS.join(", ")}`); return Promise.resolve(2); }
  if (!callerOk(browser, positional)) { log("minion-watch host: refused, the caller is not the Minion Watch extension."); return Promise.resolve(1); }
  const sock = path.join(usageRoot(), "hub.sock");

  return new Promise((resolve) => {
    let buf = Buffer.alloc(0);
    let chain = Promise.resolve();
    let over = false;
    input.on("data", (chunk) => {
      if (over) return;
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const n = buf.readUInt32LE(0);
        if (n > MAX_FRAME) {
          over = true;
          log(`minion-watch host: refused a ${n}-byte message (at most ${MAX_FRAME}).`);
          output.write(frame({ id: null, ok: false, error: "Refused: a message is at most 64 KB." }), () => resolve(1));
          return;
        }
        if (buf.length < 4 + n) break;
        const body = buf.subarray(4, 4 + n);
        buf = buf.subarray(4 + n);
        let msg = null;
        try { msg = JSON.parse(body.toString("utf8")); } catch { /* answered as not a record */ }
        chain = chain.then(() => relay(msg, { browser, sock })).then((reply) => new Promise((done) => output.write(frame(reply), done)));
      }
    });
    input.on("end", () => { if (!over) chain.then(() => resolve(0)); });
  });
}
