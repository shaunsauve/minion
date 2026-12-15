// E51-A spec (a): the new permissions and the services contribution validate, and the consent words say what they grant (P7).
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { describePermissions, permsHash, readPlugin, topicsOf } from "./manifest.mjs";
import { makeTree, pkg } from "./testkit.mjs";

const read = (id, minion) => { const t = makeTree({ [id]: pkg(id, minion) }); return readPlugin(path.join(t.bundledDir, id), id); };

test("usage, serve and services validate and are described in CP2's words; a bad value is refused", () => {
  const ok = read("phoney", { permissions: { usage: "read", serve: "lan", services: ["activity.now"], notify: true } });
  assert.equal(ok.ok, true, ok.reason);
  assert.deepEqual(describePermissions(ok.manifest.permissions), [
    "Read your plan usage", "Ask Activity which agents are running", "Serve to phones you pair, on your network", "Show notifications",
  ]);
  for (const bad of [{ usage: "write" }, { serve: "wan" }, { services: ["Activity.now"] }, { services: ["a.b", "a.b"] }, { services: "activity.now" }]) assert.equal(read("phoney", { permissions: bad }).ok, false, JSON.stringify(bad));
  assert.equal(read("prov", { contributes: { services: [{ name: "activity.now", timeout: 2000 }] } }).ok, true);
  for (const bad of [[{ name: "nodot" }], [{ name: "a.b", timeout: 5 }], [{ name: "a.b" }, { name: "a.b" }], "a.b"]) assert.equal(read("prov", { contributes: { services: bad } }).ok, false, JSON.stringify(bad));
});

test("the consent hash changes when usage, serve or services is requested, so a version that adds one is off again (P7)", () => {
  const base = { notify: true };
  assert.notEqual(permsHash(base), permsHash({ ...base, usage: "read" }));
  assert.notEqual(permsHash(base), permsHash({ ...base, serve: "lan" }));
  assert.notEqual(permsHash(base), permsHash({ ...base, services: ["activity.now"] }));
});

test("a topic's prefs is true, false or \"page\"; \"page\" still marks the topic that carries the settings (2026-12-15)", () => {
  const topics = (prefs) => ({ topics: [{ id: "a", label: "A" }, { id: "b", label: "B", ...(prefs === undefined ? {} : { prefs }) }] });
  for (const bad of ["host", 1, null, "true"]) assert.equal(read("pg", { contributes: topics(bad) }).ok, false, JSON.stringify(bad));
  for (const good of [true, false, "page"]) assert.equal(read("pg", { contributes: topics(good) }).ok, true, JSON.stringify(good));
  assert.deepEqual(topicsOf(topics("page")).map((t) => t.prefs), [false, "page"]);
  assert.deepEqual(topicsOf(topics(true)).map((t) => t.prefs), [false, true]);
  assert.deepEqual(topicsOf(topics(undefined)).map((t) => t.prefs), [true, false]);
});
