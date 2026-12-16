#!/usr/bin/env node
// Ad-hoc sign the development Electron.app in node_modules, so macOS shows its notifications (operator 2026-12-16: notifications in the dev run).
// Since Electron 42, macOS notifications go through UNUserNotificationCenter, which refuses an unsigned app: the Notification emits `failed`
// and the app never appears in System Settings > Notifications. npm ships Electron.app unsigned here, and every install replaces it, so
// postinstall and `just run` both call this. Ad hoc (`-`) needs no certificate and no keychain; the identifier stays Electron's bundle id
// (com.github.Electron), which is what usernotificationsd matches. A copy that already verifies is left alone. Sources:
//   https://www.electronjs.org/docs/latest/api/notification (unsigned binaries emit `failed`)
//   https://dev.to/alex_truhniy/testing-macos-notifications-in-electron-42-during-local-development-2c97
//   https://github.com/manankapoor23/claudget/pull/34 (identifier must match the bundle id)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") process.exit(0);
const appPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "electron", "dist", "Electron.app");
if (!fs.existsSync(appPath)) process.exit(0);
const ok = () => { try { execFileSync("codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "ignore" }); return true; } catch { return false; } };
if (ok()) process.exit(0);
try {
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "ignore" });
  console.log(ok() ? "minion: signed the development Electron.app (ad hoc) so macOS notifications work" : "minion: could not verify the development Electron.app signature");
} catch (e) {
  console.log(`minion: could not sign the development Electron.app (${e.message.split("\n")[0]}); notifications will not show in the dev run`);
}
