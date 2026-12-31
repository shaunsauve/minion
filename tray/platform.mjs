// The only file that calls the operating system for the tray, the dev launcher, and a credential.
// Darwin keeps the menu-bar behavior. Windows is the body beside it. Any other platform throws
// platform-not-shipped: this repo does not ship a Linux build, and a shared file must not grow the branch.
// See also:
//   tray/main.mjs — tray gestures, glance placement, the Dock hide call, and showNote.
//   tray/start.mjs — which electron binary a dev launch starts, and where its log goes.
//   tray/usage/sources.mjs — keychain methods and account-home removal delegate here, so a refresh does not spawn `security` and a remove does not invent `~/.Trash`.
//   tray/usage/signin.mjs — signInChild() turns the spec into a Windows image. A .cmd is not spawned directly.
//   tray/places.mjs — dataDir(), where Windows secret files live (a pipe path is not a file under it), binDir() for the host stub, and both ids.
//   tray/hub/socket.mjs — claimHub listens on hubAddress(); restrictHubPipe is the pipe's 0600 boundary.
//   tray/hub/host.mjs — the native host relays to hubAddress(dataDir()).
//   tray/hub/mcp.mjs — the agent relay uses the same address.
//   tray/bin/minion — install --browser calls installBrowserHost on Windows. Darwin keeps the Library manifests.
//   tray/app.html — the reveal control takes its words from revealLabel(), with no platform branch of its own.

import { execFile, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { APP_ID, HOST_NAME, binDir, dataDir, homesDir } from "./places.mjs";

const exec = promisify(execFile);

function notShipped() {
  const err = new Error("platform not shipped");
  err.code = "platform-not-shipped";
  return err;
}

function shipped(platform = process.platform) {
  if (platform === "darwin" || platform === "win32") return platform;
  throw notShipped();
}

export function revealLabel(platform = process.platform) {
  return shipped(platform) === "win32" ? "Show in File Explorer" : "Reveal in Finder";
}

// Windows emits click and double-click for one double-click, and setIgnoreDoubleClickEvents is macOS-only.
// A wait on Darwin would change a glance that already opens on the click.
export function waitsForDoubleClick(platform = process.platform) {
  return shipped(platform) === "win32";
}

export function trayIcon(here, platform = process.platform) {
  if (shipped(platform) === "darwin") return { file: path.join(here, "iconTemplate.png"), template: true };
  return { file: path.join(here, "brand", "logo-32.png"), template: false };
}

export function hideDock(app) {
  if (process.platform === "darwin") {
    app.dock?.hide?.();
    return;
  }
  if (process.platform !== "win32") throw notShipped();
}

// A filesystem path is not a listen address on Windows: net raises EACCES on hub.sock.
// The pipe name is a hash of the resolved root so two roots do not share one pipe, and a
// root longer than 104 bytes still fits. Darwin (and linux, which is not a shipped listen)
// stays <root>/hub.sock. CreateNamedPipe's null descriptor also grants Everyone and
// Anonymous. restrictHubPipe replaces it after listen.
export function hubAddress(root) {
  if (process.platform === "win32") {
    const resolved = path.resolve(root);
    const hex = crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 16);
    return `\\\\.\\pipe\\minion-${hex}`;
  }
  return path.join(root, "hub.sock");
}

// The product key, not the NativeMessagingHosts key: that one is ours to create. HOST_NAME is the name the extension connects to
// (extension/lib/background.js), from tray/places.mjs. Arc has no hive on this machine. A missing key is exit 2 and no file, not a guessed path.
const BROWSER_HIVE = {
  chrome: "HKCU\\Software\\Google\\Chrome",
  edge: "HKCU\\Software\\Microsoft\\Edge",
  brave: "HKCU\\Software\\BraveSoftware\\Brave-Browser",
  firefox: "HKCU\\Software\\Mozilla",
  arc: "HKCU\\Software\\Arc",
};
const REG = "C:\\Windows\\System32\\reg.exe";

function hiveExists(key, run = execFileSync) {
  try {
    run(REG, ["query", key], { stdio: "pipe", windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function csLiteral(value) {
  return String(value).replace(/"/g, "\"\"");
}

// Chrome will not run a script. csc is not on PATH; the Framework compiler is.
// The exe goes to places.mjs binDir() (%LOCALAPPDATA%\Minion\hub\bin), never beside tray/bin/minion: under Program Files that folder is read-only.
function compileHostStub({ exe, nodePath, scriptPath, browser, run = execFileSync }) {
  const template = path.join(path.dirname(fileURLToPath(import.meta.url)), "bin", "minion-host.cs");
  let source = fs.readFileSync(template, "utf8");
  source = source.replaceAll("MINION_NODE_PATH", csLiteral(nodePath));
  source = source.replaceAll("MINION_SCRIPT_PATH", csLiteral(scriptPath));
  source = source.replaceAll("MINION_BROWSER_NAME", csLiteral(browser));
  if (source.includes("MINION_NODE_PATH") || source.includes("MINION_SCRIPT_PATH") || source.includes("MINION_BROWSER_NAME")) {
    throw new Error("host stub template was not filled");
  }
  const dir = path.join(os.tmpdir(), "minion-host-build");
  fs.mkdirSync(dir, { recursive: true });
  const csPath = path.join(dir, `host-${browser}.cs`);
  fs.writeFileSync(csPath, source);
  let prior;
  try { prior = fs.lstatSync(exe); } catch { prior = null; }
  // csc would write through a symlink planted at the exe path.
  if (prior?.isSymbolicLink()) fs.unlinkSync(exe);
  try {
    run(CSC, ["/nologo", "/target:exe", "/out:" + exe, csPath], { windowsHide: true, stdio: "pipe" });
  } finally {
    fs.rmSync(csPath, { force: true });
  }
}

function writeHostManifest(file, body) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, body);
  let prior;
  try { prior = fs.lstatSync(file); } catch { prior = null; }
  if (prior?.isSymbolicLink()) fs.unlinkSync(file);
  else if (prior) fs.rmSync(file, { force: true });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// Returns { code: 2 } when the browser's hive is absent. Writes the manifest, the exe, and one
// HKCU default value when the hive is there. Darwin's Library manifests stay in tray/bin/minion.
// `platform`, `env` and `run` (reg.exe and csc.exe) are parameters so a test on any OS stubs them (spec test 5).
export function installBrowserHost({ browser, nodePath, scriptPath, origin, gecko, platform = process.platform, env = process.env, run = execFileSync }) {
  if (platform !== "win32") throw notShipped();
  const product = BROWSER_HIVE[browser];
  if (!product || !hiveExists(product, run)) return { code: 2 };
  const dir = binDir({ env, platform });
  fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, `host-${browser}.exe`);
  const manifestFile = path.join(dir, `host-${browser}.json`);
  compileHostStub({ exe, nodePath, scriptPath, browser, run });
  const manifest = {
    name: HOST_NAME,
    description: "Minion: the browser reports usage, AI tabs and clicked pages to the app on this computer.",
    path: exe,
    type: "stdio",
    ...(browser === "firefox" ? { allowed_extensions: [gecko] } : { allowed_origins: [origin] }),
  };
  writeHostManifest(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  const key = `${product}\\NativeMessagingHosts\\${HOST_NAME}`;
  run(REG, ["add", key, "/ve", "/d", manifestFile, "/f"], { windowsHide: true, stdio: "pipe" });
  return { code: 0, exe, manifest: manifestFile };
}

// HKCU\Control Panel\Mouse\DoubleClickSpeed. Missing or outside 100..5000 falls back to 500.
// Darwin does not wait: this returns 0 and does not read the registry.
let cachedDoubleClickMs = null;
export function doubleClickWaitMs() {
  if (process.platform === "darwin") return 0;
  if (process.platform !== "win32") throw notShipped();
  if (cachedDoubleClickMs != null) return cachedDoubleClickMs;
  cachedDoubleClickMs = readDoubleClickSpeed();
  return cachedDoubleClickMs;
}

function readDoubleClickSpeed() {
  try {
    const out = execFileSync("reg.exe", ["query", "HKCU\\Control Panel\\Mouse", "/v", "DoubleClickSpeed"], { encoding: "utf8" });
    const match = out.match(/DoubleClickSpeed\s+REG_\w+\s+(\d+)/);
    const n = match ? Number(match[1]) : NaN;
    if (Number.isInteger(n) && n >= 100 && n <= 5000) return n;
  } catch {
    // The value is absent. The fallback below is the wait.
  }
  return 500;
}

// The glance sits on the side of the tray that faces the work-area center, then the whole
// window is clamped inside `area`. A bottom taskbar makes bounds.y + bounds.height + 4 land
// below the work area; that expression is the one this replaces.
// A tray rect with width 0 or height 0 is not a position. It is a point at the work-area
// corner on the taskbar edge. `screen` is the display bounds, so that edge is the side where
// the work area is inset. Without it, a work area that starts at y = 0 is the bottom edge
// (this machine: the screen is taller than the work area and the taskbar is the bottom).
export function placeNearTray(trayBounds, winSize, area, screenBounds) {
  const tray = degenerate(trayBounds) ? cornerPoint(area, taskbarEdge(area, screenBounds)) : trayBounds;
  const side = sideFacingCenter(tray, area);
  const gap = 4;
  let x;
  let y;
  if (side === "above") {
    x = tray.x + tray.width / 2 - winSize.width / 2;
    y = tray.y - gap - winSize.height;
  } else if (side === "below") {
    x = tray.x + tray.width / 2 - winSize.width / 2;
    y = tray.y + tray.height + gap;
  } else if (side === "left") {
    x = tray.x - gap - winSize.width;
    y = tray.y + tray.height / 2 - winSize.height / 2;
  } else {
    x = tray.x + tray.width + gap;
    y = tray.y + tray.height / 2 - winSize.height / 2;
  }
  const maxX = area.x + area.width - winSize.width;
  const maxY = area.y + area.height - winSize.height;
  return {
    x: Math.round(Math.min(Math.max(x, area.x), Math.max(area.x, maxX))),
    y: Math.round(Math.min(Math.max(y, area.y), Math.max(area.y, maxY))),
  };
}

function degenerate(tray) {
  return !(tray && tray.width > 0 && tray.height > 0);
}

function taskbarEdge(area, screen) {
  if (screen && screen.width > 0 && screen.height > 0) {
    const inset = {
      top: area.y - (screen.y || 0),
      left: area.x - (screen.x || 0),
      bottom: (screen.y || 0) + screen.height - (area.y + area.height),
      right: (screen.x || 0) + screen.width - (area.x + area.width),
    };
    return largestKey(inset);
  }
  if (area.y > 0) return "top";
  if (area.x > 0) return "left";
  return "bottom";
}

function largestKey(map) {
  let edge = "bottom";
  let best = -Infinity;
  for (const key of Object.keys(map)) {
    if (map[key] > best) {
      best = map[key];
      edge = key;
    }
  }
  return edge;
}

function cornerPoint(area, edge) {
  if (edge === "top") return { x: area.x, y: area.y, width: 0, height: 0 };
  if (edge === "left") return { x: area.x, y: area.y + area.height, width: 0, height: 0 };
  if (edge === "right") return { x: area.x + area.width, y: area.y, width: 0, height: 0 };
  return { x: area.x + area.width, y: area.y + area.height, width: 0, height: 0 };
}

// The side of the tray rect that faces the center of the work area. A tray whose center
// sits outside an edge faces inward across that edge. A tray inside the area faces along
// the longer axis toward the center.
function sideFacingCenter(tray, area) {
  const cx = tray.x + tray.width / 2;
  const cy = tray.y + tray.height / 2;
  const outside = {
    bottom: cy - (area.y + area.height),
    top: area.y - cy,
    left: area.x - cx,
    right: cx - (area.x + area.width),
  };
  let edge = null;
  let past = 0;
  for (const key of Object.keys(outside)) {
    if (outside[key] > past) {
      past = outside[key];
      edge = key;
    }
  }
  if (edge === "bottom") return "above";
  if (edge === "top") return "below";
  if (edge === "left") return "right";
  if (edge === "right") return "left";
  const dx = area.x + area.width / 2 - cx;
  const dy = area.y + area.height / 2 - cy;
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? "above" : "below";
  return dx < 0 ? "left" : "right";
}

export function devLauncher(here) {
  if (shipped() === "win32") {
    return {
      binary: path.join(here, "node_modules", "electron", "dist", "electron.exe"),
      // The development layout's logs folder (docs/specs/minion-names.md § The folders, by kind), beside the justfile recipe's own log.
      log: path.join(path.resolve(here, ".."), "build", "logs", "dev.log"),
      stopOwn: true,
    };
  }
  return {
    binary: path.join(here, "node_modules", ".bin", "electron"),
    log: null,
    stopOwn: false,
  };
}

function sameImage(a, b) {
  const norm = (p) => String(p).replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
  return norm(a) === norm(b);
}

// Name match is wrong: another electron.exe on the machine is not this checkout.
function electronRows() {
  let out = "";
  try {
    out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name = 'electron.exe'\" | Select-Object ProcessId, ExecutablePath | ConvertTo-Json -Compress"],
      { encoding: "utf8" },
    );
  } catch {
    return [];
  }
  const text = String(out).replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows
    .map((row) => ({ pid: Number(row.ProcessId), image: row.ExecutablePath || "" }))
    .filter((row) => row.pid > 0 && row.image);
}

export function pidsForImage(imagePath) {
  if (process.platform !== "win32" || !imagePath) return [];
  return electronRows().filter((row) => sameImage(row.image, imagePath)).map((row) => row.pid);
}

export function stopOwnElectron(imagePath) {
  if (process.platform !== "win32" || !imagePath) return [];
  const pids = pidsForImage(imagePath);
  for (const pid of pids) {
    try {
      process.kill(pid);
    } catch {
      // Already gone.
    }
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && pidsForImage(imagePath).length) {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Milliseconds 150"], { stdio: "ignore" });
  }
  return pids;
}

// Windows PowerShell 5.1, not pwsh: ProtectedData lives in the .NET Framework assembly System.Security.
// The script is a constant. The plaintext is stdin, never an argument and never inside -EncodedCommand.
// Credential Manager caps a blob at 2560 bytes, and safeStorage exists only after Electron is ready.
const POWERSHELL = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const ICACLS = "C:\\Windows\\System32\\icacls.exe";
const DPAPI_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$op = $env:MINION_DPAPI_OP
$service = $env:MINION_DPAPI_SERVICE
$account = $env:MINION_DPAPI_ACCOUNT
$stdin = [Console]::OpenStandardInput()
$ms = New-Object System.IO.MemoryStream
$buf = New-Object byte[] 65536
while (($n = $stdin.Read($buf, 0, $buf.Length)) -gt 0) { [void]$ms.Write($buf, 0, $n) }
$raw = $ms.ToArray()
$svc = [Text.Encoding]::UTF8.GetBytes([string]$service)
$acct = [Text.Encoding]::UTF8.GetBytes([string]$account)
$entropy = New-Object byte[] ($svc.Length + 1 + $acct.Length)
if ($svc.Length) { [Buffer]::BlockCopy($svc, 0, $entropy, 0, $svc.Length) }
if ($acct.Length) { [Buffer]::BlockCopy($acct, 0, $entropy, ($svc.Length + 1), $acct.Length) }
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($op -eq 'protect') {
  $out = [Security.Cryptography.ProtectedData]::Protect($raw, $entropy, $scope)
} else {
  $out = [Security.Cryptography.ProtectedData]::Unprotect($raw, $entropy, $scope)
}
$utf8 = New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8
[Console]::Out.Write([Convert]::ToBase64String($out))
`.trim();
const DPAPI_ENCODED = Buffer.from(DPAPI_SCRIPT, "utf16le").toString("base64");

// A service or id that contains a separator, a colon, or ".." would escape secrets/<service>/.
function badSegment(name) {
  return typeof name !== "string" || name.length === 0 || name.includes("/") || name.includes("\\") || name.includes(":") || name.includes("..");
}

// set keys by the OS user (darwin's -a). keychainAdd keys by the account id. An empty account is the set item.
function secretPath(service, account) {
  if (badSegment(service)) return null;
  if (account && badSegment(String(account))) return null;
  const base = account ? String(account) : "user";
  return path.join(dataDir(), "secrets", service, `${base}.bin`);
}

function entropyAccount(account) {
  return account ? String(account) : os.userInfo().username;
}

let cachedSid = null;
function currentSid() {
  if (cachedSid) return cachedSid;
  const out = execFileSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command",
    "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value"],
    { encoding: "utf8", windowsHide: true });
  const sid = String(out).replace(/^\uFEFF/, "").trim();
  if (!/^S-\d+-\d+(-\d+)+$/.test(sid)) throw new Error("keychain refused");
  cachedSid = sid;
  return sid;
}

// fchmod is the darwin mode. On NTFS the ACL below is the boundary, so a refused chmod still leaves the bytes.
function writeSecretFile(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  let committed = false;
  try {
    fs.writeSync(fd, bytes);
    try {
      fs.fchmodSync(fd, 0o600);
    } catch (e) {
      if (e.code !== "EPERM" && e.code !== "ENOSYS" && e.code !== "ENOTSUP") throw e;
    }
    committed = true;
  } finally {
    fs.closeSync(fd);
    if (!committed) fs.rmSync(tmp, { force: true });
  }
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  try {
    // Inheritance off, then this token's SID only. A parsed username would grant the wrong account.
    const sid = currentSid();
    execFileSync(ICACLS, [file, "/inheritance:r", "/grant:r", `*${sid}:(F)`], { windowsHide: true, stdio: "pipe" });
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
}

function dpapi(op, service, account, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-EncodedCommand", DPAPI_ENCODED], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        MINION_DPAPI_OP: op,
        MINION_DPAPI_SERVICE: service,
        MINION_DPAPI_ACCOUNT: account,
      },
    });
    const out = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.on("error", () => reject(new Error("keychain refused")));
    child.on("close", (code) => {
      if (code !== 0) { reject(new Error("keychain refused")); return; }
      try {
        const text = Buffer.concat(out).toString("utf8").replace(/^\uFEFF/, "").trim();
        resolve(Buffer.from(text, "base64"));
      } catch {
        reject(new Error("keychain refused"));
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// The darwin invocation, built and not run. argv is `security -i`; the secret is the stdin line.
// set uses -X hex. add uses -w. Neither puts the secret in argv.
export function darwinSecurityPlan(action, service, account, payload) {
  if (action === "set") {
    const acct = os.userInfo().username;
    const hex = Buffer.from(String(payload), "utf8").toString("hex");
    return {
      argv: ["security", "-i"],
      stdin: `add-generic-password -U -s "${service}" -a "${acct}" -X ${hex}\n`,
    };
  }
  return {
    argv: ["security", "-i"],
    stdin: `add-generic-password -U -s ${service} -a ${account} -w "${payload}"\n`,
  };
}

function securityStdin(plan) {
  return new Promise((resolve, reject) => {
    const child = spawn(plan.argv[0], plan.argv.slice(1), { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("keychain refused"))));
    child.stdin.on("error", () => {});
    child.stdin.end(plan.stdin);
  });
}

export async function credentialGet(service, account) {
  const platform = shipped();
  if (platform === "win32") {
    const file = secretPath(service, account);
    if (!file) return "";
    let blob;
    try { blob = fs.readFileSync(file); } catch { return ""; }
    try {
      const plain = await dpapi("unprotect", service, entropyAccount(account), blob);
      return plain.toString("utf8");
    } catch {
      return "";
    }
  }
  const args = ["find-generic-password", "-s", service, ...(account ? ["-a", account] : []), "-w"];
  return exec("security", args).then(({ stdout }) => stdout.trim()).catch(() => "");
}

export async function credentialDel(service, account) {
  const platform = shipped();
  if (platform === "win32") {
    const file = secretPath(service, account);
    if (!file) return;
    await fs.promises.rm(file, { force: true });
    return;
  }
  const args = ["delete-generic-password", "-s", service, ...(account ? ["-a", account] : [])];
  await exec("security", args).catch(() => {});
}

export async function credentialSet(service, json) {
  const platform = shipped();
  if (platform === "win32") {
    const file = secretPath(service, "");
    if (!file) throw new Error("keychain refused");
    const blob = await dpapi("protect", service, os.userInfo().username, Buffer.from(String(json), "utf8"));
    writeSecretFile(file, blob);
    return;
  }
  await securityStdin(darwinSecurityPlan("set", service, os.userInfo().username, json));
}

// Darwin spawns the spec command as given. where.exe and cmd.exe are the Windows arm only:
// Node raises EINVAL for a .cmd image, and the extensionless #!/bin/sh shim where.exe also prints is not a Windows program.
export function signInChild(spec) {
  if (process.platform === "darwin") return { file: spec.cmd, args: [...(spec.args || [])] };
  if (process.platform !== "win32") throw notShipped();
  return windowsSignInChild(spec);
}

const WHERE = "C:\\Windows\\System32\\where.exe";

function whereLines(command) {
  try {
    const out = execFileSync(WHERE, [command], { encoding: "utf8", windowsHide: true });
    return String(out).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

// windowsVerbatimArguments does not quote. A path with a space has to already be one quoted argument,
// or cmd.exe splits it. /s is in the spec; it strips one surrounding pair, so the batch path is quoted
// and the spec's own args are quoted only when they need it.
function quoteCmd(arg) {
  const text = String(arg);
  if (text.length === 0) return "\"\"";
  if (!/[\s"&<>|^]/.test(text)) return text;
  return `"${text.replace(/"/g, "\"\"")}"`;
}

function pickRunnable(cmd) {
  if (path.isAbsolute(cmd) && fs.existsSync(cmd)) {
    const lower = cmd.toLowerCase();
    if (lower.endsWith(".exe")) return { kind: "exe", path: cmd };
    if (lower.endsWith(".cmd")) return { kind: "cmd", path: cmd };
    return null;
  }
  const lines = whereLines(cmd);
  const exe = lines.find((line) => line.toLowerCase().endsWith(".exe"));
  if (exe) return { kind: "exe", path: exe };
  const batch = lines.find((line) => line.toLowerCase().endsWith(".cmd"));
  if (batch) return { kind: "cmd", path: batch };
  return null;
}

function windowsSignInChild(spec) {
  const args = [...(spec.args || [])];
  const cmd = String(spec.cmd || "");
  const picked = pickRunnable(cmd);
  if (!picked) return { file: cmd, args };
  if (picked.kind === "exe") return { file: picked.path, args };
  const cmdExe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
  return {
    file: cmdExe,
    args: ["/d", "/s", "/c", quoteCmd(picked.path), ...args.map(quoteCmd)],
    verbatim: true,
  };
}

export async function credentialAdd(service, id, secret) {
  const platform = shipped();
  if (platform === "win32") {
    if (!id || badSegment(String(id))) throw new Error("keychain refused");
    const file = secretPath(service, id);
    if (!file) throw new Error("keychain refused");
    const blob = await dpapi("protect", service, String(id), Buffer.from(String(secret), "utf8"));
    writeSecretFile(file, blob);
    return;
  }
  await securityStdin(darwinSecurityPlan("add", service, id, secret));
}

// MINION_TRASH wins on every platform, so a check never touches the real bin.
// Darwin otherwise keeps ~/.Trash. Windows sends the directory to the Recycle Bin.
// The three-argument DeleteDirectory is the one that takes RecycleOption; the others delete permanently.
// OnlyErrorDialogs is that overload's UIOption. A confirm dialog would stall remove.
const TRASH_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
$dir = $env:MINION_TRASH_DIR
$ui = [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs
$opt = [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
$types = [type[]]@([string], [Microsoft.VisualBasic.FileIO.UIOption], [Microsoft.VisualBasic.FileIO.RecycleOption])
$method = [Microsoft.VisualBasic.FileIO.FileSystem].GetMethod('DeleteDirectory', $types)
[void]$method.Invoke($null, @($dir, $ui, $opt))
`.trim();
const TRASH_ENCODED = Buffer.from(TRASH_SCRIPT, "utf16le").toString("base64");

// Only homes/<id>. A wider path would recycle something that is not an account.
function accountHomeOrThrow(dir) {
  const abs = path.resolve(String(dir || ""));
  const homes = path.resolve(homesDir());
  const rel = path.relative(homes, abs);
  if (!rel || rel === "." || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("refusing to remove a folder outside an account home");
  }
  if (rel.includes(path.sep) || rel.includes("/")) throw new Error("refusing to remove a folder outside an account home");
  return abs;
}

function moveIntoFolder(abs, trash) {
  fs.mkdirSync(trash, { recursive: true });
  const to = path.join(trash, `minion-${path.basename(abs)}-${Date.now()}`);
  try {
    fs.renameSync(abs, to);
  } catch {
    fs.cpSync(abs, to, { recursive: true });
    fs.rmSync(abs, { recursive: true, force: true });
  }
}

function recycleDirectory(abs) {
  execFileSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-EncodedCommand", TRASH_ENCODED], {
    windowsHide: true,
    env: { ...process.env, MINION_TRASH_DIR: abs },
    stdio: "pipe",
  });
}

export function trashDirectory(dir) {
  const abs = accountHomeOrThrow(dir);
  const override = process.env.MINION_TRASH;
  if (override) {
    moveIntoFolder(abs, override);
    return;
  }
  if (process.platform === "darwin") {
    moveIntoFolder(abs, path.join(os.homedir(), ".Trash"));
    return;
  }
  if (process.platform !== "win32") throw notShipped();
  recycleDirectory(abs);
}

const APP_USER_MODEL_ID = APP_ID;
const CSC = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";
const HUB_PIPE = /^\\\\\.\\pipe\\minion-[0-9a-f]{16}$/;

// CreateFile on a listening pipe connects, and libuv then creates a replacement instance
// with the public descriptor. The instances already in this process were opened with
// WRITE_DAC. csc defaults to AnyCPU (32-bit preferred); the extended handle table is
// pointer-sized, so the helper is /platform:x64 or it reads the wrong handles.
const PIPE_DACL_CS = String.raw`using System;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;

class Program
{
    const int SystemExtendedHandleInformation = 64;
    const int FileFsDeviceInformation = 4;
    const int ObjectNameInformation = 1;
    const uint FILE_DEVICE_NAMED_PIPE = 0x00000011;
    const uint PROCESS_DUP_HANDLE = 0x0040;
    const uint DUPLICATE_SAME_ACCESS = 0x00000002;
    const uint WRITE_DAC = 0x00040000;
    const uint DACL_SECURITY_INFORMATION = 0x00000004;
    const uint PROTECTED_DACL_SECURITY_INFORMATION = 0x80000000;
    const int SE_KERNEL_OBJECT = 6;
    const uint STATUS_INFO_LENGTH_MISMATCH = 0xC0000004;

    [StructLayout(LayoutKind.Sequential)]
    struct IO_STATUS_BLOCK
    {
        public IntPtr Status;
        public IntPtr Information;
    }

    [DllImport("ntdll.dll")]
    static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int ret);

    [DllImport("ntdll.dll")]
    static extern int NtQueryObject(IntPtr handle, int cls, IntPtr buf, int len, out int ret);

    [DllImport("ntdll.dll")]
    static extern int NtQueryVolumeInformationFile(IntPtr handle, out IO_STATUS_BLOCK io, IntPtr buf, int len, int cls);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DuplicateHandle(IntPtr srcProc, IntPtr srcHandle, IntPtr dstProc, out IntPtr dst, uint access, bool inherit, uint options);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern uint SetSecurityInfo(IntPtr handle, int type, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);

    static int Main(string[] args)
    {
        try
        {
            if (args.Length != 2) return 2;
            return Tighten(int.Parse(args[0]), args[1]);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.ToString());
            return 1;
        }
    }

    static string Leaf(string pipeArg)
    {
        int i = pipeArg.LastIndexOf('\\');
        if (i < 0 || i == pipeArg.Length - 1) return pipeArg;
        return pipeArg.Substring(i + 1);
    }

    static bool NameMatches(string name, string leaf)
    {
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(leaf)) return false;
        if (name.Equals(leaf, StringComparison.OrdinalIgnoreCase)) return true;
        return name.EndsWith("\\" + leaf, StringComparison.OrdinalIgnoreCase);
    }

    static int Tighten(int pid, string pipeArg)
    {
        string leaf = Leaf(pipeArg);
        IntPtr proc = OpenProcess(PROCESS_DUP_HANDLE, false, pid);
        if (proc == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        int size = 1 << 20;
        IntPtr buf = IntPtr.Zero;
        try
        {
            int status;
            for (;;)
            {
                if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf);
                buf = Marshal.AllocHGlobal(size);
                int needed;
                status = NtQuerySystemInformation(SystemExtendedHandleInformation, buf, size, out needed);
                if (status == 0) break;
                if ((uint)status != STATUS_INFO_LENGTH_MISMATCH) throw new InvalidOperationException("NtQuerySystemInformation " + status.ToString("X8"));
                int next = needed > size ? needed + (1 << 20) : size * 2;
                if (next > 64 * 1024 * 1024) throw new InvalidOperationException("handle table too large");
                size = next;
            }
            long count = Marshal.ReadIntPtr(buf, 0).ToInt64();
            if (16 + count * 40 > size) throw new InvalidOperationException("handle table truncated");
            int tightened = 0;
            int failed = 0;
            IntPtr dacl = BuildDacl();
            try
            {
                for (long i = 0; i < count; i++)
                {
                    IntPtr entry = new IntPtr(buf.ToInt64() + 16 + (i * 40));
                    if (Marshal.ReadIntPtr(entry, 8).ToInt64() != pid) continue;
                    long hval = Marshal.ReadIntPtr(entry, 16).ToInt64();
                    uint granted = (uint)Marshal.ReadInt32(entry, 24);
                    IntPtr dup;
                    if (!DuplicateHandle(proc, new IntPtr(hval), GetCurrentProcess(), out dup, 0, false, DUPLICATE_SAME_ACCESS)) continue;
                    try
                    {
                        if (!IsNamedPipe(dup)) continue;
                        if (!NameMatches(QueryName(dup), leaf)) continue;
                        // A same-process client handle names this pipe and has no WRITE_DAC.
                        // The listening instances do. Skipping the client end is not a miss.
                        if ((granted & WRITE_DAC) == 0) continue;
                        uint err = SetSecurityInfo(dup, SE_KERNEL_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, IntPtr.Zero, IntPtr.Zero, dacl, IntPtr.Zero);
                        if (err != 0)
                        {
                            Console.Error.WriteLine("SetSecurityInfo " + err);
                            failed++;
                            continue;
                        }
                        tightened++;
                    }
                    finally
                    {
                        CloseHandle(dup);
                    }
                }
            }
            finally
            {
                Marshal.FreeHGlobal(dacl);
            }
            if (failed != 0 || tightened < 1)
            {
                Console.Error.WriteLine("tightened=" + tightened + " failed=" + failed);
                return 1;
            }
            return 0;
        }
        finally
        {
            if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf);
            CloseHandle(proc);
        }
    }

    static IntPtr BuildDacl()
    {
        string sid = WindowsIdentity.GetCurrent().User.Value;
        RawSecurityDescriptor sd = new RawSecurityDescriptor("D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;" + sid + ")");
        byte[] bytes = new byte[sd.DiscretionaryAcl.BinaryLength];
        sd.DiscretionaryAcl.GetBinaryForm(bytes, 0);
        IntPtr mem = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, mem, bytes.Length);
        return mem;
    }

    static bool IsNamedPipe(IntPtr handle)
    {
        IO_STATUS_BLOCK io;
        IntPtr info = Marshal.AllocHGlobal(8);
        try
        {
            int st = NtQueryVolumeInformationFile(handle, out io, info, 8, FileFsDeviceInformation);
            if (st != 0) return false;
            return (uint)Marshal.ReadInt32(info, 0) == FILE_DEVICE_NAMED_PIPE;
        }
        finally
        {
            Marshal.FreeHGlobal(info);
        }
    }

    static string QueryName(IntPtr handle)
    {
        int needed;
        NtQueryObject(handle, ObjectNameInformation, IntPtr.Zero, 0, out needed);
        if (needed < 16) needed = 512;
        needed += 64;
        IntPtr name = Marshal.AllocHGlobal(needed);
        try
        {
            int st = NtQueryObject(handle, ObjectNameInformation, name, needed, out needed);
            if (st != 0) return "";
            ushort nlen = (ushort)Marshal.ReadInt16(name, 0);
            IntPtr pstr = Marshal.ReadIntPtr(name, 8);
            if (pstr == IntPtr.Zero || nlen == 0) return "";
            return Marshal.PtrToStringUni(pstr, nlen / 2);
        }
        finally
        {
            Marshal.FreeHGlobal(name);
        }
    }
}
`;

let pipeDaclTool = null;
function pipeDaclExe() {
  if (pipeDaclTool && fs.existsSync(pipeDaclTool)) return pipeDaclTool;
  const dir = path.join(os.tmpdir(), "minion-pipe-dacl");
  fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, "dacl.exe");
  const stamp = path.join(dir, "dacl.sha");
  const hash = crypto.createHash("sha256").update(PIPE_DACL_CS).digest("hex");
  let prior = "";
  try { prior = fs.readFileSync(stamp, "utf8"); } catch { prior = ""; }
  if (prior !== hash || !fs.existsSync(exe)) {
    const csPath = path.join(dir, "dacl.cs");
    fs.writeFileSync(csPath, PIPE_DACL_CS);
    try {
      execFileSync(CSC, ["/nologo", "/target:exe", "/platform:x64", "/out:" + exe, csPath], { windowsHide: true, stdio: "pipe" });
    } catch (e) {
      const detail = (e.stderr || e.message || "").toString().trim();
      throw new Error(detail ? "hub pipe ACL helper did not compile: " + detail : "hub pipe ACL helper did not compile");
    }
    fs.writeFileSync(stamp, hash);
  }
  pipeDaclTool = exe;
  return exe;
}

// After listen, and again on each connection: the replacement instance is born public.
// Zero tightened handles fails the listen. A later miss is logged by the caller.
export function restrictHubPipe(pipeName) {
  if (process.platform !== "win32") return;
  if (typeof pipeName !== "string" || !HUB_PIPE.test(pipeName)) throw new Error("hub pipe ACL refused");
  try {
    execFileSync(pipeDaclExe(), [String(process.pid), pipeName], { windowsHide: true, timeout: 8000, stdio: "pipe" });
  } catch (e) {
    const detail = (e.stderr || e.stdout || e.message || "").toString().trim();
    throw new Error(detail ? "hub pipe ACL was not tightened: " + detail : "hub pipe ACL was not tightened");
  }
}

// WScript.Shell cannot set System.AppUserModel.ID, and csc is not on PATH.
const SHORTCUT_CS = "using System;\nusing System.Runtime.InteropServices;\nusing System.Text;\n\n[ComImport]\n[Guid(\"00021401-0000-0000-C000-000000000046\")]\nclass ShellLink\n{\n}\n\n[ComImport]\n[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n[Guid(\"000214F9-0000-0000-C000-000000000046\")]\ninterface IShellLinkW\n{\n    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);\n    void GetIDList(out IntPtr ppidl);\n    void SetIDList(IntPtr pidl);\n    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);\n    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);\n    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);\n    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);\n    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);\n    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);\n    void GetHotkey(out short pwHotkey);\n    void SetHotkey(short wHotkey);\n    void GetShowCmd(out int piShowCmd);\n    void SetShowCmd(int iShowCmd);\n    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);\n    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);\n    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);\n    void Resolve(IntPtr hwnd, uint fFlags);\n    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);\n}\n\n// PROPERTYKEY and PROPVARIANT go through raw memory. The marshaller returned a zero\n// variant type for every property, including ones the shortcut file does hold.\n[ComImport]\n[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n[Guid(\"886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99\")]\ninterface IPropertyStore\n{\n    [PreserveSig]\n    int GetCount(out uint cProps);\n    [PreserveSig]\n    int GetAt(uint iProp, IntPtr pkey);\n    [PreserveSig]\n    int GetValue(IntPtr key, IntPtr pv);\n    [PreserveSig]\n    int SetValue(IntPtr key, IntPtr pv);\n    [PreserveSig]\n    int Commit();\n}\n\n[ComImport]\n[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n[Guid(\"0000010b-0000-0000-C000-000000000046\")]\ninterface IPersistFile\n{\n    void GetClassID(out Guid pClassID);\n    [PreserveSig]\n    int IsDirty();\n    void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);\n    void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, bool fRemember);\n    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);\n    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);\n}\n\nclass Program\n{\n    [DllImport(\"ole32.dll\")]\n    static extern int PropVariantClear(IntPtr pvar);\n\n    [DllImport(\"shell32.dll\", CharSet = CharSet.Unicode, PreserveSig = true)]\n    static extern int SHGetPropertyStoreFromParsingName(\n        string pszPath,\n        IntPtr pbc,\n        uint flags,\n        ref Guid riid,\n        [MarshalAs(UnmanagedType.Interface)] out IPropertyStore propertyStore);\n\n    static readonly Guid IidPropertyStore = new Guid(\"886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99\");\n\n    static readonly Guid AppIdFmt = new Guid(\"9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3\");\n\n    static IntPtr AllocKey()\n    {\n        IntPtr p = Marshal.AllocCoTaskMem(24);\n        for (int i = 0; i < 24; i++) Marshal.WriteByte(p, i, 0);\n        return p;\n    }\n\n    static void WriteKey(IntPtr p)\n    {\n        for (int i = 0; i < 24; i++) Marshal.WriteByte(p, i, 0);\n        Marshal.Copy(AppIdFmt.ToByteArray(), 0, p, 16);\n        Marshal.WriteInt32(p, 16, 5);\n    }\n\n    static int Main(string[] args)\n    {\n        try\n        {\n            if (args.Length == 4 && args[0] == \"write\")\n            {\n                Write(args[1], args[2], args[3]);\n                return 0;\n            }\n            if (args.Length == 2 && args[0] == \"read\")\n            {\n                Read(args[1]);\n                return 0;\n            }\n            return 2;\n        }\n        catch (Exception ex)\n        {\n            Console.Error.WriteLine(ex.ToString());\n            return 1;\n        }\n    }\n\n    static void Write(string lnk, string exe, string appId)\n    {\n        IShellLinkW link = (IShellLinkW)new ShellLink();\n        link.SetPath(exe);\n        string dir = System.IO.Path.GetDirectoryName(exe);\n        if (!string.IsNullOrEmpty(dir)) link.SetWorkingDirectory(dir);\n        IPersistFile file = (IPersistFile)link;\n        file.Save(lnk, true);\n        Guid iid = IidPropertyStore;\n        IPropertyStore store;\n        int opened = SHGetPropertyStoreFromParsingName(lnk, IntPtr.Zero, 2, ref iid, out store);\n        if (opened != 0) throw new System.ComponentModel.Win32Exception(opened);\n        IntPtr key = AllocKey();\n        IntPtr pv = Marshal.AllocCoTaskMem(24);\n        IntPtr str = IntPtr.Zero;\n        try\n        {\n            WriteKey(key);\n            for (int i = 0; i < 24; i++) Marshal.WriteByte(pv, i, 0);\n            str = Marshal.StringToCoTaskMemUni(appId);\n            Marshal.WriteInt16(pv, 0, 31);\n            Marshal.WriteIntPtr(pv, 8, str);\n            int hr = store.SetValue(key, pv);\n            if (hr != 0) throw new System.ComponentModel.Win32Exception(hr);\n            hr = store.Commit();\n            if (hr != 0) throw new System.ComponentModel.Win32Exception(hr);\n        }\n        finally\n        {\n            if (str != IntPtr.Zero) Marshal.FreeCoTaskMem(str);\n            Marshal.FreeCoTaskMem(pv);\n            Marshal.FreeCoTaskMem(key);\n        }\n    }\n\n    static void Read(string lnk)\n    {\n        IShellLinkW link = (IShellLinkW)new ShellLink();\n        IPersistFile file = (IPersistFile)link;\n        file.Load(lnk, 0);\n        StringBuilder target = new StringBuilder(520);\n        link.GetPath(target, target.Capacity, IntPtr.Zero, 0);\n        IPropertyStore store = (IPropertyStore)link;\n        IntPtr key = AllocKey();\n        IntPtr pv = Marshal.AllocCoTaskMem(24);\n        try\n        {\n            WriteKey(key);\n            for (int i = 0; i < 24; i++) Marshal.WriteByte(pv, i, 0);\n            int hr = store.GetValue(key, pv);\n            if (hr != 0) throw new System.ComponentModel.Win32Exception(hr);\n            ushort vt = (ushort)Marshal.ReadInt16(pv, 0);\n            string id = \"\";\n            if (vt == 31)\n            {\n                IntPtr str = Marshal.ReadIntPtr(pv, 8);\n                if (str != IntPtr.Zero) id = Marshal.PtrToStringUni(str);\n            }\n            Console.WriteLine(\"vt=\" + vt);\n            Console.WriteLine(\"id=\" + id);\n            Console.WriteLine(\"target=\" + target.ToString());\n        }\n        finally\n        {\n            PropVariantClear(pv);\n            Marshal.FreeCoTaskMem(pv);\n            Marshal.FreeCoTaskMem(key);\n        }\n    }\n}\n";

let shortcutToolPath = null;
function shortcutTool() {
  if (shortcutToolPath && fs.existsSync(shortcutToolPath)) return shortcutToolPath;
  const dir = path.join(os.tmpdir(), "minion-toast-shortcut");
  fs.mkdirSync(dir, { recursive: true });
  const csPath = path.join(dir, "shortcut.cs");
  const exe = path.join(dir, "shortcut.exe");
  fs.writeFileSync(csPath, SHORTCUT_CS);
  execFileSync(CSC, ["/nologo", "/target:exe", "/out:" + exe, csPath], { windowsHide: true, stdio: "pipe" });
  shortcutToolPath = exe;
  return exe;
}

function toastShortcutPath() {
  const base = process.env.APPDATA;
  if (!base) throw new Error("shortcut refused");
  return path.join(base, "Microsoft", "Windows", "Start Menu", "Programs", "Minion.lnk");
}

function writeToastShortcut(exe) {
  const lnk = toastShortcutPath();
  fs.mkdirSync(path.dirname(lnk), { recursive: true });
  execFileSync(shortcutTool(), ["write", lnk, exe, APP_USER_MODEL_ID], { windowsHide: true, stdio: "pipe" });
}

// Darwin returns before the id and the shortcut. Windows needs both before the first Notification, or the toast is dropped.
export function prepareNotifier(app, exe = process.execPath) {
  if (process.platform === "darwin") return;
  if (process.platform !== "win32") throw notShipped();
  app.setAppUserModelId(APP_USER_MODEL_ID);
  writeToastShortcut(exe);
}
