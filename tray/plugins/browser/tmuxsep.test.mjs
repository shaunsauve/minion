// T-TMUX-TABSEP: tmux 3.7c prints a tab inside a `-F` format as `_`, so every format Minion asks of tmux uses TMUX_SEP, a printable sequence tmux
// leaves alone, and the parsers split on it. Two halves: a fake exec that answers the way 3.7c does (the pin that needs no tmux), and the same
// round trip against a private tmux server (skipped when tmux is not installed). Names hold spaces, `_` and the separator itself.
// See also: tray/plugins/tmux.mjs (the formats and parsers), tray/plugins/agents/parse.mjs (the pane-tty list).
import assert from "node:assert/strict";
import cp from "node:child_process";
import test from "node:test";
import * as T from "../tmux.mjs";
import { parseTmux, tmuxArgv } from "../agents/parse.mjs";

const TMUX = "/usr/local/bin/tmux";
const haveTmux = cp.spawnSync(TMUX, ["-V"]).status === 0;
// What 3.7c does to the format: a tab becomes `_`, nothing else changes.
const as37 = (s) => s.replaceAll("\t", "_");
const SEP = T.TMUX_SEP;

test("T-TMUX-TABSEP: no format asks tmux for a tab, and the separator is printable", () => {
  assert.ok(SEP && /^[\x21-\x7e]+$/.test(SEP) && !SEP.includes("#"), "a printable separator");
  const formats = [T.TMUX_PANE_FORMAT, T.TMUX_SESSION_FORMAT, T.TMUX_NEW_FORMAT, tmuxArgv()[tmuxArgv().indexOf("-F") + 1]];
  for (const f of formats) { assert.ok(f && !f.includes("\t"), f); assert.ok(f.includes(SEP), f); }
});

test("T-TMUX-TABSEP: the parsers read output that went through 3.7c's tab rewrite, names with spaces, _ and the separator", () => {
  const odd = `my_sess ${SEP} x`;
  const pane = as37([`$1`, odd, "%2", "/work/a b", "claude", "77"].join(SEP));
  assert.deepEqual(T.parseTmuxPanes(pane), [{ sessionId: "$1", sessionName: odd, paneId: "%2", cwd: "/work/a b", command: "claude", pid: 77 }]);
  assert.deepEqual([...T.parseTmuxSessions(as37(["$4", odd, "1700"].join(SEP) + "\n"))], [["$4", { name: odd, created: "1700" }]]);
  assert.deepEqual(T.parseNewSession(as37(["$4", odd, "1700", "%5", "812"].join(SEP) + "\n")), { id: "$4", name: odd, created: "1700", pane: "%5", pid: "812" });
  const row = as37(["/dev/ttys019", "2", "1", "99", "a_b c", `w${SEP}n`].join(SEP));
  assert.deepEqual(parseTmux(row).get("ttys019"), { session: "a_b c", window: 2, pane: 1, windowName: `w${SEP}n` });
});

test("T-TMUX-TABSEP (private tmux): every format round-trips through the real tmux, byte-exact", { skip: haveTmux ? false : "tmux is not installed" }, () => {
  const sock = `tabsep-${process.pid}`;
  const tmux = (...a) => cp.spawnSync(TMUX, ["-L", sock, ...a], { encoding: "utf8" });
  try {
    const name = `my_sess a${SEP}b`;
    const made = tmux("new-session", "-d", "-P", "-F", T.TMUX_NEW_FORMAT, "-s", name, "-n", `win_${SEP}x y`, "-c", "/tmp", "sleep", "30");
    assert.equal(made.status, 0, made.stderr);
    const n = T.parseNewSession(made.stdout);
    assert.ok(/^\$\d+$/.test(n.id) && /^%\d+$/.test(n.pane) && Number(n.pid) > 0 && Number(n.created) > 0, made.stdout);
    assert.equal(n.name, name);
    const s = T.parseTmuxSessions(tmux("list-sessions", "-F", T.TMUX_SESSION_FORMAT).stdout);
    assert.equal(s.get(n.id).name, name);
    const p = T.parseTmuxPanes(tmux("list-panes", "-a", "-F", T.TMUX_PANE_FORMAT).stdout);
    assert.equal(p.length, 1);
    assert.equal(p[0].sessionName, name);
    assert.equal(p[0].paneId, n.pane);
    assert.equal(p[0].pid, Number(n.pid));
    const t = parseTmux(tmux(...tmuxArgv()).stdout);
    const row = [...t.values()][0];
    assert.equal(row.session, name.replaceAll(SEP, " "), "a separator inside a session name is blanked, so it cannot shift a field");
    assert.deepEqual([row.window, row.pane, row.windowName], [0, 0, `win_${SEP}x y`]);
  } finally { tmux("kill-server"); }
});
