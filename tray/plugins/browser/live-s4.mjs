// E80 S4 live leg (docs/specs/agent-proxy.md S4 "Chromium"; A366 A367 A369 A370 A371): the real extension in a sandboxed Chrome for Testing, its real native host, a
// real hub socket and Browser plugin in THIS process, a private tmux server with stub processes, a fixture form server on 127.0.0.1, and the real `minion browser`
// command run inside the granted tmux pane. Not a unit test (the name does not end .test.mjs): `node plugins/browser/live-s4.mjs`. One PASS/FAIL line per check.
// Never touches the operator's browsers or profiles: temp --user-data-dir under /tmp/s4-*, a temp MINION_DATA_DIR, `tmux -L s4-<random>`, 127.0.0.1 only.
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

const root = fs.realpathSync(fs.mkdtempSync("/tmp/s4-"));
const udd = path.join(root, "udd"), usage = path.join(root, "usage"), bindir = path.join(root, "bin"), proj = path.join(root, "proj");
for (const d of [udd, usage, bindir, proj, path.join(udd, "NativeMessagingHosts")]) fs.mkdirSync(d, { recursive: true });
process.env.MINION_DATA_DIR = usage;
const tsock = `s4-${Math.random().toString(36).slice(2, 8)}`;
const tmux = (...a) => spawnSync("tmux", ["-L", tsock, ...a], { encoding: "utf8" });
let chrome = null, claim = null, fixture = null;

// ---- the fixture form server: what a click really did is what this server logs ----
const posts = [];   // POST /submit bodies
const beacons = []; // click events as the page saw them (isTrusted)
const page = (body) => `<!doctype html><meta charset=utf-8><title>Fixture</title>${body}`;
fixture = http.createServer((req, res) => {
  if (req.method === "POST" && req.url.startsWith("/submit")) {
    let b = ""; req.on("data", (d) => { b += d; }); req.on("end", () => { posts.push(b); res.setHeader("content-type", "text/html"); res.end(page("<h1>Posted</h1>")); });
    return;
  }
  if (req.url.startsWith("/beacon")) { beacons.push(req.url); res.statusCode = 204; return res.end(); }
  res.setHeader("content-type", "text/html");
  if (req.url.startsWith("/form")) {
    return res.end(page(`<h1>Form</h1><form method=post action=/submit><label>Name <input id=n name=name></label><label>Password <input id=p name=pw type=password></label><label>Code <input id=o name=otp autocomplete=one-time-code></label>
<label>Color <select id=c name=color><option value=r>Red</option><option value=b>Blue</option></select></label><input id=f type=file name=up><button id=go type=submit>Send</button></form><div style="height:3000px"></div>
<script>document.getElementById("go").addEventListener("click",function(e){navigator.sendBeacon("/beacon?trusted="+e.isTrusted)})</script>`));
  }
  if (req.url.startsWith("/race")) { // focus flips between a plain field and a password field every millisecond
    return res.end(page(`<h1>Race</h1><input id=ra aria-label=Racer><input id=rp type=password aria-label=Secret><input id=hp type=password aria-hidden=true style="position:absolute;left:-999px">
<script>var k=0;window.flip=function(on){clearInterval(window.__t);if(on)window.__t=setInterval(function(){document.getElementById(k++%2?"rp":"ra").focus()},1)}</script>`));
  }
  if (req.url.startsWith("/traps")) {
    return res.end(page(`<h1>Traps</h1><input id=trap aria-label=Trap onfocus="document.getElementById('pw').focus()"><input id=flip aria-label=Flip onfocus="this.type='password'"><input id=pw type=password aria-label=Secret>
<iframe id=fr title=Frame srcdoc="<input id=ip type=password aria-label=Inner>"></iframe><div id=host></div><button id=pick onclick="document.getElementById('fi').click()">Pick</button><label for=fi id=lab>Label</label><input id=fi type=file style="position:absolute;left:-999px">
<script>var r=document.getElementById("host").attachShadow({mode:"closed",delegatesFocus:true});r.innerHTML="<input id=sp type=password>";window.focusShadow=function(){r.getElementById("sp").focus()}</script>`));
  }
  res.end(page(`<h1>Other ${req.url}</h1>`));
});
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
const panel = createPanel({ exec, projects: async () => [{ id: "p", name: "proj", path: proj }], accounts: async () => [], dataDir: path.join(root, "data"), minionBin: path.join(root, "none"), ask: (p, m) => links.ask(p, m), push: (p, m) => links.push(p, m) });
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
  fs.writeFileSync(path.join(bindir, "claude"), "#!/bin/sh\nexec sleep 600\n", { mode: 0o755 });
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

  const S1 = (await panel.request("start", { cli: "claude", project: proj }, profile)).session;
  const S2 = (await panel.request("start", { cli: "claude", project: proj }, profile)).session;
  const A = await newWindow(`${FX}/form`);
  const B = await newWindow(`${FX}/form?b`);
  const PA = await openPanel(A.w), PB = await openPanel(B.w);

  // ---- A366/A367/A369: window A, S1, scripts unticked ----
  const offeredA = await handOff(PA, S1.name, false);
  check("A369: the panel offers Allow scripts, unticked", offeredA.shown === true && offeredA.ticked === false, JSON.stringify(offeredA));
  check("A369: with it off the panel does not say Scripts allowed", !(await dom(PA, `document.getElementById("livetext").textContent`)).includes("Scripts allowed"));
  const tabA = A.tabId;
  const snap = await cli(S1.id, "snapshot", { tabId: tabA });
  const ref = (name) => snap.json.p.page.nodes.find((n) => n.role !== "StaticText" && n.name.trim() === name)?.ref;
  check("S3 base: the form's controls have refs", !!(ref("Name") && ref("Password") && ref("Code") && ref("Color") && ref("Send")), snap.out.slice(0, 1500));
  const typed = await cli(S1.id, "type", { tabId: tabA, ref: ref("Name"), text: "Ann Example", clear: true });
  check("A366: browser_type into the name field answers", typed.code === 0 && typed.json.p.navigated === false, typed.err + typed.out);
  const targetA = await pageTarget(`${FX}/form`);
  const valueNow = async (id) => evalIn((await targets()).find((t) => t.type === "page" && t.url === `${FX}/form`)?.targetId ?? targetA, `document.getElementById(${JSON.stringify(id)}).value`);
  check("A366: the field's value is what was typed (read by the test's own CDP)", (await valueNow("n")) === "Ann Example");
  const sel = await cli(S1.id, "type", { tabId: tabA, ref: ref("Color"), text: "Blue" });
  check("A366: a <select> is set by option label", sel.code === 0 && (await valueNow("c")) === "b", sel.err + sel.out);

  // A367 before submit: secrets
  const pw = await cli(S1.id, "type", { tabId: tabA, ref: ref("Password"), text: "hunter2" });
  const otc = await cli(S1.id, "type", { tabId: tabA, ref: ref("Code"), text: "123456" });
  check("A367: password and one-time-code fields refuse with the sign-in sentence", pw.err === PASSWORD && otc.err === PASSWORD, pw.err + otc.err);
  check("A367: both fields are still empty (the test's own CDP)", (await valueNow("p")) === "" && (await valueNow("o")) === "");
  await dom(PA, `0`); // keep the panel alive
  const keyIntoPw = await (async () => { await evalIn(targetA, `document.getElementById("p").focus()`); return cli(S1.id, "key", { tabId: tabA, key: "x" }); })();
  check("A367: a character key into a focused password field is refused and the field stays empty", keyIntoPw.err === PASSWORD && (await valueNow("p")) === "", keyIntoPw.err);
  await evalIn(targetA, `document.getElementById("n").focus()`);
  const upl = await cli(S1.id, "click", { tabId: tabA, x: 5, y: 5 }); // somewhere harmless
  check("A366: click by coordinates answers", upl.code === 0, upl.err);
  const noFile = spawnSync("sh", ["-c", `cd '${repo}' && ! rg -n "setFile""InputFiles" extension tray`], { encoding: "utf8" });
  check("A367: no file-upload API anywhere in extension or tray", noFile.status === 0, noFile.stdout);
  const fileSnap = await cli(S1.id, "snapshot", { tabId: tabA });
  const fileRef = fileSnap.json.p.page.nodes.find((n) => /file|choose/i.test(n.name) || n.role === "button" && /Choose/i.test(n.name))?.ref;
  if (fileRef) { const f = await cli(S1.id, "click", { tabId: tabA, ref: fileRef }); check("A367: a file input is not clicked", f.err === "Uploading files is not allowed.", f.err + f.out); }
  else console.log("      (file input has no ref in this Chrome's AX tree; the node leg pins it)");

  // schemes
  const tabsBefore = (await tabsOf(A.w)).map((t) => t.url).join("|");
  let allRefused = true, why = "";
  for (const url of ["file:///etc/passwd", "chrome://settings", "chrome-extension://abc/x", "devtools://devtools/x", "view-source:" + FX + "/", "data:text/html,x", "javascript:window.__ran=1", "about:config", "https://chromewebstore.google.com/"]) {
    for (const tool of ["navigate", "tab_new"]) { const r = await cli(S1.id, tool, { url }); if (r.err !== NOT_WEB) { allRefused = false; why += `${tool} ${url}: ${r.err}${r.out.slice(0, 80)} `; } }
  }
  check("A367: navigate and tab_new refuse every non-http address with the sentence", allRefused, why);
  check("A367: no tab changed", (await tabsOf(A.w)).map((t) => t.url).join("|") === tabsBefore);

  // submit: a real click
  const send = await cli(S1.id, "click", { tabId: tabA, ref: ref("Send") });
  await until(() => posts.length > 0, 8000, "the POST").catch(() => {});
  check("A366: click on Send: the fixture server received the POST with the typed value (server log)", posts.length === 1 && posts[0].includes("name=Ann+Example") && posts[0].includes("color=b") && posts[0].includes("pw=&") , JSON.stringify(posts));
  check("A366: the click was a real input event (isTrusted true at the page)", beacons.some((b) => b.includes("trusted=true")) && !beacons.some((b) => b.includes("trusted=false")), JSON.stringify(beacons));
  check("A366: the reply says the tab navigated", send.code === 0 && send.json.p.navigated === true, send.err + send.out);
  const back = await cli(S1.id, "navigate", { tabId: tabA, url: "back" });
  check("A366: navigate back returns to the form", back.code === 0 && back.json.p.url === FX + "/form", back.err + back.out);
  const rel = await cli(S1.id, "navigate", { tabId: tabA, url: "reload" });
  const scr = await cli(S1.id, "scroll", { tabId: tabA, dy: 500 });
  check("A366: reload and scroll answer; scrollY moved", rel.code === 0 && scr.code === 0 && scr.json.p.scrollY > 0, rel.err + scr.err + scr.out);
  const k = await cli(S1.id, "key", { tabId: tabA, key: "PageDown" });
  check("A366: browser_key PageDown answers", k.code === 0, k.err);

  // tabs: new, switch, close, last
  const nt = await cli(S1.id, "tab_new", { url: FX + "/two" });
  const newId = nt.json?.p?.tabId;
  const inA = (await tabsOf(A.w)).some((t) => t.id === newId);
  const winOf = await evalIn(sw, `chrome.tabs.get(${newId}).then(t=>t.windowId)`);
  check("A366: browser_tab_new opens in the granted window (chrome.tabs says so) and is listed", nt.code === 0 && inA && winOf === A.w && (await cli(S1.id, "tabs", {})).json.p.page.tabs.some((t) => t.tabId === newId), nt.err + nt.out);
  const sw1 = await cli(S1.id, "tab_switch", { tabId: tabA });
  const act1 = (await tabsOf(A.w)).find((t) => t.active)?.id;
  const sw2 = await cli(S1.id, "tab_switch", { tabId: newId });
  const act2 = (await tabsOf(A.w)).find((t) => t.active)?.id;
  check("A366: browser_tab_switch flips the active tab", sw1.code === 0 && act1 === tabA && sw2.code === 0 && act2 === newId, `${act1} ${act2}`);
  const outside = await cli(S1.id, "tab_switch", { tabId: B.tabId });
  check("AP4: a tab of window B cannot be switched to or closed from A", outside.err === OUT && (await cli(S1.id, "tab_close", { tabId: B.tabId })).err === OUT);

  // ---- AP7 review fixes: what actually took focus is judged by the browser; the file picker never opens ----
  await cli(S1.id, "navigate", { tabId: newId, url: FX + "/traps" });
  const T = await until(() => pageTarget(`${FX}/traps`), 10000, "traps page");
  const tval = (id) => evalIn(T, `document.getElementById(${JSON.stringify(id)}).value`);
  const tsnap = await cli(S1.id, "snapshot", { tabId: newId });
  const tref = (n) => tsnap.json?.p?.page?.nodes?.find((x) => x.name.trim() === n)?.ref;
  for (const [what, name] of [["an onfocus handler that moves focus to a password field", "Trap"], ["a field that flips to type=password on focus", "Flip"]]) {
    const r = tref(name) ? await cli(S1.id, "type", { tabId: newId, ref: tref(name), text: "hunter2" }) : { err: "no ref", out: tsnap.out.slice(0, 600) };
    check(`AP7: type into ${what} is refused and the password field stays empty`, [PASSWORD, UNCHECKED].includes(r.err) && (await tval("pw")) === "" && (await tval("flip")) === "", r.err + r.out);
  }
  const fr = tref("Frame") ? await cli(S1.id, "type", { tabId: newId, ref: tref("Frame"), text: "hunter2" }) : { err: "no ref" };
  check("AP7: type onto an iframe ref is refused (nothing typed into its password field)", [PASSWORD, UNCHECKED].includes(fr.err) && (await evalIn(T, `document.getElementById("fr").contentDocument.getElementById("ip").value`)) === "", fr.err + (fr.out ?? ""));
  await evalIn(T, `window.focusShadow()`); // a password inside a closed shadow root: page script cannot see it, the browser's tree can
  const sh = await cli(S1.id, "key", { tabId: newId, key: "a" });
  check("AP7: a key into a password field inside a closed shadow root is refused", sh.err === PASSWORD || sh.err === UNCHECKED, sh.err + sh.out);
  const shT = await cli(S1.id, "type", { tabId: newId, text: "a" });
  check("AP7: and so is type with no ref", shT.err === PASSWORD || shT.err === UNCHECKED, shT.err + shT.out);
  await evalIn(T, `document.getElementById("fi").focus()`);
  const kf = await cli(S1.id, "key", { tabId: newId, key: " " }), ke = await cli(S1.id, "key", { tabId: newId, key: "Enter" });
  check("AP7: Space and Enter on a focused file input are refused", kf.err === UPLOAD && ke.err === UPLOAD, kf.err + ke.err);
  const pk = tref("Pick") ? await cli(S1.id, "click", { tabId: newId, ref: tref("Pick") }) : { err: "no ref" };
  check("AP7: a button whose handler calls input.click() is refused with the upload sentence", pk.err === UPLOAD, pk.err + (pk.out ?? ""));
  const lab = tref("Label") ? await cli(S1.id, "click", { tabId: newId, ref: tref("Label") }) : { err: "no ref", out: "" };
  check("AP7: a <label for=file> click is refused too (or hits nothing)", lab.err === UPLOAD || lab.err === "no ref", lab.err + lab.out);
  // AP7 final hardening: an aria-hidden focused password input must not read as the page body, and a type with a ref never lands text in a password field the page flips focus to
  await cli(S1.id, "navigate", { tabId: newId, url: FX + "/race" });
  const R = await until(() => pageTarget(`${FX}/race`), 10000, "race page");
  const rval = (id) => evalIn(R, `document.getElementById(${JSON.stringify(id)}).value`);
  await evalIn(R, `document.getElementById("hp").focus()`);
  const hk = await cli(S1.id, "key", { tabId: newId, key: "z" }), ht = await cli(S1.id, "type", { tabId: newId, text: "z" });
  check("AP7: a focused aria-hidden password input is refused for key and type, and stays empty", [hk.err, ht.err].every((e) => e === PASSWORD || e === UNCHECKED) && (await rval("hp")) === "", hk.err + ht.err);
  await evalIn(R, `document.activeElement.blur()`);
  const rsnap = await cli(S1.id, "snapshot", { tabId: newId });
  const rref = rsnap.json?.p?.page?.nodes?.find((x) => x.name.trim() === "Racer")?.ref;
  await evalIn(R, `window.flip(true)`);
  const N = Number(process.env.RACE_N ?? 300);
  let okN = 0, refusedN = 0, other = "";
  for (let i = 0; i < N && rref; i++) {
    const r = await cli(S1.id, "type", { tabId: newId, ref: rref, text: "q" });
    if (r.code === 0) okN++; else if ([PASSWORD, UNCHECKED].includes(r.err)) refusedN++; else other ||= r.err + r.out;
  }
  await evalIn(R, `window.flip(false)`);
  const leaked = await rval("rp");
  check(`AP7: ${N} typed-with-ref attempts at a page flipping focus to a password field every 1 ms put nothing in it (${okN} typed, ${refusedN} refused)`, !!rref && leaked === "" && !other, `${leaked} ${other} ref=${rref}`);
  await cli(S1.id, "navigate", { tabId: newId, url: FX + "/traps" });
  await until(() => pageTarget(`${FX}/traps`), 10000, "traps page again");
  const still = await cli(S1.id, "tabs", {});
  check("AP7: the tab still answers after the picker was held back", still.code === 0 && still.json.p.page.tabs.some((t) => t.tabId === newId), still.err);
  await cli(S1.id, "navigate", { tabId: newId, url: FX + "/two" });

  // ---- window B, S2, ticked ----
  const offeredB = await handOff(PB, S2.name, true);
  check("A369: window B's panel also offers it unticked (not remembered from A)", offeredB.shown === true && offeredB.ticked === false);
  check("A370: ticked: the panel shows Scripts allowed by the green dot", (await dom(PB, `document.getElementById("livetext").textContent`)).includes("Scripts allowed"));
  const tabB = B.tabId;
  const targetB = (await targets()).find((t) => t.type === "page" && t.url === `${FX}/form?b`)?.targetId;
  const canary = async (t) => evalIn(t, `typeof window.__ran`);
  // A: unticked, refused, canary undefined, nothing attached for it
  const attachedBefore = JSON.stringify(await attachedTabs(sw));
  const evA = await cli(S1.id, "evaluate", { tabId: tabA, script: "window.__ran=1" });
  check("A369: evaluate on A's unticked grant is refused with the sentence; the canary stays undefined", evA.err === SCRIPTS_OFF && (await canary(targetA)) === "undefined", evA.err + evA.out);
  check("A369: the refusal attached no debugger", JSON.stringify(await attachedTabs(sw)) === attachedBefore || !(await attachedTabs(sw)).includes(tabA) || attachedBefore.includes(String(tabA)));
  const longScript = "(window.__ran=1, document.title) /* " + "q".repeat(300) + " */";
  const evB = await cli(S2.id, "evaluate", { tabId: tabB, script: longScript });
  check("A370: ticked: evaluate runs on B's tab and returns {url, title, page:{value}} H8-wrapped", evB.code === 0 && evB.json.untrusted === true && evB.json.p.page.value === '"Fixture"' && evB.json.p.url === FX + "/form", evB.err + evB.out);
  check("A370: the canary is set on B's tab and not on A's", (await canary(targetB)) === "number" && (await canary(targetA)) === "undefined");
  const logB = await dom(PB, `[...document.querySelectorAll("#log li")].map(li=>li.textContent)`);
  const li = logB.findIndex((l) => l.includes("evaluate") && l.includes(longScript.slice(0, 200)));
  check("A370: the log holds the script's first 200 characters and no more", li >= 0 && !logB.some((l) => l.includes(longScript.slice(0, 201))), JSON.stringify(logB.slice(-3)).slice(0, 300));
  const jwt = await cli(S2.id, "evaluate", { tabId: tabB, script: `"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl"` });
  check("A370: a JWT-shaped result is [redacted]", jwt.code === 0 && !jwt.out.includes("eyJhbGci") && jwt.out.includes("[redacted]"), jwt.out.slice(0, 200));
  const bigR = await cli(S2.id, "evaluate", { tabId: tabB, script: `"a".repeat(200000)` });
  check("A370: a 200,000-character result is clipped to 60,000 with clipped: true", bigR.code === 0 && bigR.json.p.clipped === true && bigR.json.p.page.value.length === 60000, bigR.err + bigR.out.length);
  const thr = await cli(S2.id, "evaluate", { tabId: tabB, script: `(()=>{throw new Error("boom")})()` });
  check("A370: a throw answers page.error and the grant stays", thr.code === 0 && /boom/.test(thr.json.p.page.error ?? "") && (await cli(S2.id, "tabs", {})).code === 0, thr.err + thr.out);
  const hang = await cli(S2.id, "evaluate", { tabId: tabB, script: `new Promise(()=>{})`, timeoutMs: 1000 });
  check("A370: a never-resolving Promise answers 'the script did not finish in time'", hang.err === "the script did not finish in time", hang.err + hang.out);
  const outTab = await cli(S2.id, "evaluate", { tabId: tabA, script: "1" });
  check("A370: a tab outside B's window gets the AP4 sentence", outTab.err === OUT, outTab.err);
  const chromeTab = await evalIn(sw, `chrome.tabs.create({windowId:${B.w},url:"chrome://version",active:false}).then(t=>t.id)`);
  const onChrome = await cli(S2.id, "evaluate", { tabId: chromeTab, script: "1" });
  check("A370: a chrome:// tab gets the AP7 sentence", onChrome.err === NOT_WEB, onChrome.err);
  await evalIn(sw, `chrome.tabs.remove(${chromeTab})`);

  // A371: untick mid-grant
  const stdinBefore = tmux("capture-pane", "-p", "-t", S2.id).stdout;
  check("A371: while ticked the panel offers no tick box, only a way off", await dom(PB, `document.getElementById("scriptsask").hidden && !document.getElementById("scriptsoff").hidden`));
  await dom(PB, `document.getElementById("scriptsoff").click()`);
  await sleep(500);
  const evOff = await cli(S2.id, "evaluate", { tabId: tabB, script: "1" });
  check("A371: after the untick the next evaluate is refused", evOff.err === SCRIPTS_OFF, evOff.err);
  check("A371: the session's pane received nothing from the untick", tmux("capture-pane", "-p", "-t", S2.id).stdout === stdinBefore);
  check("A371: the panel no longer says Scripts allowed and offers no way to tick again", !(await dom(PB, `document.getElementById("livetext").textContent`)).includes("Scripts allowed") && await dom(PB, `document.getElementById("scriptsask").hidden && document.getElementById("scriptsoff").hidden`));
  await dom(PB, `document.getElementById("stop").click()`);
  await until(() => dom(PB, `document.getElementById("live").hidden`), 10000, "stopped");
  const again = await handOff(PB, S2.name, false);
  check("A371: handing the same session off again offers an unticked box", again.ticked === false);
  const evAgain = await cli(S2.id, "evaluate", { tabId: tabB, script: "1" });
  check("A371: ... and evaluate is refused on the new grant", evAgain.err === SCRIPTS_OFF, evAgain.err);

  // ---- the last tab ends the grant ----
  for (const t of await tabsOf(A.w)) if (t.id !== tabA) await cli(S1.id, "tab_close", { tabId: t.id });
  const left = await tabsOf(A.w);
  check("A366: closing other tabs leaves the grant", left.length === 1 && (await dom(PA, `!document.getElementById("live").hidden`)));
  const last = await cli(S1.id, "tab_close", { tabId: tabA });
  check("A366: closing the last tab answers {closed:true}", last.code === 0 && last.json.p.closed === true, last.err + last.out);
  await until(() => dom(PA, `document.getElementById("live").hidden`), 10000, "grant ended in the panel");
  check("A366: the grant ended with reason 'the window was closed' (panel notice)", (await dom(PA, `document.getElementById("notice").textContent`)).includes("the window was closed"), await dom(PA, `document.getElementById("notice").textContent`));
  check("A366: the window is gone and the same command now gets the no-grant sentence", !(await winsNow()).includes(A.w) && (await cli(S1.id, "tabs", {})).err.startsWith("No browser is handed to this session"));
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
