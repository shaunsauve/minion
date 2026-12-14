// PHONE-DEVICES (docs/specs/minion-companion.md CP4, CP5, CP13): the paired phones and the one-time pairing secret. A device is stored as sha256(token) only and found by a
// constant-time compare over all of them; the secret is 128 random bits, live only while the pairing sheet is open, for five minutes, once, and five wrong tries
// (from anywhere) end it. Failed tokens and pairing tries are counted per remote address, and a device may make 60 requests a minute.
// See also:
//   tray/plugins/phone/server.mjs - the routes that call these. tray/plugins/phone/index.mjs - keeps the file in the plugin's data folder.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PAIR_MS = 5 * 60_000, PAIR_TRIES = 5, DEVICE_PER_MIN = 60, FAIL_PER_MIN = 10, BLOCK_MS = 60_000;
const sha = (s) => crypto.createHash("sha256").update(s).digest();
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const base32 = (buf) => { let bits = "", out = ""; for (const b of buf) bits += b.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
const cleanName = (n) => String(n ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40) || "Phone";
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

export function createDevices({ file, now = Date.now }) {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, "utf8")).filter((d) => d && typeof d.hash === "string"); } catch { /* none yet */ }
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 }); fs.renameSync(tmp, file); };
  const hits = new Map(); // device id -> request times in the last minute
  let flushedAt = 0;
  return {
    list: () => list.map(({ id, name, pairedAt, lastSeen }) => ({ id, name, pairedAt, lastSeen })),
    add(name) {
      const token = crypto.randomBytes(32).toString("base64url");
      const d = { id: crypto.randomBytes(6).toString("hex"), name: cleanName(name), hash: sha(token).toString("hex"), pairedAt: now(), lastSeen: null };
      list.push(d); save();
      return { deviceId: d.id, token };
    },
    // -> the device, or null for a missing, wrong or revoked token. Every stored hash is compared, so the time does not say which one matched.
    find(token) {
      if (typeof token !== "string" || !token || token.length > 200) return null;
      const h = sha(token);
      let found = null;
      for (const d of list) if (same(h, Buffer.from(d.hash, "hex"))) found = d;
      return found;
    },
    touch(d) { d.lastSeen = now(); if (d.lastSeen - flushedAt > 30_000) { flushedAt = d.lastSeen; save(); } },
    // 60 a minute per device: false means too many
    allow(d) {
      const t = now(), a = (hits.get(d.id) ?? []).filter((x) => t - x < 60_000);
      if (a.length >= DEVICE_PER_MIN) { hits.set(d.id, a); return false; }
      a.push(t); hits.set(d.id, a);
      return true;
    },
    remove(id) { const n = list.length; list = list.filter((d) => d.id !== id); hits.delete(id); if (list.length !== n) save(); return list.length !== n; },
    rename(id, name) { const d = list.find((x) => x.id === id); if (!d) return false; d.name = cleanName(name); save(); return true; },
    flush: save,
  };
}

export function createPairing({ now = Date.now, random = () => crypto.randomBytes(16) } = {}) {
  let live = null; // {secret (sha256 of it), expiresAt, tries}
  const end = () => { live = null; };
  return {
    // The sheet opens: a new secret replaces any earlier one. -> {secret (base32), expiresAt}
    open() { const raw = random(); live = { hash: sha(raw), expiresAt: now() + PAIR_MS, tries: 0 }; return { secret: base32(raw), expiresAt: live.expiresAt }; },
    close: end,
    isOpen() { if (live && now() >= live.expiresAt) end(); return live !== null; },
    // -> "ok" once for the right secret; "gone" when no secret is live (expired, used, closed, or spent by five wrong tries); "wrong" otherwise,
    // and the fifth wrong try (from anywhere) closes the sheet.
    attempt(secret) {
      if (!this.isOpen()) return "gone";
      const raw = typeof secret === "string" && secret.length <= 64 ? decodeB32(secret) : Buffer.alloc(0);
      const ok = raw.length === 16 && same(sha(raw), live.hash);
      if (ok) { end(); return "ok"; }
      if (++live.tries >= PAIR_TRIES) end();
      return "wrong";
    },
    expiresAt: () => (live ? live.expiresAt : null),
  };
}

function decodeB32(s) {
  let bits = "";
  for (const c of String(s).toUpperCase()) { const i = B32.indexOf(c); if (i < 0) return Buffer.alloc(0); bits += i.toString(2).padStart(5, "0"); }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

// Failed tokens and wrong pairing tries per remote address: 10 in a minute, then 429 for a minute.
export function createFailures({ now = Date.now } = {}) {
  const by = new Map(); // address -> {times, until}
  return {
    blocked(addr) { const e = by.get(addr); return !!e && now() < e.until; },
    fail(addr) {
      const t = now(), e = by.get(addr) ?? { times: [], until: 0 };
      e.times = [...e.times.filter((x) => t - x < 60_000), t];
      if (e.times.length >= FAIL_PER_MIN) e.until = t + BLOCK_MS;
      by.set(addr, e);
      if (by.size > 2000) for (const [k, v] of by) if (t - (v.times.at(-1) ?? 0) > 120_000 && t > v.until) by.delete(k);
    },
  };
}
