# minion renewals: a calendar of the next six weeks on the Accounts page (E42)

**What this is.** The design for a **Renewals** section on the Accounts page of the app window (`tray/app.html`). It shows a calendar of the next six weeks, and draws each login on the day its subscription renews. It is design only. Read it beside `docs/specs/minion-accounts.md` (an account, its id, `accounts.json`, R7 and R9) and `docs/specs/minion-glance.md` (the app window's tokens, the dashboard, its R9). **seen** means code in `tray/` read on 2026-12-09. **unverified** means nobody has tried it.

**Asked (operator, 2026-12-09).** *"I want mw in its global usage page, to show a calendar view of next few weeks and show when each account subscription is renewing, or annual renew dates is applicable"*

**Decided by pm before design** (docs/EPICS.md E42).
- "Global usage page" is the **Accounts** page. No other page spans every login.
- The operator enters a renewal date and a cycle (monthly or yearly) once per login. Claude, ChatGPT, Gemini and MiniMax report no renewal date to minion.
- Grok's billing answer carries a period end. Where it is present it is shown, and the operator's entry is not required for that login. No date is guessed.
- The span is 6 weeks from this week, one week per row. A login with no date is listed under the calendar as "No renewal date set", with a control to set one.
- A monthly renewal on a day the month lacks (the 31st) falls on the month's last day.

**Today.** Nothing in minion knows a renewal date. `accounts.json` records hold `id`, `provider`, `name`, `added`, and optionally `identity`, `keychainAccount` and `importedFrom` (seen: `sources.mjs` `addAccount`, `migrate`). Grok's period end reaches minion only as the reset time of its `included` window: `parseGrok` reads `currentPeriod.end` or `billingPeriodEnd` and returns `windows.included = [used, end]` (seen: `parse.mjs`). It is held in memory by the refresher (`refresher.windows()`), not on disk.

## The promises
1. The Accounts page shows the next six weeks as a calendar. Each login that renews in that span appears on its renewal day, with its provider icon, its name, and whether it renews monthly or yearly.
2. The operator sets a login's renewal date and cycle once. minion works out every later renewal from it. A yearly plan appears only in the week it renews.
3. A Grok login with no date of its own shows the period end Grok reported, marked as coming from Grok.
4. Every login can be reached from the Renewals section: it is either on the calendar, or listed under it with its next date or with "No renewal date set". Each has the control to set, change or clear its date.
5. A renewal date is never guessed. A login with no entry and no Grok date has no day on the calendar.

## Rules that must always hold
- **R1. A renewal date is a local calendar day.** It is stored as `YYYY-MM-DD` with no time and no zone. It is parsed by its parts (`new Date(y, m − 1, d)`), never with `new Date("YYYY-MM-DD")`, which reads the string as UTC midnight and puts the day one earlier west of Greenwich. "Today" is the Mac's local date.
- **R2. Days are counted by the calendar, never by adding 24 hours.** The span, the week rows and each projection step use year, month and day arithmetic. A day across a DST change is 23 or 25 hours long, and adding 86 400 000 ms would land on the wrong day.
- **R3. Projection always starts from the stored date, never from the previous renewal.** For a stored day `d`, a monthly renewal falls in each month on `min(d, last day of that month)`. So 31 Jan gives 28 Feb (29 in a leap year), then 31 Mar. It does not drift to the 28th for good. A yearly renewal falls on the stored month and day each year, and 29 Feb falls on 28 Feb in a year without one. Only renewals on or after the stored date are drawn.
- **R4. The operator's entry wins over Grok's.** When a Grok login has an entry, the calendar draws the entry and not Grok's period end. Grok's date is used only when the login has no entry.
- **R5. Grok's date is shown as Grok's.** It is drawn once, on the local calendar day of the reported instant (R1), with `from Grok` in place of a cycle. It is never projected forward: Grok gives no cycle, so the next period end comes from Grok's next answer. A reported end before today, or one that does not parse, counts as no date.
- **R6. The entry lives on the account's record and goes with it.** It is a field of that account in `accounts.json` (see Where the date is stored), keyed by the account's id (accounts R3). A rename keeps it. Remove deletes it with the record (accounts R7). Nothing else stores it.
- **R7. Only a valid entry is saved.** The date is a real calendar day (no 30 Feb) with a year from 2000 to 2099. The cycle is `monthly` or `yearly`. Both are required. Main checks again before writing, whatever the page sent, and refuses with a sentence the page shows. A date in the past is allowed, because it is the day the plan last renewed, and R3 projects it forward.
- **R8. A page gets dates, cycles and fixed words only.** The renewal answer carries ids, names, providers, `YYYY-MM-DD` days, `monthly` / `yearly` / `grok`, and Grok's period end as epoch ms. It carries nothing else from the Grok answer (accounts R9, amended below).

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
| Renewal chips | One per renewal that day, stacked, in `accounts.json` order. Each chip is two lines, 2 pt padding, radius 4, `--tile` fill: line 1 is the provider icon (12 pt, `currentColor`) then the name, 10/13 medium, with an ellipsis; line 2 is the cycle, 9/11, `--text-2`: `monthly`, `yearly`, or `from Grok`. |
| Height | A row is as tall as its fullest day, at least 36 pt. No chip is ever hidden behind "+n more". |

Each chip is a `<button>`. Its accessible name and tooltip are the whole fact: `Claude Max renews monthly on Thu 31 Dec`, or `Grok reports the period ends Thu 31 Dec, 19:00`. A click opens the editor for that login. Colour is never the meaning: cycle is a word, not a tint.

**Under the calendar.** One list of every login that has no chip in the span, in `accounts.json` order, each with its icon and name and a `Set…` or `Edit…` button:
- `No renewal date set`, for a login with no entry and no usable Grok date;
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
- For Grok, a note in 12 pt `--text-2`: `Grok reports this period ends Thu 31 Dec. A date set here is shown instead.` When Grok has reported nothing yet: `Grok's period end appears after its next check.`

**Validation (R7).** Save stays disabled until both fields are filled. Main checks the date and cycle again. A refusal comes back as `error` and shows under the editor, the same way `addErr` shows a refused name: `That date does not exist.`, `Choose a year from 2000 to 2099.`, `Choose monthly or yearly.` Esc is Cancel.

## How the answer is built
Main builds it, the page only draws it. `renewals(accounts, grokEnds, today)` in a new pure module returns:
```js
{ from: "2026-12-07", to: "2027-01-17", today: "2026-12-09",
  days: { "2026-12-31": [{ id, provider, name, cycle: "monthly" | "yearly" | "grok", at? }] },
  later: [{ id, provider, name, next: "2027-03-04", cycle: "yearly" }],
  unset: [{ id, provider, name, grokPending: true? }] }
```
`grokEnds` is `{ id: ms }`, read from `refresher.windows()[id].included[1]` for Grok accounts and parsed with `Date.parse`. `at` (Grok only) is that ms, for the tooltip's time. The module is plain Node with no Electron, so it can be tested with a fixed `today` and `TZ`.

## Scenarios
- **Good: a monthly plan on the 31st.** Claude Max has `2026-10-31`, monthly. On 9 Dec the span holds one chip, on Thu 31 Dec, `monthly`. In February its chip is on Sun 28 Feb 2027, and in March on Wed 31 Mar (R3).
- **Good: a yearly plan.** ChatGPT has `2025-12-20`, yearly. A chip sits on Sun 20 Dec 2026. A second ChatGPT login has `2026-03-04`, yearly, so it has no chip and is listed under the calendar as `Next renewal Thu 4 Mar 2027 · yearly`.
- **Good: Grok with no entry.** Grok answers `currentPeriod.end` `2027-01-01T00:00:00Z`. The Mac is in Toronto, so that instant is 31 Dec at 19:00 local, and the chip is on Thu 31 Dec, reading `from Grok`. Its tooltip says `Grok reports the period ends Thu 31 Dec, 19:00`.
- **Good: the operator overrides Grok.** They set Grok to `2026-12-05`, monthly. The chip moves to Tue 5 Jan, reading `monthly`. The editor's note still shows Grok's date (R4).
- **Good: a new login.** MiniMax was just added. It appears under the calendar as `No renewal date set` with `Set…`.
- **Bad: an impossible date.** The page sends `2027-02-30` (a hand-built call; the date input will not offer it). Main refuses, nothing is written, and the editor shows `That date does not exist.`
- **Bad: UTC parsing.** An entry `2026-12-16` read with `new Date("2026-12-16")` in Toronto becomes 15 Dec 19:00, and the chip lands on the 15th. R1 forbids it, and the test below catches it.
- **Bad: the clock passes midnight with the window open.** The midnight timer redraws, today's circle moves, and on a Monday a new row joins the bottom while the top row leaves.
- **Bad: minion restarts.** Grok's period end is in memory only, so until Grok's first answer a Grok login with no entry is listed as `No renewal date set` with the note `Grok's period end appears after its next check`. After the round, main sends `app-changed` and the chip appears.
- **Bad: the account is removed.** Its `renewal` goes with the record (R6), and its chip goes on the next redraw.

**The test that fails today.** In `TZ=America/Toronto` with today `2026-12-09`: (a) `renewals([{ …, renewal: { date: "2026-10-31", cycle: "monthly" } }], {}, today)` puts the account on `2026-12-31` and the span is `2026-12-07`–`2027-01-17`; (b) with today `2027-02-10`, a stored `2026-01-31` falls on `2027-02-28` and then `2027-03-31` (R3); (c) a stored `2026-12-16` lands on `2026-12-16`, not the 15th (R1); (d) a Grok end of `2027-01-01T00:00:00Z` with no entry lands on `2026-12-31` with `cycle: "grok"`, and with an entry it is absent (R4); (e) `setRenewal(id, "2027-02-30", "monthly")` throws a refusal and `accounts.json` is unchanged, and `renameAccount` after a good `setRenewal` keeps `renewal` (R6, R7). Today none of these functions exist.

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
- **`tray/usage/renewals.mjs` (new).** Pure, no Electron. `parseDay`, `addDays` (calendar arithmetic, R2), `occurrences(renewal, from, to)` (R3), `checkRenewal(date, cycle)` (R7, throws a refusal), `spanOf(today)` (Monday start, 42 days), and `renewals(accounts, grokEnds, today)` building the answer above (R4, R5).
- **`tray/usage/renewals.test.mjs` (new).** The test that fails today, run under `TZ=America/Toronto`.
- **`tray/usage/sources.mjs`.** New `setRenewal(id, date, cycle)` and `clearRenewal(id)`: read, `checkRenewal`, set or delete `account.renewal`, `writeAccounts` (R6, R7). `readAccounts`, `renameAccount` and `removeAccount` are unchanged.
- **`tray/usage/parse.mjs`.** Unchanged. `parseGrok` already carries the period end as `windows.included[1]`; the renewal reads it from there.
- **`tray/usage/fetch-usage.mjs`.** Unchanged.
- **`tray/main.mjs`.** New `ipcMain.handle("app-renewals")` → `renewals(readAccounts(), grokEnds(), today)`, where `grokEnds()` reads `refresher.windows()` for Grok accounts. New `app-set-renewal(id, date, cycle)` and `app-clear-renewal(id)`, through `mutate`-style error handling, answering with a fresh renewal answer plus `error`. After a round, send `app-changed` when any Grok account's `included` reset differs from the last one sent.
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
