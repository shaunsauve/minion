// PLUG-2 (docs/specs/minion-plugins.md AG2, AG3, AG7): turn `ps` and `lsof` text into data. Pure: text in, values out, no process or file is touched,
// so each parser is tested on captured text. The ps column list leaves out `comm` (the spec's list has it): on macOS comm is cut at 16 characters
// and can hold spaces ("/Applications/Go"), so it cannot be told from the args that follow it, and args carry the program anyway.
// See also:
//   tray/plugins/agents/match.mjs - joins these rows with logs and projects.
export const psArgv = (uid) => ["-U", String(uid), "-o", "pid=,ppid=,lstart=,pcpu=,args="];
export const lsofArgv = (pids) => ["-a", "-d", "cwd", "-Fn", "-p", pids.join(",")];

// lstart is "Mon 7 Dec 20:09:35 2026" or "Mon Dec  7 20:09:35 2026" depending on the Mac's region; both are read.
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+\w{3}\s+(?:(\d+)\s+([A-Za-z]{3})|([A-Za-z]{3})\s+(\d+))\s+(\d\d:\d\d:\d\d)\s+(\d{4})\s+([\d.,]+)\s*(.*)$/;

// -> [{pid, ppid, started (ms, local time as ps prints it), cpu, args}]
export function parsePs(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const m = PS_LINE.exec(line);
    if (!m) continue;
    const [day, mon] = m[3] ? [m[3], m[4]] : [m[6], m[5]];
    const started = Date.parse(`${day} ${mon} ${m[8]} ${m[7]}`);
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), started: Number.isNaN(started) ? 0 : started, cpu: Number(m[9].replace(",", ".")) || 0, args: m[10] });
  }
  return out;
}

// `lsof -Fn` prints p<pid>, then f<fd> and n<name> per file. Only the cwd's name is wanted. -> Map(pid -> path)
export function parseLsof(text) {
  const out = new Map();
  let pid = null, fd = null;
  for (const line of String(text).split("\n")) {
    const tag = line[0], v = line.slice(1);
    if (tag === "p") { pid = Number(v); fd = null; } else if (tag === "f") fd = v;
    else if (tag === "n" && pid !== null && fd === "cwd" && v.startsWith("/")) out.set(pid, v);
  }
  return out;
}

const FAMILIES = new Set(["claude", "codex", "gemini", "grok"]);
const RUNNERS = new Set(["node", "bun", "deno", "nodejs"]);
// Background helpers the CLIs start for themselves are not sessions. A prompt that begins with one of these words would be missed (args cannot tell a
// word from a subcommand); the words are chosen to make that rare.
const HELPER_FLAGS = new Set(["--chrome-native-host", "--bg-spare", "--bg-pty-host", "--native-host", "--version", "-v"]);
const HELPER_WORDS = new Set(["daemon", "bg-pty-host", "bg-spare", "mcp", "doctor", "login", "logout"]);
const PATH_HINTS = [[/\/claude-code\//, "claude"], [/\/@openai\/codex\//, "codex"], [/\/gemini-cli\//, "gemini"]];
const base = (p) => p.slice(p.lastIndexOf("/") + 1).replace(/\.(m?js|cjs)$/, "");

// -> "claude" | "codex" | "gemini" | "grok" | null. The program is argv[0], or the first script after a node-like runner (AG3).
export function agentOf(args) {
  const t = String(args).trim().split(/\s+/);
  let i = 0;
  let name = base(t[0] ?? "");
  let hinted = null;
  if (RUNNERS.has(name)) {
    i = t.findIndex((x, k) => k > 0 && !x.startsWith("-"));
    if (i < 0) return null;
    name = base(t[i]);
    hinted = PATH_HINTS.find(([re]) => re.test(t[i]))?.[1] ?? null;
  }
  const family = FAMILIES.has(name) ? name : hinted;
  if (!family) return null;
  const rest = t.slice(i + 1);
  if (rest.some((x) => HELPER_FLAGS.has(x))) return null;
  const first = rest.find((x) => !x.startsWith("-"));
  if (first !== undefined && HELPER_WORDS.has(first)) return null;
  return family;
}

// AG7: the program and its flags; every value is replaced by an ellipsis, since a value may be a prompt.
export function redactArgs(args) {
  const t = String(args).trim().split(/\s+/);
  const out = [];
  let i = 0;
  if (RUNNERS.has(base(t[0] ?? ""))) { out.push(base(t[0])); i = 1; while (i < t.length && t[i].startsWith("-")) out.push(t[i++].replace(/=.*/, "=…")); }
  if (i < t.length) { out.push(base(t[i])); i++; }
  for (; i < t.length; i++) {
    const x = t[i];
    if (x.startsWith("-")) out.push(x.includes("=") ? x.replace(/=.*/, "=…") : x);
    else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out.join(" ");
}
