// PLUG-2 (docs/specs/minion-plugins.md AG2, AG3, AG7): turn `ps`, `lsof` and `tmux` text into data. Pure: text in, values out, no process or file is touched,
// so each parser is tested on captured text. The ps column list leaves out `comm` (the spec's list has it): on macOS comm is cut at 16 characters
// and can hold spaces ("/Applications/Go"), so it cannot be told from the args that follow it, and args carry the program anyway.
// See also:
//   tray/plugins/agents/match.mjs - joins these rows with logs, projects and tmux panes.
export const psArgv = (uid) => ["-U", String(uid), "-o", "pid=,ppid=,tty=,lstart=,pcpu=,args="];
export const lsofArgv = (pids) => ["-a", "-d", "cwd", "-Fn", "-p", pids.join(",")];
// `tmux list-panes -a` with these fields. tmux 3.7c prints a tab in a format as `_`, so the fields are joined with a printable sequence (T-TMUX-TABSEP).
// The numbers come first, the session name has the separator blanked inside tmux (`s///`), and the window name is last and read as the rest of the line,
// so a name holding the separator cannot shift a field.
const SEP = "|~|";
export const tmuxArgv = () => ["list-panes", "-a", "-F", ["#{pane_tty}", "#{window_index}", "#{pane_index}", "#{pane_pid}", "#{s/\\|~\\|/ /:session_name}", "#{window_name}"].join(SEP)];

// The tty column sits before lstart (lstart has spaces, so it cannot go last); a ps text without the column is read too.
// lstart is "Mon 7 Dec 20:09:35 2026" or "Mon Dec  7 20:09:35 2026" depending on the Mac's region; both are read.
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(?:(\S+)\s+)?\w{3}\s+(?:(\d+)\s+([A-Za-z]{3})|([A-Za-z]{3})\s+(\d+))\s+(\d\d:\d\d:\d\d)\s+(\d{4})\s+([\d.,]+)\s*(.*)$/;

// "ttys008" or "/dev/ttys008" -> "ttys008"; "??" and "-" (no controlling terminal) -> null.
export const ttyName = (t) => { const v = String(t ?? "").replace(/^\/dev\//, ""); return v && v !== "??" && v !== "-" ? v : null; };

// -> [{pid, ppid, tty (or null), started (ms, local time as ps prints it), cpu, args}]
export function parsePs(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const m = PS_LINE.exec(line);
    if (!m) continue;
    const [day, mon] = m[4] ? [m[4], m[5]] : [m[7], m[6]];
    const started = Date.parse(`${day} ${mon} ${m[9]} ${m[8]}`);
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), tty: ttyName(m[3]), started: Number.isNaN(started) ? 0 : started, cpu: Number(m[10].replace(",", ".")) || 0, args: m[11] });
  }
  return out;
}

// `lsof -Fn` prints p<pid>, then f<fd> and n<name> per file. Only the cwd's name is wanted. -> Map(pid -> path)
// A cwd is a rooted POSIX path, a drive-letter path or a UNC path; anything else on an `n` line is not a folder and is dropped.
const IS_PATH = /^(?:\/|\\\\|[A-Za-z]:[\\/])/;
export function parseLsof(text) {
  const out = new Map();
  let pid = null, fd = null;
  for (const line of String(text).split("\n")) {
    const tag = line[0], v = line.slice(1);
    if (tag === "p") { pid = Number(v); fd = null; } else if (tag === "f") fd = v;
    else if (tag === "n" && pid !== null && fd === "cwd" && IS_PATH.test(v)) out.set(pid, v);
  }
  return out;
}

// -> Map(tty name -> {session, window, pane, windowName}). One pane owns one tty, so an agent whose ps tty is a pane's tty runs in that pane.
export function parseTmux(text) {
  const out = new Map();
  for (const line of String(text).split("\n")) {
    const [tty, window, pane, pid, session, ...rest] = line.split(SEP);
    const name = ttyName(tty);
    if (name && session !== undefined && /^\d+$/.test(window) && /^\d+$/.test(pane)) out.set(name, { session, window: Number(window), pane: Number(pane), windowName: rest.join(SEP) });
  }
  return out;
}

// The harnesses, in one place. `provider`: the model family the harness is bound to (it picks the icon); null for a harness that can drive any
// provider, whose provider then comes from its AI session log (match.mjs providerOf). `bin`: program names (argv[0], or the script after a runner).
// `pkg`: path fragments that identify the harness when a runner launches it through a script not named after it (…/dist/bundle/cli.js).
// `logs`: logs.mjs reads this harness's AI session logs (its log root family is the harness id).
export const HARNESSES = [
  { id: "claude", name: "Claude Code", provider: "claude", bin: ["claude"], pkg: [/\/claude-code\//] },
  { id: "codex", name: "Codex", provider: "codex", bin: ["codex"], pkg: [/\/@openai\/codex\//] },
  { id: "gemini", name: "Gemini CLI", provider: "gemini", bin: ["gemini"], pkg: [/\/gemini-cli\//] },
  { id: "grok", name: "Grok Build", provider: "grok", bin: ["grok"], pkg: [] },
  { id: "pi", name: "pi", provider: null, bin: ["pi"], pkg: [/\/pi-coding-agent\//] },
  { id: "opencode", name: "opencode", provider: null, bin: ["opencode"], pkg: [/\/opencode-ai\//] },
  { id: "cursor-agent", name: "Cursor Agent", provider: null, bin: ["cursor-agent"], pkg: [/\/cursor-agent\//] },
  { id: "aider", name: "Aider", provider: null, bin: ["aider"], pkg: [] },
  { id: "amp", name: "Amp", provider: null, bin: ["amp"], pkg: [/\/@sourcegraph\/amp\//] },
  { id: "goose", name: "Goose", provider: null, bin: ["goose"], pkg: [] },
  { id: "qwen", name: "Qwen Code", provider: null, bin: ["qwen"], pkg: [/\/qwen-code\//] },
  { id: "crush", name: "Crush", provider: null, bin: ["crush"], pkg: [] },
  // UNVERIFIED: Antigravity is not installed on the Mac this was written on. The path is the macOS bundle convention for its main executable
  // (<App>.app/Contents/MacOS/...), not something observed. Only the main process matches; its "Helper" processes live under Frameworks.
  // The Antigravity CLI (operator, 2026-12-14): `agy` is a symlink to <Caskroom>/antigravity-cli/<ver>/antigravity, so argv[0] is either name. `agy acp` (an
  // editor's stdio server) runs conversations too. Its provider "antigravity" has its own icon (icons.js).
  { id: "agy", name: "Antigravity CLI", provider: "antigravity", bin: ["agy", "antigravity"], pkg: [] },
  { id: "antigravity", name: "Antigravity", provider: "antigravity", bin: [], pkg: [], app: "/Applications/Antigravity.app/Contents/MacOS/" },
];
const BY_BIN = new Map(HARNESSES.flatMap((h) => h.bin.map((b) => [b, h])));
export const harnessById = (id) => HARNESSES.find((h) => h.id === id) ?? null;

const RUNNER = /^(node|nodejs|bun|deno|python[\d.]*)$/;
// Background helpers the CLIs start for themselves are not AI sessions. A prompt that begins with one of these words would be missed (args cannot tell a
// word from a subcommand); the words are chosen to make that rare.
const HELPER_FLAGS = new Set(["--chrome-native-host", "--bg-spare", "--bg-pty-host", "--native-host", "--version", "-v"]);
const HELPER_WORDS = new Set(["daemon", "bg-pty-host", "bg-spare", "mcp", "doctor", "login", "logout", "usage"]);
const base = (p) => p.slice(p.lastIndexOf("/") + 1).replace(/\.(m?js|cjs|py)$/, "");

// -> a harness id (HARNESSES) or null. The program is argv[0], or the first script after a node-like runner (AG3). The basename must be exact:
// "pip" is not "pi", "opencode-helper" is not "opencode".
export function agentOf(args) {
  const text = String(args).trim();
  const app = HARNESSES.find((h) => h.app && text.startsWith(h.app));
  if (app) return app.id;
  const t = text.split(/\s+/);
  let i = 0;
  let name = base(t[0] ?? "");
  let hinted = null;
  if (RUNNER.test(name)) {
    const m = t.indexOf("-m"); // `python -m aider`: the module follows -m
    i = name.startsWith("python") && m > 0 ? m + 1 : t.findIndex((x, k) => k > 0 && !x.startsWith("-"));
    if (i < 1 || i >= t.length) return null;
    name = base(t[i]);
    hinted = HARNESSES.find((h) => h.pkg.some((re) => re.test(t[i])))?.id ?? null;
  }
  const id = BY_BIN.get(name)?.id ?? hinted;
  if (!id) return null;
  const rest = t.slice(i + 1);
  if (rest.some((x) => HELPER_FLAGS.has(x))) return null;
  const first = rest.find((x) => !x.startsWith("-"));
  if (first !== undefined && HELPER_WORDS.has(first)) return null;
  return id;
}

// AG7: the program and its flags. A value is shown only after a flag known to take a setting, never a prompt (a path, a mode, a model, a worktree name),
// and only when it looks like one (no spaces, no JSON); every other value, and every bare word, is an ellipsis, since it may be a prompt.
// The home folder is shown as ~ (operator 2026-12-15: "whenever anything has been concatenated with ... hover should show full value").
const SAFE_FLAGS = new Set(["--settings", "--permission-mode", "--model", "-m", "-w", "--worktree", "--add-dir", "--mcp-config", "--output-format", "--input-format", "--resume", "-r", "--profile", "-C", "--cd", "--sandbox", "-s", "--approval-mode", "--agent", "--config-dir", "--setting-sources", "--fallback-model", "--mode", "--conversation", "--project", "--effort"]);
const SAFE_VALUE = /^[\w.\/~:@+,-]{1,200}$/;
const tilde = (v, home) => (home && (v === home || v.startsWith(home + "/")) ? "~" + v.slice(home.length) : v);
export function redactArgs(args, home = null) {
  const t = String(args).trim().split(/\s+/);
  const out = [];
  let i = 0;
  if (RUNNER.test(base(t[0] ?? ""))) { out.push(base(t[0])); i = 1; while (i < t.length && t[i].startsWith("-")) out.push(t[i++].replace(/=.*/, "=…")); }
  if (i < t.length) { out.push(base(t[i])); i++; }
  const keep = (flag, v) => SAFE_FLAGS.has(flag) && SAFE_VALUE.test(v);
  for (; i < t.length; i++) {
    const x = t[i];
    if (x.startsWith("-")) {
      const eq = x.indexOf("=");
      if (eq > 0) { out.push(keep(x.slice(0, eq), x.slice(eq + 1)) ? x.slice(0, eq + 1) + tilde(x.slice(eq + 1), home) : x.slice(0, eq) + "=…"); continue; }
      out.push(x);
      const v = t[i + 1];
      if (v !== undefined && !v.startsWith("-") && keep(x, v)) { out.push(tilde(v, home)); i++; }
    } else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out.join(" ");
}
