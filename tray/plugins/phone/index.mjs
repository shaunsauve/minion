// PHONE (docs/specs/minion-companion.md, E51): serves the Android companion over the local network. A built-in plugin, off until the operator turns it on, in its own process,
// the only TCP listener in Minion: turning it off, a crash or quitting Minion ends this process and the host's cleanup (P5) closes the port, so CP1 never rests on code here.
// Usage comes from the host (`usage: "read"`), Activity through the `activity.now` service (absent, slow and failing are all "not available"); neither is imported.
// See also:
//   tray/plugins/phone/server.mjs - the HTTPS routes. tray/plugins/phone/allow.mjs - what may cross. tray/plugins/phone/events.mjs - what is worth a notification.
//   tray/plugins/phone/devices.mjs - tokens and the pairing secret. tray/plugins/phone/cert.mjs, qr.mjs - the pinned certificate and the pairing code.
//   tray/plugins/phone/page.html, page.js - Settings' Phone page. tray/plugins/agents/service.mjs - the other end of activity.now.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOrCreate } from "./cert.mjs";
import { buildEvents, buildState } from "./allow.mjs";
import { createDevices, createFailures, createPairing } from "./devices.mjs";
import { createEventLog, decideEndings, decideUsage } from "./events.mjs";
import { encode } from "./qr.mjs";
import { createPhoneServer } from "./server.mjs";

const FAST_MS = 30_000, SLOW_MS = 60_000, RECENT_POLL_MS = 120_000, STALE_ACTIVITY_MS = 120_000;
const PORT_MIN = 49152, PORT_MAX = 65535;
const randomPort = () => PORT_MIN + Math.floor(Math.random() * (PORT_MAX - PORT_MIN + 1));

// A host-only virtual bridge (WSL, Hyper-V, VMware, VirtualBox, Docker) is not reachable from a phone, and a machine with a few of
// them carries more addresses than the pairing link's QR code holds (287 bytes, tray/plugins/phone/qr.mjs), so they are not advertised.
const VIRTUAL_ADAPTER = /^(?:vEthernet|VMware|VirtualBox|Hyper-V|Docker|Loopback|Bluetooth)/i;

// The Mac's non-loopback IPv4 addresses (a Tailscale 100.x among them) and <host>.local.
export function addressesOf({ nets = os.networkInterfaces(), host = os.hostname() } = {}) {
  const ips = Object.entries(nets).filter(([name]) => !VIRTUAL_ADAPTER.test(name)).flatMap(([, list]) => list ?? [])
    .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  return [...new Set([...ips, `${String(host).replace(/\.local$/i, "")}.local`])];
}
export const macNameOf = (host = os.hostname()) => String(host).replace(/\.local$/i, "") || "Mac";

export async function createPhone(minion, deps = {}) {
  const { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, dir = minion.dataDir, host = "0.0.0.0", addresses = () => addressesOf(), macName = () => macNameOf(), pickPort = randomPort } = deps;
  const log = (...a) => minion.log(...a);
  const cert = loadOrCreate(dir);
  const devices = createDevices({ file: path.join(dir, "devices.json"), now });
  const pairing = createPairing({ now });
  const failures = createFailures({ now });
  const events = createEventLog({ file: path.join(dir, "events.jsonl"), now });
  const stateFile = path.join(dir, "alert-state.json");
  let alertState = { windows: {} };
  try { alertState = JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch { /* first run */ }
  const saveAlertState = () => { try { fs.writeFileSync(stateFile, JSON.stringify(alertState), { mode: 0o600 }); } catch { /* the next round writes it */ } };

  let usage = await minion.usage.get().catch(() => null);
  let activityStale = false;
  let activity = null, activityAt = 0, activityRunning = true, known = null; // the last good Activity answer, when, whether the provider exists, ended ids seen (null: no baseline)
  let lastPoll = 0, asleep = false, stopped = false, timer = null;

  const decide = () => {
    try {
      const u = decideUsage({ state: alertState, accounts: usage?.accounts ?? [], levels: usage?.levels, now: now() });
      alertState = u.state;
      const e = decideEndings({ known, activity });
      known = e.known;
      const made = events.append([...u.events, ...e.events]);
      saveAlertState();
      if (made.length) log(`events ${made.map((m) => m.kind).join(", ")}`);
    } catch (err) { log("deciding events failed:", err?.message ?? err); }
  };

  // One Activity question, 2 s at most (the host's timeout). A silent provider keeps the last answer for 2 minutes, marked stale, then it is null.
  async function askActivity() {
    const present = await minion.services.has("activity.now").catch(() => false);
    activityRunning = present;
    if (!present) { activity = null; return; }
    const a = await minion.services.call("activity.now").catch(() => null);
    if (a) { activity = a; activityAt = now(); activityStale = false; } else if (now() - activityAt > STALE_ACTIVITY_MS) activity = null; else activityStale = true;
  }
  async function round() {
    usage = (await minion.usage.get().catch(() => null)) ?? usage;
    await askActivity();
    decide();
    events.trim(); // CP13: 48 h or 500, at start and on every round (an hour's worth of rounds is cheap)
  }
  function schedule() {
    clearTimer(timer); timer = null;
    if (stopped || asleep) return;
    timer = setTimer(async () => { await round(); schedule(); }, now() - lastPoll < RECENT_POLL_MS ? FAST_MS : SLOW_MS);
  }

  const currentActivity = () => (activity && (activityStale || activity.stale) ? { ...activity, stale: true } : activity);
  const makeServer = () => createPhoneServer({
    cert: cert.certPem, key: cert.keyPem, devices, pairing, failures, log,
    getState: () => buildState({ mac: { name: macName(), minion: usage?.minion, addresses: addresses(), levels: usage?.levels }, usage, activity: currentActivity(), activityRunning, seq: events.seq }, (p, why) => log(`dropped ${p}: ${why}`)),
    getEvents: (after) => buildEvents({ ...events.after(after) }, (p, why) => log(`dropped ${p}: ${why}`)),
    getSeq: () => events.seq,
    onSeen: () => { lastPoll = now(); },
    onPair: (id) => { const d = devices.list().find((x) => x.id === id); minion.ui.post("devices", devices.list()).catch(() => {}); minion.notify({ title: "A phone was paired", body: `${d?.name ?? "A phone"} can now read your plan usage and agents.` }).catch(() => {}); },
    onUnpair: () => minion.ui.post("devices", devices.list()).catch(() => {}),
  });

  // The port is picked once and kept; one taken by another program is replaced and kept again.
  let server = makeServer(), port = Number(await minion.store.get("port"));
  for (let tries = 0; ; tries++) {
    if (!(port >= 1024 && port <= 65535)) port = pickPort();
    try { port = await server.listen(port, host); break; } catch (e) { if (e?.code !== "EADDRINUSE" || tries > 8) throw e; port = 0; }
  }
  await minion.store.set("port", port);

  const link = (secret) => `minion-pair:1?n=${encodeURIComponent(macName())}&a=${addresses().map(encodeURIComponent).join(",")}&p=${port}&fp=${cert.fingerprint}&s=${secret}`;
  minion.handle("status", () => ({ on: true, port, addresses: addresses(), devices: devices.list(), pairing: { open: pairing.isOpen(), expiresAt: pairing.expiresAt() } }));
  minion.handle("pairOpen", () => {
    const { secret, expiresAt } = pairing.open();
    const text = link(secret);
    let q;
    try { q = encode(text); } catch { throw new Error(`the pairing link is too long for a QR code (${addresses().length} addresses, ${text.length} bytes; the code holds 287)`); }
    return { link: text, size: q.size, rows: q.modules.map((r) => r.map((d) => (d ? "1" : "0")).join("")), expiresAt };
  });
  minion.handle("pairClose", () => { pairing.close(); return null; });
  minion.handle("remove", (id) => { const ok = devices.remove(String(id)); server.drop(String(id)); minion.ui.post("devices", devices.list()).catch(() => {}); return ok; });
  minion.handle("rename", (a) => devices.rename(String(a?.id), a?.name));
  minion.handle("setPort", async (p) => {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error("a port from 1024 to 65535");
    // A phone holds the port it paired on, so after a change each one needs "Scan again" (the page says so).
    const old = port;
    await server.close();
    server = makeServer();
    try { port = await server.listen(n, host); } catch (e) { server = makeServer(); port = await server.listen(old, host); throw new Error(e?.code === "EADDRINUSE" ? "that port is in use" : "could not listen there"); }
    await minion.store.set("port", port);
    return { port };
  });
  minion.on("pageClose", () => pairing.close()); // CP5: the secret lives only while the sheet is open
  minion.on("usage.changed", (u) => { usage = u ?? usage; decide(); });
  minion.on("sleep", () => { asleep = true; clearTimer(timer); timer = null; });
  minion.on("wake", async () => { asleep = false; await round(); schedule(); });
  minion.on("stop", async () => { stopped = true; clearTimer(timer); pairing.close(); devices.flush(); await server.close(); });

  await round();
  schedule();
  return { get server() { return server; }, devices, pairing, events, port: () => port, round, fingerprint: cert.fingerprint, certPem: cert.certPem, link };
}

export default async function (minion) { await createPhone(minion); }
