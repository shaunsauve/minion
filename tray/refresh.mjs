// When the menu-bar app asks each provider for usage (docs/specs/minion-refresh.md).
// No Electron here, so it runs under plain node with stub fetchers and a settable clock.
// Everything is in memory; a restart starts clean.
export const REFRESH_MS = 5 * 60_000;

// R1: the one level function (appearance.mjs). Strict, on the unrounded number: exactly the red line is warn, exactly the yellow line is ok.
// The lines are the operator's (Settings, Appearance; 20 and 10 by default) and arrive as `levels` {warn, bad}.
import { DEFAULTS as APPEARANCE, levelOf } from "./appearance.mjs";
import { paceMs, paceLeft } from "./sparkspan.mjs";
export { levelOf };

const SIGNIN_LINE = /^(not signed in|login expired)/i;

// The rows a popover may see (docs/specs/minion-glance.md IPC table): ids, words, numbers and times only.
// windowsById is refresher.windows(): {id: {key: [usedPercent, resetsAt]}}, converted here to % left.
// webById (E39 hub H10) is history/store.mjs newestWeb(): {id: {t, w}}, the browser's reports. They follow the fetched
// windows as their own "web " bars marked web: true with reportedAt, and are never merged into a fetched one.
const toWindows = (w, levels, now) => Object.entries(w ?? {}).map(([key, [used, reset, extra]]) => {
  const left = Math.max(0, Math.min(100, 100 - used));
  const ms = reset ? Date.parse(reset) : NaN;
  // A third element may carry {parts: {chat, build, other}}: the used percent split by product (Grok), numbers only.
  const p = extra?.parts;
  const parts = p && ["chat", "build", "other"].every((k) => Number.isFinite(p[k])) ? { chat: p.chat, build: p.build, other: p.other } : null;
  // pace: the % left an even pace would have now (operator, 2026-12-10), only when the reset and the period are known.
  const pace = paceLeft(paceMs(key), Number.isNaN(ms) ? null : ms, now);
  return { key, left, resetsAt: Number.isNaN(ms) ? null : ms, ...(pace === null ? {} : { pace }), level: levelOf(left, levels), ...(levels && levels.warn !== APPEARANCE.warn ? { warnAt: levels.warn } : {}), ...(parts ? { parts } : {}) };
});

export function glanceRows(rows, windowsById, iconOf, webById = {}, levels, now = Date.now()) {
  return rows.map(({ id, provider, name, ok, line }) => {
    const windows = toWindows(windowsById[id], levels, now);
    const web = webById[id] ? toWindows(webById[id].w, levels, now).map((w) => ({ ...w, web: true, reportedAt: webById[id].t })) : [];
    const state = ok === undefined && line === undefined ? "checking" : ok ? "ok" : SIGNIN_LINE.test(line ?? "") ? "signin" : "error";
    // A web report is the browser's own answer, so it shows even when the fetch for this account fails.
    return { id, provider, name, ok, line, icon: iconOf(provider), windows: [...(ok ? windows : []), ...web], state };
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
      held.set(id, usage);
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
    // A click: the rows held now (null before any round finished), and a round behind them.
    click() {
      const rows = lastRows;
      refresh(stale());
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
