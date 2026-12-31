// PLUG-5 test (i) (docs/specs/minion-plugins.md): the install pipeline with a fake fetcher and archives built in memory (no network, no tar binary).
// Bad archives each fail and leave plugins/ and the downloads folder empty; good ones install Disabled with source.kind "catalog"; updates (CT9).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { httpsFetcher, installFromCatalog, LIMITS, readTgz } from "./fetchinstall.mjs";
import { createPluginHost } from "./host.mjs";
import { makeClock, makeTree, makeWorld, pkg } from "./testkit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// A ustar writer: enough to craft hostile entries. type "0" file, "5" dir, "2" symlink, "1" hard link.
function tar(entries) {
  const blocks = [];
  for (const { name, data = "", type = "0", link = "" } of entries) {
    const body = Buffer.from(data), h = Buffer.alloc(512);
    h.write(name, 0, 100); h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(body.length.toString(8).padStart(11, "0") + "\0", 124); h.write("00000000000\0", 136);
    h.write("        ", 148); h.write(type, 156); h.write(link, 157, 100); h.write("ustar\0" + "00", 257);
    h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const PKG = (version = "1.0.0", permissions = { notify: true }) => ({ ...pkg("standup", { permissions }), version });
const files = (p, prefix = "") => [{ name: `${prefix}package.json`, data: JSON.stringify(p) }, { name: `${prefix}index.mjs`, data: "export default () => ({});\n" }];
const entryFor = (archive, p = PKG(), extra = {}) => ({
  id: "standup", name: "Standup", author: "Jane", description: "d", homepage: "https://example.com", version: p.version, firstParty: false,
  minAppVersion: "0.1.0", apiVersion: 1, permissions: p.minion.permissions ?? {}, url: "https://example.com/standup.tgz", sha256: sha(archive), ...extra,
});

function setup() {
  const tree = makeTree({}, {});
  const clock = makeClock(), world = makeWorld();
  const host = createPluginHost({ ...tree, shimPath: path.join(here, "shim.mjs"), fork: world.fork, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, services: { log: () => {} } });
  const downloadsDir = path.join(tree.root, "plugin-downloads");
  const run = (archive, entry, mode = "install") => installFromCatalog({ entry, mode, fetcher: async () => archive, downloadsDir, host, bundledIds: [], appVersion: "0.2.0" });
  const leftovers = () => [...(fs.existsSync(tree.userDir) ? fs.readdirSync(tree.userDir) : []), ...(fs.existsSync(downloadsDir) ? fs.readdirSync(downloadsDir) : [])];
  return { tree, host, run, leftovers };
}

test("a bad package fails at its own step and leaves plugins/ and the downloads folder empty (CT5, CT7)", async () => {
  const good = tar(files(PKG(), "standup/"));
  const rows = [
    ["wrong sha256", good, { sha256: "0".repeat(64) }, /does not match the catalog/],
    ["permissions grew", tar(files(PKG("1.0.0", { notify: true, exec: ["curl"] }), "standup/")), {}, /asks for Run these programs if installed: curl, which the catalog does not list/],
    ["version differs", tar(files(PKG("1.0.1"), "standup/")), { version: "1.0.0" }, /version 1\.0\.1, the catalog lists 1\.0\.0/],
    ["dot-dot", tar([...files(PKG()), { name: "../../.zshrc", data: "x" }]), {}, /unsafe path/],
    ["absolute", tar([...files(PKG()), { name: "/etc/passwd", data: "x" }]), {}, /unsafe path/],
    ["symlink", tar([...files(PKG()), { name: "link", type: "2", link: "/etc/passwd" }]), {}, /link or special file/],
    ["hard link", tar([...files(PKG()), { name: "hl", type: "1", link: "index.mjs" }]), {}, /link or special file/],
    ["not a tgz", Buffer.from("PK\x03\x04 nope"), {}, /not a \.tgz/],
  ];
  for (const [why, archive, extra, re] of rows) {
    const s = setup();
    // The entry always lists the plain 1.0.0 / notify package; only the archive differs, so a mismatch is the archive's fault.
    const e = { ...entryFor(archive, PKG()), ...extra };
    await assert.rejects(s.run(archive, e), re, why);
    assert.deepEqual(s.leftovers(), [], `${why} left files behind`);
    assert.equal(s.host.list().length, 0, why);
  }
  // Oversized: the cap is on unpacked bytes, checked from headers before anything is written.
  const big = tar([...files(PKG(), "standup/"), { name: "standup/blob", data: "x".repeat(4096) }]);
  const was = LIMITS.unpacked;
  LIMITS.unpacked = 1024;
  try { assert.throws(() => readTgz(big), /too large/); } finally { LIMITS.unpacked = was; }
});

test("a good .tgz installs Disabled with the catalog as its source, with or without a top-level folder; a download failure installs nothing (CT5, CT6)", async () => {
  for (const prefix of ["standup/", "package/", ""]) {
    const s = setup();
    const a = tar(files(PKG(), prefix));
    assert.equal(await s.run(a, entryFor(a)), "standup");
    const p = s.host.list().find((x) => x.id === "standup");
    assert.equal(p.status, "disabled");
    assert.equal(p.enabled, false);
    assert.equal(p.source.kind, "catalog");
    assert.equal(p.source.sha256, sha(a));
    assert.deepEqual(s.leftovers(), ["standup"]);
  }
  const s = setup();
  const e = entryFor(Buffer.from("x"));
  await assert.rejects(installFromCatalog({ entry: e, mode: "install", fetcher: async () => { throw new Error("offline"); }, downloadsDir: path.join(s.tree.root, "d"), host: s.host, appVersion: "0.2.0" }), /Could not download standup/);
  assert.deepEqual(s.leftovers(), []);
});

test("update: same permissions keep the enabled state, new ones need consent, a failed one keeps the old folder, no downgrade (CT9)", async () => {
  const s = setup();
  const a1 = tar(files(PKG("1.0.0"), "standup/"));
  await s.run(a1, entryFor(a1, PKG("1.0.0")));
  await s.host.enable("standup", { consent: true });
  await assert.rejects(s.run(a1, entryFor(a1, PKG("1.0.0")), "update"), /already installed/);

  const a2 = tar(files(PKG("1.1.0"), "standup/"));
  await s.run(a2, entryFor(a2, PKG("1.1.0")), "update");
  let p = s.host.list().find((x) => x.id === "standup");
  assert.equal(p.version, "1.1.0");
  assert.equal(p.enabled, true, "same permsHash comes back as it was");

  // A mismatching update fails before anything is replaced.
  const bad = tar(files(PKG("1.2.0", { notify: true, exec: ["curl"] }), "standup/"));
  await assert.rejects(s.run(bad, entryFor(bad, PKG("1.2.0"), { permissions: { notify: true } }), "update"), /asks for/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.tree.userDir, "standup", "package.json"), "utf8")).version, "1.1.0");

  const a3 = tar(files(PKG("1.3.0", { notify: true, accounts: "read" }), "standup/"));
  await s.run(a3, entryFor(a3, PKG("1.3.0", { notify: true, accounts: "read" })), "update");
  p = s.host.list().find((x) => x.id === "standup");
  assert.equal(p.version, "1.3.0");
  assert.equal(p.enabled, false);
  assert.equal(p.needsConsent, true);
  assert.equal(p.reason, "needs your OK for new permissions");
  await assert.rejects(s.run(a1, entryFor(a1, PKG("1.0.0")), "update"), /already installed|cannot be updated/);
});

test("the real fetcher follows redirects by policy, caps the body and sends no cookies (CT1, CT5)", async () => {
  const seen = [];
  const mkFetch = (routes) => async (url, init) => {
    seen.push([url, init.credentials, init.headers["user-agent"]]);
    const r = routes[url] ?? { status: 404 };
    return { status: r.status ?? 200, ok: (r.status ?? 200) < 300, headers: { get: () => r.to ?? null }, body: (async function* () { yield Buffer.from(r.body ?? ""); })() };
  };
  const f = httpsFetcher(mkFetch({
    "https://snowcreeksoftware.com/a": { status: 302, to: "https://evil.example/x" },
    "https://github.com/dl": { status: 302, to: "https://cdn.example/dl" },
    "https://cdn.example/dl": { body: "bytes" },
    "https://snowcreeksoftware.com/big": { body: "x".repeat(50) },
  }), { userAgent: "Minion/0.2.0" });
  await assert.rejects(f("https://snowcreeksoftware.com/a", { maxBytes: 10, timeoutMs: 1000 }), /refused redirect/);
  assert.equal((await f("https://github.com/dl", { maxBytes: 10, timeoutMs: 1000, redirects: "https" })).toString(), "bytes");
  await assert.rejects(f("https://snowcreeksoftware.com/big", { maxBytes: 10, timeoutMs: 1000 }), /too large/);
  await assert.rejects(f("http://snowcreeksoftware.com/a", { maxBytes: 10, timeoutMs: 1000 }), /refused/);
  assert.ok(seen.every(([, c, ua]) => c === "omit" && ua === "Minion/0.2.0"));
});
