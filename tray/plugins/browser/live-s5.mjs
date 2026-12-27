// E80 S5 live leg (docs/specs/agent-proxy.md S4 "Chromium"; A351 A372 A373): the real extension in a sandboxed Chrome for Testing, its real native host, a
// real hub socket and Browser plugin in THIS process, a private tmux server with stub processes, a fixture form server on 127.0.0.1, and the real `minion browser`
// command run inside the granted tmux pane. Not a unit test (the name does not end .test.mjs): `node plugins/browser/live-s5.mjs`. One PASS/FAIL line per check.
// Never touches the operator's browsers or profiles: temp --user-data-dir under /tmp/s5-*, a temp MINION_DATA_DIR, `tmux -L s5-<random>`, 127.0.0.1 only.
import cp, { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callers } from "../../hub/host.mjs";
import { createRecords } from "../../hub/records.mjs";
import { createBrowserLinks, createHub, createOpTable } from "../../hub/server.mjs";
import { claimHub } from "../../hub/socket.mjs";
import { hubAddress } from "../../platform.mjs";
import { HOST_NAME } from "../../places.mjs";
import { spawnProgram } from "../exec.mjs";
import { directionsText, lossNotice } from "./directions.mjs";
import { createPanel } from "./panel.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const bin = path.join(repo, "tray", "bin", "minion");
const CHROME = path.join(process.env.HOME, ".cache/puppeteer/chrome/mac-146.0.7680.31/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
const SCRIPTS_OFF = "Scripts are off for this grant; the operator can allow them when handing over the browser.";
const PASSWORD = "Typing into password fields is not allowed; ask the operator to sign in.";
const NOT_WEB = "Only http and https addresses.";
const UPLOAD = "Uploading files is not allowed.";
const UNCHECKED = "That field cannot be checked for a password; click a plain field first, or ask the operator to type it.";
const OUT = "That tab is not in the window you were given.";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push([name, ok]); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  <- " + String(detail).slice(0, 400)}`); };
const until = async (fn, ms = 15000, what = "condition") => { const t0 = Date.now(); for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`); await sleep(100); } };

const root = fs.realpathSync(fs.mkdtempSync("/tmp/s5-"));
const udd = path.join(root, "udd"), usage = path.join(root, "usage"), bindir = path.join(root, "bin"), proj = path.join(root, "proj");
for (const d of [udd, usage, bindir, proj, path.join(udd, "NativeMessagingHosts")]) fs.mkdirSync(d, { recursive: true });
process.env.MINION_DATA_DIR = usage;
const tsock = `s5-${Math.random().toString(36).slice(2, 8)}`;
const tmux = (...a) => spawnSync("tmux", ["-L", tsock, ...a], { encoding: "utf8" });
let chrome = null, claim = null, fixture = null;

// ---- the fixture page server ----
fixture = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(`<!doctype html><meta charset=utf-8><title>Fixture</title><h1>Fixture ${req.url}</h1>`); });
await new Promise((r) => fixture.listen(0, "127.0.0.1", r));
const FX = `http://127.0.0.1:${fixture.address().port}`;

// ---- CDP over the browser websocket ----
class Cdp {
  constructor(url) { this.id = 0; this.waiters = new Map(); this.ws = new WebSocket(url); this.ready = new Promise((r) => this.ws.addEventListener("open", r)); this.ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); const w = this.waiters.get(m.id); if (w) { this.waiters.delete(m.id); m.error ? w.reject(new Error(JSON.stringify(m.error))) : w.resolve(m.result); } }); }
  async send(method, params = {}, sessionId) { await this.ready; const id = ++this.id; return new Promise((resolve, reject) => { this.waiters.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
  close() { try { this.ws.close(); } catch { /* gone */ } }
}

let cdp = null;
const sessions = new Map();
async function session(targetId) { if (!sessions.has(targetId)) sessions.set(targetId, (await cdp.send("Target.attachToTarget", { targetId, flatten: true })).sessionId); return sessions.get(targetId); }
const evalIn = async (targetId, expression, o = {}) => { const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...o }, await session(targetId)); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const targets = async () => (await cdp.send("Target.getTargets")).targetInfos;

// ---- Minion's side: hub, Browser plugin, private tmux ----
const run = spawnProgram(cp);
const exec = async (cmd, args) => { const h = run(cmd, cmd === "tmux" ? ["-L", tsock, ...args] : args, { env: { PATH: `${bindir}:${process.env.PATH}` } }); return { onOutput: (f) => h.onOutput((stream, data) => f({ stream, data })), onExit: (f) => h.onExit((code, signal) => f({ code, signal })) }; };
const links = createBrowserLinks();
const panel = createPanel({ exec, projects: async () => [{ id: "p", name: "proj", path: proj }], accounts: async () => [], dataDir: path.join(root, "data"), minionBin: path.join(root, "none"), profileInfo: async () => ({ browser: "Chrome", label: "Sandbox" }), ask: (p, m) => links.ask(p, m), push: (p, m) => links.push(p, m) });
const ops = createOpTable({ call: async (_plugin, name, args, ctx) => (name === "browser_act" ? panel.act(args, ctx) : panel.request(args.req, args.args, args.profile)) });
ops.register("browser_act", "browser"); ops.register("browser_panel", "browser");
const hub = createHub({ records: createRecords({ dir: path.join(usage, "hub") }), live: { windows: () => ({}), checkedAt: () => null, notBefore: () => null }, ops, links });

const cli = async (session, tool, args, name = `c${Math.random().toString(36).slice(2, 6)}`) => {
  const f = path.join(root, `${name}.sh`);
  fs.writeFileSync(f, `#!/bin/sh\nMINION_DATA_DIR='${usage}' '${process.execPath}' '${bin}' browser ${tool} '${JSON.stringify(args)}' >'${root}/${name}.out' 2>'${root}/${name}.err'\necho $? >'${root}/${name}.code'\n`, { mode: 0o755 });
  const r = tmux("split-window", "-d", "-t", session, f);
  if (r.status !== 0) throw new Error("split-window: " + r.stderr);
  await until(() => fs.existsSync(`${root}/${name}.code`), 30000, `cli ${tool}`);
  const read = (x) => fs.readFileSync(`${root}/${name}.${x}`, "utf8");
  const code = Number(read("code").trim());
  let json = null; try { json = JSON.parse(read("out")); } catch { /* error text */ }
  return { code, json, out: read("out"), err: read("err").trim() };
};
const cliBg = (session, tool, args, name) => { const p = cli(session, tool, args, name); p.catch(() => {}); return p; };
// getTargets' `attached` is true for any client, this harness's own CDP sessions included: those targets are left out, so what is left is the extension's.
const attachedTabs = async (sw) => (await evalIn(sw, `new Promise(r=>chrome.debugger.getTargets(l=>r(l.filter(t=>t.attached&&t.tabId!==undefined&&!${JSON.stringify([...sessions.keys()])}.includes(t.id)).map(t=>t.tabId))))`));

try {
  // The stub CLI: turns bracketed paste on (as a real TUI does, so tmux brackets what it pastes) and keeps every byte it is typed, raw, in a file named for its tmux session.
  // The last exec is a copy of node named `claude`: Hand off types only into a pane whose #{pane_current_command} is an agent CLI, and a script (or a bare `cat`) reports its interpreter.
  // (A copied /bin/cat does not do: it runs but reads nothing from the pane.) The node program appends every byte it is typed to the file named in argv.
  fs.mkdirSync(path.join(root, "real"), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(root, "real", "claude"));
  fs.chmodSync(path.join(root, "real", "claude"), 0o755);
  fs.writeFileSync(path.join(root, "real", "keep.js"), `const fs = require("node:fs"); process.stdin.on("data", (d) => fs.appendFileSync(process.argv[2], d));\n`);
  fs.writeFileSync(path.join(bindir, "claude"), `#!/bin/sh\nprintf '\\033[?2004h'\necho stub-up\nstty raw -echo\nexec '${root}/real/claude' '${root}/real/keep.js' '${root}/stdin-'"$(tmux display -p '#S')"\n`, { mode: 0o755 });
  claim = await claimHub(hubAddress(usage), hub.handle, { onClose: hub.closed, lineLimit: hub.lineLimit });
  const wrapper = path.join(root, "host.sh");
  fs.writeFileSync(wrapper, `#!/bin/sh\nMINION_DATA_DIR='${usage}' exec '${process.execPath}' '${bin}' host --browser chrome "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(udd, "NativeMessagingHosts", `${HOST_NAME}.json`), JSON.stringify({ name: HOST_NAME, description: "s4 sandbox", path: wrapper, type: "stdio", allowed_origins: [callers().origin] }));
  const cport = 9300 + Math.floor(Math.random() * 500);
  chrome = spawn(CHROME, [`--user-data-dir=${udd}`, `--load-extension=${path.join(repo, "extension", "apps", "chromium")}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", `--remote-debugging-port=${cport}`, "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check", "--window-size=1100,800", ...(process.env.HEADED ? [] : ["--headless=new"]), "about:blank"], { stdio: "ignore", env: { ...process.env, MINION_DATA_DIR: usage } });
  const ver = await until(async () => (await fetch(`http://127.0.0.1:${cport}/json/version`)).json(), 20000, "chrome up");
  cdp = new Cdp(ver.webSocketDebuggerUrl);
  const extId = callers().origin.slice("chrome-extension://".length, -1);
  const sw = (await until(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${extId}/`)), 20000, "extension service worker")).targetId;
  const profile = await until(async () => { const id = await evalIn(sw, `chrome.storage.local.get("installId").then(g=>g.installId)`); return id && links.connected(id) ? id : null; }, 20000, "native link");
  check("extension loaded and the native link is up", !!profile);

  const winsNow = () => evalIn(sw, `chrome.windows.getAll().then(w=>w.map(x=>x.id))`);
  const tabsOf = (w) => evalIn(sw, `chrome.tabs.query({windowId:${w}}).then(t=>t.map(x=>({id:x.id,url:x.url,active:x.active})))`);
  const newWindow = async (url) => {
    const before = await winsNow();
    await cdp.send("Target.createTarget", { url, newWindow: true });
    const w = await until(async () => (await winsNow()).find((id) => !before.includes(id)), 10000, "new window");
    const tab = await until(async () => (await tabsOf(w)).find((t) => t.url.startsWith(FX)), 10000, "tab in window");
    await until(async () => (await evalIn(sw, `chrome.tabs.get(${tab.id}).then(t=>t.status)`)) === "complete", 15000, "loaded");
    return { w, tabId: tab.id };
  };
  const pageTarget = async (urlPart) => (await targets()).find((t) => t.type === "page" && t.url.includes(urlPart))?.targetId;
  const panelUrl = (w) => `chrome-extension://${extId}/panel.html?windowId=${w}`;
  // the panel page lives in a window of its own, so closing the granted window's last tab does not close the panel
  const openPanel = async (w) => { const t = await cdp.send("Target.createTarget", { url: panelUrl(w), newWindow: true }); await until(async () => (await evalIn(t.targetId, `document.readyState`)) === "complete", 10000, "panel loaded"); return t.targetId; };
  const dom = (t, js) => evalIn(t, js);
  const handOff = async (P, name, tick) => {
    if (await dom(P, `!document.getElementById("watch").hidden`)) await dom(P, `document.getElementById("back").click()`);
    await until(() => dom(P, `[...document.querySelectorAll("#rows li")].some(li=>li.textContent.includes(${JSON.stringify(name)}))`), 20000, "session listed");
    await dom(P, `[...document.querySelectorAll("#rows li")].find(li=>li.textContent.includes(${JSON.stringify(name)})).querySelector("button").click()`);
    await until(() => dom(P, `!document.getElementById("handoff").hidden`), 10000, "Hand off offered");
    const offered = await dom(P, `({shown:!document.getElementById("scriptsask").hidden,ticked:document.getElementById("scripts").checked})`);
    if (tick) await dom(P, `document.getElementById("scripts").click()`);
    await dom(P, `document.getElementById("handoff").click()`);
    await until(() => dom(P, `!document.getElementById("live").hidden`), 10000, "green dot");
    return offered;
  };

  const MINION = path.resolve(path.join(root, "none"));
  const stdinOf = (name) => { try { return fs.readFileSync(`${root}/stdin-${name}`, "latin1"); } catch { return ""; } };
  const messages = (name) => [...stdinOf(name).matchAll(/\x1b\[200~([\s\S]*?)\x1b\[201~(\r?)/g)].map((m) => ({ text: m[1].replace(/\r/g, "\n"), enter: m[2] === "\r" }));
  const expectBase = directionsText({ bin: MINION, browser: "Chrome", label: "Sandbox" });
  const expectOn = directionsText({ bin: MINION, browser: "Chrome", label: "Sandbox", scripts: true });

  const A = await newWindow(`${FX}/a`);
  const B = await newWindow(`${FX}/b`);
  const PA = await openPanel(A.w), PB = await openPanel(B.w);

  // ---- A351: Start in window A, unticked ----
  await until(() => dom(PA, `!document.getElementById("start").hidden && document.getElementById("s-project").options.length > 0`), 20000, "Start form offered");
  check("A369: the Start form shows Allow scripts unticked", await dom(PA, `document.getElementById("s-scripts").checked === false && !document.getElementById("s-scripts-l").hidden`));
  await dom(PA, `document.getElementById("s-project").value=${JSON.stringify(proj)};document.getElementById("start").requestSubmit()`);
  await until(() => dom(PA, `!document.getElementById("live").hidden`), 20000, "green dot after Start");
  const nameA = await dom(PA, `document.getElementById("title").textContent`);
  const held = (await panel.request("sessions", {}, profile)).sessions.find((s) => s.name === nameA);
  check("A351: Start made the grant for the panel's window (Minion's listing)", held?.grant?.windowId === A.w, JSON.stringify(held));
  const tabsA = await cli(held.id, "tabs", {});
  check("A351: both gates hold: a command in that session answers with window A's tab", tabsA.code === 0 && tabsA.json?.p?.window?.id === A.w, tabsA.err + tabsA.out.slice(0, 300));
  await until(() => messages(nameA).length >= 1, 15000, "directions in the stub's stdin");
  await sleep(1500);
  const mA = messages(nameA);
  check("A372: the stub's stdin holds exactly one bracketed-paste message, then one Enter", mA.length === 1 && mA[0].enter === true, JSON.stringify(mA.map((m) => m.text.slice(0, 40))));
  check("A372: it is the spec's base directions, placeholders filled (no browser_evaluate)", mA[0]?.text === expectBase && !mA[0].text.includes("browser_evaluate"), JSON.stringify(mA[0]?.text));
  console.log("      directions as typed:\n" + mA[0]?.text.split("\n").map((l) => "      | " + l).join("\n"));
  check("A372: no grant id, session id or token in it", !/\bg\d+\b|\$\d+|[A-Za-z0-9]{16,}/.test(mA[0]?.text ?? ""));

  // reconnect and refresh type nothing (AP13)
  await cdp.send("Page.reload", {}, await session(PA)).catch(() => {});
  await sleep(2500);
  const grantAfterReload = (await panel.request("sessions", {}, profile)).sessions.find((s) => s.name === nameA)?.grant;
  check("AP5: a panel reload is an end (the grant is gone) ...", grantAfterReload === null || grantAfterReload === undefined, JSON.stringify(grantAfterReload));
  const afterReload = messages(nameA);
  check("A373: ... and it types the loss notice and nothing else: 2 messages (directions, then the notice naming the panel)", afterReload.length === 2 && afterReload[1].text === lossNotice("the side panel was closed"), JSON.stringify(afterReload.map((m) => m.text.slice(0, 60))));
  await sleep(2500);
  check("A373: nothing more arrives on its own", messages(nameA).length === 2);

  // ---- A372: Hand off an existing session, ticked ----
  const S2 = (await panel.request("start", { cli: "claude", project: proj }, profile)).session;
  await until(() => stdinOf(S2.name).includes("stub-up") || fs.existsSync(`${root}/stdin-${S2.name}`) || true, 1000, "stub");
  const offered = await handOff(PB, S2.name, true);
  check("A369: Hand off offers Allow scripts unticked", offered.shown === true && offered.ticked === false);
  await until(() => messages(S2.name).length >= 1, 15000, "directions typed on Hand off");
  await sleep(1000);
  const mB = messages(S2.name);
  check("A372: Hand off typed one message, the scripts-on variant (browser_evaluate in Tools, the second Rules line)", mB.length === 1 && mB[0].text === expectOn && mB[0].text.includes("browser_evaluate"), JSON.stringify(mB.map((m) => m.text.slice(0, 80))));
  // ---- A373: tool calls, a refusal and an untick add nothing; Stop adds the notice after the clear ----
  for (let i = 0; i < 3; i++) await cli(S2.id, "tabs", {});
  const refused = await cli(S2.id, "click", { bogus: 1 });
  await dom(PB, `document.getElementById("scriptsoff").click()`);
  await sleep(1500);
  check("A373: calls, a refusal and an untick typed nothing (still 1 message)", refused.code !== 0 && messages(S2.name).length === 1);
  await dom(PB, `document.getElementById("stop").click()`);
  await until(() => messages(S2.name).length >= 2, 15000, "loss notice");
  const gone = await cli(S2.id, "tabs", {});
  check("A373: Stop typed the loss notice (the operator pressed Stop) as the second and last message", messages(S2.name).length === 2 && messages(S2.name)[1].text === lossNotice("the operator pressed Stop") && messages(S2.name)[1].enter, JSON.stringify(messages(S2.name).map((m) => m.text.slice(0, 60))));
  check("AP5: by then the grant was already cleared (the same command is refused)", gone.err.startsWith("No browser is handed to this session"), gone.err);

  // ---- A351: Start ticked in window B: the scripts-on directions, one message ----
  await dom(PB, `document.getElementById("back").click()`);
  await until(() => dom(PB, `!document.getElementById("start").hidden`), 10000, "Start form again");
  check("A369: the Start form is unticked again", await dom(PB, `document.getElementById("s-scripts").checked === false`));
  await dom(PB, `document.getElementById("s-project").value=${JSON.stringify(proj)};document.getElementById("s-scripts").click();document.getElementById("start").requestSubmit()`);
  await until(() => dom(PB, `!document.getElementById("live").hidden`), 20000, "green dot after ticked Start");
  const nameB = await dom(PB, `document.getElementById("title").textContent`);
  check("A369: the panel says Scripts allowed for the ticked Start", (await dom(PB, `document.getElementById("livetext").textContent`)).includes("Scripts allowed"));
  await until(() => messages(nameB).length >= 1, 15000, "directions after ticked Start");
  await sleep(1200);
  check("A372: ticked Start typed one message, the scripts-on variant", messages(nameB).length === 1 && messages(nameB)[0].text === expectOn, JSON.stringify(messages(nameB).map((m) => m.text.slice(0, 60))));
} catch (e) {
  check("harness ran to the end", false, e.stack ?? e);
} finally {
  try { cdp?.close(); } catch { /* ignore */ }
  if (chrome?.pid) { try { process.kill(chrome.pid); } catch { /* gone */ } }
  await sleep(500);
  tmux("kill-server");
  fixture?.close();
  await claim?.close();
  fs.rmSync(root, { recursive: true, force: true });
  const bad = results.filter((r) => !r[1]).length;
  console.log(`\n${results.length - bad} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}
