// Antigravity usage, read through the official CLI: `agy usage --json` (agy 1.5.22 or later). Never the OAuth token or the keychain:
// Google's terms allow headless CLI use and prohibit using the token directly (docs/specs/minion-usage.md, Antigravity).
// A spawn, no shell, 20 s timeout, the environment inherited, the home folder as cwd. At most one spawn per 5 minutes.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseAgy } from "./parse.mjs";

const exec = promisify(execFile);
export const AGY_MIN_VERSION = "1.5.22";
export const AGY_EVERY_MS = 5 * 60_000;
export const AGY_UPDATE = "Update the Antigravity CLI (brew upgrade --cask antigravity-cli).";
export const AGY_MISSING = "Antigravity CLI not found.";
export const AGY_SIGN_IN = "Run `agy` in a terminal and sign in.";
export const AGY_NOT_SIGNED_IN = `Not signed in. ${AGY_SIGN_IN}`;
export const agyDir = (home = os.homedir()) => path.join(home, ".gemini", "antigravity-cli");

const AUTH_ERR_RE = /not signed in|not logged in|unauthenticated|sign in|login required/i;
const isAuthError = (...texts) => texts.some((t) => typeof t === "string" && AUTH_ERR_RE.test(t));

// True when `text` (e.g. "1.5.30") is at least `min`. Anything that is not a dotted number is not.
export function versionAtLeast(text, min = AGY_MIN_VERSION) {
  const a = String(text ?? "").trim().match(/\d+(?:\.\d+)*/)?.[0]?.split(".").map(Number);
  if (!a) return false;
  const b = min.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return true;
}

export function findAgy(env = process.env, fixedDirs = ["/usr/local/bin", "/opt/homebrew/bin"]) {
  const dirs = [...fixedDirs, ...String(env.PATH || "").split(path.delimiter)];
  for (const d of dirs) {
    if (!d) continue;
    const f = path.join(d, "agy");
    try { fs.accessSync(f, fs.constants.X_OK); return f; } catch { /* next */ }
  }
  return null;
}

// Dynamic import avoids the static cycle agy.mjs -> signin.mjs -> sources.mjs -> agy.mjs (sources.mjs reads AGY_SIGN_IN at module init).
const defaultResolve = async (cmd, env) => (await import("./signin.mjs")).resolveCli(cmd, env);
const real = {
  find: async (env = process.env, resolve = defaultResolve, fixedDirs) => findAgy(env, fixedDirs) || (await resolve("agy", env)) || null,
  run: async (file, args) => exec(file, args, { timeout: 20_000, cwd: os.homedir(), env: process.env, maxBuffer: 4 * 1024 * 1024 }),
  now: () => Date.now(),
};

const findBin = async (d, deps) => (deps.find ? await d.find() : await real.find(deps.env ?? process.env, deps.resolve ?? defaultResolve, deps.fixedDirs));

// What the CLI is, for the import offer and usage polls: { found, version, ok }. Cached for 10 minutes.
const versionSeen = { at: 0, v: null, file: null };
export async function agyVersion(deps = {}) {
  const d = { ...real, ...deps };
  const state = deps.versionState ?? versionSeen;
  if (state.v && d.now() - state.at < 600_000) return state.v;
  const file = await findBin(d, deps);
  let v = { found: false, version: "", ok: false };
  if (file) {
    let out = "";
    try {
      const res = await d.run(file, ["--version"]);
      out = String(res && typeof res === "object" ? res.stdout ?? "" : res ?? "");
    } catch { /* unreadable */ }
    const version = out.trim().match(/\d+(?:\.\d+)+/)?.[0] ?? "";
    v = { found: true, version, ok: versionAtLeast(version) };
  }
  state.at = d.now();
  state.v = v;
  state.file = file || null;
  return v;
}

const seen = { at: 0, last: null };

// The Usage fetcher. `deps.state` lets a test start from an empty cache; `deps.versionState` injects the 10-minute version cache.
export async function agyUsage(deps = {}) {
  const d = { ...real, ...deps };
  const state = deps.state ?? seen;
  if (state.last && d.now() - state.at < AGY_EVERY_MS) return state.last;
  state.at = d.now();
  const done = (r) => { state.last = r; return r; };
  // Reuse the 10-minute version cache instead of spawning `--version` on every usage poll.
  const versionState = deps.versionState ?? (deps.state ? (deps.state._ver ??= { at: 0, v: null, file: null }) : versionSeen);
  const v = await agyVersion({ ...deps, versionState });
  if (!v.found) return done({ ok: false, error: AGY_MISSING });
  if (!v.ok) return done({ ok: false, error: v.version ? AGY_UPDATE : "Antigravity CLI did not answer `agy --version`." });
  const file = versionState.file || (await findBin(d, deps));
  if (!file) return done({ ok: false, error: AGY_MISSING });
  let out = "", stderr = "";
  try {
    const res = await d.run(file, ["usage", "--json"]);
    if (res && typeof res === "object") { out = String(res.stdout ?? ""); stderr = String(res.stderr ?? ""); }
    else out = String(res ?? "");
  } catch (err) {
    stderr = String(err?.stderr ?? "");
    out = String(err?.stdout ?? "");
    let errBody = null;
    try { errBody = out ? JSON.parse(out) : null; } catch { errBody = null; }
    if (isAuthError(errBody?.error, errBody?.response, stderr, err?.message)) return done({ ok: false, error: AGY_NOT_SIGNED_IN });
    return done({ ok: false, error: "Couldn't read Antigravity usage." });
  }
  let body = null;
  try { body = JSON.parse(out); } catch { body = null; }
  if (!body || body.status !== "SUCCESS") {
    if (isAuthError(body?.error, body?.response, stderr)) return done({ ok: false, error: AGY_NOT_SIGNED_IN });
    return done({ ok: false, error: "Couldn't read Antigravity usage." });
  }
  const parsed = parseAgy(body);
  return done(parsed.ok ? parsed : { ok: false, error: "Couldn't read Antigravity usage." });
}
