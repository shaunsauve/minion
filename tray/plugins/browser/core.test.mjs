// PLUG-4 (docs/specs/minion-plugins.md BR1-BR5, BR7): the browser plugin's checks and state, with an in-memory store and a fake clock.
import assert from "node:assert/strict";
import test from "node:test";
import { createState, loadSites, profileOf, secretShaped } from "./core.mjs";

const A = "a".repeat(26), B = "b".repeat(26);
const T0 = Date.parse("2026-12-12T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const memStore = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), set: async (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); }, m }; };
const mk = () => { const clock = { t: T0 }; const store = memStore(); return { clock, store, st: createState({ store, now: () => clock.t }) }; };
const tabsRec = (id, tabs, over = {}) => ({ src: "ext:chrome", kind: "browser.tabs", subj: `profile:${id}`, t: iso(T0), p: { tabs }, ...over });
const sign = (id, p, over = {}) => ({ src: "ext:chrome", kind: "browser.signin", subj: `profile:${id}`, t: iso(T0), p, ...over });
const tab = (i, over = {}) => ({ host: "claude.ai", path: `/chat/${i}`, title: `Chat ${i}`, active: i === 0, ...over });

test("BR1: two profiles of one browser keep their own tabs and sign-in; a new snapshot replaces only that profile's", async () => {
  const { st, store } = mk();
  await st.recordTabs(tabsRec(A, [tab(0), tab(1)]));
  await st.recordTabs(tabsRec(B, [tab(5, { host: "grok.com", path: "/" })]));
  await st.recordSignin(sign(A, { host: "claude.ai", signedIn: true }));
  await st.recordSignin(sign(B, { host: "grok.com", signedIn: false }));
  let v = await st.view();
  assert.equal(v.browsers.length, 1);
  assert.deepEqual(v.browsers[0].profiles.map((p) => [p.label, p.tabs.length, p.signin.map((s) => [s.host, s.signedIn])]), [
    ["Chrome profile 1", 2, [["claude.ai", true]]],
    ["Chrome profile 2", 1, [["grok.com", false]]],
  ]);
  await st.recordTabs(tabsRec(A, [], { t: iso(T0 + 1000) }));
  v = await st.view();
  assert.equal(v.browsers[0].profiles[0].tabs.length, 0, "an empty snapshot is a real answer and replaces the last");
  assert.equal(v.browsers[0].profiles[1].tabs.length, 1, "the other profile is untouched");
  assert.ok(!JSON.stringify([...store.m]).includes("history"), "no tab history");
});

test("the same install id under two browsers is two entries (BR1: src is the browser)", async () => {
  const { st } = mk();
  await st.recordTabs(tabsRec(A, [tab(0)], { src: "ext:chrome" }));
  await st.recordTabs(tabsRec(A, [tab(1), tab(2)], { src: "ext:brave" }));
  const v = await st.view();
  assert.deepEqual(v.browsers.map((b) => [b.name, b.profiles[0].tabs.length]), [["Brave", 2], ["Chrome", 1]]);
});

test("BR2: a label is set in Minion, survives new snapshots, and a profile unheard for 30 days is offered for removal, never removed", async () => {
  const { st, clock } = mk();
  await st.recordTabs(tabsRec(A, [tab(0)]));
  await st.rename("chrome", A, "  Work\u0000 profile ");
  await st.recordTabs(tabsRec(A, [tab(1)]));
  let p = (await st.view()).browsers[0].profiles[0];
  assert.deepEqual([p.label, p.custom, p.removable], ["Work profile", true, false]);
  await assert.rejects(st.rename("chrome", B, "x"), /No such profile/);
  await assert.rejects(st.rename("chrome", A, "  "), /not empty/);
  await assert.rejects(st.rename("chrome", A, "x".repeat(41)), /40/);
  clock.t += 31 * 86_400_000;
  p = (await st.view()).browsers[0].profiles[0];
  assert.equal(p.removable, true);
  assert.equal(p.label, "Work profile", "still listed");
  await st.forget("chrome", A);
  assert.deepEqual((await st.view()).browsers, []);
});

test("BR3: stale after 15 minutes; BR5: sign-in is the last seen, with its time", async () => {
  const { st, clock } = mk();
  await st.recordTabs(tabsRec(A, [tab(0)]));
  await st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, name: "Shaun" }));
  clock.t += 14 * 60_000;
  assert.equal((await st.view()).browsers[0].profiles[0].stale, false);
  clock.t += 2 * 60_000;
  const p = (await st.view()).browsers[0].profiles[0];
  assert.equal(p.stale, true);
  assert.deepEqual(p.signin, [{ host: "claude.ai", signedIn: true, name: "Shaun", t: iso(T0) }], "still there, as of its own time");
});

test("BR7: one hub row per profile with its label; signin rows; glance is at most 8 rows of words", async () => {
  const { st } = mk();
  await st.recordTabs(tabsRec(A, [tab(0)]));
  await st.rename("chrome", A, "Work");
  await st.recordSignin(sign(A, { host: "claude.ai", signedIn: true }));
  const rows = await st.rows("browser.tabs", {});
  assert.deepEqual(rows.map((r) => [r.subj, r.stale, r.p.label, r.p.browser, r.p.tabs.length]), [[`profile:${A}`, false, "Work", "chrome", 1]]);
  assert.deepEqual((await st.rows("browser.tabs", { subject: `profile:${B}` })), []);
  assert.deepEqual((await st.rows("browser.tabs", { since: iso(T0 + 1) })), []);
  const s = await st.rows("browser.signin", {});
  assert.deepEqual(s[0].p.sites.map((x) => [x.host, x.signedIn]), [["claude.ai", true]]);
  assert.deepEqual(await st.glanceRows(), [{ label: "Chrome · Work", value: "1 AI tab · signed in: claude.ai" }]);
  for (let i = 0; i < 12; i++) await st.recordTabs(tabsRec(String(i).padStart(26, "c"), []));
  assert.ok((await st.glanceRows()).length <= 8);
  assert.deepEqual(await mk().st.glanceRows(), [{ label: "No browser reporting", value: "install the extension" }]);
});

test("records carrying an email, a JWT or a cookie are refused whole and change nothing (BR3, BR4, H7)", async () => {
  const { st, store } = mk();
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc";
  const bad = [
    () => st.recordTabs(tabsRec(A, [tab(0, { title: "mail jane@example.com" })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { title: `token ${jwt}` })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { title: "sessionid=0123456789abcdef0123; Path=/" })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { title: "Bearer " + "x".repeat(48) })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { path: "/u/jane.doe%40example.com" })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { title: "jane＠example.com" })])),
    () => st.recordTabs(tabsRec(A, [{ ...tab(0), cookie: "x" }])),
    () => st.recordTabs(tabsRec(A, [tab(0, { path: "/c?q=1" })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { host: "example.com" })])),
    () => st.recordTabs(tabsRec(A, Array.from({ length: 41 }, (_, i) => tab(i)))),
    () => st.recordTabs(tabsRec(A, [tab(0, { title: "t".repeat(121) })])),
    () => st.recordTabs(tabsRec(A, [tab(0, { path: "/" + "p".repeat(200) })])),
    () => st.recordTabs(tabsRec("short", [tab(0)], { subj: "profile:short" })),
    () => st.recordTabs(tabsRec(A, [tab(0)], { src: "mcp:claude" })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, name: "jane@example.com" })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, name: "jane＠example.com" })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, name: "n".repeat(61) })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, name: jwt })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: "yes" })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, cookie: "a=b" })),
    () => st.recordSignin(sign(A, { host: "claude.ai", signedIn: true, accountId: "1" })),
    () => st.recordSignin(sign(A, { host: "evil.example", signedIn: true })),
  ];
  for (const [i, f] of bad.entries()) await assert.rejects(f, (e) => e.refusal === true, `case ${i} is refused`);
  assert.equal(store.m.size, 0, "nothing was kept, not even the profile");
});

test("secretShaped leaves ordinary titles and uuid paths alone", () => {
  for (const ok of ["Chat about the Q4 plan", "/chat/3f2c9a1e-5b7d-4c1a-9e0f-1234567890ab", "Shaun", "Sign in - Claude", "a=b"]) assert.equal(secretShaped(ok), false, ok);
  assert.equal(secretShaped("a%zz"), true, "text that will not decode is refused");
  assert.throws(() => profileOf("browser:chrome"), /profile:/);
  assert.ok(loadSites().includes("claude.ai"));
});
