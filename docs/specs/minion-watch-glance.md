# minion-watch glance: usage bars, a details card on hover, a dashboard on click (E37)

**What this is.** The design for three things in minion-watch:
- the **glance**, the small window that opens when the operator clicks the menu-bar icon (`tray/glance.html`);
- a **details card** that appears beside it when the pointer rests on a login;
- an account **dashboard** in the app window, opened by clicking a login.

It is design only. It builds on these specs:
- `docs/specs/minion-watch-history.md` (E36): what is recorded, the window keys, `query`, its R2 (gaps) and R3 (plan percent and tokens never share a chart);
- `docs/specs/minion-watch-accounts.md`: an account, its id, and its R9 (what may reach a page), which this spec amends;
- `docs/specs/minion-watch-onboarding.md`: the app window's visual system, which this spec extends and does not restate.

The mockup used to review this design is a static HTML file with fake data, kept out of the repo.

**Asked (operator, 2026-12-07).** *"When hovering over each login, that's where the full details should show, including trend mini representation, when th elogin expires. Clicking on a particular login will bring up full dashboard for that account. The taskbar popup should show graphic representation, with color coding to indicate when below thresholds. red below 10, yellow below 20, green otherwise."*

**Decided by pm before design.**
- The thresholds are on **% left**, per window.
- Login expiry is the stored token's expiry time. It is not a secret.
- The trend comes from E36's plan history.
- The dashboard is one account's view of E36. Tokens by repo arrive with E36 part 2, so the design gives that chart an empty state.

**Today.** The glance is 300 pt wide. Each account is a name with its provider icon, then one line of text (`5h 58% left, resets … · week …`), with a gear at the bottom. Nothing happens on hover. A click on a row does nothing, and a double-click on the icon opens Accounts.

## Words used here
- **Window**: one of a provider's usage limits, with its own reset. Its keys come from `parse.mjs` `windows`. Claude has `5h`, `week`, `week opus` and `week sonnet`. ChatGPT and MiniMax have `5h` and `week`. Grok has `included`, plus `chat auto`, `chat fast`, `chat expert` and `chat heavy` once its grok.com session is signed in (E35.19). Gemini has one window per model id.
- **% left**: `100 − used`, rounded to a whole number for display. History stores % used; every page shows % left.
- **Level**: `bad` when % left is below 10, `warn` when below 20, and `ok` otherwise. These are the operator's red, yellow and green.

## Rules that must always hold
- **R1. One level function.** A window's level is `left < 10 ? bad : left < 20 ? warn : ok`, computed on the unrounded number. The glance, the card and the dashboard all call the same function, so a window cannot be red in one place and yellow in another. Exactly 10 is yellow and exactly 20 is green ("below" is strict).
- **R2. Colour is never the only signal.** Every coloured value also carries its number. A `bad` value carries the Lucide `circle-alert` glyph and a `warn` value carries `triangle-alert`, and both are drawn semibold. A reader with no colour vision gets the same three levels from the glyph.
- **R3. The glance shows `5h` and `week`, plus any other window below 20% left.** A provider without those keys shows its first two windows in `parse.mjs` order. So Claude normally shows 2 bars and shows 3 or 4 only while an Opus or Sonnet week is running low. A warning is never hidden. The card and the dashboard show every window.
- **R4. A bar is % left.** A full bar means plenty is left, and the bar shrinks as it is used. The fill takes the level colour. A 1 pt tick on the track marks 20%, so the reader sees how near a bar is to yellow.
- **R5. The glance never moves under the pointer.** Hovering adds no height and no row to the glance. The details card is a separate window (see Hover).
- **R6. A gap is a gap** (history R2). A sparkline or chart line breaks where two samples are more than 15 minutes apart, or at an error sample. It never draws a zero and never joins across the gap. A gap of an hour or more gets a faint band, so its absence is visible.
- **R7. A bucket keeps its lowest % left.** When `query` puts several samples in one point (7 d and longer), the point is the bucket's lowest % left, not the mean. A mean of a 5-hour sawtooth hides how close the window came to running out, and running out is what the colours warn about.
- **R8. Hover is never the only way in.** Every row is a button. Keyboard focus on a row shows the card after the same delay as hover, and Return opens the dashboard. The card's facts are also the row's accessible description.
- **R9. A page gets numbers, times and fixed words only** (accounts R9, as amended below). It never gets a token, a refresh token, an email or a raw error body.
- **R10. Reduced motion means no motion.** Under `prefers-reduced-motion: reduce`, the card appears and disappears with no fade, and bars change length with no transition.

## The glance
**Size.** It is 320 pt wide; it was 300. The width buys a 38 pt label column, a bar of at least 150 pt, and a 58 pt column for the number and its glyph. Its height follows its content, as `glance-height` does today. Past `workArea.height − 40` the account list scrolls inside the glance, and the gear row stays pinned at the bottom.

**A row, top to bottom.**

| Part | Spec |
|---|---|
| Name line | 18 tall. Provider icon (16 pt, `fill: currentColor`), then the name, 13 semibold, with an ellipsis. A chevron-right (Lucide, 12 pt, `--text-2`) appears at the right on hover or focus and tells the operator that a click goes somewhere. |
| Window lines | One per window chosen by R3, indented 22 pt so they sit under the name. Each is a 3-column grid with 8 pt gaps and 5 pt between lines: label (38 pt, 11/14 medium, `--text-2`: `5h`, `week`, `opus`, `sonnet`), bar (flex, 6 tall, radius 3, `--track` behind a `--lvl-*` fill, with a 20% tick), then % left (58 pt, right-aligned, 12/14, tabular figures, with the glyph and colour from R2). |
| Padding | 7 above, 8 below, 8 at the sides. Radius 6. `--hover` behind the row on hover, and the focus ring from the onboarding spec. |

A two-window row is 56 pt tall. Five accounts plus the gear row come to about 330 pt.

**A row with no numbers.** One line replaces the bars, indented 22 pt, 12/16, `--text-2`, with a 13 pt Lucide glyph in front:

| State | Glyph | Text |
|---|---|---|
| no answer yet (first round still running) | none | two empty bar tracks with no fill and `–` in place of the number |
| not signed in, or login expired | `log-in` | `Not signed in · open to sign in` |
| error (`ok` false) | `circle-alert` in `--text-2`, not red, because red means "plan nearly used" | the row's `line` as today (`HTTP 429`, `Network error`), cut to one line with an ellipsis |

A click on such a row opens the dashboard, which carries the sign-in (see Click). A held answer (refresh R2) still draws its bars. Its age is shown on the card.

**Order and footer.** Rows keep the `accounts.json` order. The gear row is unchanged.

## Hover: the details card
**Where.** The card is its own frameless window, 300 pt wide (288 content plus padding), shown beside the glance:
- on the glance's left when there is room in the work area, which is the usual case for a menu-bar icon near the right of the screen; otherwise on its right;
- 6 pt from the glance's edge;
- with its top level with the hovered row's top, moved up as needed to stay inside the work area.

It is created with `focusable: false` and shown with `showInactive()`, so the glance keeps focus and does not hide on blur.

**Why a separate window, not a card inside the glance.** A card inside the glance has to grow the glance window. Growing it moves the rows below the pointer, so the next row slides away mid-hover. The glance would also have to widen to fit sparklines. A window beside it leaves every row where it was (R5), keeps the glance at 320, and matches the macOS hover-preview idiom (the Dock's previews, Finder's Quick Look). It costs one extra window and two IPC messages.

**Contents, top to bottom.**
1. **Header.** Provider icon, name (13 semibold), and `last 24 h` right-aligned in 11 pt `--text-2`.
2. **One block per window**, every window, in `parse.mjs` order, separated by hairlines.
   - **Line 1.** The window's name (`5h`, `week`, `week · opus`), then % left right-aligned with R2's colour and glyph.
   - **Sparkline.** 30 pt tall, full width, y from 0 to 100% left, x over the last 24 h.
     - The line is 1.5 pt in `--text-2`, so the level stays the meaning of colour.
     - Faint bands sit under it at 10–20% (`--band-warn`) and 0–10% (`--band-bad`).
     - The last point is a 2.2 pt dot in the level colour.
     - Gaps are drawn as R6 says.
   - **Line 2.** 11 pt `--text-2`: `resets 15:00` on the left and `in 1 h 12 m` on the right. When the provider sends no reset time (MiniMax today), line 2 is left out.
3. **Time axis.** Once, under the last block: five labels across 24 h (`14:00 … now`).
4. **Login and freshness**, separated by a hairline, 12 pt `--text-2`, each with a 13 pt Lucide glyph:

| Login state | Glyph | Text |
|---|---|---|
| a refresh token is stored (Claude, ChatGPT, Grok) | `refresh-cw` | `Login renews automatically · expires 22:32` (the access token's time; "expires" is its next renewal point) |
| no refresh token, expiry known (Gemini) | `clock` | `Login expires Thu 14:32` |
| expired and renewal failed, or not signed in | `circle-alert`, in `--lvl-bad-text` | `Login expired — Sign in` (`Sign in` is a link: it opens the dashboard, which carries the sign-in controls from Accounts) |
| a static key (MiniMax) | `key-round` | `Plan key · does not expire` |
| expiry unknown | `clock` | `Login expiry unknown` |

   Then `Checked 13:48`, the time of the last fresh answer. When the answer shown is held, the line reads `Checked 13:48 · held until 14:12 (HTTP 429)`.

**Why 24 h for the sparklines, not 7 d.**
- It is the span on which the window that actually runs out moves. The 5-hour window cycles about five times in 24 h, and the sawtooth shows both its pace and when it last ran low. Over 7 d it is a solid smear.
- One span for every block lets the operator compare lines at a glance.
- 24 h of history exists after the app's first day; 7 d needs a week.
- The weekly windows' long trend is one click away, on the dashboard.

**Timing.**
- **Open.** The card opens after the pointer has rested on a row for **400 ms**. That is long enough that sweeping across the glance to the gear does not flash cards. Once a card is open, moving to another row swaps its contents **at once**, with no second delay.
- **Close.** The card closes **200 ms** after the pointer leaves the row, unless the pointer enters the card first, which keeps it open (the `Sign in` link has to be reachable). It also closes on Esc, on the glance hiding, on a click anywhere, and when the glance list scrolls.
- **Motion.** The card fades in over 120 ms and out over 80 ms. Under reduced motion it has no fade (R10).
- **Keyboard.** Focus on a row opens the card after the same 400 ms (R8). ↑ and ↓ move between rows, and Return opens the dashboard.

## Click: the account dashboard
**Where.** A click on a glance row hides the glance and the card, then opens the **app window on an account view**: `showApp({ view: "account", id })`. It does not open a window of its own.
- The onboarding spec keeps one window (Accounts, the sheet and the wizard are views in it), and a dashboard is one more view.
- A second window type would mean two windows showing the same account's sign-in state, which can disagree.
- If the wizard is open, the click only focuses the window. The wizard is not interrupted.

**Size.** The window keeps its 440 pt minimum width (`ac54c13a`) and is resizable. When it opens on the dashboard and is shorter than 600, it grows to 600 tall. Charts stretch with the width.

**Layout, top to bottom** (page padding 20, gaps of 14):
1. **Back.** A plain accent button, Lucide `chevron-left` + `Accounts`. Esc and ⌘[ do the same thing. The window title becomes the account's name, and becomes `minion-watch` again on Accounts.
2. **Header.** Provider icon (20 pt), the name (15/20 semibold), and the status pill from Accounts (`signed in`, `key saved`, `expired`) on the right. When the account is not signed in, the sign-in controls that Accounts shows for this row sit under the header (`signInControls`, unchanged), so `Sign in` from the card lands somewhere that can act on it.
3. **Window tiles.** A 2-column grid of `--surface` tiles, radius 10, one per window:
   - the label (11 pt uppercase `--text-2`);
   - % left at 20/26 semibold with R2's colour and glyph, then `left` in 12 pt `--text-2`;
   - the bar from R4;
   - `resets Tue 09:00`.
   A provider with one window gets one full-width tile.
4. **Login line.** The card's login and `Checked` lines, side by side, wrapping.
5. **Plan left over time.** A `--surface` box with a title and a segmented control: `24 h · 7 d · 30 d · 13 mo`. It opens on **7 d**, the span of the weekly windows. The choice is remembered per window session, not on disk.
6. **Tokens by repo.** A `--surface` box (see Empty and loading).

**The plan chart.** Inline SVG, 190 pt tall, full width of the box.

| Element | Spec |
|---|---|
| y axis | 0–100% left. Gridlines and labels at 0, 50 and 100, plus labels at 10 and 20. Bands at 10–20 (`--band-warn`) and 0–10 (`--band-bad`). |
| x axis | Ticks: hours every 4 (24 h), days (7 d), weeks (30 d), months (13 mo). Labels in local time, 10 pt `--text-2`. |
| Lines | One per window, 1.6 pt, in the series colours `--s-1…--s-4` (blue, violet, teal, pink). These are never the level colours. Each also has its own dash pattern (solid, dashed, dotted, dash-dot), so lines differ without colour. |
| `5h` at 7 d and longer | Hidden by default, because at those spans it is a smear (R7 keeps its lows). Its legend key is shown struck through, and clicking it shows the line. At 24 h it shows. |
| Reset markers | A 7 pt triangle under the x axis, in the series colour, where a window's `resetsAt` passed. Shown for `week*` windows at every range, and for `5h` at 24 h only. |
| Gaps | The line breaks (R6). A gap of 1 h or more gets a `--gap` band with a vertical `no data` label. |
| Hover readout | A dashed vertical crosshair snapped to the nearest point, a dot on each visible line, and a tooltip with the bucket's time span and each window's `n% left`. Inside a gap, the tooltip reads `no data`. The tooltip flips to the left of the crosshair near the right edge. |
| Keyboard | The chart is focusable. ← and → move the crosshair one point at a time, and Home and End jump to the ends. |
| Legend | Under the chart. One key per window (a line sample with its dash, then the name), plus the reset triangle. Each key toggles its line. |
| Accessible name | `<name>, plan left over the last 7 days`, plus a visually hidden table of each window's last value and lowest value in the range. |

**Empty and loading.**
- **Loading** (the history call has not answered). The chart box shows its axes with no lines, and `Loading…` centred in `--text-2`. There is no spinner, so reduced motion needs no special case.
- **No plan history in range** (a new account, or the app was off). The axes, then `No usage recorded in the last 7 days.` and, in 12 pt, `minion-watch records usage every 5 minutes while it runs.`
- **Tokens by repo, before E36 part 2.** A Lucide `chart-no-axes-column` glyph, `No token history yet` (13 semibold), and `Token use by repo appears here once minion-watch reads this Mac's session logs.` After part 2 is built, with nothing in range: `No sessions on this Mac used <name> in the last 7 days.` The chart and its table then follow history spec "The view" item 2, filtered to this account.
- **A removed account.** The glance cannot show it, so the dashboard cannot open on it. If it is removed while open, the view returns to Accounts.

**Back to Accounts.** Back, Esc or ⌘[ switches the view in place, with no window resize.

## Grok chat windows (E35.19)
The data side is `docs/specs/minion-watch-accounts.md` "Grok chat limits (E35.19)". This section covers only how it shows.
- **One row, more windows.** A Grok account stays one glance row. Its windows, in order, are `included` (the CLI pool), then `chat auto`, `chat fast`, `chat expert` and `chat heavy`, for whichever modes answered.
- **Glance (R3, unchanged).** Grok has no `5h` or `week`, so the glance shows its first two windows: `included` and `chat auto`. Any other `chat *` window below 20% left adds a line, as Claude's Opus week does. When the CLI is not signed in, the first two are `chat auto` and `chat fast`.
- **Labels.** The glance's 38 pt label column drops the `chat ` prefix: `included` stays as it is, and the chat lines read `auto`, `fast`, `expert`, `heavy`. The card and the dashboard tiles use the full name with a middle dot: `chat · expert`.
- **Reset line.** When the reset came from `waitTimeSeconds`, line 2 reads `resets 15:40 · in 1 h 57 m` as usual. When it is the rolling upper bound, it reads `rolling 2 h · back by 15:40`. Nothing used gives `rolling 2 h · full`.
- **Login block on the card.** It has two lines for Grok: the CLI line from the table above, then the grok.com line from the accounts spec's state table (`grok.com chat · expires 3 Jan`, `grok.com chat not signed in — Sign in`, `grok.com sign-in expired — Sign in`, `grok.com check needed — Open`). `Sign in` and `Open` open the dashboard, whose header carries both sign-in controls.
- **Row states.** A Grok row is `signin` only when both halves are signed out. With one half signed in, it is `ok` and draws the bars it has.
- **Thresholds and history.** Unchanged: R1 for every window, and the plan chart draws one line per `chat *` key with the next series colour. The dashboard's `5h`-style default-hiding does not apply, because no chat window is a 5-hour sawtooth by name. All chat lines show.

## Tokens (added to the onboarding visual system)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--track` | `rgba(0,0,0,.08)` | `rgba(255,255,255,.12)` | bar track |
| `--lvl-ok` | `#248a3d` | `#30d158` | bar fill, last-point dot |
| `--lvl-warn` | `#b58100` | `#ffd60a` | bar fill (operator's yellow) |
| `--lvl-bad` | `#d70015` | `#ff453a` | bar fill |
| `--lvl-warn-text` | `#9a5b00` | `#ffd60a` | `warn` number and glyph |
| `--lvl-bad-text` | `#c62828` | `#ff7b72` | `bad` number and glyph |
| `--band-warn` | `rgba(181,129,0,.10)` | `rgba(255,214,10,.10)` | 10–20% band |
| `--band-bad` | `rgba(215,0,21,.08)` | `rgba(255,69,58,.12)` | 0–10% band |
| `--gap` | `rgba(0,0,0,.035)` | `rgba(255,255,255,.04)` | no-data band |
| `--s-1…4` | `#007aff #7a5af5 #0b7285 #c2255c` | `#0a84ff #9d87ff #3bc9db #f06595` | chart series |

**Contrast (measured).**
- Level fills against `--surface`, light: green 4.4, yellow 3.4, red 5.4. Dark: 7.1, 10.2 and 4.2. All are above the 3:1 that graphics need.
- Level text, light: `#9a5b00` 5.4 and `#c62828` 5.6. Dark: `#ffd60a` 10.2 and `#ff7b72` 5.7. All are above 4.5:1.
- A true yellow on white cannot reach 3:1, so the light yellow is a dark gold. That is also why the yellow number uses `--lvl-warn-text`.

The glance and the card adopt the app window's tokens. Their background is `--surface`, radius 10, and the shadow is `0 8px 28px rgba(0,0,0,.18)` light and `.55` dark, plus a 0.5 pt hairline. Today the glance uses ad-hoc colours (`#555`, `#a33`), which go.

## IPC the build needs
Everything below carries ids, fixed words, numbers and epoch-millisecond times only (R9).

| Name | Kind | Payload |
|---|---|---|
| `glance` / `glance-rows` (changed) | invoke / push | each row gains `windows: [{ key, left, resetsAt }]` (`left` 0–100, unrounded; `resetsAt` ms or null), `state: "ok" \| "signin" \| "error" \| "checking"`. `line` stays, for the error text. |
| `glance-hover` | send, glance → main | `(id, rowTop, rowHeight)` in glance coordinates. Main fetches the detail, positions the card and shows it inactive. `id` null means "pointer left": main starts the 200 ms close unless the card reports the pointer inside it. |
| `card-show` | push, main → card | `{ id, provider, name, windows: [{ key, left, resetsAt }], spark: { from, to, windows: { key: [[t, left], …][] } }, login: { state: "renews" \| "expires" \| "expired" \| "key" \| "unknown", at }, web: { state: "signedin" \| "expires" \| "expired" \| "check" \| "none", at } (Grok only, E35.19), checkedAt, heldUntil, heldWhy }`. `spark` is `query("24h", id)` mapped to % left. `heldWhy` is a status word like `HTTP 429`. |
| `card-pointer` | send, card → main | `(inside: boolean)`, which keeps the card open while the pointer is on it |
| `card-signin` | send, card → main | `(id)`: the same as a click on the row |
| `glance-open-account` | send, glance → main | `(id)`: hide the glance and the card, then `showApp({ view: "account", id })` |
| `app-show-account` | push, main → app | `(id)`: switch to the dashboard view, or to Accounts when id is null |
| `app-account` | invoke | `(id)` → the card's payload minus `spark`, plus `status` and `signin` from `paneState` |
| `app-history` | invoke (E36) | `(range, id)` → `query`'s answer, unchanged on the wire. The page converts used to left. R7 changes the bucketing in `query`. |

The page never computes a level from text. It uses `windows[].left` and R1.

## Rules this amends
- **Accounts R9** gains one sentence: *"Usage numbers and reset times, the last-checked time, and a login's expiry time with its renewal state (`renews`, `expires`, `expired`, `key`, `unknown`) may also reach a page: the time is a number read from the stored credential, and the credential itself never leaves the main process."*
- **History "The view", item 1,** reads "y is 0–100% used". For this account dashboard, y is **% left**, so it reads the same way as the glance (down means running out). The History section in Accounts, if it is built, follows suit, so a chart never means two things.
- **History `query`** bucketing changes from the mean to the lowest % left (R7).

## What changes, by file
- **`tray/glance.html`.** It takes on the app tokens and draws the row anatomy above (bars, R1–R4, the no-number states). Rows become `<button>`s. It sends `glance-hover` from 400 ms hover and focus timers, and sends `glance-open-account` on click or Return. ↑/↓ move between rows. Each row's `aria-label` is "Claude Max: 5h 6% left, low; week 41% left", and its `aria-description` is the card's text. The width budget is 320.
- **`tray/glance-preload.cjs`.** It adds `hover(id, top, height)` and `openAccount(id)`.
- **`tray/card.html` and `tray/card-preload.cjs` (new).** The card: the same CSP and tokens, an SVG sparkline per window, and `onShow`, `pointer(inside)` and `signIn(id)`.
- **`tray/main.mjs`.**
  - `glanceRows` adds `windows` (from `refresher.windows()`, converted to left) and `state`.
  - The glance is created at width 320.
  - New `ensureCard()`: a frameless window with `focusable: false`, `alwaysOnTop`, `skipTaskbar` and `hasShadow`. It is positioned beside the glance by `placeCard(rowTop, rowHeight)`, using the same work-area clamp as `anchor`. It hides whenever the glance hides.
  - New handlers for the IPC table.
  - `showApp(opts)` takes `{ view, id }`. It grows the window to 600 tall when it is shorter, and sends `app-show-account` once the page has loaded.
- **`tray/refresh.mjs`.** It keeps `checkedAt` per account (set in `gate` on a real fetch) and exposes it with `notBefore`, so the card can show `Checked` and `held until`.
- **`tray/usage/sources.mjs`.** New `loginOf(account)` → `{ state, at }`. It reads `expiresMs` and the presence of `refreshToken` from `credential(account)` in-process, and returns only the word and the time.
- **`tray/history/store.mjs`.** `bucket` keeps the lowest % left, which is the highest % used (R7).
- **`tray/app.html` and `tray/app-preload.cjs`.**
  - A new `#accountView`: back button, header, tiles, login line, plan chart with ranges, legend, hover readout, and the tokens box with its empty state.
  - The view switch is driven by `app-show-account` and Back.
  - New tokens (`--track`, `--lvl-*`, `--band-*`, `--gap`, `--s-*`).
  - The preload adds `account(id)`, `history(range, id)` and `onShowAccount`.
- **`docs/specs/minion-watch-accounts.md`.** The R9 sentence above.

## Scenarios
- **Claude Max at 6% on 5h.** The glance shows a short red bar, `6%` in red semibold behind the `circle-alert` glyph, and the week bar green at 41%. The Opus week (72%) is not shown. The operator rests on the row. 400 ms later the card shows the 5h sawtooth with three resets today, the last point red, `resets 15:00 · in 1 h 12 m`, and `Login renews automatically · expires 22:32`.
- **The Sonnet week drops to 18%.** The Claude row grows a third line, `sonnet`, in yellow with the `triangle-alert` glyph, because of R3. When the week resets, that line goes again.
- **Grok is not signed in.** Its row reads `Not signed in · open to sign in`. A click opens its dashboard with the sign-in controls under the header and an empty plan chart (`No usage recorded …`).
- **Grok with both sign-ins.** The glance row shows `included 82%` and `auto 64%`. After the operator spends Expert, a third line `expert 0%` appears in red, and the card's block reads `chat · expert` with `resets 15:40 · in 1 h 57 m` (E35.19).
- **Bad: the laptop slept 02:10–06:40.** The sparklines break across that span and show a faint band. Nothing is drawn as 0%, and nothing joins the two sides (R6).
- **Bad: a 429.** The bars show the held answer. The card reads `Checked 13:48 · held until 14:12 (HTTP 429)`, so a stale number is never mistaken for a fresh one.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| The card is a separate window beside the glance | Rows never move under the pointer, and the glance stays 320 wide | A card inside the glance, which grows the window and shifts the rows |
| Sparklines span 24 h | The 5h window's sawtooth is readable, the span is one for every block, and the data exists after one day | 7 d, which smears the 5h window and is empty for a week |
| The glance shows `5h` + `week`, plus any window under 20% | Two bars keep five accounts near 330 pt tall, and a warning is never hidden | Every window, which doubles Claude's height for numbers that are rarely low |
| y is % left everywhere | The glance, the card and the dashboard read the same way, and the threshold bands sit at the bottom | % used, as the history spec says, which flips meaning between the glance and its own chart |
| A bucket keeps its lowest % left | Colours warn about running out, and a mean hides the lows | A mean, which is smoother and hides near-misses |
| The dashboard is a view in the app window | One window, as in the onboarding spec, with one place for sign-in state | Its own window per account |
| Thresholds are strict (`< 10`, `< 20`) | The operator said "below" | `≤`, which turns a window yellow at exactly 20 |
| The light theme's yellow is a dark gold `#b58100` | A true yellow cannot reach 3:1 on white | `#ffcc00`, which nearly vanishes on white |
| Series colours are never red, yellow or green | In the charts, colour names a window; red and yellow name a level | Level-coloured lines, which make two meanings of one colour |

## Proposed, not built
Promote any of these only on the operator's say-so.
- A chart button on each Accounts row that opens the dashboard (today the only way in is the glance).
- Showing the lowest level on the menu-bar icon itself (a red or yellow dot), so a warning shows without a click.
- A notification when a window crosses into yellow or red.
- Prev and next account arrows on the dashboard.
- Remembering the dashboard's range on disk.
- Carried over from the history spec: money estimates · exporting the history · alerts on a trend.
