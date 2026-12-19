// Runs one account's own sign-in command for the pane (E35.8, spec R1, R9). The command comes from
// signInSpec as data and is spawned without a shell; only the account's home is added to the environment.
// The child's output is read here and never leaves: the page gets a status word, one https URL, whether a
// code is wanted, and a line from a fixed set. Never logged, because it can carry an email or a code.
//
// See also:
//   tray/usage/sources.mjs - signInSpec (the command as data) and accountStatus (re-read on exit).
//   tray/main.mjs - IPC that calls this and opens the URL with shell.openExternal.
import { spawn as nodeSpawn, execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { signInChild } from "../platform.mjs";
import { signInSpec } from "./sources.mjs";

// First https URL, stopping at whitespace and at the escape bytes that wrap a terminal hyperlink.
const URL_RE = /https:\/\/[^\s\x1b\x07"'<>]+/;
const CODE_RE = /paste[^\n]*code|enter[^\n]*code/i;
const MAX_TAIL = 8192;
// A CLI that exists but dies this quickly with no URL gets its own line: it ran, it just gave no link.
const QUICK_MS = 5000;

// The absolute path of a CLI. A Finder-launched app has a short PATH, so search PATH first, then ask a login
// shell once (the user's rc files add the install folders) and remember the answer. "" when it cannot be found.
const found = new Map();
const isExe = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };
export async function resolveCli(cmd, env = process.env, shellLookup = loginShellLookup) {
  if (path.isAbsolute(cmd)) return isExe(cmd) ? cmd : "";
  for (const d of String(env.PATH || "").split(path.delimiter)) {
    if (d && isExe(path.join(d, cmd))) return path.join(d, cmd);
  }
  if (found.has(cmd)) return found.get(cmd);
  const hit = await shellLookup(cmd, env);
  if (hit) found.set(cmd, hit);
  return hit;
}
function loginShellLookup(cmd, env) {
  if (!/^[\w.-]+$/.test(cmd)) return Promise.resolve("");
  return new Promise((resolve) => {
    try {
      execFile(env.SHELL || "/bin/zsh", ["-lc", `command -v ${cmd}`], { timeout: 3000, env }, (err, out) => {
        const line = String(out || "").trim().split("\n").pop() || "";
        resolve(!err && path.isAbsolute(line) && isExe(line) ? line : "");
      });
    } catch { resolve(""); }
  });
}

export const SIGNIN_ERRORS = {
  notstarted: (cli) => `${cli} is not installed or does not start on this computer.`,
  exited: (cli) => `${cli} login exited before giving a sign-in link. Use the command instead.`,
  failed: () => "Sign-in did not finish. Try again, or use the command.",
};

export function createSignIn({ spawn = nodeSpawn, resolve = resolveCli, specOf = signInSpec, status, onChange = () => {}, now = Date.now } = {}) {
  const runs = new Map(); // account id -> { child, url, needsCode, tail, cancelled }
  const failed = new Map(); // account id -> error line

  // What the page may see for one account: words and one URL, nothing else.
  function view(id) {
    const run = runs.get(id);
    if (run) return { state: "waiting", url: run.url, needsCode: run.needsCode, error: "" };
    return { state: "idle", url: "", needsCode: false, error: failed.get(id) || "" };
  }

  async function finish(account, run, code, spawnError) {
    runs.delete(account.id);
    if (run.cancelled) { failed.delete(account.id); return onChange(account.id); }
    if (code === 0) {
      let word = "none";
      try { word = await status(account); } catch { /* treated as not signed in */ }
      if (word === "ready") failed.delete(account.id);
      else failed.set(account.id, SIGNIN_ERRORS.failed());
    } else {
      const quick = now() - run.startedAt < QUICK_MS && !run.url;
      failed.set(account.id, spawnError ? SIGNIN_ERRORS.notstarted(run.cli) : quick ? SIGNIN_ERRORS.exited(run.cli) : SIGNIN_ERRORS.failed());
    }
    onChange(account.id);
  }

  function start(account) {
    if (runs.has(account.id)) return view(account.id); // once per account at a time
    const spec = specOf(account);
    if (!spec) return view(account.id);
    failed.delete(account.id);
    const run = { child: null, url: "", needsCode: false, tail: "", cancelled: false, cli: spec.cmd, startedAt: now() };
    runs.set(account.id, run);
    let settled = false;
    const settle = (code, err) => { if (!settled) { settled = true; finish(account, run, code, err); } };
    const env = { ...process.env, ...spec.env };
    const read = (chunk) => {
      run.tail = (run.tail + chunk.toString()).slice(-MAX_TAIL);
      if (!run.url) {
        const m = URL_RE.exec(run.tail);
        if (m) run.url = m[0];
      }
      if (!run.needsCode && CODE_RE.test(run.tail)) run.needsCode = true;
      onChange(account.id);
    };
    const attach = () => {
      run.child.stdout?.on("data", read);
      run.child.stderr?.on("data", read);
      run.child.stdin?.on("error", () => {});
      run.child.on("error", () => settle(1, true));
      run.child.on("close", (code) => settle(code ?? 1, false));
    };
    Promise.resolve().then(() => resolve(spec.cmd, env)).then((bin) => {
      if (run.cancelled) return settle(1, false);
      // Darwin keeps the resolved binary. Windows may only have a .cmd, which resolveCli's X_OK check misses;
      // signInChild finds the exe or wraps the batch in cmd.exe so Node does not raise EINVAL.
      const cmd = process.platform === "win32" ? (bin || spec.cmd) : bin;
      if (!cmd) return settle(1, true);
      try {
        const launched = process.platform === "win32" ? signInChild({ cmd, args: spec.args }) : { file: cmd, args: spec.args };
        run.child = spawn(launched.file, launched.args, {
          env,
          stdio: ["pipe", "pipe", "pipe"],
          ...(launched.verbatim ? { windowsVerbatimArguments: true } : {}),
        });
      } catch {
        return settle(1, true);
      }
      attach();
    }, () => settle(1, true));
    return view(account.id);
  }

  function cancel(id) {
    const run = runs.get(id);
    if (!run) return;
    run.cancelled = true;
    run.child?.kill();
  }

  function sendCode(id, text) {
    const run = runs.get(id);
    const code = String(text ?? "").trim();
    if (!run || !run.needsCode || !code) return;
    run.child.stdin?.write(code + "\n");
  }

  return {
    start,
    cancel,
    sendCode,
    view,
    url: (id) => runs.get(id)?.url || "",
    stopAll: () => { for (const id of [...runs.keys()]) cancel(id); },
  };
}
