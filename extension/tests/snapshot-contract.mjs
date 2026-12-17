/* One contract probe for lib/snapshot.js. Not a unit suite.
   Red first: temporarily keep `value` on a jar row in jarFromCookies, then:
     node tests/snapshot-contract.mjs
   That run must exit non-zero. Restore the drop of `value` and this file stays green.
   R7 oversized jar: temporarily return jar.slice(0, 10) from fitRecord when over CAP;
   that run must FAIL omit-jar / no `"jar":[`. Restore summaries-then-null. */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const snap = require(path.join(root, "lib/snapshot.js"));

let failed = 0;
function eq(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("ok", msg);
  }
}

const secret = "super-secret-value";
const jar = snap.jarFromCookies([
  { name: "a", value: secret, domain: "ex.com", path: "/", secure: true, httpOnly: true, expirationDate: 1700000000 }
]);
eq(jar.length === 1, "one cookie → one row");
eq(jar[0].value === undefined, "jar row has no value field");
eq(!JSON.stringify(jar).includes(secret), "stringify does not contain cookie value");
eq(jar[0].host === undefined, "jar row has no tab host");
eq(jar[0].name === "a" && jar[0].domain === "ex.com" && jar[0].path === "/", "name/domain/path kept");
eq(jar[0].expires === 1700000000, "expires is unix seconds");

const cookies = [
  { name: "s", value: "v1", domain: ".ex.com", path: "/", expirationDate: 1800000000 },
  { name: "orphan", value: "v2", domain: "other.com", path: "/" }
];
const tabs = [
  { id: 1, windowId: 1, url: "https://ex.com/a", title: "A", active: true, incognito: false, lastAccessed: 2 },
  { id: 2, windowId: 1, url: "https://ex.com/b", title: "B", active: false, incognito: false, lastAccessed: 1 }
];
const windows = [{ id: 1, focused: true, state: "normal" }];
const p = snap.buildP({ tabs, windows, cookies });
eq(p.jar.length === 2, "shared cookie is one row; no-tab cookie still present");
eq(p.jar.filter((r) => r.name === "s").length === 1, "two tabs sharing a cookie → one jar row");
eq(p.jar.some((r) => r.name === "orphan"), "cookie with no open tab is in jar");
eq(p.jar.every((r) => r.host === undefined && r.value === undefined), "no host/value on any jar row");
eq(p.tabs.length === 2, "both http(s) tabs listed");
eq(p.tabs[0].path === "/a" && p.tabs[0].host === "ex.com", "tab host+path");

let threw = false;
try { snap.assertSafeKeys({ cookies: [] }); } catch (e) { threw = true; }
eq(threw, "H7 key `cookies` refused");
let jarOk = true;
try { snap.assertSafeKeys({ jar: [] }); } catch (e) { jarOk = false; }
eq(jarOk, "key `jar` accepted");

const failP = snap.buildP({ tabs: [], cookiesError: true });
eq(failP.jarUnknown === true, "cookies API failure sets jarUnknown");
eq(!Object.prototype.hasOwnProperty.call(failP, "jar"), "failure omits jar (never jar: [])");
eq(!JSON.stringify(failP).includes('"jar":[]'), "stringify has no empty jar on failure");

const q = snap.buildP({
  tabs: [{ id: 3, windowId: 1, url: "https://ex.com/x?code=1#frag", title: "T", active: true, incognito: false }],
  windows,
  cookies: []
});
eq(q.tabs[0].path === "/x", "query and fragment stripped from path");
eq(!String(q.tabs[0].path).includes("?"), "path has no query");

const dropped = snap.buildP({
  tabs: [{ id: 4, windowId: 1, url: "https://user:pass@ex.com/secret", title: "T", active: true, incognito: false }],
  windows,
  cookies: []
});
eq(dropped.tabs.length === 0, "userinfo tab dropped");

const incog = snap.buildP({
  tabs: [{ id: 5, windowId: 1, url: "https://ex.com/", title: "T", active: true, incognito: true }],
  windows,
  cookies: []
});
eq(incog.tabs.length === 0, "incognito omitted");

const httpTab = snap.buildP({
  tabs: [{ id: 6, windowId: 1, url: "http://ex.com/plain", title: "T", active: true, incognito: false }],
  windows,
  cookies: []
});
eq(httpTab.tabs.length === 1 && httpTab.tabs[0].host === "ex.com", "http tabs included");

const rec = { kind: "browser.tabs", subj: "profile:test", p };
eq(snap.keysOk(rec), "built snapshot keys pass H7");
eq(snap.fitRecord(rec) != null, "normal snapshot fits the hub cap");

// R7: over 16 KB jar → summaries then omit jar; never a clipped list that looks complete.
const overCookies = [];
for (let i = 0; i < 200; i++) {
  overCookies.push({
    name: "cookie_" + i,
    value: "x".repeat(20),
    domain: "example.com",
    path: "/",
    expirationDate: 1800000000
  });
}
const overP = snap.buildP({ tabs: [], cookies: overCookies });
const unfitted = { kind: "browser.tabs", subj: "profile:test", p: overP };
eq(snap.utf8Bytes(JSON.stringify(unfitted)) > snap.CAP, "200-cookie snapshot exceeds CAP (16384)");
const fitted = snap.fitRecord(unfitted);
eq(fitted != null, "over-cap snapshot still sends summaries");
eq(!Object.prototype.hasOwnProperty.call(fitted.p, "jar"), "fitted p has no jar own-property");
eq(fitted.p.jarCount === 200, "jarCount is 200");
eq(typeof fitted.p.jarBytes === "number", "jarBytes is a number");
eq(fitted.p.jarMaxExpires === 1800000000, "jarMaxExpires is 1800000000");
eq(!JSON.stringify(fitted).includes('"jar":['), "stringify has no clipped jar array");

const skipRec = {
  kind: "browser.tabs",
  subj: "x".repeat(20000),
  p: { jar: [{ name: "a", domain: "example.com", path: "/", bytes: 1, expires: 1 }] }
};
eq(snap.fitRecord(skipRec) === null, "summaries still over CAP → skip (null)");

// A4 / R11: occupancy is observed from a getTargets-shaped list; never false; never H7 names.
const a4Tabs = [
  { id: 10, windowId: 1, url: "https://ex.com/driven", title: "D", active: true, incognito: false, lastAccessed: 3 },
  { id: 11, windowId: 1, url: "https://ex.com/idle", title: "I", active: false, incognito: false, lastAccessed: 2 }
];
function tabById(p, id) {
  return p.tabs.find((t) => t.tabId === id);
}
function omitted(rec, k) {
  return rec && !Object.prototype.hasOwnProperty.call(rec, k) && rec[k] !== false;
}
const a4On = snap.buildP({
  tabs: a4Tabs,
  windows,
  cookies: [],
  targets: [{ tabId: 10, attached: true }, { type: "worker", attached: true }]
});
eq(tabById(a4On, 10).debugAttached === true, "A4 attached+tabId → debugAttached: true");
eq(omitted(tabById(a4On, 11), "debugAttached"), "A4 sibling without match omits debugAttached");

const a4False = snap.buildP({
  tabs: a4Tabs, windows, cookies: [],
  targets: [{ tabId: 10, attached: false }]
});
eq(a4False.tabs.every((t) => omitted(t, "debugAttached")), "A4 attached false omits field");

const a4Missing = snap.buildP({ tabs: a4Tabs, windows, cookies: [] });
eq(a4Missing.tabs.every((t) => omitted(t, "debugAttached")), "A4 missing list omits field");

const a4Empty = snap.buildP({ tabs: a4Tabs, windows, cookies: [], targets: [] });
eq(a4Empty.tabs.every((t) => omitted(t, "debugAttached")), "A4 empty list omits field");

const a4Worker = snap.buildP({
  tabs: a4Tabs, windows, cookies: [],
  targets: [{ type: "worker", attached: true }]
});
eq(a4Worker.tabs.every((t) => omitted(t, "debugAttached")), "A4 worker without tabId omits field");

const a4Ff = snap.buildP({ tabs: a4Tabs, windows, cookies: [] });
eq(a4Ff.tabs.every((t) => omitted(t, "debugAttached")), "A4 Firefox-shaped (no targets) omits field (never false)");

eq(!snap.keysOk({ debugger: true }), "A4 keysOk rejects key debugger");
eq(!snap.keysOk({ session: true }), "A4 keysOk rejects key session");

// A6 / F002: glance is counts/flags; Firefox omits attachedCount; no H7 names.
const gOn = snap.glanceFromP(a4On, {
  sampled: true,
  at: "2026-01-01T00:00:00.000Z",
  signedIn: [{ host: "grok.com", signedIn: true, name: "Ada" }],
  usage: [{ host: "grok.com", windows: { "5h": [null, null], "week": [12, null] } }]
});
eq(gOn.attachedCount === 1, "A6 Chromium glance attachedCount from last snapshot");
eq(gOn.jarCount === 0, "A6 jarCount is a number when jar is present");
eq(!Object.prototype.hasOwnProperty.call(gOn, "jar"), "A6 glance has no jar array");
eq(gOn.signedIn.length === 1 && gOn.signedIn[0].signedIn === true && gOn.signedIn[0].name === undefined, "A6 signedIn is flags only");
eq(snap.keysOk(gOn), "A6 glance keysOk");
eq(!JSON.stringify(gOn).includes('"session"'), "A6 glance JSON has no session key");
eq(!snap.keysOk({ op: "glance", session: true }), "A6 keysOk rejects session on a popup message");

const gFf = snap.glanceFromP(a4Ff, { sampled: false, at: "2026-01-01T00:00:00.000Z" });
eq(omitted(gFf, "attachedCount"), "A6 Firefox-shaped glance omits attachedCount");
eq(snap.keysOk(gFf), "A6 Firefox glance keysOk");

const gZero = snap.glanceFromP(a4Empty, { sampled: true, at: "2026-01-01T00:00:00.000Z" });
eq(omitted(gZero, "attachedCount"), "A6 sampled none attached omits attachedCount (never 0)");

const gUnk = snap.glanceFromP(failP, { sampled: false, at: "2026-01-01T00:00:00.000Z" });
eq(gUnk.jarUnknown === true, "A6 jarUnknown glance");
eq(omitted(gUnk, "jarCount"), "A6 jarUnknown omits jarCount");

if (failed) {
  console.error(failed + " assertion(s) failed");
  process.exit(1);
}
console.log("snapshot-contract: all passed");
