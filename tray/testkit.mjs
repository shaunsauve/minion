// Shared helpers for the tray's node:test files.
//
// See also:
//   tray/hub/fixture.mjs - the scratch usage root the hub tests share.
import fs from "node:fs";

export const onWindows = process.platform === "win32";

// A POSIX mode is not a Windows boundary: NTFS reports 0o666/0o777 whatever mode was asked for, and the boundary there is the
// ACL tray/platform.mjs writes (docs/specs/minion-platform.md P12). The check therefore runs only where a mode means something;
// on Windows it asserts nothing rather than asserting a number the file system never kept.
export function assertMode(assert, file, mode, msg) {
  if (onWindows) return;
  assert.equal(fs.statSync(file).mode & 0o777, mode, msg);
}
