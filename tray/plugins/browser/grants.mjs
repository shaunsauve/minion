// E80 S3a (docs/specs/agent-proxy.md "The grant model", AP3, AP5-AP9, AP11, AP12): who may drive which browser window, and what comes back.
// A grant is `{window, tmux session}` made by the panel's Hand off, held in memory only (a restart ends every grant). A tool call is answered only
// for a caller whose process ancestry reaches a pane of the granted session (gate 1; the extension's own grant is gate 2), is checked, sent down the
// profile's link, and its reply is redacted, clipped and re-shaped so page text is only ever under `p.page` (AP8). Nothing a reply holds is written
// anywhere or logged (AP11): this file keeps no copy and `log` is never given one.
// Every end event runs in one order (AP5): the grant leaves the table, the link is told, calls in flight are answered, and only then is the
// notice typed. A failed notice does not bring the grant back.
// See also:
//   tray/plugins/browser/panel.mjs - builds this with its own tmux runner; `attach`, `stop` and the op `browser_act` land here.
//   tray/hub/server.mjs - `links.ask` (the 20 s tool call) and `links.push` (grantEnded, log) that `ask` and `push` are.
//   tray/plugins/tmux.mjs - the pane listing the binding reads.
import crypto from "node:crypto";
import { agentCli } from "../tmux.mjs";
import { lossNotice, FIREFOX_TOOLS } from "./directions.mjs";

export const NO_GRANT = "No browser is handed to this session. Ask the operator to open Minion's side panel and hand this session the browser.";
export const TAKEN_BACK = "The browser was taken back.";
const TOO_MANY = "Too many calls; wait a moment.";
const TOO_BIG_SHOT = "page too large to capture; try full: false";
export const SCRIPTS_OFF = "Scripts are off for this grant; the operator can allow them when handing over the browser.";
export const NOT_IN_FIREFOX = "That tool is not available in Firefox.";
const NOT_WEB = "Only http and https addresses.";
const POLL_MS = 2000;
const DRAWN_POLL_MS = 250;   // S5: how often a started session's screen is looked at, until the CLI has drawn something
const DRAWN_GIVE_UP_MS = 5000;
const MINUTE = 60_000;
const MAX_CALLS = 120;
const MAX_SHOTS = 20;
const MAX_TEXT = 60_000;
const MAX_LINES = 200;
const MAX_LINE = 500;
const MAX_REPLY = 1_048_576;
const MAX_JPEG = 800 * 1024;
const MAX_HOPS = 64;
// The loss notice's reasons (spec "The directions"); `session` has no pane left to type into.
const REASONS = { stop: "the operator pressed Stop", panel: "the side panel was closed", window: "the window was closed", link: "the browser disconnected from Minion", cancel: "the operator cancelled debugging", moved: "the browser was handed to another session", session: null };
export const STOP_REASONS = ["stop", "panel", "window", "cancel"]; // what a panel request may say; the others are Minion's own
const JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g; // AP7: a JWT shape never reaches an agent

const refuse = (m, extra) => Object.assign(new Error(m), { refusal: true }, extra);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const int = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi;
const oneOf = (...s) => (v) => s.includes(v);
const bool = (v) => typeof v === "boolean";
const tabArg = int(0, 2 ** 31);
const num = (v) => Number.isFinite(v) && Math.abs(v) <= 100_000;
const ref = (v) => typeof v === "string" && /^e[0-9]{1,9}$/.test(v);
// AP7: the address rule, here as well as in the browser (two gates). Only http(s), or about:blank; no Chrome Web Store (the store refuses extensions' scripts and is not the operator's page to drive).
export function webAddress(u) {
  if (typeof u !== "string" || u.length > 2000) return false;
  if (u === "about:blank") return true;
  let x;
  try { x = new URL(u); } catch { return false; }
  if (x.protocol !== "http:" && x.protocol !== "https:") return false;
  if (u !== u.trim()) return false;
  return !(x.hostname === "chromewebstore.google.com" || (x.hostname === "chrome.google.com" && x.pathname.startsWith("/webstore")));
}
const MODS = ["Alt", "Control", "Meta", "Shift"];
// The tools, with what each may be sent. `top` is what may sit at the top of the reply (page-controlled text only ever sits under `page`); `check` returns a refusal sentence.
const TOOLS = {
  click: { args: { tabId: tabArg, ref, x: num, y: num, button: oneOf("left", "right", "middle"), count: int(1, 3) }, top: ["url", "navigated"], check: (a) => (a.ref !== undefined || (a.x !== undefined && a.y !== undefined) ? null : "browser_click needs a ref, or x and y.") },
  type: { args: { tabId: tabArg, ref, text: (v) => typeof v === "string" && v.length <= 5000, clear: bool, submit: bool }, top: ["url", "navigated"], check: (a) => (a.text !== undefined ? null : "browser_type needs `text`.") },
  key: { args: { tabId: tabArg, key: (v) => typeof v === "string" && v.length >= 1 && v.length <= 20, modifiers: (v) => Array.isArray(v) && v.length <= 4 && v.every((m) => MODS.includes(m)) }, top: ["url", "navigated"], check: (a) => (a.key !== undefined ? null : "browser_key needs `key`.") },
  scroll: { args: { tabId: tabArg, ref, dx: num, dy: num }, top: ["scrollX", "scrollY"], check: (a) => (a.ref !== undefined || a.dx !== undefined || a.dy !== undefined ? null : "browser_scroll needs a ref, dx or dy.") },
  navigate: { args: { tabId: tabArg, url: (v) => typeof v === "string" && v.length <= 2000 }, top: ["tabId", "url", "status"], check: (a) => (a.url === undefined ? "browser_navigate needs `url`." : ["back", "forward", "reload"].includes(a.url) || webAddress(a.url) ? null : NOT_WEB) },
  tab_new: { args: { url: (v) => typeof v === "string" && v.length <= 2000 }, top: ["tabId"], check: (a) => (a.url === undefined || webAddress(a.url) ? null : NOT_WEB) },
  tab_switch: { args: { tabId: tabArg }, top: ["tabId"], check: (a) => (a.tabId !== undefined ? null : "browser_tab_switch needs `tabId`.") },
  tab_close: { args: { tabId: tabArg }, top: ["closed"], check: (a) => (a.tabId !== undefined ? null : "browser_tab_close needs `tabId`.") },
  // AP14: only on a grant made with Allow scripts; `scripts` marks the gate below.
  evaluate: { args: { tabId: tabArg, script: (v) => typeof v === "string" && v.length >= 1 && v.length <= 10_000, timeoutMs: int(1, 10_000) }, top: ["url", "clipped"], scripts: true, check: (a) => (a.script !== undefined ? null : "browser_evaluate needs `script`.") },
  tabs: { args: {}, top: ["window", "grant"] },
  snapshot: { args: { tabId: int(0, 2 ** 31), mode: oneOf("ax", "text"), maxChars: int(1, MAX_TEXT) }, top: ["url", "clipped"] },
  screenshot: { args: { tabId: int(0, 2 ** 31), full: bool }, top: ["url", "width", "height"], shot: true },
  console: { args: { tabId: int(0, 2 ** 31), since: (v) => Number.isFinite(v) && v >= 0, level: oneOf("error", "warning", "all") }, top: ["since", "startedListening"] },
  wait: { args: { tabId: int(0, 2 ** 31), for: oneOf("load", "text", "ref", "gone"), value: (v) => typeof v === "string" && v.length <= 1000, timeoutMs: int(1, 15_000) }, top: ["met", "waitedMs"], needs: (a) => a.for !== undefined && (a.for === "load" || a.value !== undefined) },
};
export const READ_ONLY_TOOLS = Object.keys(TOOLS);

// Walk every string in a value (not the screenshot's pixels) and replace token shapes.
function redact(v) {
  if (typeof v === "string") return v.replace(JWT, "[redacted]");
  if (Array.isArray(v)) return v.map(redact);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x)]));
  return v;
}

// The reply as the agent sees it: only the fields this tool has, page-controlled text only under `page`, within the bounds of AP12.
function shape(tool, res) {
  const spec = TOOLS[tool];
  const p = {};
  for (const k of spec.top) if (res[k] !== undefined) p[k] = res[k];
  const page = isObj(res.page) ? { ...res.page } : {};
  if (typeof res.title === "string") page.title = res.title;
  if (Array.isArray(res.tabs)) page.tabs = res.tabs;
  for (const k of Object.keys(page)) page[k] = redact(page[k]); // before any clip: a token cut in half would no longer match JWT
  let clipped = p.clipped === true;
  if (typeof page.text === "string" && page.text.length > MAX_TEXT) { page.text = page.text.slice(0, MAX_TEXT); clipped = true; }
  if (typeof page.value === "string" && page.value.length > MAX_TEXT) { page.value = page.value.slice(0, MAX_TEXT); clipped = true; }
  if (typeof page.error === "string") page.error = page.error.slice(0, MAX_LINE);
  if (Array.isArray(page.lines)) page.lines = page.lines.slice(-MAX_LINES).map((l) => (isObj(l) && typeof l.text === "string" ? { ...l, text: l.text.slice(0, MAX_LINE) } : l));
  if (Array.isArray(page.nodes)) {
    let size = 2;
    const keep = [];
    for (const n of page.nodes) { size += JSON.stringify(n).length + 1; if (size > MAX_TEXT) { clipped = true; break; } keep.push(n); }
    page.nodes = keep;
  }
  if (spec.top.includes("clipped") || clipped) p.clipped = clipped;
  if (Object.keys(page).length) p.page = page;
  const out = redact(p);
  if (spec.shot) {
    const img = res.image;
    if (!isObj(img) || img.mime !== "image/jpeg" || typeof img.data !== "string") throw refuse("The browser did not send a screenshot.");
    if (img.data.length * 0.75 > MAX_JPEG) throw refuse(TOO_BIG_SHOT);
    out.image = { mime: "image/jpeg", data: img.data };
  }
  if (JSON.stringify(out).length > MAX_REPLY) throw refuse(spec.shot ? TOO_BIG_SHOT : "That reply was too large; ask for less.");
  return out;
}

// deps: tmux(args) -> {code, out}; ps() -> Map(pid -> ppid) | null; panes() -> parsed panes | null; sessions() -> Map(id -> {name, created}) | null;
// rowOf(sessionId) -> the listed agent session, or throws a refusal; ask(profile, msg) -> the browser's result; push(profile, msg) -> bool;
// directionsFor(grant) -> the text typed at grant start (S5; null types nothing).
// The engine is unknown, so the browser's own name (the Browsers page's, which Minion has) picks where the extensions page is: Firefox's is about:addons, everyone else's chrome://extensions.
const noEngine = (browser) => `This browser did not say which engine it is, so nothing was handed over. Reload the Minion extension (${/firefox|librewolf|waterfox|floorp|zen/i.test(browser ?? "") ? "about:addons → Minion" : "chrome://extensions → Minion"} → reload, or restart the browser) so it matches this Minion.`;
export const NO_ENGINE = noEngine();
export function checkEngine(engine, browser) { if (engine !== "firefox" && engine !== "chromium") throw refuse(noEngine(browser)); }
export function createGrants({ tmux, ps, panes, sessions, rowOf, ask, push, directionsFor = async () => null, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {} }) {
  const table = new Map(); // grant id -> grant
  let next = 1;
  let timer = null;

  const heldBy = (sessionId) => { for (const g of table.values()) if (g.sessionId === sessionId) return { windowId: g.windowId }; return null; };
  const isLive = (g, live) => live?.get(g.sessionId)?.name === g.sessionName && live.get(g.sessionId)?.created === g.created;

  // ---- the end, in one order (AP5) ----
  async function end(g, key, { tell = true } = {}) {
    if (!table.delete(g.id)) return;
    g.over(); // answers in flight
    if (tell) push(g.profile, { op: "grantEnded", grantId: g.id, reason: key });
    await Promise.allSettled([...g.inflight]);
    if (!table.size && timer) { clearTimer(timer); timer = null; }
    const why = REASONS[key];
    // Typing is one queue per grant: wait for a directions paste that has started, so the two never interleave. Never told (not yet typed, or the typing failed): no notice.
    await g.chain;
    if (why && g.told) await queued(g, () => typeRaw(g, lossNotice(why), "loss notice", `mxn-${g.id}`));
  }
  // The only two things Minion ever types (AP13): the directions at grant start and the loss notice at grant end, both by this one route. A bracketed paste then
  // Enter, so a TUI takes it as one message. set-buffer carries the text as argv: exec gives no stdin to load-buffer.
  async function agentPane(g) {
    const mine = ((await panes()) ?? []).filter((p) => p.sessionId === g.sessionId);
    // Start recorded the CLI's own pane and pid: only that exact pane while it still runs that process (a split shell, or a shell left after the CLI quit, is never typed into).
    if (g.cliPane) return mine.find((p) => p.paneId === g.cliPane.paneId && p.pid === g.cliPane.pid);
    return mine.find((p) => agentCli(p.command)); // Hand off: the pane running an agent CLI; never "the first pane"
  }
  const queued = (g, fn) => { const p = (g.chain ?? Promise.resolve()).then(fn, fn); g.chain = p.catch(() => {}); return p; };
  async function typeRaw(g, text, what, buf) {
    try {
      const pane = await agentPane(g);
      if (!pane) { log(`${what} not typed: the agent pane is not there`); return false; }
      if ((await tmux(["set-buffer", "-b", buf, "--", text])).code !== 0) return false;
      if ((await tmux(["paste-buffer", "-p", "-d", "-b", buf, "-t", pane.paneId])).code !== 0) { await tmux(["delete-buffer", "-b", buf]); return false; }
      return (await tmux(["send-keys", "-t", pane.paneId, "Enter"])).code === 0;
    } catch (e) { log(`${what} not typed: ${e?.message ?? e}`); return false; }
  }
  // The directions, once per grant, with the Allow scripts state as it is now (the operator may have unticked it while the CLI was starting).
  async function direct(g) {
    if (g.directed || !table.has(g.id)) return;
    g.directed = true;
    const text = await directionsFor(g);
    if (text && table.has(g.id)) await queued(g, async () => { if (table.has(g.id) && await typeRaw(g, text, "directions", `mxd-${g.id}`)) g.told = true; });
  }
  // Start (Flow 1 step 6): the CLI has drawn when its pane shows any text, or 5 s have passed.
  function directWhenDrawn(grantId) {
    const g = table.get(grantId);
    if (!g || g.directed) return;
    const deadline = now() + DRAWN_GIVE_UP_MS;
    const look = async () => {
      if (!table.has(g.id) || g.directed) return;
      let drawn = now() >= deadline;
      if (!drawn) {
        try { const pane = await agentPane(g); if (pane) { const r = await tmux(["capture-pane", "-p", "-t", pane.paneId]); drawn = r.code === 0 && r.out.trim() !== ""; } } catch { /* look again */ }
      }
      if (drawn) await direct(g);
      else setTimer(look, DRAWN_POLL_MS);
    };
    setTimer(look, DRAWN_POLL_MS);
  }
  const endWhere = (pred, key, opts) => Promise.all([...table.values()].filter(pred).map((g) => end(g, key, opts)));

  // The tmux session is checked every 2 s while a grant lives; a session that is gone ends its grant (no pane to tell).
  function arm() {
    if (timer || !table.size) return;
    timer = setTimer(async () => {
      timer = null;
      try {
        const live = await sessions();
        if (live) await endWhere((g) => !isLive(g, live), "session");
      } catch (e) { log(`session check: ${e?.message ?? e}`); }
      arm();
    }, POLL_MS);
  }

  // ---- the hand-off ----
  // `later` is Start: the directions wait for the CLI to draw (directWhenDrawn); Hand off types them as soon as the grant exists.
  async function attach(profile, { sessionId, windowId, move, allowScripts, later, cliPane, engine } = {}) {
    if (!Number.isInteger(windowId) || windowId < 0) throw refuse("that is not a window");
    // E80 S6: the extension says which engine it is (what it lacks, not what it is called); a grant that does not say gets no tool table, and nothing defaults to Chromium's.
    checkEngine(engine);
    const row = await rowOf(sessionId);
    const live = await sessions();
    if (!live?.has(sessionId)) throw refuse("tmux did not answer; try again");
    const bySession = [...table.values()].find((g) => g.sessionId === sessionId);
    const byWindow = [...table.values()].find((g) => g.profile === profile && g.windowId === windowId);
    if (!move && bySession) throw refuse(`That session is already handed to window ${bySession.windowId}. Use Move here to take it.`);
    if (!move && byWindow) throw refuse(`This window already has the browser handed to ${byWindow.sessionName}. Stop that first.`);
    // Move here: the old grants end first, notice and all, then the new one starts (A355).
    for (const old of new Set([bySession, byWindow])) if (old) await end(old, "moved");
    // Another claim may have been made while the old grants were ending: look again, and the loser is refused. No await from here to table.set.
    const raced = [...table.values()].find((g) => g.sessionId === sessionId);
    if (raced) throw refuse(`That session is already handed to window ${raced.windowId}. Use Move here to take it.`);
    const racedW = [...table.values()].find((g) => g.profile === profile && g.windowId === windowId);
    if (racedW) throw refuse(`This window already has the browser handed to ${racedW.sessionName}. Stop that first.`);
    let over;
    const g = { id: `g${next++}-${crypto.randomBytes(4).toString("hex")}`, /* the suffix is per Minion run: a restart restarts the counter, and a page that still holds refs from an old g1 must not match a new one */ profile, windowId, sessionId, sessionName: row.name, created: live.get(sessionId).created, startedAt: now(), engine, scripts: engine !== "firefox" && allowScripts === true, cliPane: cliPane?.paneId ? { paneId: cliPane.paneId, pid: cliPane.pid } : null, told: false, chain: null, calls: [], shots: [], inflight: new Set(), ended: new Promise((r) => { over = r; }), over };
    table.set(g.id, g);
    arm();
    if (later !== true) await direct(g);
    return { grant: { id: g.id, windowId, sessionId, session: g.sessionName, scripts: g.scripts } };
  }

  // AP14: the switch only goes off. Nothing is typed into the session (AP13); there is no way back on, because the directions already typed would then be untrue.
  async function scriptsOff(profile, { grantId } = {}) {
    const g = table.get(grantId);
    if (!g) throw refuse("that grant has already ended");
    if (g.profile !== profile) throw refuse("that grant belongs to another browser profile");
    g.scripts = false;
    return { scripts: false };
  }

  async function stop(profile, { grantId, reason } = {}) {
    const g = table.get(grantId);
    if (!g) throw refuse("that grant has already ended");
    if (g.profile !== profile) throw refuse("that grant belongs to another browser profile");
    await end(g, STOP_REASONS.includes(reason) ? reason : "stop");
    return { ended: true };
  }

  // ---- gate 1: the caller's process chain must reach a pane of the granted session ----
  async function holder(pid) {
    if (!Number.isInteger(pid) || pid <= 1 || !table.size) return null;
    const [parents, all, live] = await Promise.all([ps(), panes(), sessions()]);
    if (!parents || !all || !live) return null;
    const chain = new Set();
    for (let p = pid, i = 0; p > 1 && i < MAX_HOPS && !chain.has(p); i++) { chain.add(p); p = parents.get(p); }
    for (const g of table.values()) {
      if (isLive(g, live) && all.some((p) => p.sessionId === g.sessionId && chain.has(p.pid))) return g;
    }
    return null;
  }

  const within = (list, t, max) => { while (list.length && list[0] <= t - MINUTE) list.shift(); return list.length < max; };

  async function act({ tool, args } = {}, { pid } = {}) {
    const g = await holder(pid);
    const name = typeof tool === "string" ? tool.replace(/^browser_/, "") : "";
    // What the tool list offers this caller (AP14): not a tool call, not counted, not logged, and no grant is "scripts off".
    if (name === "scripts") return { allowed: !!g?.scripts, ...(g?.engine === "firefox" ? { tools: FIREFOX_TOOLS } : {}) }; // a Firefox grant also says which tools it has: the MCP list offers no more than those
    if (!g) { log("browser tool refused: no grant for the caller"); throw refuse(NO_GRANT); }
    const logged = (e) => { // AP9: what this side refuses is in the panel's log before the reply; what the browser refuses it logs itself
      if (table.has(g.id) && !e.fromBrowser) {
        // At most one line a second per grant; the ones held back are counted into the next line, so a looping agent cannot flood the panel.
        const t = now();
        if (g.lastLog !== undefined && t - g.lastLog < 1000) g.held = (g.held ?? 0) + 1;
        else {
          const more = g.held ? ` (+${g.held} more)` : "";
          push(g.profile, { op: "log", grantId: g.id, tool: String(tool).replace(/[^a-z_]/g, "").slice(0, 32), ok: false, note: String(e.message).slice(0, 200 - more.length) + more, t });
          g.lastLog = t; g.held = 0;
        }
      }
      return e;
    };
    const done = (() => { let r; const p = new Promise((x) => { r = x; }); return { p, r }; })();
    g.inflight.add(done.p);
    try {
      const spec = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
      if (!spec) throw logged(refuse("That tool is not available in this version."));
      if (g.engine === "firefox" && !FIREFOX_TOOLS.includes(`browser_${name}`)) throw logged(refuse(NOT_IN_FIREFOX)); // E80 S6: Firefox has no debugger; this is the table its extension offers
      const a = args === undefined ? {} : args;
      if (!isObj(a)) throw logged(refuse("The arguments are one JSON object."));
      for (const [k, v] of Object.entries(a)) if (!Object.hasOwn(spec.args, k) || !spec.args[k](v)) throw logged(refuse(`That argument is not allowed: ${k.slice(0, 20)}.`));
      if (spec.check) { const why = spec.check(a); if (why) throw logged(refuse(why)); }
      if (spec.scripts && !g.scripts) throw logged(refuse(SCRIPTS_OFF));
      if (spec.needs && !spec.needs(a)) throw logged(refuse("browser_wait needs `for`, and a `value` unless it waits for load."));
      const t = now();
      if (!within(g.calls, t, MAX_CALLS) || (spec.shot && !within(g.shots, t, MAX_SHOTS))) throw logged(refuse(TOO_MANY));
      g.calls.push(t);
      if (spec.shot) g.shots.push(t);
      let res;
      try {
        res = await Promise.race([ask(g.profile, { op: "tool", grantId: g.id, tool: name, args: a }), g.ended.then(() => { throw refuse(TAKEN_BACK); })]);
      } catch (e) {
        if (!table.has(g.id)) throw refuse(TAKEN_BACK);
        throw logged(e);
      }
      if (!table.has(g.id)) throw refuse(TAKEN_BACK);
      try { return shape(name, res); } catch (e) { throw logged(e); }
    } finally { done.r(); }
  }

  return {
    attach, stop, act, heldBy, scriptsOff, directWhenDrawn,
    windowHeld: (profile, windowId) => [...table.values()].find((g) => g.profile === profile && g.windowId === windowId)?.sessionName ?? null,
    // The link to a profile's browser is gone (nothing can be told): its grants end.
    linkDown: (profile) => endWhere((g) => g.profile === profile, "link", { tell: false }),
    // Minion stops: tell each browser and each session while there is still time.
    stopAll: () => endWhere(() => true, "link"),
    endSession: (sessionId) => endWhere((g) => g.sessionId === sessionId, "session"),
  };
}
