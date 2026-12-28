// NO-FOLD: E82 in-app update — 17-row GitHub check/offer/apply table (docs/specs/minion-app-update.md).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { apply, check, dismiss, helperSource, yes } from "./app-update.mjs";

const tray = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "minion-upd-"));

function fourAssets(ver, digest = "sha256:" + "ab".repeat(32)) {
  const names = [
    `Minion-${ver}-arm64.dmg`,
    `Minion-${ver}-x64.dmg`,
    `Minion-${ver}-macos12-arm64.dmg`,
    `Minion-${ver}-macos12-x64.dmg`,
  ];
  return names.map((name) => ({
    name,
    browser_download_url: `https://github.com/shaunsauve/minion/releases/download/v${ver}/${name}`,
    digest,
  }));
}

function latest(tag, extra = {}) {
  const ver = String(tag).replace(/^v/, "");
  return {
    tag_name: tag,
    prerelease: extra.prerelease === true,
    assets: extra.assets ?? fourAssets(ver, extra.digest),
  };
}

function trackingFetcher(payload) {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    if (typeof payload === "function") return payload(url);
    if (payload && payload.throw) throw payload.throw;
    if (payload && payload.status && payload.status !== 200) return { status: payload.status };
    return payload;
  };
  return { calls, fetcher };
}

function emptyCask(dir) {
  const root = path.join(dir, "Caskroom");
  fs.mkdirSync(root, { recursive: true });
  return [root];
}

function minionCask(dir) {
  const root = path.join(dir, "Caskroom");
  fs.mkdirSync(path.join(root, "minion"), { recursive: true });
  return [root];
}

function base(over = {}) {
  const dir = over.dir ?? tmp();
  return {
    packaged: true,
    version: "0.4.0",
    arch: "arm64",
    family: "default",
    caskroomRoots: emptyCask(dir),
    checkEnabled: true,
    dismissed: null,
    userData: path.join(dir, "udata"),
    dir,
    ...over,
  };
}

const ROWS = [
  { n: 1, name: "packaged false does not fetch",
    ctx: { packaged: false },
    want: { fetch: 0 } },
  { n: 12, name: "Caskroom minion skips fetch (brew)",
    brew: true,
    want: { fetch: 0, status: "brew", offer: false } },
  { n: 13, name: "fake brew on PATH still fetches",
    fakeBrewPath: true,
    payload: latest("v0.5.0"),
    want: { fetch: 1, offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 2, name: "default arm64 offers matching dmg only",
    payload: latest("v0.5.0"),
    want: { fetch: 1, offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 3, name: "macos12 x64 offers matching dmg only",
    ctx: { arch: "x64", family: "macos12" },
    payload: latest("v0.5.0"),
    want: { fetch: 1, offerName: "Minion-0.5.0-macos12-x64.dmg" } },
  { n: 4, name: "same version is current",
    ctx: { version: "0.5.0" },
    payload: latest("v0.5.0"),
    want: { status: "current", offer: false } },
  { n: 5, name: "older latest is not an offer",
    payload: latest("v0.3.0"),
    want: { status: "current", offer: false } },
  { n: 6, name: "500 is unknown not current",
    payload: { status: 500 },
    want: { status: "unknown", offer: false } },
  { n: 7, name: "other family only is unknown",
    payload: latest("v0.5.0", { assets: fourAssets("0.5.0").filter((a) => a.name.includes("macos12")) }),
    want: { status: "unknown", offer: false } },
  { n: 8, name: "missing digest may offer; apply refuses",
    payload: latest("v0.5.0", { digest: null }),
    apply: "missing-digest",
    want: { offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 9, name: "digest mismatch refuses apply; dest untouched",
    payload: latest("v0.5.0"),
    apply: "bad-digest",
    want: { offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 10, name: "prerelease ignored",
    payload: latest("v0.5.0", { prerelease: true }),
    want: { offer: false } },
  { n: 11, name: "check never applies",
    payload: latest("v0.5.0"),
    want: { apply: 0, offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 14, name: "check off automatic does not fetch",
    ctx: { checkEnabled: false },
    want: { fetch: 0, status: "off", offer: false } },
  { n: 15, name: "check now while off still fetches",
    ctx: { checkEnabled: false, reason: "now" },
    payload: latest("v0.5.0"),
    want: { fetch: 1, offerName: "Minion-0.5.0-arm64.dmg" } },
  { n: 16, name: "dismissed tag is not offered",
    ctx: { dismissed: "0.5.0" },
    payload: latest("v0.5.0"),
    want: { status: "dismissed", offer: false } },
  { n: 17, name: "newer than dismissed is offered",
    ctx: { dismissed: "0.5.0" },
    payload: latest("v0.6.0"),
    want: { offerName: "Minion-0.6.0-arm64.dmg" } },
];

test("E82 17-row app-update table", async (t) => {
  assert.equal(ROWS.length, 17);
  for (const row of ROWS) {
    await t.test(`${row.n} ${row.name}`, async () => {
      const dir = tmp();
      const roots = row.brew ? minionCask(dir) : emptyCask(dir);
      const { calls, fetcher } = trackingFetcher(row.payload ?? latest("v0.5.0"));
      let applyCount = 0;
      const ctx = base({
        dir,
        caskroomRoots: roots,
        fetcher,
        apply: () => { applyCount += 1; },
        spawn: () => { applyCount += 1; },
        ...(row.ctx || {}),
      });
      if (row.n === 1) {
        ctx.caskroomRoots = minionCask(dir);
        ctx.packaged = false;
      }
      let oldPath;
      if (row.fakeBrewPath) {
        const bin = path.join(dir, "bin");
        fs.mkdirSync(bin);
        fs.writeFileSync(path.join(bin, "brew"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
        oldPath = process.env.PATH;
        process.env.PATH = bin + path.delimiter + (oldPath || "");
      }
      let out;
      try {
        out = await check(ctx);
      } finally {
        if (oldPath !== undefined) process.env.PATH = oldPath;
      }
      if (row.want.fetch != null) assert.equal(calls.length, row.want.fetch, "fetcher count");
      if (row.want.status) assert.equal(out.status, row.want.status);
      if (row.want.offer === false) assert.equal(out.offer, undefined);
      if (row.want.offerName) {
        assert.equal(out.offer?.name, row.want.offerName);
        assert.notEqual(out.status, "current");
      }
      if (row.want.apply === 0) {
        assert.equal(applyCount, 0);
        await yes({ ...ctx, offer: out.offer, dest: path.join(dir, "Minion.app"), dry: true });
      }
      if (row.apply === "missing-digest") {
        const dest = plantDest(dir);
        const before = stamp(dest);
        const res = await apply({ ...ctx, offer: out.offer, dest, fileBytes: Buffer.from("dmg") });
        assert.equal(res.ok, false);
        assert.equal(stamp(dest), before);
        assert.equal(fs.existsSync(res.file || path.join(dir, "gone")), false);
      }
      if (row.apply === "bad-digest") {
        const dest = plantDest(dir);
        const bytes = Buffer.from("wrong-bytes");
        const before = stamp(dest);
        const res = await apply({ ...ctx, offer: { ...out.offer, digest: "sha256:" + "cd".repeat(32) }, dest, fileBytes: bytes });
        assert.equal(res.ok, false);
        assert.equal(stamp(dest), before);
        if (res.file) assert.equal(fs.existsSync(res.file), false);
      }
    });
  }
});

function plantDest(dir) {
  const dest = path.join(dir, "Minion.app");
  fs.mkdirSync(path.join(dest, "Contents", "MacOS"), { recursive: true });
  fs.writeFileSync(path.join(dest, "Contents", "MacOS", "Minion"), "old");
  fs.writeFileSync(path.join(dest, "Contents", "Info.plist"), "old");
  return dest;
}

function stamp(dest) {
  return fs.readFileSync(path.join(dest, "Contents", "MacOS", "Minion"), "utf8");
}

test("A425 dismiss writes app-update.json only", async () => {
  const dir = tmp();
  const userData = path.join(dir, "udata");
  fs.mkdirSync(userData, { recursive: true });
  const accounts = path.join(userData, "accounts.json");
  fs.writeFileSync(accounts, JSON.stringify({ logins: [] }));
  dismiss({ userData, tag: "0.5.0", checkEnabled: true });
  const store = JSON.parse(fs.readFileSync(path.join(userData, "app-update.json"), "utf8"));
  assert.equal(store.dismissed, "0.5.0");
  assert.equal(typeof store.check, "boolean");
  assert.equal("lastPromptAt" in store, false);
  assert.equal(Array.isArray(store.dismissed), false);
  const acc = JSON.parse(fs.readFileSync(accounts, "utf8"));
  assert.equal("check" in acc, false);
  assert.equal("dismissed" in acc, false);
});

test("A426 dest not writable opens DMG (U10); helper waits this pid and has no pkill", async () => {
  const dir = tmp();
  const dest = plantDest(dir);
  fs.chmodSync(dest, 0o555);
  const bytes = Buffer.from("good-dmg");
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const opened = [];
  let spawned = 0;
  const offer = {
    name: "Minion-0.5.0-arm64.dmg",
    version: "0.5.0",
    url: "https://example.com/Minion-0.5.0-arm64.dmg",
    digest,
  };
  try {
    const res = await apply({
      ...base({ dir }),
      offer,
      dest,
      fileBytes: bytes,
      open: (p) => opened.push(p),
      spawn: () => { spawned += 1; },
      pid: 4242,
    });
    assert.equal(res.path, "open");
    assert.equal(spawned, 0);
    assert.equal(opened.length, 1);
    assert.equal(stamp(dest), "old");
  } finally {
    fs.chmodSync(dest, 0o755);
  }
  const sh = helperSource({ pid: 4242, staging: "/tmp/stage.app", dest });
  assert.match(sh, /4242/);
  assert.doesNotMatch(sh, /pkill/);
  assert.match(sh, /kill -0/);
});

test("A426 keep-green: no electron-updater and dist --publish never", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(tray, "package.json"), "utf8"));
  assert.equal(pkg.dependencies?.["electron-updater"], undefined);
  assert.equal(pkg.devDependencies?.["electron-updater"], undefined);
  assert.match(String(pkg.scripts.dist), /--publish\s+never/);
  assert.match(String(pkg.scripts.dist), /--mac\s+dmg/);
});

test("A424 glance footer sits above #foot; renderer has no download URL", () => {
  const html = fs.readFileSync(path.join(tray, "glance.html"), "utf8");
  const pre = fs.readFileSync(path.join(tray, "glance-preload.cjs"), "utf8");
  const appHtml = fs.readFileSync(path.join(tray, "app.html"), "utf8");
  const appPre = fs.readFileSync(path.join(tray, "app-preload.cjs"), "utf8");
  const main = fs.readFileSync(path.join(tray, "main.mjs"), "utf8");
  const upd = fs.readFileSync(path.join(tray, "app-update.mjs"), "utf8");
  const iUpd = html.indexOf('id="upd"');
  const iFoot = html.indexOf('id="foot"');
  assert.ok(iUpd > 0 && iFoot > iUpd, "upd sibling immediately above #foot");
  assert.ok(!html.slice(html.indexOf('id="glance"'), html.indexOf('id="foot"')).includes('id="upd"') || iUpd > html.indexOf("</div>", html.indexOf('id="glance"')));
  assert.match(html, /id="foot"/);
  assert.match(html, /Open Minion/);
  assert.match(pre, /install:/);
  assert.match(pre, /dismiss:/);
  assert.doesNotMatch(pre, /browser_download_url/);
  assert.doesNotMatch(appPre, /browser_download_url/);
  assert.match(appHtml, /This checkout does not update itself\./);
  assert.match(appHtml, /This copy is updated with Homebrew\./);
  assert.match(appHtml, /Check for updates/);
  assert.match(appHtml, /Check now/);
  assert.match(appHtml, /You're on the latest\./);
  assert.match(appHtml, /Could not check\./);
  assert.doesNotMatch(upd, /dialog\.showMessageBox/);
  assert.doesNotMatch(upd, /new Notification/);
  const wiring = main.split("app-update").slice(1).join("app-update");
  assert.doesNotMatch(wiring, /dialog\.showMessageBox/);
  assert.doesNotMatch(wiring, /new Notification\(/);
});
