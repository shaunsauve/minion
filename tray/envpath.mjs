// An app opened from Finder gets PATH=/usr/bin:/bin:/usr/sbin:/sbin, so agent CLIs installed by npm,
// Homebrew or their own installers are "not found". Append the usual install folders that are missing.
import path from "node:path";

export function fullerPath(current = "", home = "") {
  const have = current.split(":").filter(Boolean);
  const want = ["/usr/local/bin", "/opt/homebrew/bin", ...(home ? [".local/bin", ".npm-global/bin", ".bun/bin", ".volta/bin"].map((d) => path.join(home, d)) : [])];
  return [...have, ...want.filter((d) => !have.includes(d))].join(":");
}
