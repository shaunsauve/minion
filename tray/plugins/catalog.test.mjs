// PLUG-5 test (h) (docs/specs/minion-plugins.md): fixture catalogs through an injected fetcher, no network. CT2, CT3, CT4, CT8.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cardState, CATALOG_URL, createCatalog, parseCatalog, TIMES, unlisted } from "./catalog.mjs";

const entry = (id, extra = {}) => ({
  id, name: id, author: "Jane", description: "does a thing", homepage: "https://example.com", version: "1.0.0", firstParty: false,
  minAppVersion: "0.1.0", apiVersion: 1, permissions: { notify: true }, url: `https://example.com/${id}.tgz`, sha256: "a".repeat(64), ...extra,
});
const doc = (plugins, extra = {}) => JSON.stringify({ schema: 1, updated: "2026-12-12T00:00:00Z", plugins, ...extra });

test("a bad entry is dropped and the rest kept; schema 2 is refused; a non-first-party entry with a bundled id is dropped (CT2)", () => {
  const logs = [];
  const r = parseCatalog(doc([
    entry("good"), entry("Bad_Id"), entry("nohash", { sha256: null }), entry("zip", { url: "https://example.com/x.zip" }),
    entry("http", { url: "http://example.com/x.tgz" }), entry("perm", { permissions: { sudo: true } }), entry("good"),
    entry("agents"), entry("fp", { firstParty: true, url: null, sha256: null }), "junk",
  ]), { bundledIds: ["agents"], log: (m) => logs.push(m) });
  assert.deepEqual(r.entries.map((e) => e.id), ["good", "fp"]);
  assert.equal(logs.length, 8);
  assert.match(logs.join("\n"), /dropped entry agents: id is a built-in plugin/);
  assert.match(parseCatalog(doc([], { schema: 2 })).error, /needs a newer Minion/);
});

test("compat and badges: Needs Minion for a too-new minAppVersion, Built-in from what is bundled not the flag, Update only for catalog installs, no downgrade (CT3, CT8, CT9)", () => {
  const ctx = (installed = []) => ({ installed, bundledIds: ["agents"], appVersion: "0.2.0" });
  assert.deepEqual([cardState(entry("a", { minAppVersion: "0.4.0" }), ctx()).badge, cardState(entry("a", { minAppVersion: "0.4.0" }), ctx()).note], ["needs", "Needs Minion 0.4.0"]);
  assert.equal(cardState(entry("a", { apiVersion: 9 }), ctx()).action, null);
  // Built-in follows the bundle: a firstParty:false entry for a bundled id is Built-in with no button, a firstParty:true one that is not bundled is not.
  assert.deepEqual([cardState(entry("agents"), ctx()).badge, cardState(entry("agents"), ctx()).action], ["builtin", null]);
  assert.deepEqual([cardState(entry("sched", { firstParty: true, url: null, sha256: null }), ctx()).badge, cardState(entry("sched", { firstParty: true, url: null, sha256: null }), ctx()).action], ["comes-with", null]);
  assert.equal(cardState(entry("fresh"), ctx()).action, "install");
  const mine = (version, kind = "catalog") => [{ id: "a", version, source: { kind }, status: "disabled" }];
  assert.equal(cardState(entry("a", { version: "1.1.0" }), ctx(mine("1.0.0"))).badge, "update");
  assert.equal(cardState(entry("a", { version: "1.1.0" }), ctx(mine("1.0.0", "folder"))).badge, "installed");
  assert.equal(cardState(entry("a", { version: "1.0.0" }), ctx(mine("1.1.0"))).badge, "installed");
  assert.equal(unlisted({ id: "gone", source: { kind: "catalog" } }, [entry("a")]), true);
  assert.equal(unlisted({ id: "gone", source: { kind: "folder" } }, [entry("a")]), false);
});

test("the cache is served offline with its age, refresh is rate limited, a schema-2 reply keeps the cache, daily tick (CT4)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-cat-"));
  const cacheFile = path.join(dir, "catalog-cache.json");
  let t = 1_000_000, reply = Buffer.from(doc([entry("one")])), calls = 0;
  const fetcher = async (url) => { calls++; assert.equal(url, CATALOG_URL); if (reply instanceof Error) throw reply; return reply; };
  const mk = () => createCatalog({ fetcher, cacheFile, now: () => t, log: () => {} });

  let c = mk();
  let v = await c.refresh();
  assert.deepEqual(v.entries.map((e) => e.id), ["one"]);
  assert.equal(v.fetchedAt, t);
  await c.refresh(); assert.equal(calls, 1, "within 5 minutes Browse reopening does not refetch");

  // Restart, no network: the cached list shows with its age and the footer reason.
  t += 3 * 86_400_000;
  reply = new Error("ENOTFOUND");
  c = mk();
  v = await c.refresh();
  assert.deepEqual(v.entries.map((e) => e.id), ["one"]);
  assert.equal(v.offline, true);
  assert.equal(v.error, "snowcreeksoftware.com did not answer");
  assert.equal(t - v.fetchedAt, 3 * 86_400_000);

  // A catalog this Minion cannot read does not replace the good one.
  reply = Buffer.from(doc([entry("two")], { schema: 2 }));
  v = await c.refresh({ force: true });
  assert.deepEqual(v.entries.map((e) => e.id), ["one"]);
  assert.match(v.error, /newer Minion/);

  // No cache and no network is empty with an error, not a crash.
  fs.rmSync(cacheFile);
  reply = new Error("down");
  v = await mk().refresh();
  assert.equal(v.empty, true);
  assert.ok(v.error);

  // The daily tick fetches only when 24 h old.
  reply = Buffer.from(doc([entry("three")]));
  c = mk(); await c.refresh({ force: true });
  const n = calls;
  t += TIMES.daily - 1; await c.tick(); assert.equal(calls, n);
  t += 2; await c.tick(); assert.equal(calls, n + 1);
});

test("README and icon are fetched only for listed ids; a non-PNG icon is refused (CT11)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-cat-"));
  const urls = [];
  const fetcher = async (url) => {
    urls.push(url);
    if (url.endsWith("catalog.json")) return Buffer.from(doc([entry("one"), entry("two")]));
    if (url.endsWith("README.md")) return Buffer.from("# hi");
    return url.includes("/one/") ? Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("x")]) : Buffer.from("<svg onload=alert(1)>");
  };
  const c = createCatalog({ fetcher, cacheFile: path.join(dir, "c.json"), readmeDir: path.join(dir, "readmes"), log: () => {} });
  await c.refresh();
  assert.equal(await c.readme("one"), "# hi");
  assert.equal(await c.readme("../../etc"), "");
  assert.match(await c.icon("one"), /^data:image\/png;base64,/);
  assert.equal(await c.icon("two"), "");
  assert.equal(urls.some((u) => u.includes("etc")), false);
  assert.ok(fs.existsSync(path.join(dir, "readmes", "one.md")));
});
