// Runs one account's own sign-in command for the pane (E35.8, spec R1, R9). The command comes from
// signInSpec as data and is spawned without a shell; only the account's home is added to the environment.
// The child's output is read here and never leaves: the page gets a status word, one https URL, whether a
// code is wanted, and a line from a fixed set. Never logged, because it can carry an email or a code.
//
// See also:
//   minion-watch/tray/usage/sources.mjs - signInSpec (the command as data) and accountStatus (re-read on exit).
//   minion-watch/tray/main.mjs - IPC that calls this and opens the URL with shell.openExternal.
import { spawn as nodeSpawn } from "node:child_process";
import { signInSpec } from "./sources.mjs";

// First https URL, stopping at whitespace and at the escape bytes that wrap a terminal hyperlink.
const URL_RE = /https:\/\/[^\s\x1b\x07"'<>]+/;
const CODE_RE = /paste[^\n]*code|enter[^\n]*code/i;
const MAX_TAIL = 8192;
// A CLI that dies this quickly with no URL never started (a broken or missing binary), not a refused login.
const QUICK_MS = 5000;

export const SIGNIN_ERRORS = {
  notstarted: (cli) => `${cli} is not installed or does not start on this Mac.`,
  failed: () => "Sign-in did not finish. Try again, or use the command.",
};

export function createSignIn({ spawn = nodeSpawn, specOf = signInSpec, status, onChange = () => {}, now = Date.now } = {}) {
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
      failed.set(account.id, spawnError || quick ? SIGNIN_ERRORS.notstarted(run.cli) : SIGNIN_ERRORS.failed());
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
    try {
      run.child = spawn(spec.cmd, spec.args, { env: { ...process.env, ...spec.env }, stdio: ["pipe", "pipe", "pipe"] });
    } catch {
      settle(1, true);
      return view(account.id);
    }
    const read = (chunk) => {
      run.tail = (run.tail + chunk.toString()).slice(-MAX_TAIL);
      if (!run.url) {
        const m = URL_RE.exec(run.tail);
        if (m) run.url = m[0];
      }
      if (!run.needsCode && CODE_RE.test(run.tail)) run.needsCode = true;
      onChange(account.id);
    };
    run.child.stdout?.on("data", read);
    run.child.stderr?.on("data", read);
    run.child.stdin?.on("error", () => {});
    run.child.on("error", () => settle(1, true));
    run.child.on("close", (code) => settle(code ?? 1, false));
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
