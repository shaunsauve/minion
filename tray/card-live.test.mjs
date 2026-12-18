// A253–A255: reload disk card.html when mtime is newer than last successful load; wait did-finish-load; then card-show.
// NO-FOLD: extract ensureCard / hover card-show from main.mjs; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, "main.mjs"), "utf8");

function extractUntil(startName, endName) {
  const start = src.indexOf(`function ${startName}(`);
  if (start < 0) throw new Error(`missing function ${startName}`);
  const end = src.indexOf(`function ${endName}(`);
  if (end < 0 || end <= start) throw new Error(`missing function ${endName} after ${startName}`);
  return src.slice(start, end);
}

function hoverMeasureSrc() {
  const start = src.indexOf("const hoverCard = createHoverCard");
  if (start < 0) throw new Error("missing hoverCard = createHoverCard");
  const key = "measure:";
  const i = src.indexOf(key, start);
  if (i < 0) throw new Error("missing hoverCard.measure");
  const open = src.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error("unclosed hoverCard.measure");
}

function makeLive(mtimeMs) {
  const loads = [];
  const sends = [];
  const windows = [];
  const pending = [];
  let lastFile = null;
  let mtime = mtimeMs;

  class BrowserWindow {
    constructor() {
      this._destroyed = false;
      this.webContents = {
        send: (ch, payload) => { sends.push({ ch, payload, loads: loads.length }); },
        once: (ev, fn) => { if (ev === "did-finish-load") pending.push(fn); },
      };
      windows.push(this);
    }
    loadFile(p) { lastFile = p; loads.push({ op: "loadFile", path: p }); }
    reload() { loads.push({ op: "reload", path: lastFile }); }
    isDestroyed() { return this._destroyed; }
    destroy() { this._destroyed = true; }
  }

  const ctx = { card: null };
  const liveSrc = extractUntil("ensureCard", "hideCard");
  new Function(
    "ctx", "BrowserWindow", "path", "here", "fs",
    `let card = ctx.card;
     ${liveSrc}
     ctx.sync = () => { ctx.card = card; };
     ctx.ensureCard = () => { const w = ensureCard(); ctx.card = card; return w; };
     ctx.sendCardShow = typeof sendCardShow === "function"
       ? (p) => { sendCardShow(p); ctx.card = card; }
       : (p) => { ensureCard().webContents.send("card-show", p); ctx.card = card; };`,
  )(ctx, BrowserWindow, { join: (...a) => a.join("/") }, "HERE", { statSync: () => ({ mtimeMs: mtime }) });

  return {
    loads,
    sends,
    windows,
    setMtime(v) { mtime = v; },
    finish() { const hs = pending.splice(0); for (const h of hs) h(); },
    ensureCard: () => ctx.ensureCard(),
    sendCardShow: (p) => ctx.sendCardShow(p),
  };
}

function isCardHtml(p) {
  return p === "HERE/card.html" || p === path.join("HERE", "card.html");
}

test("A253/A254/A255: newer mtime reloads card.html after did-finish-load; same window", async () => {
  const liveSrc = extractUntil("ensureCard", "hideCard");
  assert.match(liveSrc, /path\.join\(\s*here\s*,\s*["']card\.html["']\s*\)/, "A255: reload target is path.join(here, \"card.html\")");
  assert.match(liveSrc, /mtime/, "A253: last successful load is a file mtime, not process start");
  assert.match(liveSrc, /did-finish-load/, "A254: wait did-finish-load before card-show");
  const measure = hoverMeasureSrc();
  assert.match(measure, /sendCardShow\s*\(/, "A254: hover measure sends through sendCardShow, not same-tick webContents.send");
  assert.doesNotMatch(measure, /ensureCard\(\)\s*\.\s*webContents\s*\.\s*send\s*\(\s*["']card-show["']/, "A254: immediate send on the measure tick is red");

  const h = makeLive(100);
  h.sendCardShow({ id: "grok" });
  assert.equal(h.windows.length, 1, "A253: first create one window");
  assert.equal(h.loads.length, 1, "A253: first create still loadFiles once");
  assert.equal(h.loads[0].op, "loadFile");
  assert.ok(isCardHtml(h.loads[0].path), "A255: first load is disk card.html");
  assert.equal(h.sends.length, 0, "A254: no card-show until did-finish-load (first create)");
  h.finish();
  await Promise.resolve();
  assert.equal(h.sends.length, 1, "A254: card-show after first did-finish-load");
  assert.equal(h.sends[0].ch, "card-show");
  assert.equal(h.sends[0].payload.id, "grok");

  h.sendCardShow({ id: "grok" });
  await Promise.resolve();
  assert.equal(h.loads.length, 1, "A253: mtime not newer → no second load");
  assert.equal(h.sends.length, 2, "unchanged mtime: send on the already-loaded document");

  h.setMtime(200);
  h.sendCardShow({ id: "grok" });
  assert.equal(h.windows.length, 1, "A253: same BrowserWindow");
  assert.equal(h.windows[0].isDestroyed(), false, "A253: do not destroy the window");
  assert.equal(h.loads.length, 2, "A253: mtime newer → reload from disk");
  const second = h.loads[1];
  assert.ok(
    (second.op === "loadFile" && isCardHtml(second.path)) || (second.op === "reload" && isCardHtml(second.path)),
    "A255: second load is disk card.html (loadFile or reload of that path)",
  );
  assert.equal(h.sends.length, 2, "A254: no card-show while reload is in flight");
  h.finish();
  await Promise.resolve();
  assert.equal(h.sends.length, 3, "A254: card-show only after reload did-finish-load");
  assert.equal(h.sends[2].ch, "card-show");
});
