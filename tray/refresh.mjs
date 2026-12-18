// When the menu-bar app asks each provider for usage (docs/specs/minion-refresh.md).
// No Electron here, so it runs under plain node with stub fetchers and a settable clock.
// Held answers are in memory; a restart starts clean except R8, which may restore Grok
// last-good `included` from the newest fetched plan- sample.
export const REFRESH_MS = 5 * 60_000;

// R5: finished rounds go to the glance while it is shown, even if BrowserWindow.isVisible() is false
// (a macOS frameless alwaysOnTop popover can look open and still skip IPC). Hidden or destroyed never send.
export function shouldSendGlance({ shown, destroyed }) {
  return Boolean(shown) && !destroyed;
}

// R1: the one level function (appearance.mjs). Strict, on the unrounded number: exactly the red line is warn, exactly the yellow line is ok.
// The lines are the operator's (Settings, Appearance; 20 and 10 by default) and arrive as `levels` {warn, bad}.
import { DEFAULTS as APPEARANCE, levelOf } from "./appearance.mjs";
import { newestFetchedIncluded } from "./history/store.mjs";
import { windowClass } from "./sparkspan.mjs";
export { levelOf };

// R8: empty-ok Grok (unified Bot + billing down) is not a new week measurement. Keep last-good
// included on held only; onAnswer still sees the real fetch. Not for ok:false / 429, not MiniMax/Claude.
function mergeGrokLastGood(provider, id, usage, prev) {
  if (provider !== "grok" || usage?.ok !== true) return usage;
  const w = usage.windows;
  if (w && Object.keys(w).length) return usage;
  if (Array.isArray(prev?.windows?.included)) return { ...usage, windows: prev.windows };
  const included = newestFetchedIncluded(id);
  if (Array.isArray(included)) return { ...usage, windows: { included } };
  return usage;
}

const SIGNIN_LINE = /^(not signed in|login expired)/i;

// The rows a popover may see (docs/specs/minion-glance.md IPC table): ids, words, numbers and times only.
// windowsById is refresher.windows(): {id: {key: [usedPercent, resetsAt]}}, converted here to % left.
// webById (E39 hub H10) is history/store.mjs newestWeb(): {id: {t, w}}, the browser's reports. They follow the fetched
// windows as their own "web " bars marked web: true with reportedAt, and are never merged into a fetched one.
const toWindows = (w, levels, now = Date.now()) => capShort(Object.entries(w ?? {}).map(([key, [used, reset, extra]]) => {
  const left = Math.max(0, Math.min(100, 100 - used));
  const ms = reset ? Date.parse(reset) : NaN;
  // A third element may carry {parts: {chat, build, other}}: the used percent split by product (Grok), numbers only.
  const p = extra?.parts;
  const parts = p && ["chat", "build", "other"].every((k) => Number.isFinite(p[k])) ? { chat: p.chat, build: p.build, other: p.other } : null;
  return { key, left, resetsAt: Number.isNaN(ms) ? null : ms, level: levelOf(left, levels), ...(levels && levels.warn !== APPEARANCE.warn ? { warnAt: levels.warn } : {}), ...(parts ? { parts } : {}) };
}), levels, now);

// R13 (docs/specs/minion-glance.md): a short window (5h) cannot be spent while its account's week is used up. While any week-class window of the same
// list shows 0% left (rounded: left < 0.5) the short window shows 0 and the level that goes with it; its own number stays as `own` with
// `capped: true` for the hint ("5h 100% on its own; the week is used up"). Stored history is not rewritten; a list with no week window is unchanged.
// R13a (operator 2026-12-15: "when an account that has a 5h window has exceeded its weekly, then the 5h window refreshes only once the weekly
// refreshes"): while the week is used up, every short window also resets when the week does: `resetsAt` becomes the week's reset (its own stays
// as `ownResetsAt`, `weekBound: true`), so "resets …" and its countdown name the time usage really comes back. Only plans with a sub-week window.
function capShort(ws, levels, now) {
  const used = (w) => Math.round(w.left) === 0; // the displayed 0
  const spent = ws.filter((w) => windowClass(w.key, w.resetsAt, now) === "week" && used(w));
  if (!spent.length) return ws;
  const weekReset = Math.max(...spent.map((w) => w.resetsAt ?? 0)) || null;
  return ws.map((w) => {
    if (windowClass(w.key, w.resetsAt, now) !== "short") return w;
    const capped = used(w) ? w : { ...w, left: 0, level: levelOf(0, levels), own: w.left, capped: true };
    return weekReset && (w.resetsAt == null || weekReset > w.resetsAt) ? { ...capped, resetsAt: weekReset, ownResetsAt: w.resetsAt, weekBound: true } : capped;
  });
}

// activeIds: accounts with an AI session log written in the last 60 s (usage/activity.mjs); only a boolean crosses.
export function glanceRows(rows, windowsById, iconOf, webById = {}, levels, activeIds = new Set()) {
  return rows.map(({ id, provider, name, ok, line }) => {
    const windows = toWindows(windowsById[id], levels);
    const web = webById[id] ? toWindows(webById[id].w, levels).map((w) => ({ ...w, web: true, reportedAt: webById[id].t })) : [];
    const state = ok === undefined && line === undefined ? "checking" : ok ? "ok" : SIGNIN_LINE.test(line ?? "") ? "signin" : "error";
    // A web report is the browser's own answer, so it shows even when the fetch for this account fails.
    return { id, provider, name, ok, line, icon: iconOf(provider), windows: [...(ok ? windows : []), ...web], state, ...(activeIds.has(id) ? { active: true } : {}) };
  });
}

export function createRefresher({ snapshot, fetchers, now = Date.now, onRows = () => {}, onAnswer = () => {} }) {
  const held = new Map();      // account id -> last usage answer (R2)
  const notBefore = new Map(); // account id -> time from retry-after (R4)
  const checked = new Map();   // account id -> when the last real fetch finished (the card's "Checked")
  const forgot = new Map();    // account id -> times forgotten, so a round in flight cannot re-hold an old key (R7)
  let lastFullAt = null;       // when the last full round was queued (R3)
  let lastRows = null;         // rows of the last finished round (R5)
  let queue = Promise.resolve(); // tail of the chain: one round at a time (R1)

  let fullRound = false;

  // The only step a round skips is the usage request, and only for an agent that is not due.
  // Keyed by provider because snapshot picks the fetcher by provider; the hold is keyed by account (R5).
  const gated = Object.fromEntries(
    Object.keys(fetchers).map((provider) => [provider, (cred, account) => gate(provider, account.id, cred, account)]),
  );

  async function gate(provider, id, cred, account) {
    const blocked = (notBefore.get(id) ?? 0) > now();
    const due = !blocked && (fullRound || !held.has(id));
    if (!due && held.has(id)) return held.get(id);
    const generation = forgot.get(id) ?? 0;
    const usage = await fetchers[provider](cred, account); // a throw holds nothing (R6)
    checked.set(id, now());
    try { onAnswer(account.id, usage, now()); } catch { /* history must not stop a round */ } // only a real fetch gets here (history R1)
    if ((forgot.get(id) ?? 0) === generation) {
      held.set(id, mergeGrokLastGood(provider, id, usage, held.get(id)));
      if (usage?.retryAfter !== undefined) notBefore.set(id, now() + usage.retryAfter);
      else notBefore.delete(id);
    }
    return usage;
  }

  function refresh(full) {
    if (full) lastFullAt = now();
    const round = queue.then(async () => {
      fullRound = Boolean(full);
      try {
        lastRows = await snapshot({ fetchers: gated });
        try { onRows(lastRows); } catch { /* a closed window must not stop the chain */ }
      } catch { /* leave the last rows standing; the next round asks again */ }
      return lastRows;
    });
    queue = round;
    return round;
  }

  const stale = () => lastFullAt === null || now() - lastFullAt >= REFRESH_MS;

  return {
    refresh,
    // A click while already shown: held rows, then a stale-gated round (R3).
    click() {
      const rows = lastRows;
      refresh(stale());
      return rows;
    },
    // Hidden→shown: held rows first, then a full round even when lastFullAt is seconds ago (R3).
    openFromHidden() {
      const rows = lastRows;
      refresh(true);
      return rows;
    },
    // R7: a new credential is a new answer.
    forget(id) {
      held.delete(id);
      notBefore.delete(id);
      checked.delete(id);
      forgot.set(id, (forgot.get(id) ?? 0) + 1);
    },
    rows: () => lastRows,
    checkedAt: (id) => checked.get(id) ?? null,
    notBefore: (id) => notBefore.get(id) ?? null,
    heldLine: (id) => held.get(id)?.line ?? null,
    // The latest plan windows per account (from held answers), so a page can draw bars without re-parsing.
    windows() {
      const out = {};
      for (const [id, usage] of held) if (usage?.windows) out[id] = usage.windows;
      return out;
    },
  };
}
