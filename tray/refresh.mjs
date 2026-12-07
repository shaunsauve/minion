// When the menu-bar app asks each provider for usage (docs/specs/minion-watch-refresh.md).
// No Electron here, so it runs under plain node with stub fetchers and a settable clock.
// Everything is in memory; a restart starts clean.
export const REFRESH_MS = 5 * 60_000;

export function createRefresher({ snapshot, fetchers, now = Date.now, onRows = () => {}, onAnswer = () => {} }) {
  const held = new Map();      // account id -> last usage answer (R2)
  const notBefore = new Map(); // account id -> time from retry-after (R4)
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
      forgot.set(id, (forgot.get(id) ?? 0) + 1);
    },
    rows: () => lastRows,
    // The latest plan windows per account (from held answers), so a page can draw bars without re-parsing.
    windows() {
      const out = {};
      for (const [id, usage] of held) if (usage?.windows) out[id] = usage.windows;
      return out;
    },
  };
}
