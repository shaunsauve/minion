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
export const agyDir = (home = os.homedir()) => path.join(home, ".gemini", "antigravity-cli");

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

export function findAgy(env = process.env) {
  const dirs = ["/usr/local/bin", "/opt/homebrew/bin", ...String(env.PATH || "").split(path.delimiter)];
  for (const d of dirs) {
    if (!d) continue;
    const f = path.join(d, "agy");
    try { fs.accessSync(f, fs.constants.X_OK); return f; } catch { /* next */ }
  }
  return null;
}

const real = {
  find: () => findAgy(),
  run: async (file, args) => (await exec(file, args, { timeout: 20_000, cwd: os.homedir(), env: process.env, maxBuffer: 4 * 1024 * 1024 })).stdout,
  now: () => Date.now(),
};

// What the CLI is, for the import offer: { found, version, ok }. Cached for 10 minutes.
const versionSeen = { at: 0, v: null };
export async function agyVersion(deps = {}) {
  const d = { ...real, ...deps };
  const state = deps.versionState ?? versionSeen;
  if (state.v && d.now() - state.at < 600_000) return state.v;
  const file = d.find();
  let v = { found: false, version: "", ok: false };
  if (file) {
    let out = "";
    try { out = String(await d.run(file, ["--version"])); } catch { /* unreadable */ }
    const version = out.trim().match(/\d+(?:\.\d+)+/)?.[0] ?? "";
    v = { found: true, version, ok: versionAtLeast(version) };
  }
  state.at = d.now();
  state.v = v;
  return v;
}

const seen = { at: 0, good: null, last: null };

// The Usage fetcher. `deps.state` lets a test start from an empty cache.
export async function agyUsage(deps = {}) {
  const d = { ...real, ...deps };
  const state = deps.state ?? seen;
  if (state.last && d.now() - state.at < AGY_EVERY_MS) return state.good ?? state.last;
  state.at = d.now();
  const done = (r) => { state.last = r; if (r.ok) state.good = r; return r; };
  const file = d.find();
  if (!file) return done({ ok: false, error: AGY_MISSING });
  let ver = "";
  try { ver = String(await d.run(file, ["--version"])); } catch { /* the check below says it */ }
  if (!versionAtLeast(ver)) return done({ ok: false, error: ver.trim() ? AGY_UPDATE : "Antigravity CLI did not answer `agy --version`." });
  let out = "";
  try { out = String(await d.run(file, ["usage", "--json"])); } catch { return done({ ok: false, error: "Couldn't read Antigravity usage." }); }
  let body = null;
  try { body = JSON.parse(out); } catch { body = null; }
  if (!body || body.status !== "SUCCESS") return done({ ok: false, error: "Couldn't read Antigravity usage." });
  const parsed = parseAgy(body);
  return done(parsed.ok ? parsed : { ok: false, error: "Couldn't read Antigravity usage." });
}
