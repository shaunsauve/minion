// NO-FOLD: contract. The one-time move (docs/specs/minion-names.md § Migration; § The test that fails today, test 3; A404, A408–A413, A415):
// pure filesystem and keychain logic with no runtime surface until slice 4 wires it, so it is pinned here on a fixture home. The home is
// injected, never a swapped HOME; the keychain and the gate probes are fakes; `security` is never run. Every old path is built from the
// constants migrate.mjs exports, so this file spells none of them.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as M from "./migrate.mjs";
import { claudeService as liveClaudeService } from "../usage/sources.mjs";

const CLAUDE = "0b256a69", PLAN = "mm1";
const WRAPPER = (b) => `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '/A/Minion' '/A/host-main.mjs' --browser ${b} "$@"\n`;

// A fixture home holding all three old folders, a stray of the operator's in the dot folder, and four old-name host manifests (A415 a–d).
function fixture() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "minion-migrate-")));
  // The destination is the data folder of the layout in use, named by the caller (tray/places.mjs dataDir()).
  const p = { ...M.defaultPaths(home, path.join(home, "new-data")), hostDirs: ["chrome", "brave", "edge", "arc"].map((b) => path.join(home, "nmh", b)) };
  const w = (abs, data) => { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, data); };
  const od = (...s) => path.join(p.oldData, ...s), ou = (...s) => path.join(p.oldUserData, ...s);
  w(od("accounts.json"), JSON.stringify({ accounts: [{ id: CLAUDE, provider: "claude" }, { id: PLAN, provider: "minimax" }] }));
  w(od("levels.json"), "{}");
  w(od("history", "2026-12.jsonl"), "h\n");
  w(od("homes", CLAUDE, ".claude.json"), "{}");
  w(od("hub", "bin", "host-chrome"), WRAPPER("chrome"));
  w(od("skilluses", "x.json"), "1");
  w(od("extension", "chromium", "manifest.json"), "stale");
  w(ou("appearance.json"), "{}");
  w(ou("Partitions", "grok", "Cookies"), "c");
  w(ou("Cache", "data_0"), "z");
  w(ou("extension", "chromium", "manifest.json"), "current");
  for (const c of M.CACHE_ENTRIES) w(ou(c, "x"), c);
  w(path.join(p.oldDot, "skill-tally", "skill-tally.log"), "a 1\n");
  w(path.join(p.oldDot, "operator-note"), "mine");
  w(path.join(home, "key-target"), "#!/bin/sh\n");
  fs.symlinkSync(path.join(home, "key-target"), path.join(p.oldDot, "minimax-key"));
  w(path.join(home, "elsewhere", "host-brave"), WRAPPER("brave"));
  const manifest = (dir, body) => w(path.join(dir, `${M.OLD_HOST_NAME}.json`), body);
  manifest(p.hostDirs[0], JSON.stringify({ name: M.OLD_HOST_NAME, path: od("hub", "bin", "host-chrome") })); // a: ours by path
  manifest(p.hostDirs[1], JSON.stringify({ name: M.OLD_HOST_NAME, path: path.join(home, "elsewhere", "host-brave") })); // b: ours by wrapper
  manifest(p.hostDirs[2], JSON.stringify({ name: M.OLD_HOST_NAME, path: "/usr/local/bin/unrelated" })); // c: not ours
  manifest(p.hostDirs[3], "{not json"); // d: not ours
  fs.mkdirSync(p.trash);
  return p;
}

// Every file under the home: relative path -> sha256 (or link target). Trash names carry the clock and contents may name the fixture's own
// home, so both are folded: two fixtures then compare equal.
function tree(home) {
  const out = new Map();
  const walk = (abs, rel) => {
    for (const n of fs.readdirSync(abs).sort()) {
      const a = path.join(abs, n), r = path.join(rel, n).replace(/minion-(.+)-\d+(-\d+)?$/, "minion-$1-T"), st = fs.lstatSync(a);
      if (st.isSymbolicLink()) out.set(r, "->" + path.relative(home, fs.readlinkSync(a)));
      else if (st.isDirectory()) { out.set(r + "/", "d"); walk(a, r); }
      else out.set(r, crypto.createHash("sha256").update(fs.readFileSync(a, "utf8").replaceAll(home, "~")).digest("hex"));
    }
  };
  walk(home, "");
  return out;
}
const withoutJournal = (t) => new Map([...t].filter(([k]) => !k.endsWith(M.JOURNAL)));

function fakes(p, { app = false, pids = [] } = {}) {
  const calls = [];
  const store = new Map([[`${M.claudeService(path.join(p.oldData, "homes", CLAUDE))}|`, "S1"], [`${M.OLD_PLAN_SERVICE}|${PLAN}`, "K1"]]);
  const keychain = {
    get: async (s, a) => store.get(`${s}|${a}`) || "",
    put: async (s, a, v) => { calls.push(`put ${s}`); store.set(`${s}|${a}`, v); },
    del: async (s, a) => { calls.push(`del ${s}`); store.delete(`${s}|${a}`); },
  };
  const lines = [];
  let t = 1767000000000;
  return {
    calls, store, lines,
    args: (extra = {}) => ({
      paths: p, keychain, now: () => t++, log: (l) => lines.push(l),
      probes: { oldAppAnswers: async () => app, agentPids: async () => pids },
      ops: { rename: (a, b) => { calls.push(`rename ${path.basename(a)}`); fs.renameSync(a, b); } },
      ...extra,
    }),
  };
}
const crashAt = (point) => ({ at: (pt) => { if (pt === point) throw Object.assign(new Error(`crash at ${point}`), { crash: true }); } });

test("a full move: one home with the union of names, caches apart, logins re-keyed before any rename, nothing deleted", async () => {
  const p = fixture();
  const before = tree(p.home);
  const f = fakes(p);
  const r = await M.migrate(f.args());
  assert.equal(r.state, "migrated");

  const names = fs.readdirSync(p.newData).sort();
  for (const n of ["accounts.json", "levels.json", "history", "homes", "hub", "skilluses", "appearance.json", "Partitions", "Cache", "extension", "skill-tally", "minimax-key", M.JOURNAL]) {
    assert.ok(names.includes(n), `${n} in the new home`);
  }
  // The three caches live in the data folder of the layout in use: there is no caches folder of their own (spec § The folders, by kind).
  for (const c of M.CACHE_ENTRIES) assert.ok(names.includes(c), `${c} stays in the data folder`);
  assert.ok(!fs.existsSync(path.join(p.newData, "Caches")), "no caches folder beside the data");
  assert.equal(fs.statSync(p.newData).mode & 0o777, 0o700);
  for (const gone of [p.oldData, p.oldUserData, path.join(p.newData, M.INCOMING), path.join(p.oldDot, "skill-tally")]) assert.ok(!fs.existsSync(gone), gone);
  assert.ok(fs.existsSync(path.join(p.oldDot, "operator-note")), "the dot folder keeps what is not Minion's, so it is not removed");
  assert.ok(fs.lstatSync(path.join(p.newData, "minimax-key")).isSymbolicLink());
  assert.equal(fs.readlinkSync(path.join(p.newData, "minimax-key")), path.join(p.home, "key-target"));
  assert.equal(fs.readFileSync(path.join(p.newData, "extension", "chromium", "manifest.json"), "utf8"), "current", "the stale pack copy did not overwrite");
  assert.equal(JSON.parse(fs.readFileSync(path.join(p.newData, M.JOURNAL), "utf8")).step, M.LAST_STEP);
  assert.deepEqual(f.lines, [M.MOVED_LINE(p.newData)]);

  // Keychain: the new hash holds the old secret, every put precedes the first rename, the old items go only after the last rename.
  assert.equal(f.store.get(`${M.claudeService(path.join(p.newData, "homes", CLAUDE))}|`), "S1");
  assert.equal(f.store.get(`${M.PLAN_SERVICE}|${PLAN}`), "K1");
  const firstRename = f.calls.findIndex((c) => c.startsWith("rename"));
  const lastRename = f.calls.findLastIndex((c) => c.startsWith("rename"));
  assert.ok(f.calls.slice(0, firstRename).filter((c) => c.startsWith("put")).length === 2 && !f.calls.slice(firstRename).some((c) => c.startsWith("put")), f.calls.join("\n"));
  assert.ok(f.calls.findIndex((c) => c.startsWith("del")) > lastRename, "old items deleted only at step 7");
  assert.equal(f.store.get(`${M.claudeService(path.join(p.oldData, "homes", CLAUDE))}|`), undefined);

  // Host manifests: a and b were Minion's and went to the Trash; c and d are untouched.
  assert.ok(!fs.existsSync(path.join(p.hostDirs[0], `${M.OLD_HOST_NAME}.json`)) && !fs.existsSync(path.join(p.hostDirs[1], `${M.OLD_HOST_NAME}.json`)));
  for (const d of [p.hostDirs[2], p.hostDirs[3]]) assert.equal(tree(p.home).get(path.relative(p.home, path.join(d, `${M.OLD_HOST_NAME}.json`))), before.get(path.relative(p.home, path.join(d, `${M.OLD_HOST_NAME}.json`))));

  // Nothing deleted: every file's content is still somewhere under the home (moved, or in the Trash).
  const after = new Set(tree(p.home).values());
  for (const [k, h] of before) assert.ok(after.has(h), `${k} survives`);

  // A second start is a no-op, and the resolver never reads an old folder that reappears (N1).
  fs.mkdirSync(p.oldData, { recursive: true });
  const settled = tree(p.home);
  assert.equal((await M.migrate(f.args())).state, "moved");
  assert.deepEqual(tree(p.home), settled);
  assert.equal(M.layoutState({ paths: p, env: { MINION_DATA_DIR: "/x" } }).state, "override");
  assert.equal(liveClaudeService("/a b/homes/x"), M.claudeService("/a b/homes/x"), "the re-key hashes exactly as Claude Code's lookup does");
});

test("a crash at any point is finished by the next start, and the result equals an uninterrupted run", async () => {
  const clean = fixture();
  await M.migrate(fakes(clean).args());
  const want = withoutJournal(tree(clean.home));
  for (const point of ["step1", "step2", "step3", "drain:history", "drain:homes", "step4", "step5", "step6"]) {
    const p = fixture();
    const f = fakes(p);
    await assert.rejects(M.migrate(f.args({ hooks: crashAt(point) })), /crash/, point);
    const journal = (() => { try { return JSON.parse(fs.readFileSync(path.join(p.newData, M.JOURNAL), "utf8")); } catch { return null; } })();
    const incoming = fs.existsSync(path.join(p.newData, M.INCOMING));
    assert.equal(incoming, point === "step3" || point.startsWith("drain:"), `${point}: .incoming exists exactly from step 3 to the end of the drain`);
    if (point !== "step1") assert.equal(journal.step, point.startsWith("drain:") ? 3 : Number(point.slice(4)), `${point}: journal names the last completed step`);
    assert.equal((await M.migrate(f.args())).state, "migrated", point);
    assert.deepEqual(withoutJournal(tree(p.home)), want, point);
    assert.deepEqual(f.lines, [M.MOVED_LINE(p.newData)], `${point}: one migration line across both runs`);
  }
  // A new home holding only empty folders, with no journal, is cleared and migrated.
  const p = fixture();
  fs.mkdirSync(path.join(p.newData, "a", "b"), { recursive: true });
  assert.equal((await M.migrate(fakes(p).args())).state, "migrated");
});

test("both homes, or a name in both, stops with nothing changed; keepNew sends the sources to the Trash; extension/ is the one allowed collision", async () => {
  const p = fixture();
  fs.mkdirSync(p.newData, { recursive: true });
  fs.writeFileSync(path.join(p.newData, "made-by-hand.json"), "x");
  const before = tree(p.home);
  const f = fakes(p);
  const r = await M.migrate(f.args());
  assert.equal(r.state, "conflict");
  assert.deepEqual(tree(p.home), before);
  assert.deepEqual(f.calls, [], "no keychain write and no rename");

  const kept = M.keepNew({ paths: p, now: () => 5 });
  assert.equal(kept.state, "moved");
  assert.ok(!fs.existsSync(p.oldData) && !fs.existsSync(p.oldUserData));
  for (const t of kept.trashed) assert.ok(t.startsWith(p.trash + path.sep + "minion-"), t);
  const after = new Set(tree(p.home).values());
  for (const [k, h] of before) assert.ok(after.has(h), `${k} survives keepNew`);

  // A drain collision mid-move: the move stops, both files are intact, no merge folder is made, and the error names the folders.
  const q = fixture();
  fs.writeFileSync(path.join(q.oldUserData, "history"), "x"); // the same name in userData and the old data folder
  const g = fakes(q);
  const e = await M.migrate(g.args());
  assert.equal(e.state, "error");
  assert.equal(e.step, 4);
  assert.match(e.error, /ECOLLISION/);
  assert.equal(fs.readFileSync(path.join(q.newData, "history"), "utf8"), "x");
  assert.ok(fs.existsSync(path.join(q.newData, M.INCOMING, "history", "2026-12.jsonl")));
  assert.equal(M.layoutState({ paths: q }).state, "resume");
});

test("the gate: an older Minion answering, or an agent on an old home, leaves every file where it was", async () => {
  for (const busy of [{ app: true }, { pids: [4242] }]) {
    const p = fixture();
    const before = tree(p.home);
    const f = fakes(p, busy);
    const r = await M.migrate(f.args());
    if (busy.app) { assert.equal(r.state, "quit"); assert.deepEqual(f.lines, [M.OLD_APP_LINE]); }
    else { assert.equal(r.state, "pending"); assert.deepEqual(r.pids, [4242]); assert.deepEqual(r.use, { data: p.oldData, userData: p.oldUserData }); }
    assert.deepEqual(tree(p.home), before);
    assert.deepEqual(f.calls, []);
  }
  const homes = "/u/h/.cfg/old/homes";
  const ps = `  4242 claude CLAUDE_CONFIG_DIR=${homes}/0b256a69 TERM=x\n  77 zsh HOME=/u/h\n  78 node CODEX_HOME=${homes}x/y\n  79 sh GEMINI_CLI_HOME=${homes}\n`;
  assert.deepEqual(M.pidsNaming(ps, homes, 79), [4242], "a sibling with the same prefix is not a match, and the probe never counts itself");
});

test("across volumes (EXDEV) the move copies, checks, renames into place and sends the source to the Trash; a bad copy stops it", async () => {
  const exdev = (src) => (a, b) => { if (a === src) throw Object.assign(new Error("cross-device"), { code: "EXDEV" }); fs.renameSync(a, b); };
  const p = fixture();
  const before = tree(p.home);
  const r = await M.migrate(fakes(p).args({ ops: { rename: exdev(p.oldData) } }));
  assert.equal(r.state, "migrated");
  assert.ok(r.trashed.some((t) => path.basename(t).startsWith(`minion-${path.basename(p.oldData)}-`)), "the source went to the Trash whole");
  assert.ok(!fs.existsSync(path.join(p.newData, M.INCOMING + ".copy")));
  const after = new Set(tree(p.home).values());
  for (const [k, h] of before) assert.ok(after.has(h), `${k} survives`);

  const q = fixture();
  const src = tree(q.home);
  const e = await M.migrate(fakes(q).args({
    ops: { rename: exdev(q.oldData) },
    hooks: { at: (pt, i) => { if (pt === "copied") fs.writeFileSync(path.join(i.copy, "levels.json"), "{!"); } }, // same size, other bytes
  }));
  assert.equal(e.state, "error");
  assert.match(e.error, /ECOPYCHECK/);
  assert.ok(!fs.existsSync(path.join(q.newData, M.INCOMING)), "nothing renamed into place");
  for (const [k, h] of src) if (k.startsWith(path.relative(q.home, q.oldData))) assert.equal(tree(q.home).get(k), h, `${k} untouched`);
});
