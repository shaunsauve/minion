// E39 slice C, "How reported usage joins an account" and H10: a web usage report becomes a plan line with src "web"
// once its site (and the site's hashed user, acct) is linked to one account. Temp MINION_DATA_DIR, settable clock.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assertMode } from "../testkit.mjs";
import { hubDir, historyDir } from "../history/store.mjs";
import { createLinks } from "./links.mjs";
import { createRecords } from "./records.mjs";

const T0 = Date.parse("2026-12-07T12:00:00Z");
function setup(accounts) {
  process.env.MINION_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "minion-links-"));
  const links = createLinks({ accounts: () => accounts });
  const rec = createRecords({ dir: hubDir(), now: () => T0, onUsage: links.report });
  return { links, rec };
}
const usage = (host, used, acct) => ({ kind: "usage", subj: `web:${host}`, p: { windows: { "web chat": [used, "2026-12-07T14:00:00Z"] }, ...(acct ? { acct } : {}) } });
const planLines = () => {
  const f = path.join(historyDir(), "plan-2026-12.jsonl");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
};

test("one account of the site's provider: linked automatically, a plan line with src web (H10)", () => {
  const { rec, links } = setup([{ id: "g1", provider: "grok", name: "Grok 1" }, { id: "a1", provider: "claude", name: "Max" }]);
  rec.write("ext:chrome", usage("grok.com", 64));
  assert.deepEqual(planLines(), [{ t: "2026-12-07T12:00:00.000Z", a: "g1", w: { "web chat": [64, "2026-12-07T14:00:00Z"] }, src: "web" }]);
  assert.deepEqual(links.pending(), []);
});

test("several accounts: kept unlinked and asked once; link() is checked and saved 0600; later reports land on it", () => {
  const accounts = [{ id: "a1", provider: "claude", name: "Max" }, { id: "a2", provider: "claude", name: "Pro" }, { id: "g1", provider: "grok", name: "Grok 1" }];
  const { rec, links } = setup(accounts);
  rec.write("ext:chrome", usage("claude.ai", 10, "0123456789ab"));
  rec.write("ext:chrome", usage("claude.ai", 11, "0123456789ab"));
  rec.write("ext:arc", usage("chatgpt.com", 5)); // no chatgpt account: nobody to ask
  assert.deepEqual(planLines(), [], "unlinked: shown nowhere");
  const ask = links.pending();
  assert.equal(ask.length, 1, "one question per site and user, not per report");
  assert.deepEqual({ ...ask[0], candidates: ask[0].candidates.map((c) => c.id) }, { subj: "web:claude.ai", acct: "0123456789ab", site: "claude.ai", browser: "chrome", candidates: ["a1", "a2"] });
  assert.throws(() => links.link("web:claude.ai", "0123456789ab", "g1"), /provider|account/);
  assert.throws(() => links.link("web:claude.ai", "0123456789ab", "zz"), /account/);
  links.link("web:claude.ai", "0123456789ab", "a2");
  const file = path.join(hubDir(), "links.json");
  assertMode(assert, file, 0o600);
  assert.deepEqual(links.pending(), []);
  rec.write("ext:chrome", usage("claude.ai", 12, "0123456789ab"));
  rec.write("ext:chrome", usage("claude.ai", 13, "ffffffffffff")); // another user on the same site is its own question
  assert.deepEqual(planLines().map((l) => [l.a, l.w["web chat"][0], l.src]), [["a2", 12, "web"]]);
  assert.deepEqual(links.pending().map((p) => p.acct), ["ffffffffffff"]);
});

test("E39c fix: an unparseable links.json is kept as .bad, and link() does not write through a temp symlink", () => {
  const accounts = [{ id: "a1", provider: "claude", name: "Max" }, { id: "a2", provider: "claude", name: "Pro" }];
  const { links } = setup(accounts);
  const file = path.join(hubDir(), "links.json");
  fs.mkdirSync(hubDir(), { recursive: true });
  fs.writeFileSync(file, '{"web:claude.ai|0123456789ab":"a1"');
  const victim = path.join(hubDir(), "victim.txt");
  fs.writeFileSync(victim, "precious\n");
  fs.symlinkSync(victim, `${file}.tmp`);
  const warn = console.warn; console.warn = () => {};
  try { links.link("web:claude.ai", null, "a2"); } finally { console.warn = warn; }
  assert.equal(fs.readFileSync(`${file}.bad`, "utf8"), '{"web:claude.ai|0123456789ab":"a1"');
  assert.equal(fs.readFileSync(victim, "utf8"), "precious\n");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { "web:claude.ai|": "a2" });
});
