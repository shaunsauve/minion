// E80 S1 (docs/specs/agent-proxy.md AP1, AP2, AP12): what the Browser plugin does for the browser's side panel. It lists the tmux sessions that run an
// agent, shows one as `capture-pane` snapshots, and types into it with `send-keys`. It never attaches, resizes, kills or detaches anything (AP2), and
// it runs `tmux` and nothing else (AP1). `exec` is injected (the plugin's own `minion.exec`), so a test drives it with a fake.
// One watch per browser profile: `view` names the session and how fast to look, the hub asks `frame` on that beat, and a frame is answered only
// when the text differs from the last one sent (hash), so a still screen costs the panel nothing.
// See also:
//   tray/plugins/tmux.mjs - the pane listing and the send-keys argv, shared with the scheduler.
//   tray/plugins/browser/grants.mjs - E80 S3a: `attach`, `stop`, `linkDown` and the browser tools' `act` are answered there (`ask` and `push` are the link).
//   tray/hub/server.mjs - routes the panel's requests here (op browser_panel) and pushes each frame down the profile's link.
//   extension/lib/panel.js - the page that asks for these.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { agentCli, agentsFromPanes, attachSendKeys, buildInteractive, CLIS, defaultMinionBin, parseNewSession, parseTmuxPanes, parseTmuxSessions, sessionName, TMUX_NEW_FORMAT, TMUX_PANE_FORMAT, TMUX_SESSION_FORMAT } from "../tmux.mjs";
import { directionsText } from "./directions.mjs";
import { checkEngine, createGrants } from "./grants.mjs";

export const VISIBLE_MS = 250;
export const HIDDEN_MS = 1000;
const MAX_TEXT = 60_000;     // AP12's page-text bound, reused for a screen
const MAX_LINE = 4000;       // one typed line
const TMUX_MS = 4000;
const SESSION_ID = /^\$[0-9]{1,9}$/;
// The raw keys the panel offers and what tmux calls them.
const KEYS = { Enter: "Enter", Escape: "Escape", "Ctrl-C": "C-c", Tab: "Tab", Up: "Up", Down: "Down", Left: "Left", Right: "Right" };
// One typed line: line breaks become spaces, other control bytes (and DEL) are dropped, tab stays.
const oneLine = (t) => t.replace(/\r\n|\r|\n/g, " ").replace(/[\x00-\x08\x0a-\x1f\x7f]/g, "");
const refuse = (m) => Object.assign(new Error(m), { refusal: true });

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const SHOWN_CLIS = () => Object.entries(CLIS).filter(([, c]) => c.supported).map(([cli]) => cli);

// `profileInfo(profile)` answers {browser, label}: the browser's name and the profile's label from the Browsers page, which the directions name.
// `projects()` and `accounts()` are the plugin's minion.projects.list / minion.accounts.list; `dataDir` and `minionBin` place the MCP file the way the scheduler does.
export function createPanel({ exec, realpath = (p) => p, projects = async () => [], accounts = async () => [], dataDir, minionBin, folderExists = isDir, nameOf = sessionName, profileInfo = async () => ({}),
  ask = async () => { throw refuse("The browser is not connected."); }, push = () => false, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {} } = {}) {
  const watches = new Map(); // profile -> {sessionId, paneId, visible, hash}
  const own = new Map(); // session id -> {cli, name, created}: sessions this panel started; ours only while id, name AND created all match the live listing (tmux renumbers from $0 after a restart)

  // One process, its stdout, its exit code. A program that cannot start (no tmux) is code -1 and `missing`. Only tmux, and ps for the grants' binding (processes: read).
  function run(cmd, args) {
    return new Promise((resolve) => {
      let out = "", err = "", done = false;
      const end = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
      const t = setTimeout(() => end({ code: null, out, err, missing: false }), TMUX_MS);
      Promise.resolve().then(() => exec(cmd, args)).then((h) => {
        h.onOutput((d) => {
          const text = typeof d === "object" ? d.data ?? "" : d;
          if (typeof d === "object" && d.stream === "stderr") err += text; else out += text;
        });
        h.onExit((e) => end({ code: e?.code ?? null, out, err, missing: e?.signal === "ENOENT" }));
      }, (e) => end({ code: -1, out: "", err: "", missing: e?.code === "ENOENT" || /ENOENT/.test(String(e?.message)) }));
    });
  }

  const tmux = (args) => run("tmux", args);

  // id -> {name, created} from tmux; null when tmux did not answer.
  async function liveSessions() {
    const r = await tmux(["list-sessions", "-F", TMUX_SESSION_FORMAT]);
    if (r.code !== 0) return null;
    return parseTmuxSessions(r.out);
  }
  const isOurs = (o, live) => !!o && !!live && live.get(o.id)?.name === o.name && live.get(o.id)?.created === o.created && o.name.startsWith("mx-");

  // The listed agent sessions, each with the pane the agent runs in (the first agent pane, the one agentsFromPanes picked).
  async function listing() {
    const r = await tmux(["list-panes", "-a", "-F", TMUX_PANE_FORMAT]);
    if (r.missing) return { tmux: false, rows: [] };
    if (r.code === null) return { tmux: true, rows: [], timedOut: true };
    const panes = parseTmuxPanes(r.out);
    const rows = agentsFromPanes(panes, realpath).map((a) => {
      const pane = panes.find((p) => p.sessionId === a.sessionId && agentCli(p.command));
      return { id: a.sessionId, name: a.sessionName, project: a.cwd, cli: agentCli(pane.command), grant: null, paneId: pane.paneId };
    });
    // A session this panel started stays listed while it exists, whatever its pane's command is called now (a wrapper that execs into another name).
    const sess = own.size ? await liveSessions() : null;
    if (sess) for (const [id, o] of [...own]) if (!isOurs(o, sess)) own.delete(id);
    for (const [id, o] of own) {
      if (!sess || rows.some((x) => x.id === id)) continue; // not verified this beat (tmux slow): not listed on the id alone
      const pane = panes.find((p) => p.sessionId === id);
      if (!pane) continue;
      let project = pane.cwd;
      try { project = realpath(pane.cwd) || pane.cwd; } catch { /* keep the raw path */ }
      rows.push({ id, name: pane.sessionName || id, project, cli: o.cli, grant: null, paneId: pane.paneId });
    }
    return { tmux: true, rows };
  }
  async function paneOf(sessionId) {
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) throw refuse("that is not a session");
    const { rows } = await listing();
    const row = rows.find((r) => r.id === sessionId);
    if (!row) throw refuse("that session is not one of the listed agent sessions");
    return row.paneId;
  }

  // E80 S3a: the grants. Each dependency answers null when its process did not (slow tmux, no ps), and then nothing is granted or ended on a guess.
  const grants = createGrants({
    tmux,
    ps: async () => {
      const r = await run("ps", ["-A", "-o", "pid=,ppid="]);
      if (r.code !== 0) return null;
      return new Map(r.out.split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter((x) => x.length === 2 && x.every(Number.isInteger)));
    },
    panes: async () => { const r = await tmux(["list-panes", "-a", "-F", TMUX_PANE_FORMAT]); return r.code === 0 ? parseTmuxPanes(r.out) : null; },
    sessions: liveSessions,
    rowOf: async (sessionId) => {
      if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) throw refuse("that is not a session");
      const row = (await listing()).rows.find((r) => r.id === sessionId);
      if (!row) throw refuse("that session is not one of the listed agent sessions");
      return row;
    },
    // S5: the directions, with the absolute path of `minion` (the CLI door) and the browser's own name and label.
    directionsFor: async (g) => {
      const info = await Promise.resolve(profileInfo(g.profile)).catch(() => ({}));
      return directionsText({ bin: path.resolve(minionBin ?? defaultMinionBin()), browser: info?.browser ?? "your browser", label: info?.label ?? "this profile", scripts: g.scripts, engine: g.engine });
    },
    ask, push, now, setTimer, clearTimer, log,
  });

  // Fails before anything is made when the extension did not say its engine; the refusal names the extensions page of the browser the profile belongs to.
  const engineOk = async (engine, profile) => { if (engine !== "firefox" && engine !== "chromium") checkEngine(engine, (await Promise.resolve(profileInfo(profile)).catch(() => ({})))?.browser); };

  const handlers = {
    async sessions() {
      const { tmux: has, rows } = await listing();
      return { tmux: has, sessions: rows.map(({ paneId, ...row }) => ({ ...row, grant: grants.heldBy(row.id) })) };
    },

    // S3 (Flow 2 step 3, AP3): the operator's Hand off. The grant is made here and in the extension from this one gesture; `move` ends the old grant first.
    attach: async (a, profile) => { await engineOk(a?.engine, profile); return grants.attach(profile, a); },
    stop: (a, profile) => grants.stop(profile, a),
    noscripts: (a, profile) => grants.scriptsOff(profile, a),
    // The hub says this profile's link is gone: its grants end, nothing can be told over it.
    async linkDown(_a, profile) { await grants.linkDown(profile); return { ok: true }; },

    // S2 (Flow 1 step 2): what Start offers. Names, folders and account labels only; an account's launch environment never leaves this plugin.
    async clis() {
      const ps = await projects().catch(() => []);
      const as = await accounts().catch(() => []);
      return {
        tmux: true,
        clis: SHOWN_CLIS().map((cli) => ({ cli })),
        projects: ps.map((p) => ({ id: String(p.id), name: String(p.name ?? ""), path: String(p.path) })),
        accounts: as.map((a) => ({ id: String(a.id), name: String(a.name ?? ""), provider: String(a.provider) })),
      };
    },

    // S2 (Flow 1 steps 3-4, 7): the CLI is checked against CLIS and the project against the registered list here, because `exec: ["tmux"]` alone would
    // let tmux run anything. Only after both pass does tmux run, and then it is the one `new-session` below, as argv (no shell).
    // S5 (Flow 1 steps 5-6): with `windowId` (the panel's own, put there by the extension from its port) the grant for that window is made once the session is up,
    // and the directions are typed after the first non-empty frame or 5 s.
    async start({ cli, project, account, windowId, allowScripts, engine } = {}, profile) {
      if (typeof cli !== "string" || !Object.hasOwn(CLIS, cli)) throw refuse("that is not an agent Minion can start");
      if (!CLIS[cli].supported) throw refuse(`${cli} cannot be started from the panel yet`);
      if (typeof project !== "string" || !project) throw refuse("pick a project");
      const proj = (await projects().catch(() => [])).find((p) => p.path === project);
      if (!proj) throw refuse("that folder is not one of your projects");
      let acct = null;
      if (account !== undefined && account !== null && account !== "") {
        acct = (await accounts().catch(() => [])).find((a) => String(a.id) === String(account));
        if (!acct || acct.provider !== CLIS[cli].provider) throw refuse(`that login is not a ${cli} login`);
      }
      let built;
      try { built = buildInteractive({ cli, project: proj, account: acct, dataDir, minionBin }); } catch (e) { throw refuse(e.message); }
      if (!folderExists(built.cwd)) throw refuse("the project folder is not there any more");
      if (windowId !== undefined) {
        if (!Number.isInteger(windowId) || windowId < 0) throw refuse("that is not a window");
        const held = grants.windowHeld(profile, windowId);
        if (held) throw refuse(`This window already has the browser handed to ${held}. Stop that first.`);
        await engineOk(engine, profile); // before tmux: a Start whose grant cannot be made leaves no session behind
      }
      const sessionNamed = async (name) => {
        const m = await liveSessions();
        if (!m) return null;
        for (const [id, v] of m) if (v.name === name) return { id, name, created: v.created };
        return null;
      };
      for (let attempt = 0; attempt < 4; attempt++) {
        const name = nameOf(cli);
        const env = Object.entries(built.env).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
        const startedAt = Math.floor(Date.now() / 1000);
        const r = await tmux(["new-session", "-d", "-P", "-F", TMUX_NEW_FORMAT, "-s", name, "-c", built.cwd, ...env, "--", built.cmd, ...built.args]);
        if (r.missing) throw refuse("Minion needs tmux for side-panel sessions (`brew install tmux`).");
        let id = null, created = null, madeName = name, cliPane = null;
        if (r.code === 0) { const { id: i, name: n, created: c, pane, pid } = parseNewSession(r.out); id = i; created = c; madeName = n || name; if (pane && Number(pid)) cliPane = { paneId: pane, pid: Number(pid) }; }
        if (r.code === null) {
          // tmux was slow: it may have made the session anyway. Use it if it is there and was made by this call; a second new-session would make a duplicate.
          const f = await sessionNamed(name);
          if (!f || !(Number(f.created) >= startedAt)) throw refuse("tmux did not answer in time; try again");
          id = f.id; created = f.created;
        } else if (r.code !== 0) {
          if (/duplicate session/i.test(r.err ?? "") || await sessionNamed(name)) continue; // a name already taken: another name
          throw refuse("tmux could not start the session");
        }
        if (!SESSION_ID.test(id ?? "") || !created) throw refuse("tmux did not say which session it made");
        // Success is that the session still exists after a short wait, found by its id (the pane's command may not be called claude). A CLI that quit at once takes its session with it.
        let state = "gone";
        for (let i = 0; i < 20; i++) {
          if ((await listing()).rows.some((x) => x.id === id)) { state = "up"; break; }
          const h = await tmux(["has-session", "-t", id]);
          if (h.code === 0) state = "up?"; else if (h.code === null) state = "unknown"; else { state = "gone"; break; }
          await new Promise((res) => setTimeout(res, 100));
        }
        const mine = { id, name: madeName, created };
        if (state === "up?") {
          let h = await tmux(["has-session", "-t", id]);
          if (h.code === null) h = await tmux(["has-session", "-t", id]);
          state = h.code === 0 ? "up" : h.code === null ? "unknown" : "gone";
        }
        if (state === "up") {
          if (!cliPane) { // a slow new-session answered nothing: the session was just made, so its one pane is the CLI's
            const lr = await tmux(["list-panes", "-a", "-F", TMUX_PANE_FORMAT]);
            const ps = lr.code === 0 ? parseTmuxPanes(lr.out).filter((x) => x.sessionId === id) : [];
            if (ps.length === 1 && ps[0].pid) cliPane = { paneId: ps[0].paneId, pid: ps[0].pid };
          }
          own.set(id, { cli, ...mine });
          const session = { id, name, project: built.cwd, cli };
          if (windowId === undefined) return { session };
          try {
            const { grant } = await grants.attach(profile, { sessionId: id, windowId, allowScripts, later: true, cliPane, engine });
            grants.directWhenDrawn(grant.id);
            return { session, grant };
          } catch (e) { return { session, grantError: String(e?.message ?? e).slice(0, 200) }; } // the session is running; the operator can still Hand off
        }
        // Never leave a session behind that the panel refused, but kill only what is still the one this call made.
        if (state !== "gone" && isOurs(mine, await liveSessions())) await tmux(["kill-session", "-t", id]);
        throw refuse(`${cli} did not stay running; check that it is installed`);
      }
      throw refuse("tmux could not start the session");
    },

    // `text` is one line and Enter (exactly attachSendKeys); `key` is one raw key from the list above.
    async keys({ sessionId, text, key } = {}) {
      if (text !== undefined && key !== undefined) throw refuse("send a line or a key, not both");
      let argvs, line;
      if (key !== undefined) {
        if (typeof key !== "string" || !Object.hasOwn(KEYS, key)) throw refuse("that key is not one the panel sends");
      } else {
        if (typeof text !== "string" || text.length > MAX_LINE * 2) throw refuse(`a line is 1 to ${MAX_LINE} characters`);
        line = oneLine(text);
        if (!line || line.length > MAX_LINE) throw refuse(`a line is 1 to ${MAX_LINE} characters`);
      }
      const paneId = await paneOf(sessionId);
      argvs = key !== undefined ? [["send-keys", "-t", paneId, KEYS[key]]] : attachSendKeys(paneId, line);
      for (const argv of argvs) {
        const r = await tmux(argv);
        if (r.code !== 0) throw refuse("tmux did not take the keys");
      }
      return { sent: true };
    },

    // Start, change or stop (sessionId null) this profile's watch. A new session starts with no hash, so its first frame is always sent.
    async view({ sessionId, visible } = {}, profile) {
      if (sessionId === null || sessionId === undefined) { watches.delete(profile); return { intervalMs: null }; }
      const prev = watches.get(profile);
      if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) throw refuse("that is not a session");
      const l = await listing();
      // A timed-out listing is not a refusal: the watch stays (or starts), its hash is reset so the next good beat sends the screen, and the panel's next beat retries.
      if (!l.timedOut && !l.rows.some((r) => r.id === sessionId)) throw refuse("that session is not one of the listed agent sessions");
      const same = prev?.sessionId === sessionId && prev.visible === (visible !== false);
      watches.set(profile, { sessionId, visible: visible !== false, hash: same && !l.timedOut ? prev.hash : null });
      return { intervalMs: visible === false ? HIDDEN_MS : VISIBLE_MS };
    },

    // The hub dropped a frame this watch already counted as sent (a newer view replaced the watch, or the link was gone): send the screen again.
    async resend(_args, profile) {
      const w = watches.get(profile);
      if (w) w.hash = null;
      return { ok: true };
    },

    // The hub's beat: null when nothing changed, a frame when it did, {ended} (and the watch stops) when the pane is gone.
    async frame(_args, profile) {
      const w = watches.get(profile);
      if (!w) return null;
      // The pane is found again from the session id every beat, so a tmux that restarted cannot leave a stale %N pointing at another pane.
      const l = await listing();
      if (watches.get(profile) !== w) return null;
      if (l.timedOut) return null; // a slow tmux skips this beat; only a real answer ends the watch
      const row = l.rows.find((x) => x.id === w.sessionId);
      if (!row) { watches.delete(profile); grants.endSession(w.sessionId).catch(() => {}); return { sessionId: w.sessionId, ended: true }; }
      const r = await tmux(["capture-pane", "-p", "-t", row.paneId]);
      if (r.code === null) return null;
      if (r.code !== 0) { watches.delete(profile); grants.endSession(w.sessionId).catch(() => {}); return { sessionId: w.sessionId, ended: true }; }
      if (watches.get(profile) !== w) return null;
      const lines = r.out.replace(/\n+$/, "").split("\n");
      const text = lines.join("\n").slice(0, MAX_TEXT);
      const hash = crypto.createHash("sha1").update(text).digest("hex");
      if (hash === w.hash) return null;
      w.hash = hash;
      return { sessionId: w.sessionId, cols: Math.max(1, ...lines.map((l) => l.length)), rows: lines.length, text };
    },
  };

  return {
    request(req, args, profile) {
      if (!Object.hasOwn(handlers, req)) return Promise.reject(refuse("that request is not available in this version"));
      return handlers[req](args && typeof args === "object" ? args : {}, profile);
    },
    // The op `browser_act`: {tool, args} from an agent, {src, pid} from the hub.
    act: (a, ctx) => grants.act(a, ctx),
    stopAll: () => grants.stopAll(),
  };
}
