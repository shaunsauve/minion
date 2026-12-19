# How the minion usage refresh behaves (E33.5)

**What this is.** The rules for when the menu-bar app asks each provider for usage, so the glance
shows a number at most about five minutes old without sending extra requests to an endpoint that
rate-limits. Design only. Read beside `docs/specs/desktop-agent-login.md`, whose part 4 promise it keeps.

*Amendment 2026-12-18 (T-GLANCE-LIVE-OPEN, operator: "this should update live, even while the popover is open").* The glance is the live remaining-quota surface. Closing and reopening to see a new % is the old click-to-fetch world E33.5 retired. In-use already ticks while open (10 s, glance R12); usage numbers must also move while the operator is looking, at the 5-minute API cadence (not faster — Claude 429). Product (pm, 2026-12-18): hidden→shown is always one full usage round after painting held rows (operator 2026-12-13: *"show the last results first, and then do a refresh shortly after open"*); while shown, 5-minute ticks continue and every finished round is sent; send uses `glanceShown`, not `isVisible()`; rapid tray clicks **while already shown** stay stale-gated; no 10 s usage polls. Grok week-only ⚠ 12% is glance R1/R2, not this (do not invent a 5h bar). J2 S7 already says an open glance redraws — journey-owned, not edited here.

*Pointer (T-LIVE-EVENTS, 2026-12-18).* Working-now, in-use green, Activity working/idle, display wake, and the probe clocks are `docs/specs/minion-live.md`. This file stays plan remaining. Do not add a third in-use cadence here or in R12.

**Today.** Every click calls `snapshot()`, which sends one usage request per registered agent
(`tray/main.mjs`, the `glance` handler). `glance.html` asks once when it loads and
again on `glance-open`, so the first click can send two rounds. Nothing runs between clicks.

## The promises

1. While the app runs, every registered agent's usage is requested every 5 minutes, and an open glance redraws with the result (T-GLANCE-LIVE-OPEN: while it stays open, too — every finished round is sent while `glanceShown`).
2. A **click while already shown** answers at once with the rows already held. It sends a request only for an agent that has no answer held, or when the last full round started 5 or more minutes ago. A **hidden→shown** open also answers at once with held rows, then one full round (same as start and the 5-minute tick), even when the last full round was seconds ago.
3. An agent just signed in, or a MiniMax key just saved, still appears on the next click (login spec, part 4).
4. When a provider says `retry-after`, no request goes to it before that time.

## The rules that must always hold

- **R1 — One round at a time.** Every round, whatever triggered it, is chained after the previous one on a single promise. Two rounds never overlap. A second trigger waits; it is not dropped.
- **R2 — Only the network answer is held.** Every round re-reads registration and logins (plans.json, the CLI files, the keychain), so a sign-in, an expiry or a removed key shows on the next click. The usage request is the only step skipped, and it is skipped only for an agent that is not due (R3).
- **R3 — Who is due.** In a *full* round, every registered agent is due. A full round runs at start, every 5 minutes, and on a **hidden→shown** transition of the glance (the tray click that opens it, or any other path that shows a hidden popover). A click **while the glance is already shown** is not that transition: it is a *click* round, full only when the last full round started 5 or more minutes ago by the wall clock; otherwise only registered agents with nothing held are due.
- **R4 — retry-after is honoured.** An answer that carries `retry-after` holds that agent back until then. No trigger, full or click, requests it earlier. Its held answer is the `HTTP 429` answer: `held` keeps it (the last good answer is overwritten, so its numbers are gone from `windows()`), and the glance row is an error row carrying the line `HTTP 429`; the card adds `held until <time> (HTTP 429)` from `notBefore` and `heldLine`, while `checkedAt` stays the time of the last real fetch. (amended 2026-12-09, T-SPEC-HELD-429)
- **R5 — What the glance shows.** On hidden→shown, paint the last rows at once (the page invokes `rows()`), or `Checking usage…` when no round has finished yet. Every finished round is sent to the glance while `glanceShown` is true. `glanceShown` is set in `showGlance` and cleared on hide. The send gate is that flag, not `BrowserWindow.isVisible()`. Hidden or closed is never written. Cadence is `REFRESH_MS` (5 minutes). There is no usage API poll at 10 s; working-now / in-use is `docs/specs/minion-live.md`, not a usage fetch.
- **R6 — A request that threw holds nothing.** No response (for example the network is down after a wake) leaves the agent with nothing held, so the next click asks again. An HTTP error is an answer, and it is held.
- **R7 — Saving a MiniMax key forgets MiniMax's held answer and hold-back.** A new key is a new credential, so the next click asks with it.
- **R8 — Grok last-good week remaining when billing is down and Bot shares the allowance (T-GROK-BARS).** This is not T9 and does not change R4. A Grok answer that is `ok: true` with **no windows** because Bot is unified (`Grok Bot shares this allowance`) and billing failed (`· billing unavailable`) is not a new measurement of the week meter. `gate` must not let that empty `windows` object replace last-good `included`: first this process's `held`, else the newest **fetched** `plan-` sample for that account with `w.included` (`tray/history/store.mjs` `plan-YYYY-MM.jsonl` under `historyDir()`, same tree as `newestWeb`; skip `err`, `src: "web"`, lines with no `included`; not `query()`). The line may mention billing. **No stored `included`** (never used, or history empty of that key) keeps empty windows (caption only; no invented %). A `just run` whose first fetch is empty-ok still shows the week bar when history has `included`. MiniMax and Claude, and any `ok: false` / 429, still overwrite as today (R4). E41 `state: "held"`, clock, `held · 14m old`, and hollow points stay T-E41-BUILD. History still records the real fetch (`onAnswer` before the merge); do not write last-good as a fake sample.

**State this adds, and why each piece exists** (all in memory, in `main.mjs`; a restart starts clean):

| Name | Holds | Why |
|---|---|---|
| `held` | agent id → last usage answer | a click can answer without a request (R2) |
| `notBefore` | agent id → time from `retry-after` | R4 |
| `lastFullAt` | when the last full round started | a click after sleep starts a full round (R3); hidden→shown ignores this age |
| `lastRows` | the rows of the last finished round | a click / open draws at once (R5) |
| `queue` | the tail of the promise chain | R1 |
| `glanceShown` | true from `showGlance` until hide (`main.mjs`, not the refresher) | R5 send gate; not `isVisible()` |

## Scenarios

- **Sign in, then click within 5 minutes.** Claude's row read "Login on this Mac is expired". That came from a local check, so nothing was held. After `claude` sign-in, the click round finds Claude registered with nothing held, so Claude is due. The click shows the old rows, then redraws with Claude's usage. A saved MiniMax key works the same way through R7.
- **Claude answers 429, `retry-after: 202`, at 12:00:00.** The row is an error row with the `HTTP 429` line, and the card reads `Last checked 12:00 · held until 12:03 (HTTP 429)` (amended 2026-12-09, T-SPEC-HELD-429). Clicks until 12:03:22 send nothing to Claude. The 12:05 round asks again. If `retry-after` were 600, the 12:05 round would skip Claude and the 12:10 round would ask. No retry loop.
- **The laptop sleeps an hour, then wakes.** The timer is not trusted to fire promptly after sleep, so nothing depends on it. The first click sees `lastFullAt` is an hour old. It draws the hour-old rows at once, starts a full round, and redraws when that round lands. If Wi-Fi is not up yet, those requests throw, nothing is held (R6), and the next click asks again.
- **Two clicks 1 s apart while already shown.** The first click draws held rows and queues a stale-gated click round. The second waits behind it (R1). When the second round runs, nothing is due, so each agent gets at most one request across both clicks. The same covers `glance.html`'s double ask on first load. This is **not** hidden→shown: both clicks happen with the popover already up.
- **Good: open within 5 minutes of the last full round (T-GLANCE-LIVE-OPEN).** Held rows paint first. Hidden→shown still starts one full round. Each agent is requested once for that open. Today `click()` is `refresh(stale())`, so this open is a no-op.
- **Good: open glance, wait through one 5-minute tick (T-GLANCE-LIVE-OPEN).** The timer still fires `refresh(true)` while shown (`REFRESH_MS`). When that round finishes, bars and % replace in place. The operator does not close and reopen.
- **Good: show, then the next `onRows`, even if `isVisible()` is false (T-GLANCE-LIVE-OPEN).** `glanceShown` is true. The finished round is IPC'd. A macOS frameless alwaysOnTop popover that looks open must not skip the send.
- **Bad: hide, then a finished round (T-GLANCE-LIVE-OPEN).** `glanceShown` is false. No `glance-rows` IPC. Hidden still never written.
- **Bad: a 10 s usage poll (T-GLANCE-LIVE-OPEN).** Not this task. Activity/in-use stays 10 s while open (glance R12). Usage stays 5 minutes.
- **Bad: a click during a slow 5-minute round.** The click draws held rows. Its round waits on the chain, and by then the full round has held every answer, so it sends nothing. The open glance redraws when the full round finishes.
- **Good: Grok last-good `included`, then unified + billing down (T-GROK-BARS).** Round 1 holds `included` 1% used. Round 2 `combineGrok` is empty ok with `Grok Bot shares this allowance · billing unavailable`. `windows()` still has `included`. Glance draws the week remaining bar (plain fill). Not an error row. MiniMax on the same round is unchanged.
- **Good: `just run`, first Grok answer empty-ok, history has `included` (T-GROK-BARS).** `held` is empty. Newest fetched `plan-` line for that account has `w.included`. Glance draws that week remaining bar. Caption may mention billing.
- **Good: first Grok answer empty-ok, no stored `included` (T-GROK-BARS).** `windows()` has no `included`. Glance noline with that caption. No invented %.
- **Bad: not R4.** Claude or MiniMax 429 still overwrites last-good and the row is `HTTP 429` (R4 / T-SPEC-HELD-429). This slice does not keep last-good bars for HTTP errors.

## The smallest build

1. **`tray/usage/fetch-usage.mjs`.** `getJson` returns `retryAfter` in milliseconds beside `error` when the response carries `retry-after`, as seconds or an HTTP date. Each fetcher already returns `got` on error, so the value passes through. Export `FETCHERS`.
2. **`tray/main.mjs`.** Add one `refresh(full)` that appends to `queue` and calls `snapshot({ fetchers })`. The `fetchers` it passes wrap `FETCHERS`: a due agent is requested and its answer held, with `notBefore` set from `retryAfter`; any other agent returns its held answer. Call `refresh(true)` in `whenReady` and from `setInterval(..., 5 * 60_000)`. The `glance` handler returns `lastRows` and starts `refresh(stale)` **only for a click while already shown**. Each finished round sends the rows while `glanceShown`. The MiniMax save handler deletes `held.minimax` and `notBefore.minimax`.
3. **`glance-preload.cjs` and `glance.html`.** Add one listener for pushed rows that calls the existing `draw`. When `rows()` returns nothing, show `Checking usage…` and wait for the push. First paint on open is still that invoke of held rows.

**Smallest build (T-GLANCE-LIVE-OPEN).** No new F#. Keeps E33.5 / promise 1 and R5.

1. **Hidden→shown seam on the refresher (R3).** Today `click()` is `return lastRows; refresh(stale())`. Keep that for already-shown clicks. Add `openFromHidden()` that returns `lastRows` then `refresh(true)`. `showGlance` calls it only on the hidden→shown edge (`glanceShown` was false). Do not also let the invoke's `click()` queue a second full: after `refresh(true)` is queued, `lastFullAt` is now, so a following `click()` is a no-op. Two fulls on one open is a miss.
2. **`glanceShown` send gate (R5).** Set in `showGlance`, clear on hide (`glance.on("hide")`). `sendGlance` (`tray/main.mjs`) sends only when the popover exists, is not destroyed, **and** `glanceShown` — not `isVisible()`. Extract `shouldSendGlance({ shown, destroyed })` so the gate is testable under `node`. Hidden/closed still never written.
3. **`glance.html` comment.** `open()` ~367–368 claims main keeps pushing rows while the popover is hidden. That is a lie against today's `sendGlance`. Coder fixes the comment when touching that file; this spec does not edit `glance.html`.

`snapshot()` needs no change: its `opts.fetchers` seam carries the gate.

**The test that fails today.** Drive `snapshot` through `refresh` with stub fetchers that count calls and a clock you can set. (a) Two click rounds 1 s apart make at most one call per agent; today they make two. (b) After a stub 429 with `retryAfter` 202 000, no round within 202 s calls Claude; today every click does. (c) A click round with `lastFullAt` an hour old calls every registered agent.

**The test that fails today (T-GLANCE-LIVE-OPEN).** `node --test tray/refresh.test.mjs` (new file; no Electron, no tray suite). Fake clock, stub fetchers that count calls. After `refresh(true)` at t=0 (one call per agent):

- **R3 half — red today.** At t=1 s, `click()` adds 0 calls (already-shown, stale-gated; keep). At t=1 s, `openFromHidden()` (what `showGlance` calls on the edge) adds 1 call per agent. Today the open path is `click()` → `refresh(stale())` and `openFromHidden` does not exist, so the test is red until that seam is a full round. Two `click()` 1 s apart (already shown) still ≤1 request per agent across both.
- **Send-flag half — red today.** `shouldSendGlance({ shown: true, destroyed: false })` is true (a `visible: false` argument, if passed, is ignored). `shouldSendGlance({ shown: false, destroyed: false })` is false even if `visible: true`. Today `sendGlance` keys off `isVisible()` and the helper does not exist, so the test cannot import it or it still consults `visible`.

Expected: command exits non-zero today (missing seam / helper, or hidden→shown does not fetch). After the coder lands the seam, the helper, and wires `showGlance` / hide / `sendGlance`, the same command is green. Do not launch Electron to prove R3 or the send flag.

## Where the code differs (T-GLANCE-LIVE-OPEN)

Promise 1 and R5 already said an open glance redraws when a round finishes. Smallest build (E33.5): "Each finished round sends the rows to a visible glance." The operator's 2026-12-18 glance was a snapshot until close/reopen.

- `tray/refresh.mjs` `click()` returns `lastRows` then `refresh(stale())`. `stale()` is `lastFullAt` null or ≥ `REFRESH_MS`.
- `tray/usage/glance-tab.mjs` `click()` = held + that stale-gated round. Comment: "The popover opening: answer with what is held and queue a round behind it."
- `ipcMain.handle("glance")` → `usageTab.click()`.
- `showGlance` (`tray/main.mjs` ~426–434): show, focus, send `glance-open`, `checkActivity(true)`. Does not force `refresh(true)`. Does not set `glanceShown`.
- `sendGlance` (~226–228) is `if (glance && !glance.isDestroyed() && glance.isVisible())`. `onRows` → `usageTab.push` → `send("glance-rows", …)` no-ops when not visible.
- `glance.html` `open()` ~362–371: paint, invoke `rows()`, then `onRows(drawRows)` at ~508. Comment at 367–368 claims "main keeps pushing them while the popover is hidden" — **that is a lie** against `sendGlance`. Spec names it; coder fixes the comment; this spec does not edit `glance.html`.
- Hide: `glance.on("hide")` (~271) hides the card and tells plugins; it does not clear a shown flag (there is none).
- 5-minute `setInterval(() => refresher.refresh(true), REFRESH_MS)` already runs while shown. The miss is (1) open within 5 min does not fetch, (2) a finished round may not IPC if `isVisible()` is false.
- 10 s `setInterval` is `checkActivity` only (glance R12). Do not point it at usage fetchers.

**The test that fails today (T-GROK-BARS).** Named in `docs/specs/minion-glance.md`: `tray/usage/accounts.test.mjs` — last-good `included` survives a later `combineGrok` empty-ok (`Grok Bot shares this allowance · billing unavailable`); after a stored `plan-` `included`, a **new process** whose first Grok answer is empty-ok still has that week bar; no stored `included` invents no percent; a 429 still overwrites (R4).

## Decisions

| Decision | Why | The alternative |
|---|---|---|
| Hidden→shown is always a full round; click while already shown stays stale-gated (T-GLANCE-LIVE-OPEN, pm 2026-12-18) | Operator 2026-12-13: show last results first, then refresh shortly after open. Today's `click()` → `refresh(stale())` makes an open within 5 min a no-op. | Keep stale-gated open (the live miss); or fetch on every tray click while shown (Claude 429) |
| Send on `glanceShown`, not `isVisible()` (T-GLANCE-LIVE-OPEN, pm 2026-12-18) | A macOS frameless alwaysOnTop popover can look open and still skip IPC. Live-updates pattern: the glance consumes the payload, so push (`glance-rows`) is the right branch; the provider poll stays 5 min. | Trust `isVisible()`; or 10 s usage polls |
| A click shows held rows, not a fresh request | clicks were the multiplier on Claude's limit; the operator asked for an intermittent refresh | fetch on click: every glance spends Claude's few requests |
| Gate only the request; re-read logins every round | keeps login spec part 4 with no new wiring, and local reads cost no quota | hold whole rows: a fresh sign-in stays "expired" for up to 5 minutes |
| On 429, the held answer is the 429 answer, so the row shows the `HTTP 429` line instead of the last good number; the card's `Checked` and `held until` times say how old everything is (amended 2026-12-09, T-SPEC-HELD-429) | with no "last updated" time, an old number would read as current | keep the last good number: it looks live and is not |
| Empty-ok Grok (unified + billing down) keeps last-good `included` from `held` or plan history; a 429 still overwrites (T-GROK-BARS) | The empty-ok is a successful Bot half, not an HTTP error row. In-process `held` is empty after `just run`. `plan-*.jsonl` already has the last fetched `included`. Treating every HTTP error as last-good bars is T9, not this slice. | Keep only this process (does not change the screenshot); overwrite like R4; or full T9 |
| Wall-clock age check on click, not a wake event | covers sleep and any missed tick with one comparison, and asks when the user looks, when the network is likelier up | `powerMonitor` `resume`: fires before Wi-Fi returns, and its errors would stand for 5 minutes |
| Chain rounds, do not join or drop them | a dropped timer tick would leave rows 10 minutes old; a chained no-op round costs nothing | join the running round: a click round could swallow a tick |
| Hold-back lives in memory only | a restart is rare and the next round's 429 restores it | persist it: a file for a 3-minute window |

## Proposed, not built

Promote any of these only on the operator's say-so: a Quit item on the icon menu · forgetting/unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch · a manual refresh button · a "last updated" time.
