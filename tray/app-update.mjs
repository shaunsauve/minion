// In-app GitHub update (docs/specs/minion-app-update.md E82). Pure node: fetcher, caskroomRoots, family, and apply hooks are injected.
// See also:
//   tray/main.mjs - packaged timer, glance/Settings IPC, download + helper spawn, app.quit()
//   tray/plugins/catalog.mjs - cmpSemver shape copied here so a catalog change cannot skip an app update
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const RELEASES_LATEST = "https://api.github.com/repos/shaunsauve/minion/releases/latest";
export const CASK_TOKEN = "minion";
export const DEFAULT_CASKROOM_ROOTS = ["/opt/homebrew/Caskroom", "/usr/local/Caskroom"];
export const MAX_DMG_BYTES = 512 * 1024 * 1024;

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/;
export const parseSemver = (v) => { const m = SEMVER.exec(String(v)); return m ? [+m[1], +m[2], +m[3]] : null; };
export function cmpSemver(a, b) {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
export const stripTag = (tag) => String(tag ?? "").replace(/^v/i, "");

export function cleanPrefs(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const check = obj.check !== false;
  const dismissed = typeof obj.dismissed === "string" && obj.dismissed.trim() && parseSemver(stripTag(obj.dismissed))
    ? stripTag(obj.dismissed.trim()) : null;
  return { check, dismissed };
}

export function prefsPath(userData) {
  return path.join(userData, "app-update.json");
}

export function readPrefs(userData) {
  try { return cleanPrefs(JSON.parse(fs.readFileSync(prefsPath(userData), "utf8"))); }
  catch { return cleanPrefs(null); }
}

export function writePrefs(userData, prefs) {
  fs.mkdirSync(userData, { recursive: true });
  const next = cleanPrefs(prefs);
  fs.writeFileSync(prefsPath(userData), JSON.stringify({ check: next.check, dismissed: next.dismissed }) + "\n");
  return next;
}

export function dismiss({ userData, tag, checkEnabled }) {
  const cur = userData ? readPrefs(userData) : { check: true, dismissed: null };
  const check = checkEnabled === false ? false : cur.check;
  const dismissed = stripTag(tag);
  if (userData) writePrefs(userData, { check, dismissed });
  return { check, dismissed };
}

export function isBrewCask({ caskroomRoots, token = CASK_TOKEN } = {}) {
  const roots = Array.isArray(caskroomRoots) && caskroomRoots.length ? caskroomRoots : DEFAULT_CASKROOM_ROOTS;
  return roots.some((root) => {
    try { return fs.statSync(path.join(root, token)).isDirectory(); } catch { return false; }
  });
}

export function familyFromPlist(xml) {
  const m = String(xml ?? "").match(/LSMinimumSystemVersion<\/key>\s*<string>([^<]*)<\/string>/);
  const v = (m?.[1] || "").trim();
  return /^\s*12\./.test(v) ? "macos12" : "default";
}

export function assetFileName({ version, family, arch }) {
  return family === "macos12" ? `Minion-${version}-macos12-${arch}.dmg` : `Minion-${version}-${arch}.dmg`;
}

function parseDigest(d) {
  const m = String(d || "").trim().match(/^sha256:([0-9a-f]{64})$/i);
  return m ? m[1].toLowerCase() : null;
}

export function offerCopy(version) {
  return `Minion ${version} is available · Install · Dismiss`;
}

export async function check(ctx = {}) {
  if (ctx.packaged !== true) return { status: "dev" };
  if (isBrewCask(ctx)) return { status: "brew" };
  const auto = ctx.reason !== "now";
  const on = ctx.checkEnabled !== false;
  if (auto && !on) return { status: "off" };
  if (typeof ctx.fetcher !== "function") return { status: "unknown" };
  let body;
  try {
    body = await ctx.fetcher(RELEASES_LATEST, { headers: { "User-Agent": `Minion/${ctx.version || "0"}` } });
  } catch {
    return { status: "unknown" };
  }
  if (body == null || typeof body !== "object" || (body.status != null && body.status !== 200)) return { status: "unknown" };
  if (body.prerelease === true) return { status: "unknown" };
  const remote = stripTag(body.tag_name);
  if (!parseSemver(remote)) return { status: "unknown" };
  const running = stripTag(ctx.version);
  const vsRun = cmpSemver(remote, running);
  if (vsRun == null) return { status: "unknown" };
  if (vsRun <= 0) return { status: "current" };
  const dismissed = ctx.dismissed == null || ctx.dismissed === "" ? null : stripTag(ctx.dismissed);
  if (dismissed && parseSemver(dismissed)) {
    const vsDismiss = cmpSemver(remote, dismissed);
    if (vsDismiss != null && vsDismiss <= 0) return { status: "dismissed" };
  }
  const name = assetFileName({ version: remote, family: ctx.family === "macos12" ? "macos12" : "default", arch: ctx.arch || "arm64" });
  const assets = Array.isArray(body.assets) ? body.assets : [];
  const asset = assets.find((a) => a && a.name === name);
  if (!asset) return { status: "unknown" };
  const url = typeof asset.browser_download_url === "string" ? asset.browser_download_url : "";
  if (!url.startsWith("https://")) return { status: "unknown" };
  return {
    status: "available",
    offer: { version: remote, name, digest: asset.digest ?? null, url },
  };
}

export async function yes(ctx = {}) {
  if (ctx.dry) return { ok: false, dry: true };
  return apply(ctx);
}

function destWritable(dest) {
  if (typeof dest !== "string" || !dest.endsWith("Minion.app")) return false;
  if (dest.includes(`${path.sep}tray${path.sep}node_modules${path.sep}electron`)) return false;
  try { fs.accessSync(dest, fs.constants.W_OK); return true; } catch { return false; }
}

export async function apply(ctx = {}) {
  const offer = ctx.offer;
  if (!offer) return { ok: false };
  const dir = ctx.userData || ctx.dir || process.cwd();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, path.basename(String(offer.name || "Minion.dmg")));
  let bytes = ctx.fileBytes;
  if (bytes) fs.writeFileSync(file, bytes);
  const digest = parseDigest(offer.digest);
  if (!digest) {
    try { fs.unlinkSync(file); } catch { /* gone */ }
    return { ok: false, file };
  }
  if (!bytes) {
    try { bytes = fs.readFileSync(file); } catch { return { ok: false, file }; }
  }
  const got = createHash("sha256").update(bytes).digest("hex");
  if (got !== digest) {
    try { fs.unlinkSync(file); } catch { /* gone */ }
    return { ok: false, file };
  }
  if (!destWritable(ctx.dest)) {
    if (typeof ctx.open === "function") ctx.open(file);
    return { ok: true, path: "open", file };
  }
  if (typeof ctx.spawn === "function") ctx.spawn(helperSource({ pid: ctx.pid ?? process.pid, staging: ctx.staging || "", dest: ctx.dest }));
  return { ok: true, path: "swap", file };
}

export function helperSource({ pid, staging, dest } = {}) {
  const p = String(Number(pid) || 0);
  const st = String(staging ?? "");
  const ds = String(dest ?? "");
  return `#!/bin/sh
# Wait until this Minion pid exits; never another process.
pid=${p}
staging=${JSON.stringify(st)}
dest=${JSON.stringify(ds)}
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    exit 1
  fi
  sleep 1
done
bak="$dest.bak"
rm -rf "$bak"
mv "$dest" "$bak" || exit 1
if mv "$staging" "$dest"; then
  rm -rf "$bak"
  open "$dest"
  exit 0
fi
mv "$bak" "$dest"
exit 1
`;
}
