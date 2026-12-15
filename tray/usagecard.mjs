// The usage section at the bottom of a plugin row's hover card (operator, 2026-12-15: "at the bottom of the activity popup for an agent to show a
// quick viz of the usage that that agent is using"). The row names an account id (cleaned by the host, accounts:read only); this takes that
// account's windows from Usage's own rows (the ones its hover card draws). Unknown account or no windows: null, so no section at all.
const MAX_WINDOWS = 4;
export function usageSection(accountId, usageRows) {
  if (typeof accountId !== "string") return null;
  const a = (usageRows ?? []).find((r) => r.id === accountId);
  const windows = (a?.windows ?? []).filter((w) => w && typeof w.key === "string" && Number.isFinite(w.left)).slice(0, MAX_WINDOWS)
    .map((w) => ({ key: w.key, left: Math.min(100, Math.max(0, w.left)), level: w.level }));
  return windows.length ? { name: String(a.name ?? ""), windows } : null;
}
