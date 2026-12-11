// E49-U (docs/specs/minion-skills.md S45-S49). Node's own runner; every tree is a temp dir, no real log is read or written.
// NO-FOLD: parsers and the gap rule are pure resolution logic with no runtime surface of their own.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseGrokLine, skillFromReadCmd } from "./ledger.mjs";
import { activeModels, aggregateRows, ingest, loadRows, tallyGaps } from "./uses.mjs";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const known = new Map([["gacp", 1], ["pm", 1], ["deep-research", 1], ["baseline", 1]]);
const line = (o) => JSON.stringify(o);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "uses-test-"));
const asst = (id, skill, model, ts, cwd) => line({ type: "assistant", timestamp: ts, cwd, uuid: `a-${id}`, message: { model, content: [{ type: "tool_use", id, name: "Skill", input: { skill } }] } });
const user = (uuid, text, ts, cwd) => line({ type: "user", timestamp: ts, cwd, uuid, message: { content: text } });
const reply = (ts, model) => line({ type: "assistant", timestamp: ts, uuid: `r-${ts}`, message: { model, content: [{ type: "text", text: "ok" }] } });

function fixture() {
  const root = tmp(), claude = path.join(root, "claude"), proj = path.join(claude, "projects", "-x");
  fs.mkdirSync(proj, { recursive: true });
  const file = path.join(proj, "s.jsonl");
  const lines = [
    // the tool list sits in every request shape: a schema, not a use
    line({ type: "api-request-shape", timestamp: "2026-12-10T10:00:00Z", shape: { tools: [{ name: "Skill" }] } }),
    asst("t1", "gacp", "claude-opus-5-5", "2026-12-10T10:00:01Z", "/nowhere/minion"),
    asst("t1", "gacp", "claude-opus-5-5", "2026-12-10T10:00:01Z", "/nowhere/minion"), // a resumed session repeats a line
    asst("t2", "anthropic-skills:deep-research", "MiniMax-M4", "2026-12-10T11:00:00Z", "/nowhere/minion"),
    user("u1", "<command-message>pm</command-message>\n<command-name>/pm</command-name>", "2026-12-10T12:00:00Z", "/nowhere/minion"),
    reply("2026-12-10T12:00:05Z", "MiniMax-M4"),
    user("u2", "<command-name>/login</command-name>", "2026-12-10T12:01:00Z", "/nowhere/minion"),
    user("u4", "<command-name>/gacp</command-name>", "2026-12-10T12:03:00Z", "/nowhere/minion"),
    reply("2026-12-10T12:03:02Z", "claude-opus-5-5"),
    asst("t3", "gacp", "claude-opus-5-5", "2026-12-10T12:03:05Z", "/nowhere/minion"), // the harness expanding that slash command: one use
    user("u3", "please read skills/gacp/SKILL.md and /pm", "2026-12-10T12:02:00Z", "/nowhere/minion"), // a mention
  ];
  fs.writeFileSync(file, lines.join("\n") + "\n");
  return { root, roots: { claude: [claude], codex: path.join(root, "none"), grok: path.join(root, "none"), gemini: path.join(root, "none") }, file };
}
const sum = (rows, f) => rows.filter(f).reduce((n, r) => n + r.n, 0);

test("ledger: Skill calls and known slash commands count once each; non-skills, mentions and schemas never; rescans and a deleted log change nothing", () => {
  const { roots, file } = fixture(), dir = tmp();
  const a = ingest({ dir, roots, known, machine: "mac", now: NOW });
  assert.equal(a.ledger, 4);
  const rows = loadRows(dir, NOW);
  assert.equal(sum(rows, (r) => r.s === "gacp" && r.m === "claude"), 2);          // t1 once although its line repeats, plus the slash+Skill pair as one
  assert.equal(sum(rows, (r) => r.s === "deep-research" && r.m === "minimax"), 1); // plugin name folds, model from the line
  assert.equal(sum(rows, (r) => r.s === "pm" && r.m === "minimax"), 1);           // slash takes the next reply's model
  assert.equal(sum(rows, (r) => r.s === "login"), 0);
  assert.equal(rows.every((r) => r.p === "minion"), true);
  assert.deepEqual(ingest({ dir, roots, known, machine: "mac", now: NOW }), { ledger: 0, tally: 0, files: 0 });
  fs.writeFileSync(file, fs.readFileSync(file)); // same bytes, offset reset by a rewrite
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8")); for (const f of Object.values(st.files)) f.off = 0; fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(st));
  assert.equal(ingest({ dir, roots, known, machine: "mac", now: NOW }).ledger, 0);  // re-read from 0: ids drop every repeat
  fs.rmSync(path.dirname(path.dirname(file)), { recursive: true });
  assert.equal(sum(loadRows(dir, NOW), () => true), 4);                            // the record outlives the log
});

test("tally gap rule: this machine adds only what the ledger lacks; other machines count in full; booked amounts only rise; a deleted tally keeps them", () => {
  const dir = tmp();
  const t = (count, machine = "mac", project = "minion", date = "2026-12-01") => new Map([[`gacp ${project} ${machine}`, { skill: "gacp", project, machine, count, date }]]);
  const ledgerRows = (n) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "uses-2026-12.jsonl"), JSON.stringify({ d: "2026-12-05", s: "gacp", p: "minion", m: "claude", src: "ledger", n }) + "\n"); };
  ledgerRows(4);
  const state = { ledgerFirst: "2026-12-05" };
  // worked example (S47): tally 10, ledger 4 -> 6 extra, on the tally's date (before the ledger began)
  const book = { v: {} };
  const go = (tally, ledger) => tallyGaps({ tally, ledger: new Map([["gacp\0minion", ledger]]), machine: "mac", known, booked: book.v, ledgerFirst: state.ledgerFirst, now: NOW });
  assert.deepEqual(go(t(10), 4), [{ d: "2026-12-01", s: "gacp", p: "minion", m: "claude", src: "tally", n: 6 }]);
  assert.deepEqual(go(t(15), 9), []);                                              // grew with the ledger: nothing new
  assert.equal(go(t(20), 9)[0].n, 5);                                              // 11 wanted, 6 booked
  assert.deepEqual(go(t(3), 9), []);                                               // ledger ahead: nothing, and nothing removed
  assert.equal(go(t(10, "mac", "minion", "2026-12-09"), 0).length, 0);             // booked already
  const fresh = { v: {} };
  const late = tallyGaps({ tally: t(10, "mac", "minion", "2026-12-09"), ledger: new Map([["gacp\0minion", 4]]), machine: "mac", known, booked: fresh.v, ledgerFirst: "2026-12-05", now: NOW });
  assert.equal(late[0].d, "2026-12-04");                                           // the ledger covers 12-09: the gap predates its first day
  const other = tallyGaps({ tally: t(10, "studio"), ledger: new Map([["gacp\0minion", 4]]), machine: "mac", known, booked: {}, ledgerFirst: "", now: NOW });
  assert.equal(other[0].n, 10);                                                    // another machine: in full
});

test("ingest keeps tally counts after the tally and the repo are gone", () => {
  const dir = tmp(), roots = { claude: [], codex: "/none", grok: "/none", gemini: "/none" };
  const tally = new Map([["gacp minion mac", { skill: "gacp", project: "minion", machine: "mac", count: 7, date: "2026-12-02" }]]);
  assert.equal(ingest({ dir, roots, known, tally, machine: "mac", now: NOW }).tally, 7);
  assert.equal(ingest({ dir, roots, known, tally, machine: "mac", now: NOW }).tally, 0);   // idempotent
  ingest({ dir, roots, known, tally: new Map(), machine: "mac", now: NOW });               // the tally file is gone
  const agg = aggregateRows(loadRows(dir, NOW));
  assert.equal(agg.get("gacp").uses, 7);
  assert.deepEqual(agg.get("gacp").split, { ledger: 0, tally: 7 });
  assert.equal(agg.get("gacp").projects.get("minion").uses, 7);
});

test("reading ledgers: only a pure read of one SKILL.md is a use", () => {
  assert.equal(skillFromReadCmd("sed -n '1,200p' ~/.agents/skills/pm/SKILL.md"), "pm");
  assert.equal(skillFromReadCmd('cat "/a b/skills/coder/SKILL.md"'), "coder");
  assert.equal(skillFromReadCmd('rg -n "x" ~/skills/pm/SKILL.md'), null);
  assert.equal(skillFromReadCmd("cat a/SKILL.md b/SKILL.md"), null);
  const ctx = { file: "s", cwd: "/x" };
  const read = (title, target) => parseGrokLine({ timestamp: 1795544462, params: { sessionId: "s1", update: { sessionUpdate: "tool_call", title, rawInput: { target_file: target } } } }, ctx);
  assert.equal(read("read_file", "/h/.claude/skills/baseline/SKILL.md")[0].id, "g:s1:baseline");
  assert.deepEqual(read("grep", "/h/.claude/skills/baseline/SKILL.md"), []);
  assert.deepEqual(read("read_file", "/h/skills/AGENTS.md"), []);
});

test("active models: an account, a recent log, or a recent cached use makes a model active; nothing else does", () => {
  const models = ["claude", "chatgpt", "gemini", "grok", "minimax"].map((id) => ({ id }));
  const rows = [{ d: "2026-12-10", m: "minimax" }, { d: "2026-01-01", m: "gemini" }];
  const a = activeModels({ models, providers: new Set(["claude"]), activity: { grok: NOW - DAYS(3), chatgpt: NOW - DAYS(90) }, rows, now: NOW });
  assert.deepEqual([...a].filter(([, v]) => v).map(([k]) => k), ["claude", "grok", "minimax"]);
});
const DAYS = (n) => n * 86_400_000;

test("S60: topSkills ranks skills by uses inside the window only, split by model", async () => {
  const { topSkills } = await import("./uses.mjs");
  const now = Date.parse("2026-12-11T12:00:00Z");
  const rows = [
    { d: "2026-12-11", s: "pm", p: "a", m: "claude", n: 3 }, { d: "2026-12-10", s: "pm", p: "a", m: "grok", n: 2 },
    { d: "2026-12-11", s: "qa", p: "a", m: "claude", n: 4 }, { d: "2026-11-01", s: "old", p: "a", m: "claude", n: 99 },
  ];
  assert.deepEqual(topSkills(rows, { now, days: 2 }), [{ s: "pm", n: 5, by: { claude: 3, grok: 2 } }, { s: "qa", n: 4, by: { claude: 4 } }]);
  assert.equal(topSkills(rows, { now, days: 91 })[0].s, "old");
});
