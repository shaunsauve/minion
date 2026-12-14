// PHONE-SERVER (spec test (c), CP1 to CP8, CP13): a real HTTPS listener on 127.0.0.1:0 and a client that pins the certificate's fingerprint as the app does.
// The pieces (devices, pairing, rate limits) are driven with a fake clock; the whole plugin is driven through createPhone with an in-process `minion`.
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { makeCertificate } from "./cert.mjs";
import { createDevices, createFailures, createPairing } from "./devices.mjs";
import { createPhone } from "./index.mjs";
import { createPhoneServer } from "./server.mjs";
import { fakeMinion, leaks, request, tmpDir } from "./testkit.mjs";
import path from "node:path";

const USAGE = {
  asOf: 1_700_000_000_000, minion: "0.2.0", levels: { warn: 20, bad: 10 },
  accounts: [
    { id: "k3f9a2c1", provider: "claude", name: "Claude evo", state: "fresh", windows: [{ window: "5h", label: "5h", left: 18, resetsAt: 1_700_000_000_000 + 9e6, level: "warn", class: "short", paceLeft: 60, pace: "usingFast" }, { window: "week", label: "week", left: 61.5, resetsAt: null, level: "ok", class: "week", paceLeft: null, pace: null }] },
    { id: "z9", provider: "grok", name: "Grok", state: "signedOut", windows: [] },
  ],
};
// What a careless Activity (or a bug) might hand over: every one of these must be gone from the answer.
const DIRTY_ACTIVITY = {
  asOf: 1_700_000_000_500, stale: false, running: true,
  agents: [{ id: "a1b2c3d4", provider: "claude", harness: "Claude Code", project: "minion", worktree: "a7e7", state: "working", active: 41.6, startedAt: 1_699_990_000_000,
    cwd: "/Users/shaun/src/minion", resume: "cd /Users/shaun/src/minion && claude --resume 0b9c8e1a-1111-4222-8333-444455556666", pid: 4242, model: "claude-opus", cmd: "claude --dangerously-skip-permissions", token: "abc" }],
  ended: [{ id: "e1e1e1e1", provider: "claude", harness: "Claude Code", project: "dev@example.com", worktree: null, class: "cut short", endedAt: 1_699_999_000_000, aiSession: "0b9c8e1a-1111-4222-8333-444455556666", cwd: "~/Downloads/tmp" },
    { id: "e2e2e2e2", provider: "claude", harness: "Claude Code", project: "~/Downloads/tmp", worktree: null, class: "finished", endedAt: 1_699_999_500_000 }],
};

async function pair(port, phone, ca, name = "Pixel 9") {
  const { secret } = phone.pairing.open();
  const r = await request({ port, method: "POST", path: "/v1/pair", body: { secret, name }, ca });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
async function started(opts) {
  const minion = fakeMinion(opts);
  const phone = await createPhone(minion, { pickPort: () => 0, host: "127.0.0.1", addresses: () => ["192.168.1.20", "studio.local"], macName: () => "Studio" });
  const port = phone.port();
  return { minion, phone, port, ca: phone.certPem, stop: () => minion.fire("stop") };
}

test("pairing: the secret is one use, five minutes, only while the sheet is open, and five wrong tries end it; the pairing answer carries only the token and an id", async () => {
  let t = 1_000_000;
  const pairing = createPairing({ now: () => t });
  const WRONG = "WRONGWRONGWRONGWRONGWRONG2";
  const a = pairing.open();
  assert.equal(pairing.attempt(a.secret), "ok");
  assert.equal(pairing.attempt(a.secret), "gone", "used");
  const b = pairing.open();
  t += 5 * 60_000 - 1;
  assert.equal(pairing.isOpen(), true);
  t += 1;
  assert.equal(pairing.attempt(b.secret), "gone", "expired at five minutes");
  const c = pairing.open();
  for (let i = 0; i < 4; i++) assert.equal(pairing.attempt(WRONG), "wrong");
  assert.equal(pairing.isOpen(), true);
  assert.equal(pairing.attempt(WRONG), "wrong", "the fifth wrong try");
  assert.equal(pairing.attempt(c.secret), "gone", "the sheet is closed, even for the right secret");
  const d = pairing.open();
  pairing.close();
  assert.equal(pairing.attempt(d.secret), "gone", "closing the sheet ends it");
  assert.equal(pairing.attempt(undefined), "gone");
  pairing.open();
  assert.equal(pairing.attempt(undefined), "wrong");

  const s = await started({ usage: USAGE });
  const me = await pair(s.port, s.phone, s.ca);
  assert.deepEqual(Object.keys(me).sort(), ["deviceId", "seq", "token"], "the pairing answer: the token, the phone's id and where the event log is now");
  assert.equal(me.seq, s.phone.events.seq, "the cursor starts at the newest event: the 18% window already alerted when Phone started");
  const post = (secret) => request({ port: s.port, method: "POST", path: "/v1/pair", body: { secret, name: "x" }, ca: s.ca });
  assert.equal((await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).status, 410, "no sheet open: gone");
  const open = s.phone.pairing.open();
  const wrong = await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  assert.deepEqual([wrong.status, wrong.json], [403, { error: "wrong_secret" }], "a live sheet, the wrong secret");
  const ok = await post(open.secret);
  assert.equal(ok.status, 200);
  assert.equal((await post(open.secret)).status, 410, "already used");
  s.phone.pairing.open();
  for (let i = 0; i < 5; i++) await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ"); // five wrong: the sheet is spent, and the address has used 8 of its 10 tries
  assert.equal((await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).status, 410);
  assert.equal((await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).status, 410);
  assert.equal((await post("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).status, 429, "ten failures in a minute: rate limited");
  await s.stop();
});

test("a missing, a wrong and a revoked token get the same 401, byte for byte; a revoked phone is cut at its next request", async () => {
  const s = await started({ usage: USAGE });
  const me = await pair(s.port, s.phone, s.ca);
  assert.equal((await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).status, 200);
  const none = await request({ port: s.port, path: "/v1/state", ca: s.ca });
  const wrong = await request({ port: s.port, path: "/v1/state", token: "A".repeat(43), ca: s.ca });
  const malformed = await request({ port: s.port, path: "/v1/events?after=0", token: "no spaces allowed", ca: s.ca });
  assert.equal(await s.minion.call("remove", me.deviceId), true);
  const revoked = await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca });
  for (const r of [none, wrong, malformed, revoked]) { assert.equal(r.status, 401); assert.equal(r.text, none.text); assert.equal(r.headers["content-length"], none.headers["content-length"]); }
  assert.deepEqual(none.json, { error: "unauthorized" });
  assert.deepEqual(s.phone.devices.list(), []);
  await s.stop();
});

test("a client pinned to a different fingerprint fails before a single request reaches the server (CP3)", async () => {
  const s = await started({ usage: USAGE });
  const other = makeCertificate().certPem;
  await assert.rejects(request({ port: s.port, path: "/v1/state", token: "x", ca: other }), /certificate/);
  assert.equal(s.phone.devices.list().length, 0);
  // ... and a plain-HTTP request to the port is not answered as HTTP (CP3: TLS only, not even a redirect)
  const plain = await new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port: s.port, path: "/v1/state", agent: false, timeout: 2000 }, (res) => resolve(`answered ${res.statusCode}`));
    req.on("error", (e) => resolve(`error ${e.code ?? e.message}`));
    req.on("timeout", () => { req.destroy(); resolve("no answer"); });
    req.end();
  });
  assert.doesNotMatch(plain, /answered/);
  await s.stop();
});

test("/v1/state with Activity off has activity {running: false} and Usage present; a silent Activity is null, then the last answer marked stale", async () => {
  const s = await started({ usage: USAGE }); // no provider: running false
  const me = await pair(s.port, s.phone, s.ca);
  const off = (await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json;
  assert.deepEqual(off.activity, { running: false }, "Activity is off: the Mac says so");
  assert.equal("running" in off, false);
  assert.equal(off.usage.accounts.length, 2);
  assert.equal(off.usage.accounts[0].windows[0].level, "warn");
  assert.deepEqual(off.mac, { name: "Studio", minion: "0.2.0", addresses: ["192.168.1.20", "studio.local"], levels: { warn: 20, bad: 10 } });
  // a provider that is there but silent: still null and still not "off"
  s.minion.state.running = true; s.minion.state.activity = null;
  await s.phone.round();
  const slow = (await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json;
  assert.equal(slow.activity, null, "a provider that did not answer in time is null, not off");
  // it answers; then it goes silent and the last answer is kept, marked stale
  s.minion.state.activity = DIRTY_ACTIVITY;
  await s.phone.round();
  assert.equal((await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json.activity.stale, false);
  s.minion.state.activity = null;
  await s.phone.round();
  assert.equal((await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json.activity.stale, true);
  await s.stop();
});

test("the privacy walk: no field in /v1/state or /v1/events is a path, cwd, AI session id, resume command, pid, model, address or token, whatever Activity hands over", async () => {
  const s = await started({ usage: { ...USAGE, accounts: [...USAGE.accounts, { id: "dirs1", provider: "claude", name: "Work", state: "fresh", launchEnv: { CLAUDE_CONFIG_DIR: "/Users/shaun/.claude" }, dirs: ["/Users/shaun/.claude"], windows: [] }] }, activity: DIRTY_ACTIVITY });
  const me = await pair(s.port, s.phone, s.ca);
  await s.phone.round(); // baseline: the two ended AI sessions
  s.minion.state.activity = { ...DIRTY_ACTIVITY, ended: [...DIRTY_ACTIVITY.ended, { id: "e3e3e3e3", provider: "claude", harness: "Claude Code", project: "/Users/shaun/src/minion/.claude/worktrees/x", worktree: "a7e7", class: "stopped", endedAt: 1_699_999_900_000, cwd: "/Users/shaun/x", resume: "claude --resume 0b9c8e1a-1111-4222-8333-444455556666" }] };
  await s.phone.round();
  const state = (await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json;
  const events = (await request({ port: s.port, path: "/v1/events?after=0", token: me.token, ca: s.ca })).json;
  assert.ok(events.events.length >= 1, "a new ending was logged");
  assert.deepEqual(leaks(state), [], "state");
  assert.deepEqual(leaks(events), [], "events");
  assert.equal(state.activity.ended.find((e) => e.id === "e1e1e1e1")?.project, undefined, "a project that is an address is dropped, not sent");
  assert.equal(state.activity.ended.find((e) => e.id === "e2e2e2e2")?.project, "tmp", "a ~/ fallback becomes the last folder name");
  assert.equal(state.activity.ended.find((e) => e.id === "e3e3e3e3")?.project, "x");
  assert.ok(!JSON.stringify(state).includes("Users"));
  assert.ok(!JSON.stringify([state, events]).includes(me.token));
  await s.stop();
});

test("events: each is shown once with after=; a pairing token and the state's seq let a new phone start from now", async () => {
  const s = await started({ usage: { ...USAGE, accounts: [{ ...USAGE.accounts[0], windows: [{ ...USAGE.accounts[0].windows[0], left: 50, level: "ok" }] }] }, activity: { ...DIRTY_ACTIVITY, ended: [] } });
  const me = await pair(s.port, s.phone, s.ca);
  await s.phone.round(); // baseline: nothing ended yet
  s.minion.state.activity = { ...DIRTY_ACTIVITY, ended: [{ id: "77777777", provider: "claude", harness: "Claude Code", project: "minion", worktree: "a7e7", class: "cut short", endedAt: 5 }] };
  await s.phone.round();
  s.minion.state.usage = { ...USAGE, accounts: [{ ...USAGE.accounts[0], windows: [{ ...USAGE.accounts[0].windows[0], left: 9, level: "bad" }] }] };
  await s.minion.fire("usage.changed", s.minion.state.usage);
  const all = (await request({ port: s.port, path: "/v1/events?after=0", token: me.token, ca: s.ca })).json;
  assert.deepEqual(all.events.map((e) => e.kind), ["agent.ended", "usage.level"]);
  assert.deepEqual(all.events.map((e) => e.seq), [1, 2]);
  assert.equal(all.events.find((e) => e.kind === "usage.level").provider, "claude", "usage.level carries the provider");
  const state = (await request({ port: s.port, path: "/v1/state", token: me.token, ca: s.ca })).json;
  assert.equal(state.seq, 2);
  assert.deepEqual((await request({ port: s.port, path: "/v1/events?after=1", token: me.token, ca: s.ca })).json.events.map((e) => e.seq), [2]);
  assert.deepEqual((await request({ port: s.port, path: "/v1/events?after=2", token: me.token, ca: s.ca })).json.events, []);
  assert.equal((await request({ port: s.port, path: "/v1/events?after=banana", token: me.token, ca: s.ca })).status, 200, "a bad cursor reads as 0");
  await s.stop();
});

test("limits: 10 bad tries a minute from one address, then 429 for a minute; 60 requests a minute per device; bodies over 4 KB; answers over 256 KB; unknown routes 404 with no CORS", async () => {
  let t = 5_000_000;
  const dir = tmpDir();
  const cert = makeCertificate();
  const devices = createDevices({ file: path.join(dir, "d.json"), now: () => t });
  const pairing = createPairing({ now: () => t }), failures = createFailures({ now: () => t });
  let big = false;
  const server = createPhoneServer({ cert: cert.certPem, key: cert.keyPem, devices, pairing, failures, getState: () => (big ? { pad: "x".repeat(300 * 1024) } : { ok: true }), getEvents: () => ({ events: [] }) });
  const port = await server.listen(0, "127.0.0.1");
  const { token } = devices.add("Pixel 9");
  const get = (p, tk = token, extra = {}) => request({ port, path: p, token: tk, ca: cert.certPem, ...extra });
  assert.equal((await get("/v1/state")).status, 200);
  for (let i = 0; i < 59; i++) await get("/v1/state"); // 60 in the minute so far
  assert.equal((await get("/v1/state")).status, 429, "the 61st in a minute");
  t += 61_000;
  assert.equal((await get("/v1/state")).status, 200, "a minute later");
  big = true;
  assert.equal((await get("/v1/state")).status, 500, "an answer over 256 KB is not sent");
  big = false;
  const nf = await get("/v1/accounts");
  assert.equal(nf.status, 404);
  assert.deepEqual(Object.keys(nf.headers).filter((h) => h.startsWith("access-control")), []);
  assert.equal((await get("/v1/state?x=1", token, { method: "POST" })).status, 404, "only the four routes");
  assert.equal((await request({ port, method: "POST", path: "/v1/pair", rawBody: JSON.stringify({ secret: "x".repeat(5000) }), ca: cert.certPem })).status, 413);
  for (let i = 0; i < 10; i++) assert.equal((await get("/v1/state", "bad" + i)).status, 401);
  assert.equal((await get("/v1/state", "bad")).status, 429, "blocked");
  assert.equal((await get("/v1/state", token)).status, 429, "the address is blocked, not just the token");
  t += 61_000;
  assert.equal((await get("/v1/state", token)).status, 200, "unblocked after a minute");
  await server.close();
});

test("DELETE /v1/device unpairs the caller and only the caller", async () => {
  const s = await started({ usage: USAGE });
  const a = await pair(s.port, s.phone, s.ca, "A"), b = await pair(s.port, s.phone, s.ca, "B");
  assert.equal((await request({ port: s.port, method: "DELETE", path: "/v1/device", token: a.token, ca: s.ca })).status, 200);
  assert.deepEqual(s.phone.devices.list().map((d) => d.name), ["B"]);
  assert.equal((await request({ port: s.port, path: "/v1/state", token: a.token, ca: s.ca })).status, 401);
  assert.equal((await request({ port: s.port, path: "/v1/state", token: b.token, ca: s.ca })).status, 200);
  await s.stop();
});
