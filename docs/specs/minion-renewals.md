# minion renewals: a calendar of the next six weeks on the Accounts page (E42)

**Amended (operator, 2026-12-10).** Grok's `included` window is the weekly shared usage pool, so the instant `parseGrok` reads from `currentPeriod.end` / `billingPeriodEnd` is the weekly usage reset, not the subscription's billing renewal. No provider supplies a renewal date: every login's renewal comes only from the operator's own entry. Everything below that mentions Grok's period end as a renewal (decided list, promises 3 and 5, R4, R5, R8, the chip, the editor note, the answer shape, the restart scenario) is superseded by this note; the weekly reset stays a reset on the hover and glance, and `parseGrok` is unchanged.

**Amended (operator, 2026-12-10, calendar cell and day popover).** *"don't try to write too much into the little calendar days. Just logo, so that multiple icons (maybe this a icon counter in the case of multiple say, claude on same day). Then hovering on the day has popup with breakdown of what is estimated, inferred, set (by user), or from Api"* This supersedes "A day cell" chips, "Height", and the chip wording above (the `renews · from Grok` / `~ estimate` words, `cycleWord`, `chipFact`).
- **Cell.** Day number, then provider logos only (15 pt): one per provider renewing that day, in `accounts.json` order, wrapping. Several logins of one provider show the logo once with a small count badge at its corner (`2`). No names and no cycle words in the cell. Rows are a uniform compact height; no stacking. A day with renewals is one `<button>` (one tab stop) named `17 Dec: Claude Max (set, monthly), Grok (from Grok API)`.
- **Popover.** Hover, focus or click on that button opens the shared popover (`attachPop` / `openUsers`, `.users-pop`, the `.utable` two-column look), header the long day (`Thu 17 Dec`), one row per login renewing that day: provider icon and account name, then the source in a subdued tabular second column. It stays while the pointer is on it or focus is inside it; Esc closes. Clicking a row (Enter or Space on it) opens the existing editor for that login; clicking the day itself does so directly when it holds one login, and moves focus to the first row when it holds several.
- **Source vocabulary** (fixed words, carried as `kind` on every day and Later entry in the answer; R8 holds, no provider data):
  | `kind` | Popover text | When |
  |---|---|---|
  | `set` | `set · monthly` / `set · yearly` | the operator's own entry |
  | `api` | `from Grok API` | the provider reported this date (Grok's billing date, the first, non-projected one) |
  | `inferred` | `inferred · monthly from Grok API` | projected from an API date by its interval (Grok's later repeats) |
  | `estimated` | `estimated · from subscription start` | Claude's guess from `subscription_created_at` (R9) |
  | `ends` | `ends · from Grok API` | a cancelled subscription's end (R10) |
- **List under the calendar** uses the same words: `Next renewal Thu 4 Mar 2027 · set · yearly`; `No renewal date set` is unchanged.

**What this is.** The design for a **Renewals** section on the Accounts page of the app window (`tray/app.html`). It shows a calendar of the next six weeks, and draws each login on the day its subscription renews. It is design only. Read it beside `docs/specs/minion-accounts.md` (an account, its id, `accounts.json`, R7 and R9) and `docs/specs/minion-glance.md` (the app window's tokens, the dashboard, its R9). **seen** means code in `tray/` read on 2026-12-09. **unverified** means nobody has tried it.

**Asked (operator, 2026-12-09).** *"I want mw in its global usage page, to show a calendar view of next few weeks and show when each account subscription is renewing, or annual renew dates is applicable"*

**Decided by pm before design** (docs/EPICS.md E42).
- "Global usage page" is the **Accounts** page. No other page spans every login.
- The operator enters a renewal date and a cycle (monthly or yearly) once per login. Claude, ChatGPT, Gemini and MiniMax report no renewal date to minion.
- ~~Grok's billing answer carries a period end shown as the renewal.~~ Withdrawn, operator, 2026-12-10: that period end is Grok's weekly pool reset, not billing. Grok is entered by the operator like every other login. No date is guessed.
- The span is 6 weeks from this week, one week per row. A login with no date is listed under the calendar as "No renewal date set", with a control to set one.
- A monthly renewal on a day the month lacks (the 31st) falls on the month's last day.

**Today.** Nothing in minion knows a renewal date. `accounts.json` records hold `id`, `provider`, `name`, `added`, and optionally `identity`, `keychainAccount` and `importedFrom` (seen: `sources.mjs` `addAccount`, `migrate`). Grok's period end reaches minion only as the reset time of its `included` window: `parseGrok` reads `currentPeriod.end` or `billingPeriodEnd` and returns `windows.included = [used, end]` (seen: `parse.mjs`). It is held in memory by the refresher (`refresher.windows()`), not on disk.

## Two partial signals (operator, 2026-12-10)
**UNVERIFIED LIVE.** Research found no provider that gives these accounts' exact renewal date with the CLI's own credentials, only two partial signals. Neither response shape has been seen from a real account; the code tolerates a missing or renamed field, treats a surprise as "no signal", and never fails a usage round (`tray/usage/signals.mjs`, tests in `signals.test.mjs`).
- **R9. Claude estimate.** `GET https://api.anthropic.com/api/oauth/profile` with the Claude OAuth bearer and `anthropic-beta: oauth-2025-04-20`. Reported: `organization.subscription_created_at` (ISO), `subscription_status`, `billing_type` (sources: clauth #182, agent-usage-bar #48). Anthropic bills monthly on the subscription anniversary, but a plan change moves the billing day, so the local day of `subscription_created_at` is only an **estimate**. Only for a Claude login with no operator entry: a monthly chip (R3) marked `~ estimate` (a word, not a colour), tooltip "Estimated from when the Claude subscription started (DATE); a plan change moves the billing day — set the real date to replace it." The editor prefills the date (monthly) and says the same; nothing is stored until the operator saves. **The operator's entry always wins.** A `subscription_status` that is not active (or trialing) shows nothing. Only `{date, source:"estimate"}` reaches the page (R8). **Weekly check (operator 2026-12-15: "renewal estimates should consider the day of the week of the weekly reset, it likely coincides").** The start instant is kept in main and compared with that login's weekly-limit reset: a whole number of weeks apart (within 2 h) means the estimate "matches the weekly reset"; otherwise "weekly reset differs" and the editor says the plan probably changed and the billing day moved to a date on the reset's weekday. The page gets only `week`, `resetDay` and `resetAt`, never the instant.
- **R10. Grok ends.** `GET https://grok.com/rest/subscriptions` with the Grok bearer. Reported: `billingPeriodEnd`, `stripe.currentPeriodEnd`, `cancelAtPeriodEnd` (source: CodexBar #5039). Only when `cancelAtPeriodEnd === true`, a chip reading `ends` (not renews) on that local day, tooltip "Grok subscription ends (cancelled)". **Amended 2026-12-10 (operator ground truth):** the operator's grok.com Settings, Billing screenshot for an ACTIVE Stripe-billed account reads "Legacy subscription · SuperGrok Plus · Next billing cycle starts on Dec 17, 2026", so Grok does expose an active plan's renewal date. When the plan is active and `cancelAtPeriodEnd` is not true, the period end (`stripe.currentPeriodEnd`, else `billingPeriodEnd`, else a `nextBillingDate` / `nextRecurring*` field; leads only, **unverified live**) is the **next renewal**: a chip reading `renews` marked `from Grok` (words, not colour) on that local day, tooltip "Grok's billing says the next cycle starts DATE". The operator's entry wins (as R9); a date past the six weeks goes to the Later list. **Amended again 2026-12-10 (operator: "so can minion notice when renewal happens and infer repetitions?"):** Grok's `billingInterval` (an enum such as `BILLING_INTERVAL_MONTHLY` / `..._YEARLY` / `..._ANNUAL`, or `month` / `year`; read case-insensitively; value **unverified live**, the log line now includes `interval`-named keys so it can be confirmed) is read, and when recognised the later renewals are projected from the Grok date by the R3 rule (monthly: same day-of-month, clamped; yearly: same month and day) across the six weeks and for the Later list. The first chip reads `renews · from Grok`; projected ones read the same and their tooltip says "Projected from Grok's billing date DATE, monthly|yearly". An unrecognised or missing interval keeps the single date, no projection. Cancelled stays one `ends` chip, never projected; the operator's entry still wins. Cancelled keeps the `ends` chip. The usage call's `config.currentPeriod.end` is the weekly usage-pool reset and is never a renewal. Each fetch logs one line, `grok-subscription-shape: {"keys":[...],"values":{...}}` (key names; values only of date/status/plan-like keys that are a boolean, number, ISO date or short plain word; no ids, emails, customers, cards, prices), or `grok-subscription-shape: http STATUS` on failure, to the main-process log. Otherwise nothing. An object, an array, or `{subscriptions:[...]}` are all read; anything else is no signal. It does not change Grok's "No renewal date set" line.
- **R11. Cadence.** Each is asked at most once per 24 h per account, only on the normal refresh path (inside the Claude and Grok fetchers), cached in memory (a restart asks again), and a failed ask is retried after an hour. The token is used for the one request and never kept.

## The promises
1. The Accounts page shows the next six weeks as a calendar. Each login that renews in that span appears on its renewal day, with its provider icon, its name, and whether it renews monthly or yearly.
2. The operator sets a login's renewal date and cycle once. minion works out every later renewal from it. A yearly plan appears only in the week it renews.
3. ~~A Grok login shows Grok's reported period end.~~ Withdrawn (operator, 2026-12-10): Grok's reported period end is its weekly pool reset. A Grok login has a renewal only from the operator's entry.
4. Every login can be reached from the Renewals section: it is either on the calendar, or listed under it with its next date or with "No renewal date set". Each has the control to set, change or clear its date.
5. A renewal date is never guessed. A login with no entry has no day on the calendar.

## Rules that must always hold
- **R1. A renewal date is a local calendar day.** It is stored as `YYYY-MM-DD` with no time and no zone. It is parsed by its parts (`new Date(y, m − 1, d)`), never with `new Date("YYYY-MM-DD")`, which reads the string as UTC midnight and puts the day one earlier west of Greenwich. "Today" is the Mac's local date.
- **R2. Days are counted by the calendar, never by adding 24 hours.** The span, the week rows and each projection step use year, month and day arithmetic. A day across a DST change is 23 or 25 hours long, and adding 86 400 000 ms would land on the wrong day.
- **R3. Projection always starts from the stored date, never from the previous renewal.** For a stored day `d`, a monthly renewal falls in each month on `min(d, last day of that month)`. So 31 Jan gives 28 Feb (29 in a leap year), then 31 Mar. It does not drift to the 28th for good. A yearly renewal falls on the stored month and day each year, and 29 Feb falls on 28 Feb in a year without one. Only renewals on or after the stored date are drawn.
- **R4. (Withdrawn, operator, 2026-12-10.)** There is no Grok date to override: Grok's period end is its weekly pool reset, so only the operator's entry draws a chip.
- **R5. (Withdrawn, operator, 2026-12-10.)** Grok's period end is no renewal and is never drawn on the calendar; there is no `from Grok` cycle.
- **R6. The entry lives on the account's record and goes with it.** It is a field of that account in `accounts.json` (see Where the date is stored), keyed by the account's id (accounts R3). A rename keeps it. Remove deletes it with the record (accounts R7). Nothing else stores it.
- **R7. Only a valid entry is saved.** The date is a real calendar day (no 30 Feb) with a year from 2000 to 2099. The cycle is `monthly` or `yearly`. Both are required. Main checks again before writing, whatever the page sent, and refuses with a sentence the page shows. A date in the past is allowed, because it is the day the plan last renewed, and R3 projects it forward.
- **R8. A page gets dates, cycles and fixed words only.** The renewal answer carries ids, names, providers, `YYYY-MM-DD` days, and `monthly` / `yearly`. It carries nothing from any provider's usage answer (accounts R9, amended below).

## Where the date is stored
**A field on each account in `accounts.json`:**
```json
{ "id": "k3f9a2c1", "provider": "claude", "name": "Claude Max", "added": "2026-12-06T…Z",
  "renewal": { "date": "2026-10-31", "cycle": "monthly" } }
```
No `renewal` means no entry. Clearing deletes the field. `version` stays 2: the field is optional, `readAccounts` passes unknown fields through, and every `writeAccounts` caller writes the records it read, so an older build that renames an account keeps the field (seen: `renameAccount`, `removeAccount`, and the import writes in `skipImport` and `importLogins`).

**Why not a separate file.** The date belongs to one account, and the account file already gives it what it needs: one id, one atomic write (`tmp` then `rename`), mode 0600, and removal with the record. A separate `renewals.json` keyed by id would need its own write, its own cleanup on remove, and would leave orphans if a remove crashed between the two files. The value is not a secret, so it does not need the keychain.

## The calendar
**Place.** A `<section>` titled **Renewals** on the Accounts page, under the add form and its error line. The Accounts view becomes scrollable (`overflow-y: auto`), because the section is about 330 pt tall and the window's minimum is 440 × 420. The section is hidden when there are no accounts; the existing "No accounts yet" line covers that.

**Span.** Six rows of seven days. The first row starts on the **Monday** of the week holding today, so the span is 42 days. On 2026-12-09 (a Wednesday) it runs from Mon 7 Dec 2026 to Sun 17 Jan 2027. A header row names the days `Mon … Sun`, 10 pt `--text-2`.

**A day cell.**
| Part | Spec |
|---|---|
| Day number | 11/14, tabular figures, top left. The first cell and each 1st of a month show the month too (`7 Dec`, `1 Jan`). |
| Today | The day number sits in an accent-filled circle, and the cell's accessible name adds `today`. |
| Past days in the first row | Number and chips in `--text-2` at 60% opacity. A renewal there already happened this week, and is still drawn. |
| Renewal chips | One per renewal that day, stacked, in `accounts.json` order. Each chip is two lines, 2 pt padding, radius 4, `--tile` fill: line 1 is the provider icon (12 pt, `currentColor`) then the name, 10/13 medium, with an ellipsis; line 2 is the cycle, 9/11, `--text-2`: `monthly` or `yearly`. |
| Height | A row is as tall as its fullest day, at least 36 pt. No chip is ever hidden behind "+n more". |

Each chip is a `<button>`. Its accessible name and tooltip are the whole fact: `Claude Max renews monthly on Thu 31 Dec`. A click opens the editor for that login. Colour is never the meaning: cycle is a word, not a tint.

**Under the calendar.** One list of every login that has no chip in the span, in `accounts.json` order, each with its icon and name and a `Set…` or `Edit…` button:
- `No renewal date set`, for a login with no entry;
- `Next renewal Thu 4 Mar 2027 · yearly`, for a login whose next renewal falls after the span (a yearly plan, or an entry whose stored date is still ahead).

**Empty states.**
- Every login lacks a date: the grid still draws, with today marked, and one line over it in `--text-2`: `No renewal dates yet. Set them below.`
- Dates exist but none falls in the span: the grid draws, with `No renewals in the next 6 weeks.`
- No accounts: no section.

**When it redraws.** On open and on `app-changed`, and when the window regains focus (`app-focus`). The page also sets one timer for the next local midnight, so a window left open moves "today" and the span without a reload (R1).

## The set-date control
**Where.** In the Renewals section only: a chip's click, or `Set…` / `Edit…` on the list under the calendar. It opens an inline editor in place of the list, titled `Renewal for Claude Max`. The Accounts rows and the dashboard do not change (see Proposed, not built).

**What it holds.**
- **Date**: `<input type="date">`, prefilled with the entry, or empty.
- **Cycle**: two radio buttons, `Monthly` and `Yearly`, with neither chosen when there is no entry.
- **Save**, **Cancel**, and **Clear date** when an entry exists.
- No Grok note: Grok's editor is the same as every other login's (operator, 2026-12-10; Grok's period end is its weekly pool reset).

**Validation (R7).** Save stays disabled until both fields are filled. Main checks the date and cycle again. A refusal comes back as `error` and shows under the editor, the same way `addErr` shows a refused name: `That date does not exist.`, `Choose a year from 2000 to 2099.`, `Choose monthly or yearly.` Esc is Cancel.

## How the answer is built
Main builds it, the page only draws it. `renewals(accounts, today)` in a new pure module returns:
```js
{ from: "2026-12-07", to: "2027-01-17", today: "2026-12-09",
  days: { "2026-12-31": [{ id, provider, name, cycle: "monthly" | "yearly" }] },
  later: [{ id, provider, name, next: "2027-03-04", cycle: "yearly" }],
  unset: [{ id, provider, name }] }
```
There is no Grok input (removed 2026-12-10). The module is plain Node with no Electron, so it can be tested with a fixed `today` and `TZ`.

## Scenarios
- **Good: a monthly plan on the 31st.** Claude Max has `2026-10-31`, monthly. On 9 Dec the span holds one chip, on Thu 31 Dec, `monthly`. In February its chip is on Sun 28 Feb 2027, and in March on Wed 31 Mar (R3).
- **Good: a yearly plan.** ChatGPT has `2025-12-20`, yearly. A chip sits on Sun 20 Dec 2026. A second ChatGPT login has `2026-03-04`, yearly, so it has no chip and is listed under the calendar as `Next renewal Thu 4 Mar 2027 · yearly`.
- **Withdrawn (2026-12-10): Grok with no entry.** A Grok login with no entry is listed as `No renewal date set`, like any other.
- **Good: the operator overrides Grok.** They set Grok to `2026-12-05`, monthly. The chip moves to Tue 5 Jan, reading `monthly`. 
- **Good: a new login.** MiniMax was just added. It appears under the calendar as `No renewal date set` with `Set…`.
- **Bad: an impossible date.** The page sends `2027-02-30` (a hand-built call; the date input will not offer it). Main refuses, nothing is written, and the editor shows `That date does not exist.`
- **Bad: UTC parsing.** An entry `2026-12-16` read with `new Date("2026-12-16")` in Toronto becomes 15 Dec 19:00, and the chip lands on the 15th. R1 forbids it, and the test below catches it.
- **Bad: the clock passes midnight with the window open.** The midnight timer redraws, today's circle moves, and on a Monday a new row joins the bottom while the top row leaves.
- **Withdrawn (2026-12-10): minion restarts.** Nothing about renewals depends on a Grok answer, so a restart changes nothing.
- **Bad: the account is removed.** Its `renewal` goes with the record (R6), and its chip goes on the next redraw.

**The test that fails today.** In `TZ=America/Toronto` with today `2026-12-09`: (a) `renewals([{ …, renewal: { date: "2026-10-31", cycle: "monthly" } }], today)` puts the account on `2026-12-31` and the span is `2026-12-07`–`2027-01-17`; (b) with today `2027-02-10`, a stored `2026-01-31` falls on `2027-02-28` and then `2027-03-31` (R3); (c) a stored `2026-12-16` lands on `2026-12-16`, not the 15th (R1); (d) a Grok login with no entry is in `unset` and never on the calendar (amended 2026-12-10); (e) `setRenewal(id, "2027-02-30", "monthly")` throws a refusal and `accounts.json` is unchanged, and `renameAccount` after a good `setRenewal` keeps `renewal` (R6, R7). Today none of these functions exist.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| The date is a field on the account in `accounts.json` | One id, one atomic write, removed with the record (R6) | A separate `renewals.json`, which can orphan entries and needs its own cleanup |
| The operator's entry beats Grok's period end | The operator set it on purpose. Grok's end is its credit pool's period, and that it equals the subscription's billing date is unverified (a yearly plan may still reset credits monthly). | Grok always wins, which would hide a yearly renewal behind a monthly credit reset |
| Grok's date is drawn once, not projected | Grok gives no cycle, and the epic says no date is guessed | Treating it as monthly |
| Stored date plus cycle, projected from the stored date | One entry for the life of the plan, and the day-31 rule cannot drift | Storing the next renewal only, which the operator would have to update after each one |
| A past date is allowed | It is the day the plan last renewed, which is what a billing page shows | Future dates only, which makes the operator do the projection |
| Weeks start on Monday | ISO weeks, and one fixed rule for tests | The locale's first day, which needs `Intl.Locale` week info and a second code path |
| The control lives in the Renewals section only | Every login is reachable there (promise 4), and the Accounts rows stay as they are | A control on each Accounts row and on the dashboard, which is two places to keep in step |
| Main computes the calendar; the page draws it | The projection runs in plain Node and is tested without Electron, like E41's trend | Projecting in the page, where it cannot be unit-tested |
| No "+n more" in a cell | The point is to see every bill; rows grow instead | A capped cell with an overflow link |

## Rules this amends
- **Accounts R9** gains one sentence: *"A login's renewal date and cycle, and Grok's billing period end as a time, may also reach a page (E42, `docs/specs/minion-renewals.md` R8)."* Glance R9 follows it. This spec does not edit either file.

## What changes, by file
The desktop icebox was searched for renewal, calendar, subscription and month-end code (`rg -i` over `icebox/`). The one hit is a Python test helper in `icebox/tests/test-server-schedule.sh`, so nothing is reused.
- **`tray/usage/renewals.mjs` (new).** Pure, no Electron. `parseDay`, `addDays` (calendar arithmetic, R2), `occurrences(renewal, from, to)` (R3), `checkRenewal(date, cycle)` (R7, throws a refusal), `spanOf(today)` (Monday start, 42 days), and `renewals(accounts, today)` building the answer above.
- **`tray/usage/renewals.test.mjs` (new).** The test that fails today, run under `TZ=America/Toronto`.
- **`tray/usage/sources.mjs`.** New `setRenewal(id, date, cycle)` and `clearRenewal(id)`: read, `checkRenewal`, set or delete `account.renewal`, `writeAccounts` (R6, R7). `readAccounts`, `renameAccount` and `removeAccount` are unchanged.
- **`tray/usage/parse.mjs`.** Unchanged. `windows.included[1]` stays Grok's weekly reset for the hover and glance; renewals no longer read it.
- **`tray/usage/fetch-usage.mjs`.** Unchanged.
- **`tray/main.mjs`.** New `ipcMain.handle("app-renewals")` → `renewals(readAccounts(), today)`. New `app-set-renewal(id, date, cycle)` and `app-clear-renewal(id)`, through `mutate`-style error handling, answering with a fresh renewal answer plus `error`. (The Grok-driven `app-changed` after a round was removed 2026-12-10.)
- **`tray/app-preload.cjs`.** Adds `renewals()`, `setRenewal(id, date, cycle)` and `clearRenewal(id)`.
- **`tray/app.html`.** The Renewals section in `#accountsView` (grid, chips, the list under it, empty lines), the inline editor, the midnight timer, the redraw on `onChanged` and `onFocus`, and `overflow-y: auto` on the Accounts view. It reuses `--tile`, `--sep`, `--text-2` and the provider icons from `app-icons`.
- **`docs/specs/minion-accounts.md`.** The R9 sentence above (owner: whoever holds that spec).

## Proposed, not built
Promote any of these only on the operator's say-so.
- Prices, or a total spend per renewal.
- Reminders or notifications.
- Reading renewal dates from a provider's web billing page.
- A renewal on the glance or the hover card.
- From this design's own choices: a set-date control on each Accounts row or on the account dashboard · weeks starting on the locale's first day · a list view of the six weeks' renewals in date order.
