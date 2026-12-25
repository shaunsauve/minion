// E80 S1 (docs/specs/agent-proxy.md AP1, AP2, AP12): what the Browser plugin does for the browser's side panel. It lists the tmux sessions that run an
// agent, shows one as `capture-pane` snapshots, and types into it with `send-keys`. It never attaches, resizes, kills or detaches anything (AP2), and
// it runs `tmux` and nothing else (AP1). `exec` is injected (the plugin's own `minion.exec`), so a test drives it with a fake.
// One watch per browser profile: `view` names the session and how fast to look, the hub asks `frame` on that beat, and a frame is answered only
// when the text differs from the last one sent (hash), so a still screen costs the panel nothing.
// See also:
//   tray/plugins/tmux.mjs - the pane listing and the send-keys argv, shared with the scheduler.
//   tray/hub/server.mjs - routes the panel's requests here (op browser_panel) and pushes each frame down the profile's link.
//   extension/lib/panel.js - the page that asks for these.
import crypto from "node:crypto";
import { agentCli, agentsFromPanes, attachSendKeys, parseTmuxPanes, TMUX_PANE_FORMAT } from "../tmux.mjs";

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

export function createPanel({ exec, realpath = (p) => p } = {}) {
  const watches = new Map(); // profile -> {sessionId, paneId, visible, hash}

  // One tmux process, its stdout, its exit code. A program that cannot start (no tmux) is code -1 and `missing`.
  function tmux(args) {
    return new Promise((resolve) => {
      let out = "", done = false;
      const end = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
      const t = setTimeout(() => end({ code: null, out, missing: false }), TMUX_MS);
      Promise.resolve().then(() => exec("tmux", args)).then((h) => {
        h.onOutput((d) => { if (typeof d === "object" ? d.stream !== "stderr" : true) out += typeof d === "object" ? d.data ?? "" : d; });
        h.onExit((e) => end({ code: e?.code ?? null, out, missing: e?.signal === "ENOENT" }));
      }, (e) => end({ code: -1, out: "", missing: e?.code === "ENOENT" || /ENOENT/.test(String(e?.message)) }));
    });
  }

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
    return { tmux: true, rows };
  }
  async function paneOf(sessionId) {
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) throw refuse("that is not a session");
    const { rows } = await listing();
    const row = rows.find((r) => r.id === sessionId);
    if (!row) throw refuse("that session is not one of the listed agent sessions");
    return row.paneId;
  }

  const handlers = {
    async sessions() {
      const { tmux: has, rows } = await listing();
      return { tmux: has, sessions: rows.map(({ paneId, ...row }) => row) };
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
      if (!row) { watches.delete(profile); return { sessionId: w.sessionId, ended: true }; }
      const r = await tmux(["capture-pane", "-p", "-t", row.paneId]);
      if (r.code === null) return null;
      if (r.code !== 0) { watches.delete(profile); return { sessionId: w.sessionId, ended: true }; }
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
  };
}
