// The plugin docs (docs/plugins/) must not fall behind the code. Every list below is read from the code, not typed here:
// the `minion` object is built by the real shim, `window.minion` by the real preload, the manifest vocabulary comes from manifest.mjs.
// A failure names what is missing and the page to update. It checks that a name is mentioned, not that the words are right.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createRpc } from "./rpc.mjs";
import { ACTIVATION, CONTRIBUTIONS, PERMISSIONS, PREF_TYPES, SLOTS, TOOL_FIELDS, validateManifest } from "./manifest.mjs";
import { cleanGlanceRows, cleanPref } from "./clean.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.join(here, "..", "..", "docs", "plugins");
const doc = (name) => fs.readFileSync(path.join(docsDir, name), "utf8");

function expectMentioned(file, names, wrap, what) {
  const text = doc(file);
  const missing = names.filter((n) => !text.includes(wrap(n)));
  assert.deepEqual(missing, [], `docs/plugins/${file} does not mention ${what}: ${missing.join(", ")}. Add each to docs/plugins/${file} (written as ${missing[0] ? wrap(missing[0]) : "…"}).`);
}
const code = (n) => `\`${n}\``;
// The names `obj.<name>` the source of a function reads, e.g. fieldsRead(fn, "m") for `m.id`, `m.title`.
const fieldsRead = (src, v) => [...new Set([...src.matchAll(new RegExp(`\\b${v}\\??\\.([A-Za-z]\\w*)`, "g"))].map((x) => x[1]))];

// Every function path under an object: { ui: { post() } } -> ["ui.post"]; plain values are listed too (id, version, dataDir).
const walk = (o, prefix = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? walk(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

async function shimMembers() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-docs-"));
  const out = path.join(dir, "members.json");
  const main = path.join(dir, "index.mjs");
  fs.writeFileSync(main, `import fs from "node:fs";
const walk = ${walk.toString()};
export default (minion) => { fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(walk(minion))); };\n`);
  const child = fork(path.join(here, "shim.mjs"), [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const rpc = createRpc({ post: (m) => child.send(m), on: (fn) => child.on("message", fn) }, { timeoutMs: 5000 });
  try { await rpc.call("init", { id: "docs-probe", version: "1.0.0", dataDir: dir, main: `file://${main}` }); } finally { child.kill("SIGKILL"); }
  return JSON.parse(fs.readFileSync(out, "utf8"));
}

test("every member of the minion object is in backend-api.md", async () => {
  const members = await shimMembers();
  assert.ok(members.length > 20 && members.includes("ui.post"), "the probe read the shim's minion object");
  expectMentioned("backend-api.md", members, (n) => `minion.${n}`, "members of the `minion` object (tray/plugins/shim.mjs)");
});

test("every event a plugin can hear is in backend-api.md", () => {
  const host = fs.readFileSync(path.join(here, "host.mjs"), "utf8");
  const shim = fs.readFileSync(path.join(here, "shim.mjs"), "utf8");
  const events = new Set([
    ...[...host.matchAll(/(?:emit\([^,()]+(?:\([^)]*\))?,|broadcast\()\s*"([\w.]+)"/g)].map((m) => m[1]),
    ...[...shim.matchAll(/emit\("([\w.]+)"/g)].map((m) => m[1]),
  ]);
  assert.ok(events.has("start") && events.has("usage.changed") && events.has("wake"), `the event scan found the known events (got ${[...events]})`);
  expectMentioned("backend-api.md", [...events], code, "events (tray/plugins/host.mjs, shim.mjs)");
});

test("every window.minion member is in page-api.md", () => {
  const src = fs.readFileSync(path.join(here, "page-preload.cjs"), "utf8");
  let exposed = null;
  const electron = { contextBridge: { exposeInMainWorld: (name, api) => { exposed = { name, api }; } }, ipcRenderer: { invoke() {}, on() {} } };
  vm.runInNewContext(src, { require: () => electron });
  assert.equal(exposed?.name, "minion");
  const members = walk(exposed.api);
  assert.ok(members.includes("call") && members.includes("prefs.onChange"), "the preload was read");
  expectMentioned("page-api.md", members, (n) => `window.minion.${n}`, "members of `window.minion` (tray/plugins/page-preload.cjs)");
});

test("every permission, contribution, activation, tool field and preference type is in manifest.md", () => {
  expectMentioned("manifest.md", [...PERMISSIONS], code, "permissions (PERMISSIONS in tray/plugins/manifest.mjs)");
  expectMentioned("manifest.md", [...CONTRIBUTIONS], code, "`contributes` keys (CONTRIBUTIONS in tray/plugins/manifest.mjs)");
  expectMentioned("manifest.md", [...PREF_TYPES], code, "preference types (PREF_TYPES in tray/plugins/manifest.mjs)");
  expectMentioned("manifest.md", TOOL_FIELDS, code, "`tools` fields (TOOL_FIELDS in tray/plugins/manifest.mjs)");
  const events = [...ACTIVATION.source.matchAll(/(on[A-Z]\w*)/g)].map((m) => m[1]);
  assert.ok(events.includes("onStartup"));
  expectMentioned("manifest.md", events, (n) => n, "activation events (ACTIVATION in tray/plugins/manifest.mjs)");
});

test("every manifest and topic field the validator reads is in manifest.md", () => {
  const src = fs.readFileSync(path.join(here, "manifest.mjs"), "utf8");
  const fn = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf("\n}\n", src.indexOf(`function ${name}(`)));
  const top = fieldsRead(fn("validateManifest"), "m").filter((k) => !["minion"].includes(k));
  assert.ok(top.includes("apiVersion") && top.includes("defaultEnabled"), "the top-level scan worked");
  expectMentioned("manifest.md", [...top, "version", "main"], code, "manifest fields (validateManifest in tray/plugins/manifest.mjs)");
  const topic = fieldsRead(fn("checkContributes"), "t").filter((k) => !["length"].includes(k));
  assert.ok(topic.includes("header") && topic.includes("parent") && topic.includes("sidebar"), "the topic-field scan worked");
  expectMentioned("manifest.md", [...topic, "icon", "color"], code, "topic fields (checkContributes in tray/plugins/manifest.mjs)");
  expectMentioned("manifest.md", fieldsRead(fn("checkContributes"), "p").filter((k) => k !== "length"), code, "preference fields (checkContributes in tray/plugins/manifest.mjs)");
  expectMentioned("manifest.md", fieldsRead(fs.readFileSync(path.join(here, "clean.mjs"), "utf8").slice(fs.readFileSync(path.join(here, "clean.mjs"), "utf8").indexOf("export function cleanPref")), "d"), code, "preference fields (cleanPref in tray/plugins/clean.mjs)");
});

test("every glance row field, card field and slot is in ui.md", () => {
  const src = fs.readFileSync(path.join(here, "clean.mjs"), "utf8");
  const rows = fieldsRead(src.slice(src.indexOf("export function cleanGlanceRows")), "r").filter((k) => k !== "length");
  assert.ok(rows.includes("meter") && rows.includes("card") && rows.includes("account"), "the row-field scan worked");
  expectMentioned("ui.md", rows, code, "glance row fields (cleanGlanceRows in tray/plugins/clean.mjs)");
  const card = fieldsRead(src.slice(src.indexOf("function cleanCard"), src.indexOf("export function cleanGlanceRows")), "c").filter((k) => k !== "length");
  expectMentioned("ui.md", card.map((k) => `card.${k}`), code, "hover-card fields (cleanCard in tray/plugins/clean.mjs)");
  expectMentioned("ui.md", [...SLOTS, "glance.tab"], code, "slots (SLOTS in tray/plugins/manifest.mjs, docs/specs/minion-modules.md)");
});

test("the manifest in manifest.md is one the validator accepts", () => {
  const block = /```json\n([\s\S]*?)```/.exec(doc("manifest.md"))[1];
  const pkg = JSON.parse(block);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minion-docs-"));
  for (const f of ["index.mjs", "page.html", "day.html", "icon.svg"]) fs.writeFileSync(path.join(dir, f), "");
  const r = validateManifest(pkg, pkg.minion.id, dir);
  assert.ok(r.ok, `the example in docs/plugins/manifest.md no longer validates: ${r.reason}. Fix the example.`);
});

test("cleanGlanceRows and cleanPref still behave as ui.md and manifest.md say", () => {
  const [r] = cleanGlanceRows([{ label: "x".repeat(200), value: 5, meter: 500, level: "bad", status: "working", icon: "claude", open: "a-1", account: "acc", card: { lines: new Array(12).fill({ label: "a", value: "b" }), spark: [1, "x", 200] } }], { accounts: true });
  assert.equal(r.label.length, 80);
  assert.equal(r.value, "5");
  assert.equal(r.meter, 100);
  assert.equal(r.account, "acc");
  assert.equal(r.card.lines.length, 8);
  assert.deepEqual(r.card.spark, [1, 0, 100]);
  assert.equal(cleanGlanceRows(new Array(60).fill({ label: "a" })).length, 50);
  assert.equal(cleanGlanceRows([{ label: "a", account: "acc" }])[0].account, undefined);
  assert.equal(cleanPref({ type: "number", min: 1, max: 5 }, 9), 5);
  assert.equal(cleanPref({ type: "time" }, "25:00"), undefined);
  assert.equal(cleanPref({ type: "string" }, "y".repeat(600)).length, 500);
});
