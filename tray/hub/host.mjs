// E39 slice C (docs/specs/minion-hub.md "Browser extension -> hub"): the native messaging host.
// The browser launches it (through the wrapper `minion install --browser` writes) and speaks 4-byte
// little-endian length-prefixed JSON on stdio. Each message is one record; it is relayed to the app's socket as a
// write with src "ext:<browser>", and the app's answer goes back framed. It never writes a file (H2) and relays
// writes only: the browser cannot read through it.
// E50 (BR9): a port that sends {op:"hello", installId} also gets a standing `link` connection to the app, kept for the life of the port
// and reopened (1 s, 5 s, 30 s, then every 60 s) when the app goes away. The app writes {op:"open", reqId, url} down it; this host passes that
// to the extension and the extension's {reqId, ok, tabId, windowId} answer back up. Records keep relaying on the same port as before.
// E80 S1 (docs/specs/agent-proxy.md "How the parts talk"): the same port also carries the side panel. The extension's {op:"panel", id, req, args} goes up the
// link and its answer comes back as {op:"panel", id, ok, result|error}; the app's {op:"pane", sessionId, cols, rows, text} frames are passed down. Known
// fields only, and an answer or a frame over 60,000 characters of text is dropped here (the 64 KB cap stays on everything the extension sends up).
// E80 S3a (AP6, AP9, AP12): browser tools ride the same link. Down: {op:"tool", reqId, grantId, tool, args}, {op:"grantEnded", grantId, reason} and {op:"log", ...},
// known fields only. Up: the extension's {reqId, ok, result|error} for a tool, which may be up to 1 MB; everything else it sends (a record, a panel request)
// stays at 64 KB, so the larger allowance is for answers only and is checked once the frame is whole.
// See also:
//   tray/hub/socket.mjs - askHub, the one request-and-reply on the hub socket.
//   tray/hub/records.mjs - what the app checks on each relayed record.
//   extension/apps/chromium/manifest.json - the key (Chromium id).
//   extension/apps/firefox/manifest.json - gecko id this host lets in.
//   tray/bin/minion - `host --browser <name>` and `install --browser <name>`.
//   tray/hub/host-main.mjs - the entry the app's own wrapper runs under ELECTRON_RUN_AS_NODE (H15).
//   tray/hub/register.mjs - the app's registration at start, which writes the same allow list (H14, H16).
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hubAddress } from "../platform.mjs";
import { usageRoot } from "../usage/sources.mjs";
import { askHub } from "./socket.mjs";

export const BROWSERS = ["chrome", "arc", "brave", "edge", "firefox"];
const MAX_FRAME = 64 * 1024; // a record is at most 16 KB; anything far bigger is not ours and is not read
const MAX_ANSWER_FRAME = 1024 * 1024 + 64 * 1024; // a tool's answer: 1 MB of reply and its envelope (AP12)
const INSTALL_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;
// T-HUB-VERSION (docs/specs/minion-hub.md V1-V6): the version of the extension-to-host wire, a whole number. The host ships in the app, so WIRE is the app's.
// A frame with no v counts as 1. The host checks, before anything is relayed or a link opened; the extension only shows the sentence.
export const WIRE = 1;
export const MIN_WIRE = 1;
const V_NEWER = "This extension is newer than Minion. Update Minion, then try again.";
const V_OLDER = "This extension is older than Minion. Update the extension, then try again.";
const V_WHOLE = "Refused: v is a whole number.";
// null when the frame's v is acceptable, else the sentence to answer with.
export function wireError(msg, minWire = MIN_WIRE) {
  const v = msg.v === undefined ? 1 : msg.v;
  if (!Number.isInteger(v)) return V_WHOLE;
  if (v > WIRE) return V_NEWER;
  if (v < minWire) return V_OLDER;
  return null;
}
export const LINK_RETRY_MS = [1000, 5000, 30000, 60000];
const NOT_RUNNING = "Minion is not running; nothing was recorded.";
const PANEL_NOT_RUNNING = "Minion is not running.";
const MAX_PANEL = 60_000;
const PANEL_REQ = /^[a-z]{1,16}$/;

const extRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const chromiumManifest = path.join(extRoot, "apps", "chromium", "manifest.json");
const firefoxManifest = path.join(extRoot, "apps", "firefox", "manifest.json");

// Chromium's id for an unpacked extension with a `key`: the first 32 hex of SHA-256 over the DER public key, 0-f -> a-p.
export function extensionId(keyBase64) {
  return [...crypto.createHash("sha256").update(Buffer.from(keyBase64, "base64")).digest("hex").slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

// T-EXT-EASY (H16): the Chrome Web Store's id for the listed extension. null until a listing exists (held for the operator), and while it is
// null it is left out of every list: no placeholder origin is written to a manifest or accepted here.
export const STORE_ID = null;

// The callers this host accepts, read from the extension's own manifest so there is one source for the id.
// `origins` is the Chromium allow list: the unpacked-key id, then the store id when there is one. `origin` stays the unpacked one for the
// Windows registration, which writes a single origin.
export function callers({ storeId = STORE_ID } = {}) {
  const chromium = JSON.parse(fs.readFileSync(chromiumManifest, "utf8"));
  const firefox = JSON.parse(fs.readFileSync(firefoxManifest, "utf8"));
  const origin = `chrome-extension://${extensionId(chromium.key)}/`;
  const origins = typeof storeId === "string" && /^[a-p]{32}$/.test(storeId) ? [origin, `chrome-extension://${storeId}/`] : [origin];
  return { origin, origins, gecko: firefox.browser_specific_settings.gecko.id };
}

// Chromium passes the caller's origin as argv[1]; Firefox passes its manifest path as argv[1] and the add-on id as argv[2].
export function callerOk(browser, positional, { storeId = STORE_ID } = {}) {
  const { origins, gecko } = callers({ storeId });
  if (browser === "firefox") return positional[1] === gecko;
  return origins.includes(positional[0]);
}

const frame = (obj) => {
  const body = Buffer.from(JSON.stringify(obj));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
};

async function relay(msg, { browser, sock, minWire }) {
  const id = msg && typeof msg === "object" ? msg.id ?? null : null;
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return { id, ok: false, error: "A message is one record object." };
  const tooNew = wireError(msg, minWire);
  if (tooNew) return { id, ok: false, error: tooNew }; // nothing reaches the socket (V2)
  // Only the record's own fields travel on; src comes from --browser, never from the message (spec Decisions).
  const rec = { kind: msg.kind, p: msg.p };
  if (msg.subj !== undefined) rec.subj = msg.subj;
  if (msg.at !== undefined) rec.at = msg.at;
  try {
    return { id, ok: true, result: await askHub(sock, { op: "write", args: rec, src: `ext:${browser}` }) };
  } catch (e) {
    return { id, ok: false, error: e.unreachable ? NOT_RUNNING : String(e.message ?? e) };
  }
}

// Resolves with the exit code. stdin end is the browser closing the port.
export function runHost({ args, input = process.stdin, output = process.stdout, log = (s) => process.stderr.write(s + "\n"), connect = (s) => net.connect(s), setTimer = setTimeout, clearTimer = clearTimeout, minWire = MIN_WIRE, storeId = STORE_ID }) {
  const bi = args.indexOf("--browser");
  const browser = bi >= 0 ? args[bi + 1] : undefined;
  const positional = args.filter((_, i) => bi < 0 || (i !== bi && i !== bi + 1));
  if (!BROWSERS.includes(browser)) { log(`minion host: --browser must be one of ${BROWSERS.join(", ")}`); return Promise.resolve(2); }
  if (!callerOk(browser, positional, { storeId })) { log("minion host: refused, the caller is not the Minion extension."); return Promise.resolve(1); }
  const sock = hubAddress(usageRoot());

  return new Promise((resolve) => {
    let buf = Buffer.alloc(0);
    let chain = Promise.resolve();
    let over = false;
    let ending = false;

    // ---- the standing link (BR9) ----
    let profile = null;
    let link = null;
    let retries = 0;
    let retryTimer = null;
    const toExtension = (obj) => output.write(frame(obj));
    function startLink() {
      if (ending || !profile || link) return;
      const conn = connect(sock);
      link = conn;
      let buf = "";
      let linked = false;
      conn.setEncoding?.("utf8");
      conn.on("error", () => {});
      conn.on("connect", () => conn.write(JSON.stringify({ id: 1, op: "link", src: `ext:${browser}`, args: { profile } }) + "\n"));
      conn.on("data", (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          let msg = null;
          try { msg = JSON.parse(line); } catch { continue; }
          if (!msg || typeof msg !== "object") continue;
          if (!linked && msg.id === 1 && msg.op === undefined) { if (msg.ok) { linked = true; retries = 0; } else conn.destroy(); continue; }
          // Only the address and the request id go down; nothing else the app sent is passed on.
          if (linked && msg.op === "pane") { paneFrame(msg); continue; }
          if (linked && msg.op === undefined && panelWaiting.has(msg.id)) { panelAnswer(msg); continue; }
          if (linked && msg.op === "open" && typeof msg.reqId === "string" && typeof msg.url === "string") toExtension({ op: "open", reqId: msg.reqId, url: msg.url });
          else if (linked) grantFrame(msg);
        }
      });
      conn.on("close", () => {
        if (link === conn) { link = null; for (const [, extId] of panelWaiting) toExtension({ op: "panel", id: extId, ok: false, error: PANEL_NOT_RUNNING }); panelWaiting.clear(); }
        if (ending) return;
        const wait = LINK_RETRY_MS[Math.min(retries, LINK_RETRY_MS.length - 1)];
        retries++;
        retryTimer = setTimer(() => { retryTimer = null; startLink(); }, wait);
      });
    }
    // The extension's answer to an open: the known fields only, up to the app.
    // E80: panel requests wait here for the app's answer, keyed by the number this side gave them on the link (1 is the link's own greeting).
    const panelWaiting = new Map(); // link id -> the extension's id for it
    let panelNext = 2;
    function panelRequest(msg) {
      const extId = msg.id ?? null;
      const fail = (error) => toExtension({ op: "panel", id: extId, ok: false, error });
      if (typeof msg.req !== "string" || !PANEL_REQ.test(msg.req)) return fail("A panel request names what it wants.");
      if (!link || link.destroyed) return fail(PANEL_NOT_RUNNING);
      const id = panelNext++;
      panelWaiting.set(id, extId);
      link.write(JSON.stringify({ id, op: "panel", src: `ext:${browser}`, args: { req: msg.req, args: msg.args && typeof msg.args === "object" && !Array.isArray(msg.args) ? msg.args : {} } }) + "\n");
    }
    function panelAnswer(msg) {
      const extId = panelWaiting.get(msg.id);
      panelWaiting.delete(msg.id);
      if (msg.ok === true && JSON.stringify(msg.result ?? null).length <= MAX_PANEL) toExtension({ op: "panel", id: extId, ok: true, result: msg.result ?? null });
      else toExtension({ op: "panel", id: extId, ok: false, error: msg.ok === true ? "The answer was too large." : String(msg.error ?? "refused").slice(0, 300) });
    }
    // A pane frame: the known fields, or nothing.
    function paneFrame(msg) {
      if (typeof msg.sessionId !== "string" || msg.sessionId.length > 20) return;
      if (msg.ended === true) { toExtension({ op: "pane", sessionId: msg.sessionId, ended: true }); return; }
      if (!Number.isInteger(msg.cols) || !Number.isInteger(msg.rows) || typeof msg.text !== "string" || msg.text.length > MAX_PANEL) return;
      toExtension({ op: "pane", sessionId: msg.sessionId, cols: msg.cols, rows: msg.rows, text: msg.text });
    }
    // E80 S3a: the grant's frames, each with its known fields and nothing else.
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    function grantFrame(msg) {
      if (msg.op === "tool" && typeof msg.reqId === "string" && typeof msg.grantId === "string" && typeof msg.tool === "string" && isObj(msg.args)) toExtension({ op: "tool", reqId: msg.reqId, grantId: msg.grantId, tool: msg.tool, args: msg.args });
      else if (msg.op === "grantEnded" && typeof msg.grantId === "string" && typeof msg.reason === "string") toExtension({ op: "grantEnded", grantId: msg.grantId, reason: msg.reason });
      else if (msg.op === "log" && typeof msg.grantId === "string" && typeof msg.tool === "string" && typeof msg.note === "string" && typeof msg.ok === "boolean") toExtension({ op: "log", grantId: msg.grantId, tool: msg.tool, ok: msg.ok, note: msg.note, ...(Number.isFinite(msg.t) ? { t: msg.t } : {}) });
    }
    function answerOpen(msg) {
      if (!link || link.destroyed || typeof msg.reqId !== "string") return;
      if (isObj(msg.result) || typeof msg.error === "string") { // a tool's answer: the result (already at most 1 MB by the frame) or the browser's sentence
        link.write(JSON.stringify({ reqId: msg.reqId, ok: msg.ok === true, ...(msg.ok === true && isObj(msg.result) ? { result: msg.result } : { error: String(msg.error ?? "").slice(0, 300) }) }) + "\n");
        return;
      }
      const ok = msg.ok === true && Number.isInteger(msg.tabId) && Number.isInteger(msg.windowId);
      link.write(JSON.stringify({ reqId: msg.reqId, ok, ...(ok ? { tabId: msg.tabId, windowId: msg.windowId } : {}) }) + "\n");
    }

    // A frame bigger than a record may be is a tool answer only: an object with a reqId, no kind, no op.
    const isAnswer = (body) => { try { const m = JSON.parse(body.toString("utf8")); return isObj(m) && typeof m.reqId === "string" && m.kind === undefined && m.op === undefined; } catch { return false; } };
    input.on("data", (chunk) => {
      if (over) return;
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const n = buf.readUInt32LE(0);
        // Over 64 KB is allowed only for a tool answer, which is known only once the frame is whole; over the answer cap it is refused at the header.
        if (n > MAX_ANSWER_FRAME || (n > MAX_FRAME && buf.length >= 4 + n && !isAnswer(buf.subarray(4, 4 + n)))) {
          over = true;
          log(`minion host: refused a ${n}-byte message (at most ${MAX_FRAME}).`);
          stop();
          output.write(frame({ id: null, ok: false, error: "Refused: a message is at most 64 KB." }), () => resolve(1));
          return;
        }
        if (buf.length < 4 + n) break;
        const body = buf.subarray(4, 4 + n);
        buf = buf.subarray(4 + n);
        let msg = null;
        try { msg = JSON.parse(body.toString("utf8")); } catch { /* answered as not a record */ }
        if (msg && typeof msg === "object" && msg.op === "hello") {
          const refused = wireError(msg, minWire);
          if (refused) { toExtension({ id: msg.id ?? null, ok: false, v: WIRE, error: refused }); continue; } // no link opens (V5)
          const ok = typeof msg.installId === "string" && INSTALL_ID.test(msg.installId);
          if (ok && !profile) { profile = msg.installId; startLink(); }
          toExtension({ id: msg.id ?? null, ok, ...(ok ? { v: WIRE } : {}) });
          continue;
        }
        if (msg && typeof msg === "object" && msg.op === "panel") { panelRequest(msg); continue; }
        if (msg && typeof msg === "object" && msg.kind === undefined && msg.reqId !== undefined) { answerOpen(msg); continue; }
        chain = chain.then(() => relay(msg, { browser, sock, minWire })).then((reply) => new Promise((done) => output.write(frame(reply), done)));
      }
    });
    const stop = () => { ending = true; if (retryTimer) clearTimer(retryTimer); link?.destroy(); };
    input.on("end", () => { stop(); if (!over) chain.then(() => resolve(0)); });
  });
}
