// An app opened from Finder gets PATH=/usr/bin:/bin:/usr/sbin:/sbin, so agent CLIs installed by npm,
// Homebrew or their own installers are "not found". Append the usual install folders that are missing.
import path from "node:path";

export function fullerPath(current = "", home = "") {
  // The delimiter and the system folders are the platform's: splitting a Windows PATH on ":" would cut "C:\Windows" in two.
  const sep = path.delimiter;
  const have = current.split(sep).filter(Boolean);
  const user = home ? [".local/bin", ".npm-global/bin", ".bun/bin", ".volta/bin"].map((d) => path.join(home, d)) : [];
  const want = process.platform === "win32" ? user : ["/usr/local/bin", "/opt/homebrew/bin", ...user];
  return [...have, ...want.filter((d) => !have.includes(d))].join(sep);
}
