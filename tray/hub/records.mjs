// E39 slice B (docs/specs/minion-watch-hub.md H4-H8, H12): the checks on a written record, the append, and the read.
// The app is the only writer (H2); the MCP relay's disk fallback only calls queryRecords.
// See also:
//   minion-watch/tray/hub/server.mjs - dispatches the socket's write and records ops here.
//   minion-watch/tray/history/store.mjs - hubDir() and trim(), which deletes records- months past 3 (H12).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hubDir } from "../history/store.mjs";

// H4: one table. Slice C adds usage, page and tabs here with doors ["ext"] only.
export const KINDS = {
  note: { doors: ["mcp"], check: (p) => checkNote(p) },
  event: { doors: ["mcp"], check: (p) => checkEvent(p) },
};

const MAX_BYTES = 4096;
const MAX_TEXT = 2000;
const MAX_PER_MINUTE = 60;
const MAX_PER_DAY = 5000;
const HOUR = 3_600_000;
const SUBJ = /^[a-z0-9:._/-]{0,120}$/;
const SRC = /^(mcp|ext):[a-z0-9._-]{1,40}$/;
const SECRET_KEY = /cookie|token|secret|password|authorization|bearer|session|key/i;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const refuse = (message) => Object.assign(new Error(message), { refusal: true });

function ulid(ms) {
  let t = "";
  for (let n = ms, i = 0; i < 10; i++, n = Math.floor(n / 32)) t = CROCKFORD[n % 32] + t;
  let r = "";
  for (const b of crypto.randomBytes(16).subarray(0, 16)) r += CROCKFORD[b % 32];
  return t + r.slice(0, 16);
}

// H7: a credential-shaped key or a JWT-shaped string anywhere in the record, subject included.
function noSecrets(v) {
  if (typeof v === "string") { if (JWT.test(v)) throw refuse("Refused: a value looks like a credential (secret shaped)."); return; }
  if (Array.isArray(v)) { v.forEach(noSecrets); return; }
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (SECRET_KEY.test(k)) throw refuse(`Refused: the key "${k}" looks like a credential (secret shaped).`);
      noSecrets(x);
    }
  }
}

function checkNote(p) {
  if (!p || typeof p !== "object" || typeof p.text !== "string" || !p.text.trim()) throw refuse("A note needs non-empty text.");
  if (p.text.length > MAX_TEXT) throw refuse(`A note's text is at most ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  return { text: p.text };
}

function checkEvent(p) {
  if (!p || typeof p !== "object" || typeof p.name !== "string" || !p.name.trim()) throw refuse("An event needs a name.");
  if (p.name.length > 120) throw refuse("An event's name is at most 120 characters.");
  const data = p.data ?? {};
  if (typeof data !== "object" || Array.isArray(data) || data === null) throw refuse("An event's data is a flat object.");
  const entries = Object.entries(data);
  if (entries.length > 20) throw refuse("An event's data has at most 20 entries.");
  for (const [, v] of entries) {
    if (!["string", "number", "boolean"].includes(typeof v)) throw refuse("An event's data holds only string, number or boolean values (flat).");
    if (typeof v === "string" && v.length > MAX_TEXT) throw refuse(`A data string is at most ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  }
  return { name: p.name, data };
}

const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);

export function createRecords({ dir = hubDir(), now = Date.now } = {}) {
  const rate = new Map(); // src -> {minute, inMinute, day, inDay}; in memory, a restart starts clean

  function write(src, rec) {
    if (typeof src !== "string" || !SRC.test(src)) throw refuse("Refused: unknown source.");
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) throw refuse("A record is an object.");
    const door = src.slice(0, src.indexOf(":"));
    const kind = KINDS[rec.kind];
    if (!kind || !kind.doors.includes(door)) throw refuse(`Refused: kind "${String(rec.kind).slice(0, 20)}" is not allowed from ${door}.`);
    const subj = rec.subj ?? "";
    if (typeof subj !== "string" || !SUBJ.test(subj)) throw refuse("A subject is at most 120 characters from a-z 0-9 : . _ / -.");
    noSecrets(rec);

    const t = now();
    let at;
    if (rec.at !== undefined) {
      const ms = typeof rec.at === "string" ? Date.parse(rec.at) : NaN;
      if (Number.isNaN(ms) || ms < t - HOUR || ms > t) throw refuse("Refused: at must be an ISO time within the last hour and not in the future.");
      at = new Date(ms).toISOString();
    }
    const p = kind.check(rec.p);

    const stored = { id: ulid(t), t: new Date(t).toISOString(), ...(at ? { at } : {}), src, kind: rec.kind, subj, p };
    const line = JSON.stringify(stored);
    if (Buffer.byteLength(line) > MAX_BYTES) throw refuse("Refused: a record is at most 4 KB.");

    // Counted only once the record is otherwise good, so a bad request does not use up a source's allowance.
    const minute = Math.floor(t / 60_000);
    const day = new Date(t).toISOString().slice(0, 10);
    const r = rate.get(src) ?? { minute, inMinute: 0, day, inDay: 0 };
    if (r.minute !== minute) { r.minute = minute; r.inMinute = 0; }
    if (r.day !== day) { r.day = day; r.inDay = 0; }
    if (r.inMinute >= MAX_PER_MINUTE) throw refuse(`Refused: too many records from ${src} (rate limit ${MAX_PER_MINUTE} a minute).`);
    if (r.inDay >= MAX_PER_DAY) throw refuse(`Refused: too many records from ${src} (rate limit ${MAX_PER_DAY.toLocaleString("en-US")} a day).`);
    r.inMinute++; r.inDay++;
    rate.set(src, r);

    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(path.join(dir, `records-${monthOf(t)}.jsonl`), line + "\n", { mode: 0o600 });
    return { id: stored.id };
  }

  return { write, query: (args = {}) => queryRecords(dir, args, now()) };
}

// H8: newest first, each wrapped as untrusted data. Corrupt lines are skipped.
export function queryRecords(dir, { kind, subject, since, limit = 50 } = {}, now = Date.now()) {
  const sinceMs = since === undefined ? -Infinity : Date.parse(since);
  if (Number.isNaN(sinceMs)) throw Object.assign(new Error("since must be an ISO time"), { badArgs: true });
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^records-\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse(); } catch { return []; }
  const out = [];
  for (const f of files) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    const lines = text.split("\n");
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
      if (!lines[i]) continue;
      let r;
      try { r = JSON.parse(lines[i]); } catch { continue; }
      const tms = Date.parse(r?.t);
      if (Number.isNaN(tms) || tms < sinceMs || tms > now + 60_000) continue;
      if (kind !== undefined && r.kind !== kind) continue;
      if (subject !== undefined && r.subj !== subject) continue;
      out.push({ src: r.src, kind: r.kind, subj: r.subj, t: r.t, untrusted: true, p: r.p });
    }
    if (out.length >= limit) break;
  }
  return out;
}
