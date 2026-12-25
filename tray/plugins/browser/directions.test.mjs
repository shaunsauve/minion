// E80 S5 (docs/specs/agent-proxy.md "The directions", AP5, AP13; A351 grant + directions sentences, A372, A373): the text typed into a session when it is
// handed the browser, when it is typed, and that nothing else is. Fake exec (tmux, ps) and a fake link; the ordered log `L` is the evidence.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { directionsText, lossNotice } from "./directions.mjs";
import { createPanel } from "./panel.mjs";
import { makeClock } from "../testkit.mjs";

const PROFILE = "p".repeat(26);
const BIN = "/opt/minion/bin/minion";
const INFO = { browser: "Chrome", label: "Work" };
const SPEC = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "..", "docs", "specs", "agent-proxy.md"), "utf8");
const BLOCKS = [...SPEC.slice(SPEC.indexOf("## The directions")).matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]);
const fill = (t) => t.split("<bin>").join(BIN).split("<browser>").join(INFO.browser).split("<label>").join(INFO.label);

function world({ screens = [], hook } = {}) {
  const L = [];
  const sessions = new Map([["$1", { name: "api", created: "1000", panes: [{ pane: "%1", pid: 700, cmd: "claude" }] }]]);
  const ps = new Map([[900, 800], [800, 700], [700, 1]]);
  const queue = [...screens];
  const exec = async (cmd, args) => {
    L.push(["exec", cmd, ...args]);
    let out = "", code = 0;
    if (hook) { const h = await hook(cmd, args); if (h?.code !== undefined) code = h.code; }
    if (cmd === "ps") out = [...ps].map(([p, pp]) => `${p} ${pp}`).join("\n");
    else if (args[0] === "list-sessions") out = [...sessions].map(([id, s]) => `${id}|~|${s.name}|~|${s.created}`).join("\n");
    else if (args[0] === "list-panes") out = [...sessions].flatMap(([id, s]) => s.panes.map((p) => `${id}|~|${s.name}|~|${p.pane}|~|/work/api|~|${p.cmd}|~|${p.pid}`)).join("\n");
    else if (args[0] === "capture-pane") out = queue.length ? queue.shift() : "";
    else if (args[0] === "new-session") { sessions.set("$9", { name: args[args.indexOf("-s") + 1], created: "2000", panes: [{ pane: "%9", pid: 910, cmd: "claude" }] }); ps.set(910, 1); out = `$9|~|${args[args.indexOf("-s") + 1]}|~|2000|~|%9|~|910\n`; }
    return { pid: 1, onOutput: (f) => setImmediate(() => f({ stream: "stdout", data: out })), onExit: (f) => setImmediate(() => setImmediate(() => f({ code }))) };
  };
  const clock = makeClock();
  const logged = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s5-data-"));
  const bin = path.join(dir, "minion");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  const link = {
    ask: async (profile, msg) => { L.push(["ask", profile, msg]); return { window: { id: 4, focused: true }, grant: { since: 1, session: "api" }, tabs: [] }; },
    push: (profile, msg) => { L.push(["push", profile, msg]); return true; },
  };
  const panel = createPanel({ exec, projects: async () => [{ id: "p1", name: "api", path: "/work/api" }], accounts: async () => [], dataDir: dir, minionBin: bin, folderExists: () => true, profileInfo: async () => INFO,
    ...link, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now, log: (...a) => logged.push(a.join(" ")) });
  const attach = (sessionId = "$1", windowId = 4, extra = {}) => panel.request("attach", { engine: "chromium", sessionId, windowId, ...extra }, PROFILE);
  const act = (tool, args = {}, pid = 900) => panel.act({ tool, args }, { src: "mcp:claude", pid });
  // every message Minion typed: the set-buffer text, with the paste and Enter that carried it
  const typed = () => {
    const out = [];
    L.forEach((l, i) => {
      if (l[0] !== "exec" || l[2] !== "set-buffer") return;
      const rest = L.slice(i + 1).filter((x) => x[0] === "exec");
      out.push({ text: l.at(-1), paste: rest.find((x) => x[2] === "paste-buffer"), enter: rest.find((x) => x[2] === "send-keys"), at: i });
    });
    return out;
  };
  // the fake exec answers on later turns of the loop: let a timer's work finish before the test looks
  // in 250 ms steps, because a poll re-arms itself only after its own tmux calls have answered
  const settled = { advance: async (ms) => { for (let left = ms; left > 0; left -= 250) { await clock.advance(Math.min(250, left)); for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); } } };
  return { L, sessions, panel, attach, act, clock: settled, logged, dir, bin, typed };
}

test("A372: the directions equal the spec's fenced blocks with only <bin>, <browser> and <label> filled; scripts on adds browser_evaluate and swaps the Rules line; no id or token", () => {
  assert.equal(BLOCKS.length, 3, "base, scripts-on Rules line, loss notice");
  const [base, rules, loss] = BLOCKS;
  assert.equal(directionsText({ bin: BIN, ...INFO, binExists: () => true }), fill(base));
  const on = base.split("\n");
  on[1] = on[1].replace(/\.$/, ", browser_evaluate.");
  on[on.findIndex((l) => l.startsWith("Rules:"))] = rules;
  assert.equal(directionsText({ bin: BIN, ...INFO, scripts: true, binExists: () => true }), fill(on.join("\n")));
  assert.ok(!directionsText({ bin: BIN, ...INFO, binExists: () => true }).includes("browser_evaluate"));
  for (const t of [directionsText({ bin: BIN, ...INFO, binExists: () => true }), directionsText({ bin: BIN, ...INFO, scripts: true, binExists: () => true })]) {
    assert.ok(!/<(bin|browser|label)>/.test(t), "every placeholder is filled");
    assert.ok(t.includes("<tool>") && t.includes("<json args>"), "the CLI line keeps its own placeholders");
    assert.ok(!/[A-Za-z0-9]{16,}/.test(t), "no long random token");
    assert.ok(!/\bg\d+\b|\$\d+|\b700\b/.test(t), "no grant, session or pid");
  }
  assert.equal(lossNotice("the operator pressed Stop"), loss.replace("<reason>", "the operator pressed Stop"));
  assert.equal(directionsText({ bin: BIN, browser: "Chrome", label: "a\nb\x1b[31m\"", binExists: () => true }).split("\n").length, 6, "a label cannot add a line or a key");
});

test("A372/A373: Hand off types the directions once, as set-buffer, paste-buffer -p, Enter into the agent pane; 20 calls, a refusal, a rate-limit hit and an untick type nothing; Stop types the loss notice after the clear", async () => {
  const w = world();
  assert.deepEqual(w.typed(), [], "nothing typed before a grant");
  const g = await w.attach("$1", 4, { allowScripts: true });
  const [d] = w.typed();
  assert.equal(w.typed().length, 1);
  assert.equal(d.text, directionsText({ bin: w.bin, ...INFO, scripts: true }));
  assert.deepEqual(d.paste.slice(3, 5), ["-p", "-d"]);
  assert.equal(d.paste[d.paste.indexOf("-t") + 1], "%1");
  assert.deepEqual(d.enter, ["exec", "tmux", "send-keys", "-t", "%1", "Enter"]);
  for (let i = 0; i < 20; i++) await w.act("tabs");
  await assert.rejects(w.act("nope"), (e) => e.refusal);
  await assert.rejects(w.act("click", { bogus: 1 }), (e) => e.refusal);
  await w.panel.request("noscripts", { grantId: g.grant.id }, PROFILE);
  await w.panel.request("view", { sessionId: "$1", visible: true }, PROFILE);
  await w.panel.request("resend", {}, PROFILE);
  await w.panel.request("sessions", {}, PROFILE);
  assert.equal(w.typed().length, 1, "AP13: only the directions so far");
  await w.panel.request("stop", { grantId: g.grant.id }, PROFILE);
  const [, n] = w.typed();
  assert.equal(w.typed().length, 2);
  assert.equal(n.text, lossNotice("the operator pressed Stop"));
  assert.ok(w.L.findIndex((l) => l[0] === "push" && l[2].op === "grantEnded") < n.at, "clear first, tell after");
  // the unticked variant
  const u = world();
  await u.attach();
  assert.equal(u.typed()[0].text, directionsText({ bin: u.bin, ...INFO }));
  assert.ok(!u.typed()[0].text.includes("browser_evaluate"));
});

test("A373: each end event maps to its exact reason; the tmux session ending types nothing; no agent pane means skip and log", async () => {
  const reasons = { stop: "the operator pressed Stop", panel: "the side panel was closed", window: "the window was closed", cancel: "the operator cancelled debugging" };
  for (const [k, why] of Object.entries(reasons)) {
    const w = world();
    const g = await w.attach();
    await w.panel.request("stop", { grantId: g.grant.id, reason: k }, PROFILE);
    assert.equal(w.typed().at(-1).text, `[Minion] The browser window was taken back (${why}). The browser tools now refuse; do not retry them.`, k);
  }
  const link = world(); await link.attach(); await link.panel.request("linkDown", {}, PROFILE);
  assert.match(link.typed().at(-1).text, /\(the browser disconnected from Minion\)/);
  const mv = world(); await mv.attach("$1", 4);
  await mv.attach("$1", 6, { move: true });
  assert.equal(mv.typed().length, 3, "directions, the old holder's notice, the new holder's directions");
  assert.match(mv.typed()[1].text, /\(the browser was handed to another session\)/);
  assert.equal(mv.typed()[2].text, directionsText({ bin: mv.bin, ...INFO }));
  const gone = world(); await gone.attach();
  gone.sessions.clear();
  await gone.clock.advance(2100);
  assert.equal(gone.typed().length, 1, "a session that ended is told nothing");
  const sh = world(); const sg = await sh.attach();
  sh.sessions.get("$1").panes[0].cmd = "zsh"; // the agent quit and left a shell
  await sh.panel.request("stop", { grantId: sg.grant.id }, PROFILE);
  assert.equal(sh.typed().length, 1, "a plain shell pane is never typed into");
  assert.ok(sh.logged.some((l) => /not typed/.test(l)));
});

test("A351: Start makes the grant for the panel's window, then types the directions after the first non-empty frame; a screen that stays empty gets them at 5 s; once", async () => {
  const w = world({ screens: ["", "  \n", "claude ready\n"] });
  const r = await w.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", windowId: 4 }, PROFILE);
  assert.equal(r.session.id, "$9");
  assert.equal(r.grant.windowId, 4);
  assert.deepEqual((await w.panel.request("sessions", {}, PROFILE)).sessions.find((s) => s.id === "$9").grant, { windowId: 4 }, "the grant exists");
  assert.equal(w.typed().length, 0, "not before the pane has drawn");
  await w.clock.advance(250); await w.clock.advance(250);
  assert.equal(w.typed().length, 0, "blank frames do not count");
  await w.clock.advance(250);
  assert.equal(w.typed().length, 1);
  assert.equal(w.typed()[0].paste.at(-1), "%9");
  assert.equal(w.typed()[0].text, directionsText({ bin: w.bin, ...INFO }));
  await w.clock.advance(10_000);
  assert.equal(w.typed().length, 1, "typed once");

  const slow = world();
  await slow.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", windowId: 4, allowScripts: true }, PROFILE);
  await slow.clock.advance(4500);
  assert.equal(slow.typed().length, 0);
  await slow.clock.advance(1000);
  assert.equal(slow.typed().length, 1, "5 s with an empty pane");
  assert.equal(slow.typed()[0].text, directionsText({ bin: slow.bin, ...INFO, scripts: true }));

  // a grant that ends before the directions are typed gets none, and its notice is not owed either
  const quick = world();
  const q = await quick.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", windowId: 4 }, PROFILE);
  await quick.panel.request("stop", { grantId: q.grant.id }, PROFILE);
  await quick.clock.advance(6000);
  assert.deepEqual(quick.typed(), [], "no directions into a session whose grant is gone, and no notice to a session never told");
});

test("A351: Start in a window that already holds a grant is refused before tmux makes a session; Start with no windowId makes no grant", async () => {
  const w = world();
  await w.attach("$1", 4);
  const before = w.L.length;
  await assert.rejects(w.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", windowId: 4 }, PROFILE), (e) => e.refusal && /already has the browser/.test(e.message));
  assert.equal(w.L.slice(before).some((l) => l[2] === "new-session"), false);
  const n = world();
  const r = await n.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api" }, PROFILE);
  assert.equal(r.grant, undefined);
  await n.clock.advance(6000);
  assert.equal(n.typed().length, 0);
});

// ---- E80 S5 review fixes ----
const startIn = (w) => w.panel.request("start", { engine: "chromium", cli: "claude", project: "/work/api", windowId: 4 }, PROFILE);
const pastesTo = (w) => w.L.filter((l) => l[0] === "exec" && l[2] === "paste-buffer").map((l) => l.at(-1));

test("review 1: Start records the CLI's own pane; a shell split in before it never gets the directions, and a shell left after the CLI quits gets no notice", async () => {
  const w = world();
  const r = await startIn(w);
  // a plain shell placed first in the session, then the directions fall due
  w.sessions.set("$9", { ...w.sessions.get("$9"), panes: [{ pane: "%8", pid: 920, cmd: "zsh" }, ...w.sessions.get("$9").panes] });
  await w.clock.advance(6000);
  assert.deepEqual(pastesTo(w), ["%9"], "the CLI pane, not the shell");
  // the CLI quits and a shell is left where it was
  w.sessions.get("$9").panes = [{ pane: "%9", pid: 930, cmd: "zsh" }];
  await w.panel.request("stop", { grantId: r.grant.id }, PROFILE);
  assert.deepEqual(pastesTo(w), ["%9"], "no notice typed into the surviving shell");
  assert.equal(w.typed().length, 1);
  assert.ok(w.logged.some((l) => /loss notice not typed/.test(l)));
});

test("review 2: a failed directions paste is not followed by a loss notice", async () => {
  const w = world({ hook: (cmd, args) => (args[0] === "paste-buffer" ? { code: 1 } : undefined) });
  const r = await startIn(w);
  await w.clock.advance(6000);
  await w.panel.request("stop", { grantId: r.grant.id }, PROFILE);
  assert.equal(w.typed().filter((x) => x.text.includes("was taken back")).length, 0, "never told, so no notice");
});

test("review 2: Stop during the directions paste waits for its Enter; the notice then follows, never between", async () => {
  let release, hold = false;
  const gate = new Promise((r) => { release = r; });
  const w = world({ hook: async (cmd, args) => { if (args[0] === "paste-buffer" && !hold) { hold = true; await gate; } } });
  const r = await startIn(w);
  await w.clock.advance(6000);
  const stopped = w.panel.request("stop", { grantId: r.grant.id }, PROFILE);
  for (let i = 0; i < 40; i++) await new Promise((x) => setImmediate(x));
  assert.equal(w.typed().length, 1, "the notice has not started while the directions paste is open");
  release();
  await stopped;
  const kinds = w.L.filter((l) => l[0] === "exec" && ["set-buffer", "paste-buffer", "send-keys"].includes(l[2])).map((l) => (l[2] === "set-buffer" ? (l.at(-1).includes("was taken back") ? "notice" : "directions") : l[2]));
  assert.deepEqual(kinds, ["directions", "paste-buffer", "send-keys", "notice", "paste-buffer", "send-keys"]);
});

test("review 3: a bin path that needs quoting is quoted; a bin path that does not exist drops the CLI-door line", () => {
  const q = directionsText({ bin: "/Users/a b/it's/minion", ...INFO, binExists: () => true });
  assert.ok(q.includes("<tool>") && q.includes("'/Users/a b/it'\\''s/minion' browser <tool>"), q);
  assert.ok(q.includes("/opt/x") === false);
  assert.ok(directionsText({ bin: "/opt/minion/bin/minion", ...INFO, binExists: () => true }).includes(" /opt/minion/bin/minion browser <tool>"), "a safe path stays bare");
  const none = directionsText({ bin: "/nope/minion", ...INFO, binExists: () => false });
  assert.ok(!none.includes("/nope") && !none.includes("No such tools?") && none.split("\n").length === 5);
});
