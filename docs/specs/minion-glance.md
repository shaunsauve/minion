# minion glance: usage bars, a details card on hover, a dashboard on click (E37)

**What this is.** The design for three things in minion:
- the **glance**, the small window that opens when the operator clicks the menu-bar icon (`tray/glance.html`);
- a **details card** that appears beside it when the pointer rests on a login;
- an account **dashboard** in the app window, opened by clicking a login.

It is design only. It builds on these specs:
- `docs/specs/minion-history.md` (E36): what is recorded, the window keys, `query`, its R2 (gaps) and R3 (plan percent and tokens never share a chart);
- `docs/specs/minion-accounts.md`: an account, its id, and its R9 (what may reach a page), which this spec amends;
- `docs/specs/minion-onboarding.md`: the app window's visual system, which this spec extends and does not restate.

The mockup used to review this design is a static HTML file with fake data, kept out of the repo.

**Asked (operator, 2026-12-07).** *"When hovering over each login, that's where the full details should show, including trend mini representation, when th elogin expires. Clicking on a particular login will bring up full dashboard for that account. The taskbar popup should show graphic representation, with color coding to indicate when below thresholds. red below 10, yellow below 20, green otherwise."*

**Decided by pm before design.**
- The thresholds are on **% left**, per window.
- Login expiry is the stored token's expiry time. It is not a secret.
- The trend comes from E36's plan history.
- The dashboard is one account's view of E36. Tokens by repo arrive with E36 part 2, so the design gives that chart an empty state.

*Amendment 2026-12-15 (popover footer).* The gear is gone. The footer has, at the left, an **Open Minion** icon button (opens the main window, the dashboards) and, at the right, a **…** button that opens a small native menu: **Settings…** (⌘,) and **Quit Minion**. Settings are not "opened"; they are a separate window (see minion-plugins.md, 2026-12-15). Operator: "This isn't really settings, its more like the dashboard isn't it?" Where older paragraphs below say "the gear row", read this footer.

**Today.** The glance is 300 pt wide. Each account is a name with its provider icon, then one line of text (`5h 58% left, resets … · week …`), with a gear at the bottom. Nothing happens on hover. A click on a row does nothing, and a double-click on the icon opens Accounts.

## Words used here
- **Window**: one of a provider's usage limits, with its own reset. Its keys come from `parse.mjs` `windows`. Claude has `5h`, `week`, `week opus` and `week sonnet`. ChatGPT and MiniMax have `5h` and `week`. Grok has `included`, plus `chat auto`, `chat fast`, `chat expert` and `chat heavy` once its grok.com session is signed in (E35.19). Gemini has one window per model id.
- **% left**: `100 − used`, rounded to a whole number for display. History stores % used; every page shows % left.
- **Level**: `bad` when % left is below 10, `warn` when below 20, and `ok` otherwise. These are the operator's red, yellow and green.

## Rules that must always hold
- **R1. One level function.** A window's level is `left < 10 ? bad : left < 20 ? warn : ok`, computed on the unrounded number. The glance, the card and the dashboard all call the same function, so a window cannot be red in one place and yellow in another. Exactly 10 is yellow and exactly 20 is green ("below" is strict).
- **R2. Colour is never the only signal.** Every coloured value also carries its number. A `bad` value carries the Lucide `circle-alert` glyph and a `warn` value carries `triangle-alert`, and both are drawn semibold. A reader with no colour vision gets the same three levels from the glyph.
- **R3. The glance shows the catalog's `glanceDefault` keys, plus any other window below 20% left** (level warn or bad; Appearance may move the yellow line). If none of those default keys are in this payload, the first two windows in parse order. Claude's card defaults `5h` and `week`, so it still shows 2 bars and grows a third or fourth only while an Opus or Sonnet week is running low. A warning is never hidden. The card and the dashboard show every window. The keys and the template id live on the provider card (`docs/specs/minion-plans.md`); this rule does not hardcode `5h`/`week`.
- **R4. A bar is % left.** A full bar means plenty is left, and the bar shrinks as it is used. The fill takes the level colour. A 1 pt tick on the track marks 20%, so the reader sees how near a bar is to yellow.
- **R5. The glance never moves under the pointer.** Hovering adds no height and no row to the glance. The details card is a separate window (see Hover).
- **R6. A gap is a gap** (history R2). `query` still splits at 15 minutes. Error samples are omitted, never drawn as 0. Time before the first sample in range stays empty. **E41 glance-tile lines still break** (T7): where two samples are more than 15 minutes apart, the tile line does not join; a gap of an hour or more gets a faint `--gap` band. Glance **row bars** are not line sparklines (T6: an empty hour is a `--gap` slot). **A193 remainder is those tile lines:** if an E41 tile week/other-key line joins across a sampling hole, A193 DIVERGEs. A hover-card join is **not** A193 (QA authors a new A#; do not rewrite A193). **Dashboard plan chart and hover-card sparklines excepted** (operator: *"Couldn't missing sections be inferred and joined from point to point?"* / *"fill the gaps … slightly dotted line to indicate they are inferred"* / *"those line gaps should be interpolated and dotted"*): both join at **draw time**, same rule. Dashboard: `drawChart` in `tray/app.html`. Hover card 5h, week, and other-key sparklines: `spark()` in `tray/card.html` only — do not extract a shared helper with `drawChart` while T-CHART-PACE's 5h wedge is still open on that function. **Remaining refill** is named as the dashboard names it: `resetsOf` / `pastResets` timestamps; `refillBetween` is `r > a && r <= b` on those times. **Measured** = consecutive good samples of one window that `query` already kept in the same segment (≤15 min): a **solid** polyline in the window colour (and that series' opacity). Dashboard stroke-width **1.6**; card **1.5** (keep the card width). **Inferred** = a 2-point join between consecutive query-segments of the same window when there is **no remaining refill** between the last point of one and the first of the next (laptop sleep, a missed 5-minute round): a **slightly dotted** polyline in the same colour and opacity (`stroke-dasharray: 1.6 3.2` on both painters). Not the login-expiry vertical (`0.1 3.2` on the dashboard, `0.1 3` on the card). Not the card's reset **verticals** (`3 2`). Dash along the line means inferred; a dashed vertical on the card still means reset. **Reset** = a remaining refill (near-0 → 100%) is a discontinuity: no solid or dotted diagonal through it. On **dashboard 24 h / 7 d / 30 d / 3 mo** and on **hover-card sparklines**, sampling holes get **no `--gap` band** and no `no data`. Tiles keep T7 bands. **All** (history R17) may still band missing calendar days/weeks — calendar buckets, not 5-minute sampling holes. Dashboard hover interpolates along the **drawn** line (solid or dotted), not `no data` in a sampling hole; across a refill, each side keeps its own value. **Card sparklines have no hover readout** (hover hints are not built on the card); the join is visual only.
- **R7. A bucket keeps its lowest % left.** When `query` puts several samples in one point (7 d and longer), the point is the bucket's lowest % left, not the mean. A mean of a 5-hour sawtooth hides how close the window came to running out, and running out is what the colours warn about.
- **R8. Hover is never the only way in.** Every row is a button. Keyboard focus on a row shows the card after the same delay as hover, and Return opens the dashboard. The card's facts are also the row's accessible description.
- **R9. A page gets numbers, times and fixed words only** (accounts R9, as amended below). It never gets a token, a refresh token, an email or a raw error body.
- **R10. Reduced motion means no motion.** Under `prefers-reduced-motion: reduce`, the card appears and disappears with no fade, and bars change length with no transition.
- **R12. In use now (operator, 2026-12-13: *"can usage show when the models are active with the same green highlighting of icon"*).** An account row's provider icon is green while that account is on the **one working-now list** (`docs/specs/minion-live.md`); its accessible name adds "active now". Only the boolean crosses to the popover. Membership, the 30 s work window, and the probe clocks live in that spec — not a second boolean and not a third cadence here. *(Was: log mtime in 60 s, then 30 s, via `tray/usage/activity.mjs` alone. That detector disagrees with Activity AG5; T-LIVE-EVENTS.)*
- **R13. A short window is capped by its account's used-up week (operator, 2026-12-13: *"if the weekly allowance is used, then the 5h should adjust to 0"*).** While any week-class window of the same account shows 0% left, the short window (`5h`) shows 0% left at level `bad` in the popover, the card and the dashboard; its own value is kept for the hint ("5h 100% on its own; the week is used up"). Built once in `toWindows` (`tray/refresh.mjs`, which marks the window `capped`). On the charts a 5h sample taken while the week sample at or before it was at 0 is drawn at 0, and the faint 100% line starts at the week reset, not the short window's own. Stored history is not rewritten.
- **R13a. …and resets with it (operator, 2026-12-15: *"when an account that has a 5h window has exceeded its weekly, then the 5h window refreshes only once the weekly refreshes (their refresh point synchronizes and the 5h is no longer applying its independent policy)"*).** While the week is used up, every short window's `resetsAt` is the week's reset (its own kept as `ownResetsAt`, marked `weekBound`), so "resets …" and its countdown in the popover, the card and the dashboard name the time usage really returns, including a short window already at 0. Only plans with a sub-week window; a week with time left changes nothing.
- **R14. The 5h cycle repeats on the charts (operator, 2026-12-13: *"they should sync up and repeat"*; reverses the 2026-12-10 rule that short cycles past the known reset draw nothing).** From its known remaining-refill instants the 5h cycle repeats every 5 h back to the chart's start and forward to its end, each cut at a week reset, a fresh cycle starting there (`shortCycles` in `tray/sparkspan.mjs`). **Each wedge is one 5 h cycle, adjoining the next with no overlap in time. Each wedge's 0% x is the same millisecond as that cycle's 5h remaining refill** (operator: *"it doesn't seem like the 5hr is properly aligned"*). Projected future 5h rhythm stays (wedges into the future third), cut at a week reset. Real 5h windows start on first use, so projected cycles are the rhythm, not promised times. **Dashboard plan chart draws no dashed/dotted reset lines for those projected (or past) 5h resets** — the wedges are the signal (operator: *"I don't think the ^ markers are necessary or the dotted lines. The pace background is enough."*). Card sparklines still mark in-range resets as dashed verticals. **Why today's 24 h wedges overlap:** `shortCycles` walks `+ period` from every known 5h reset toward the next and also records that next reset. When two consecutive 5h refills are more than 5 h + 10 min apart (idle: Claude 5h starts on first use), it inserts a phantom end at `prev+5h` that is not a remaining jump, then a second end at the real refill. `drawChart` feeds `pastResets` plus the live next `resetsAt` into that walk (`cyclesOf` in `tray/app.html`). `paceSegments` then draws two wedges in the span, so a 0% does not share x with the remaining drop. **Rule for the walk:** between two consecutive 5h remaining-refill instants (jitter within 10 min is one instant) there is exactly one cycle end: the later refill. Project ±5 h only from the first and last refill in a stretch between week resets (back to chart start, forward to chart end or the next week reset). Interior observed refills are the only 0%s in that stretch. A wedge occupies `[max(previous end, this end − 5h), this end]`; consecutive wedges share at most the refill instant.
- **R11. Withdrawn from the popup (operator, 2026-12-10: *"only show the optimal usage on the account page, not in the popup"*).** Neither the glance bars nor the hover card draw the even-pace guide; it lives on the account chart only (`docs/specs/minion-history.md` R19). The text below is kept as the record of what was tried. ~~An even-pace guide on every window (operator, 2026-12-10).~~ *"plot on the graph very lightly an optimally efficient use curve, i.e. to use 100% in a given week"*, so at a glance you can see whether you are ahead or behind. The pace is the straight line that would use exactly 100% of a window by its reset: 100% left at reset − period, 0% at the reset (periods: `5h` 5 h, `week*` 7 d; Grok's `included` and `bot` pace over a week). It needs the window's reset time; with none, or no known period, nothing is drawn.
  - **Card sparkline:** a very light shaded area from the pace line down to 0% (fill at about 10% opacity in the window's class colour, week or sub-week, no stroke; operator, 2026-12-10: *"instead of a line, back it a very lightly shaded background"*), under the usage line, in the same % left axis, running on into the future third up to the reset (and the next cycle's start, when it fits). A short window's guide stops at the week reset. The label adds "even pace uses 100% by <time>".
  - **Glance bar:** a thin tick on the bar at the % left an even pace would have now (`100 × time left ÷ period`). A bar longer than the tick is ahead of pace, shorter is behind. Row tooltip and label: "Even pace: N% used by now". It is a number in the row payload (`pace`), so R9 holds.

## The glance
*Superseded by "The glance, as tiles (E41)" below: its row anatomy, width and no-number table; the gear row, order and scrolling still hold.*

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

A click on such a row opens the dashboard, which carries the sign-in (see Click). A held answer was meant to keep drawing its bars, but that was never built: today a 429 overwrites the last good windows and the row becomes an error row (refresh R4). E41's T9 specifies the held tile and the refresh change it needs. **T-GROK-BARS is not T9.** It is a narrow slice on **today's row bars**: when Grok Bot shares the allowance and billing is down, the glance still draws the last-good **week remaining** bar (plain fill, T-GLANCE-PLAIN), including after `just run` when a fetched `plan-` sample has `included`. No clock, no `held · 14m old`, no hollow points, no `state: "held"`. A 429 is still R4. See Drawing / Glance (T-GROK-BARS) and refresh R8.

**Order and footer.** Rows keep the `accounts.json` order. The gear row is unchanged.

## The glance, as tiles (E41)
**Asked (operator, 2026-12-09).** *"here's an example of what I'd like the usage to look like in the taskbar visual for each login. The headline number doesn't need to repeat."* The example is two dark rounded tiles side by side. Each has a caps title, a thick ring gauge with the percentage in its centre, the same percentage again beside the ring, a sub-line of absolute units, and a mini chart (a filled line over Mon–Sun, or five bars over 1h–5h). pm's assumptions (docs/EPICS.md E41) hold: % left, level colour by R1, the reset in place of units, one tile per window R3 picks, bars for the last 5 hours, a line for the last 7 days, gaps stay gaps, and the card and dashboard are unchanged.

This section replaces the row anatomy, width and no-number table of "The glance". R1–R10 hold, with R4 restated for a ring (T4).

### Rules
- **T1. One tile per window R3 shows.** A row is the name line and then its tiles. Claude normally has 2 tiles and has 3 or 4 while an Opus or Sonnet week is below 20%. Which windows show is unchanged.
- **T2. The number appears once, in the ring's centre.** It is % left, rounded, with R2's glyph before it when the level is `warn` or `bad`. Under it is the word `left`. Nothing beside the ring repeats it. The column beside the ring holds the reset line and the mini chart.
- **T3. The ring is the only level-coloured shape that is not a newest point.** The arc takes `--lvl-*` (R1, on the unrounded value). The chart's line, fill and older bars are neutral (`--text-2` family), and only the newest point takes the level colour, as the card's last dot does. There is no gradient (see Decisions).
- **T4. A ring is % left** (R4 for a ring). The arc starts at 12 o'clock and runs clockwise for `left`% of the circle. A full ring means plenty is left. A 1 pt tick across the track marks 20% (72° clockwise from 12), drawn above the arc, so the reader sees how near the arc is to yellow. At exactly 0 no arc is drawn, and at any value above 0 at least the round cap shows.
- **T5. The chart is chosen by the window's key.** `5h` gets five bars, one per clock hour, the last being the current hour. A key starting with `week` gets a line over the last 7 local calendar days, today last. Any other key (Grok `included` and `chat *`, Gemini models, a web `bot`) gets a line over the last 24 h, the card's span. Every chart's y is 0–100% left.
- **T6. A bar is its hour's lowest % left** (R7). An hour with no sample is a gap: a `--gap` slot the full height of the plot and no bar (R6). It is never a bar of 0. A measured 0 is a 2 pt stub, so it differs from a gap.
- **T7. A line breaks at gaps** (R6: more than 15 min between samples, or an error sample). This is the E41 **tile** week/other-key line, not the hover-card sparkline. A gap of 1 h or more gets a `--gap` band. Time before the first sample in range is left empty, with no band. The line is straight segments between points; it is not smoothed. If this tile line joins, A193 DIVERGEs.
- **T8. The tile never grows on hover** (R5). Hover and focus only change the row's background and show the chevron. The number of tile rows changes only when a round changes R3's choice.
- **T9. A held answer keeps its tiles.** When an account's latest answer is an error (a 429 or any other HTTP error) and an earlier answer since launch had windows, the row draws the **last good** windows: ring, number and chart. The reset line is replaced by a 10 pt Lucide `clock` and `held · 14m old`, the age of the last good answer, in `--text-2`. The chart's newest point is drawn hollow (a 1.5 pt level-coloured outline), because now was not measured. The ring and number keep full strength (see Decisions). The row's accessible label adds `held from 13:48, HTTP 429`. The card's `held until` still comes from the 429's `retry-after` (refresh R4). An error with no good answer since launch is the error line below.
- **T10. The row stays one button** (R8). Tiles, rings and charts are drawn inside it and are not focusable, and every SVG is `aria-hidden`. The accessible label lists each shown window as today and adds its reset (`5 hours 6% left, low, resets in 1 h 12 m`). The accessible description adds one phrase per chart, from its first and last values: `week, last 7 days: from 78% to 41% left`. ↑/↓, Return and the 400 ms focus card are unchanged.
- **T11. Reduced motion** (R10). The arc's length changes over 200 ms (`stroke-dashoffset`), like the bar's width today, and does not move at all under `prefers-reduced-motion: reduce`. Charts never animate. Nothing sweeps in on open.

### Size and layout
**Width: 400 pt** (was 320), with tiles **side by side** in a 2-column grid. 400 is the narrowest width at which each tile has a 64 pt ring and an 88 pt column beside it. The ring's 46 pt hole holds `100%` at 16 pt. The column holds `resets in 1h 12m` at 10 pt, and five 12 pt bars with 7 pt gaps (5×12 + 4×7 = 88). The glance plus the 300 pt card is 706 pt, which still fits beside each other on a 1280 pt screen. Stacking full-width tiles was rejected: five logins would need about 1,250 pt and would scroll on every laptop.

| Part | Spec |
|---|---|
| Glance | 400 wide. Body padding 6. Height follows content. Past `workArea.height − 40` the list scrolls and the gear row stays pinned, as before. |
| Row (`<button>`) | Padding 7 above, 8 below, 8 at the sides, radius 6, `--hover` on hover, the onboarding focus ring. Content width 372. |
| Name line | Unchanged: 18 tall, provider icon 16, name 13 semibold with an ellipsis, chevron on hover or focus. 6 below it. |
| Tile grid | 2 columns, 8 gap in both directions, so each tile is 182 wide. With 3 windows the third tile sits in the left column and the right cell stays empty, so every ring lines up. One window means one tile in the left column. |
| Tile | `--tile` fill, a 0.5 pt `--sep` border, radius 10 (the dashboard tile's radius), padding 10, so 162 inner. 102 tall. |
| Title | 12 tall: the window's name, 10/12 semibold, uppercase, +0.06em, `--text-2`, with an ellipsis. Names: `5 hours`, `week`, `week · opus`, `week · sonnet`, `included`, `chat · auto`, a Gemini model id. 6 below it. |
| Ring | 64 × 64, track and arc 9 wide (14% of the diameter), arc radius 27.5, round caps. Track `--track`, arc `--lvl-*`, 20% tick 1 pt in `--text-2` at 45%. |
| Ring centre | % left, 16/19 semibold, tabular figures. `--text` when `ok`; `--lvl-warn-text` or `--lvl-bad-text` plus an 11 pt glyph 2 pt before the number when `warn` or `bad` (R2). Under it `left`, 9/11 medium, `--text-2`. |
| Beside the ring | 10 gap, then a column 88 wide by 64 tall: reset line (13), 4 gap, plot (34), 2 gap, axis labels (11). |
| Reset line | 10/13, `--text-2`, tabular figures, with an ellipsis. Under 24 h away: `resets in 1h 12m`. Further away: `resets Tue 09:00`. Grok's rolling window: `back by 15:40`, or `rolling · full`. No reset time (MiniMax): the line is empty and keeps its height. Held: T9. A web window keeps today's tooltip `from your browser, 14:02` on its tile. |
| Bars (`5h`) | Five slots, bars 12 wide with 7 gaps, top corners radius 2, height = value × 34 / 100. Older bars `--trend-bar`. The current hour's bar is the level colour. Labels: the start hour of each slot (`10` `11` `12` `13`), then `now`, 9/11, `--text-2`, centred. |
| Line (`week*`) | 7 day slots, 12.6 wide each. A 1.5 pt `--text-2` line, `--trend-fill` under it down to 0, and a 2.5 pt-radius end dot at now in the level colour. Today's slot is drawn only up to now. Labels: one weekday initial per slot (`T F S S M T W`), with today's in `--text` semibold. |
| Line (other keys) | As above, over the last 24 h. Labels `−24h` at the left and `now` at the right. |

**Heights.** A tile is 10 + 12 + 6 + 64 + 10 = 102. A row with 2 windows is 7 + 18 + 6 + 102 + 8 = **141**, and each extra tile row adds 110. Five logins with 2 windows, plus the gear row and padding, come to about **745 pt**. A 13-inch MacBook Air's work area is about 860 tall, so the list limit is about 820, and they fit. One Claude login with 4 windows makes it about 855, and the list scrolls by about one tile, per the existing rule.

### What each chart reads
The glance today gets rows only (`glance` invoke and the `glance-rows` push, built by `refresh.mjs` `glanceRows` through `main.mjs`), and no history. E41 adds a `trend` per window to each row. Main builds it from **two `query` calls per build, with no account id**: `query("24h")` and `query("7d")`. Each call reads the current month's plan file (and the previous month's when the range crosses into it) once for every account. A build happens when the glance opens and when a round pushes `glance-rows`. That is twice per round in total, never per account, and it is on the main side, so the page gets only small arrays (R9: numbers and times).

| Key | Source | Mapping |
|---|---|---|
| `5h` | `query("24h")`, the account's `5h` segments | For each of the last 5 clock hours (the current one last), the lowest `100 − used` among points whose time falls in that hour. `query` already buckets by lowest left (~5 min wide), so the lowest of those is R7. No point in the hour gives `null`. Sent as `{ kind: "hours", from, values: [5 × (n \| null)] }`. |
| `week*` | `query("7d")`, that key's segments | Points kept from local midnight 6 days ago to now, mapped to `[t, 100 − used]`, segments as `query` split them (R6). Up to ~260 points (`query`'s 7 d buckets are ~34 min). Sent as `{ kind: "days", from, to, segs }`. |
| any other key | `query("24h")`, that key's segments | All points, mapped to left. `{ kind: "day", from, to, segs }`. |

No new recording is needed: every answer is already a `plan-` line (history R1), at most 5 min apart, so an hour has up to 12 samples and a week line has a point every ~34 min.

**Less than a day of history.** The axis labels always draw. Bars before the first sample are gaps (T6), so after a first launch the 5 h tile shows one or two bars and grey slots. The week line draws only where samples exist (today's slot) and leaves the earlier days empty, with no band (T7). With **no sample in range** at all, the plot shows `no history yet`, 9 pt `--text-2`, centred. The ring and number still show, because they come from the live answer and not from history.

### Tile states
| State | What draws |
|---|---|
| no answer yet (`checking`) | Two tiles titled `5 hours` and `week`: the empty ring track, `–` in the centre with no `left`, an empty reset line, and the plot area empty with its axis labels. |
| answered (`ok`) | T1–T7. |
| held (`held`, T9) | The last good tiles, with `held · 14m old` in the reset line and hollow newest points. |
| not signed in, or login expired | No tiles. One line, as today: `log-in` and `Not signed in · open to sign in`. |
| error with no good answer since launch | No tiles. One line, as today: `circle-alert` in `--text-2` and the row's `line` (`HTTP 429`, `Network error`). |

### Light and dark
The app follows macOS appearance through `prefers-color-scheme` (onboarding spec, "Colour tokens"). The glance keeps that and does not use the mockup's fixed navy.
- **Dark.** `--surface` `#2a2a2a` behind the glance, tiles `--tile` `rgba(255,255,255,.045)` with a `--sep` hairline, track `rgba(255,255,255,.12)`, arcs `#30d158` / `#ffd60a` / `#ff453a`. This reads like the mockup, but grey rather than navy.
- **Light.** `--surface` white, tiles `rgba(0,0,0,.03)` with the hairline, track `rgba(0,0,0,.08)`, arcs `#248a3d` / `#b58100` / `#d70015`, and the number in `--text` or the `--lvl-*-text` gold and red. The light yellow arc is the same dark gold as today's bar, because a true yellow cannot reach 3:1 on white.
- **Contrast.** The arc fills are the bar fills already measured against `--surface` (green 4.4, gold 3.4, red 5.4 light; 7.1, 10.2, 4.2 dark). The `--tile` tint changes those by less than 0.2, so all stay above 3:1. The centre number uses the measured text colours (4.5:1 or more).

**New tokens** (added to the "Tokens" table's set):

| Token | Light | Dark | Use |
|---|---|---|---|
| `--tile` | `rgba(0,0,0,.03)` | `rgba(255,255,255,.045)` | tile fill |
| `--trend-bar` | `rgba(110,110,115,.45)` | `rgba(161,161,166,.45)` | older `5h` bars |
| `--trend-fill` | `rgba(110,110,115,.14)` | `rgba(161,161,166,.16)` | area under a tile line |

`--gap` (gap slots and bands) and `--track` are the existing tokens.

### IPC
| Name | Kind | Change |
|---|---|---|
| `glance` / `glance-rows` | invoke / push | Each row's `windows[]` entry gains `trend` (the table above). `state` gains `held`. A held row also carries `heldSince` (ms of the last good answer) and keeps `line` (`HTTP 429`) for the accessible label. Numbers, times and fixed words only (R9). |

No other message changes. The card, `card-show` and the dashboard IPC are untouched.

### Scenarios
- **Good: Claude Max at 6% on 5h.** The left tile's ring is a short red arc that stops well before the 20% tick. Its centre reads `circle-alert 6%` in red semibold over `left`, beside `resets in 1h 12m`. Five bars step down (`81 64 40 22`, then a red `6` at `now`). The week tile's ring is a green arc at 41%, and its line falls from Thursday to today with a green end dot. `6` appears once.
- **Good: the Sonnet week drops to 18%.** The Claude row grows a second tile row. `week · sonnet` sits in the left column with a gold arc and `triangle-alert 18%`, and the right cell is empty. The glance grows by 110 pt on that round, not on hover (T8).
- **Good: first launch.** MiniMax's rings show its live numbers. Its 5 h bars are four grey gap slots and one bar at `now`, and its week plot is empty up to today, with a short line in today's slot. There is no reset line, because MiniMax sends none.
- **Bad: ChatGPT answers 429 at 14:10.** The tiles keep the 14:00 answer: rings, numbers and charts, with `held · 10m old` and hollow end points. The row is not replaced by `HTTP 429`, and the card reads `Last checked 14:10 · held until 14:13 (HTTP 429)`. At the next good answer, the `held` line goes and the reset line returns.
- **Bad: the laptop slept 02:10–06:40.** The E41 **tile** week line still breaks across that span over a `--gap` band (T7, A193). Nothing is drawn as 0%, and the two tile sides are not joined. If the 5 h tile's hours fall in that span, they are gap slots, not empty bars. The hover **card** sparklines for the same silence join with a slightly dotted inferred segment (R6 exception); see Hover scenarios.

### Decisions
| Decision | Why | The alternative |
|---|---|---|
| Glance 400 wide, tiles side by side | The narrowest width with a 64 pt ring and an 88 pt chart column. Five logins fit a 13-inch work area. | 320 with stacked full-width tiles, which needs about 1,250 pt and scrolls on every laptop |
| The number sits in the ring's centre | The ring and its number read as one object, which is the mockup's focal point. The column beside it is then free for the reset and a chart wide enough to read. | Beside the ring, which leaves the hole empty or holding a label, and costs the chart 60 pt of width |
| `left` under the number | Keeps R4's meaning on screen, so 6% is not read as 6% used. It replaces the mockup's `WEEKLY` label, which the title already says. | A window label in the ring, a repeat of the title |
| Flat level colour, no gradient | Colour means level (R1). A blue→violet or teal arc would make blue mean "fill", and `--s-1/2` blue and violet already name windows in the dashboard chart. A gradient across green and yellow would also show a level the window is not at. | The mockup's gradient arc |
| Neutral chart, level-coloured newest point | One coloured shape per meaning: the ring is the level, the chart is the shape of use. Same rule as the card's sparkline. | Level-coloured bars or line, where every old bar would claim a level it no longer has |
| Bars are each hour's lowest % left | R7, and one y meaning (% left) across the glance, card and dashboard. | % used per hour (the change), which reads as "how hard was I working" but is a second y meaning. Proposed below. |
| Week line over the last 7 calendar days, today last | Day initials line up with slots, today is always present, and it needs no Monday rule. | A Mon–Sun calendar week, which is nearly empty on Mondays |
| Other keys get a 24 h line | It is the card's span, and these windows' periods (rolling 2 h, daily) do not fit 5 h bars or a week | No chart for them, which makes Grok's and Gemini's tiles different in shape |
| Straight segments, not a smooth curve | A curve invents values between samples and can dip below the real low | The mockup's smoothed line |
| A held tile keeps full strength | A held red is still the last known truth, and fading it hides a warning. A faded light-mode arc would also drop below 3:1. Staleness is said in words (`held · 14m old`) and by hollow end points. | A muted, greyed ring |
| The trend is built in main from two all-account `query` calls | The page gets only small arrays and never reads history. Two file reads per build, whatever the number of accounts. | A `query` per account per open, or sending raw segments to the page |
| A grid with an empty cell for 3 windows | Rings line up down the glance, and the tile size never changes | Stretching the third tile to full width |
| Theme follows macOS; tiles are grey, not navy | The app's appearance rule, and the existing tokens | A fixed dark navy glance |

### What changes, by file
- `tray/glance.html`
- `tray/main.mjs`
- `tray/refresh.mjs`
- `tray/history/store.mjs`
- `docs/specs/minion-refresh.md`

In order: `glance.html` gets the tile, ring, charts, states, new tokens, the 400 width budget and the T10 labels. `main.mjs` creates the glance 400 wide and adds `trend` to rows. `refresh.mjs` must keep the last good answer's windows when an answer carries an error (a 429 or any other HTTP error must not overwrite them), and expose `heldSince` and state `held`; the 429's `retry-after` still drives `notBefore` and the card's `held until`. `store.mjs` gets a helper that turns the two `query` answers into each account's `trend`, kept beside `query` so it can be tested without Electron. The refresh spec's R4 and its 429 scenario need restating to match (owner: whoever holds that spec; this spec does not edit it). E41 itself leaves `glance-preload.cjs` (rows already carry everything), `card.html`, `app.html` unchanged. T-CARD-INFER later amends `card.html` `spark()` (R6 exception); it is not part of this E41 file list.

## Hover: the details card
**Where.** The card is its own frameless window, 300 pt wide (288 content plus padding), shown beside the glance:
- on the glance's left when there is room in the work area, which is the usual case for a menu-bar icon near the right of the screen; otherwise on its right;
- 6 pt from the glance's edge;
- with its top level with the hovered row's top, moved up as needed to stay inside the work area.

It is created with `focusable: false` and shown with `showInactive()`, so the glance keeps focus and does not hide on blur.

**Why a separate window, not a card inside the glance.** A card inside the glance has to grow the glance window. Growing it moves the rows below the pointer, so the next row slides away mid-hover. The glance would also have to widen to fit sparklines. A window beside it leaves every row where it was (R5), keeps the glance at 320, and matches the macOS hover-preview idiom (the Dock's previews, Finder's Quick Look). It costs one extra window and two IPC messages.

**Contents, top to bottom.**
1. **Header.** Provider icon and name (13 semibold). Each block states its own span, on its time axis (below).
2. **Week-only "last 5 h"** (only when `spark.short` is present). Drawn **first**, above the week spark, so a login with no sub-week window still shows the last few hours (operator 2026-12-16: *"I'd put last 5h on top"*). Grok is the usual case: it has no `5h` window (`parse.mjs` / `fetch-usage.mjs` expose none). This block is **not** a 5-hour limit and **not** a 5h window. `shortUse` (`tray/sparkspan.mjs`) returns the payload only when **every** window is week-class; a login that already has a short window (`5h`) gets none. Claude/MiniMax with a real `5h` window keep `spark()` and never get this block.
   - **Header.** The word `last 5 h` only. **No remaining %** on that line (operator 2026-12-16: *"without % so not indicating a sub window limit"*). If `rise` is 0 the right side may still say `none`, as the activity chart does — that is not a remaining %.
   - **Chart.** 30 pt tall (`H = 30`; `.spark.short` is 30 px or inherits `.spark`). Ylab hugs; spark fills. **y snaps to 20% bands** covering this span's % left (T-CARD-SPARK20; rec `docs/research/hover-card-spark-20.md`), not 0–100 and not E58's sample min/max. Convert each `shortUse` point `[t, used%]` to % left (`100 − used`); clamp 0–100; `shortUse` may keep emitting used %. `lo = 20 × floor(min / 20)`, `hi = 20 × ceil(max / 20)`; if `lo = hi` then 100 → 80–100 else `hi = lo + 20` (closed at the floor: a value on a grid line belongs to the band that starts there). Always ≥1 band in `{0,20,40,60,80,100}`. Map `y(v) = H − ((v − lo) / (hi − lo)) × H`. E58's `hi = lo + 1` pad is superseded. Line 1.5 pt in `--win-week`. One polyline of the converted points.
   - **Y labels.** 20% ticks in `[lo, hi]` as `{n}%` (`20%` not `20`), high at top. When every 20% tick is ≤3 labels, draw all (`0–20` → `20%` / `0%`; `20–60` → `60%` / `40%` / `20%`). When 4+ would overflow H=30 (`0–80`, `20–100`, `0–100`), draw ends plus middle: `hi%` top, the 20% multiple nearest `(lo+hi)/2` (tie: floor), `lo%` bottom — `0–100` → `100%` / `40%` / `0%`. Whole numbers only. Drop E58's one-decimal sample min/max (`81%` / `79%`, `80.4%` / `79.6%`). `.ylab` `space-between`, 2 or 3 spans. These are axis labels, not a remaining % on the header.
   - **Bands.** `--band-warn` (`LV.warn`–`LV.bad`, 10–20 unless Appearance moved the lines) and `--band-bad` (0–`LV.bad`) **only if they fall inside `[lo, hi]`**. Clip each rect to that overlap. Omit a band that is entirely off-plot. Do **not** keep the week spark's 0–100 band layout on this zoomed axis (a week sitting at ~80% left has no yellow or red in view).
   - **X.** 5 h ago → now (`from` … `to`). Two labels: `5 h ago` at the left, `now` at the right. **No future third**, no now-vertical at two thirds, no reset dashed lines, no 100% refill line, no present-value dot. Those belong to `spark()`. Do not route this chart through `spark()`. Do not add inferred-dash, `--gap` bands, or a tooltip. Aria keeps "no 5-hour limit"; it names the **snapped** range (`80% to 100% left`), not sample min/max.
   - **Unchanged elsewhere.** Glance bars, E41 tiles, the week-class `spark()`, and the dashboard stay 0–100% left with their usual bands. A real `5h` window still uses `spark()` (this block stays week-only); that painter's y is item 3 (T-CARD-SPARK20, same snap). Do not retouch `sparkspan.mjs` `sparkWindows` / T-CHART-PACE / `app.html`.
   - **Withdrawn: T-CARD-SHORT-SCALE (A235).** That rule mapped this chart **0–100% left** with full warn/bad bands so it matched the week spark. A 2-point week move in 5 hours is then a smear. The operator, 2026-12-17: *"can the sparkgraph for last sub-week window for those that don't have sub-week quota, be zoomed in vertical axis to see the changes in the window with top and bottom labelled"*. This later ask supersedes A235's 0–100% y. Height 30, header, and x stay. The week `spark()` stays 0–100% with bands.
   - **Live gap (T-CARD-SHORT-LIVE).** The zoom above is **on disk** (`tray/card.html` `show()` ~344–374: `lefts`, `lo`/`hi`, pad ≥ 1, `.shortplot` + `.ylab`, path `fill: none`). The operator's 2026-12-18 hover is still A235: no left % labels, spark full width under `last 5 h` (not ylab | spark), cream 0–100 `--band-warn`/`--band-bad` (not a path fill; not a 10–20 strip on a zoomed axis), x `5 h ago`/`now`. `spark.short` is present (the block is on screen). `card-short.test.mjs` is green (extract of disk `show()`). The live Electron `loadFile`d `card.html` **once** at 2026-12-17 23:18:26; zoom landed `71e5418` at 23:43:25. Glance ⚠ 21% is remaining, not proof this process restarted. See Where the code differs (T-CARD-SHORT-LIVE).
3. **One block per window**, every window, in `parse.mjs` order, separated by hairlines.
   - **Line 1.** The window's name (`5h`, `week`, `week · opus`), then % left right-aligned with R2's colour and glyph.
   - **Sparkline.** 30 pt tall. x over that window's own span, with "now" two thirds across: the left two thirds is the past (the last 5 h for `5h`, the last 24 h for `week*` and any other key), the right third is the future, half the past (2.5 h for `5h`, 12 h for the rest). A thin `--text-2` vertical line marks now, and the level-coloured present-value dot sits on it. If the window's `resetsAt` falls inside (now, end], a dashed vertical line in the window's colour marks it, with a faint flat line at 100% left from the first reset drawn. A `5h` sparkline also draws the week's reset when it falls in its range, in the week colour; a short window's resets at or after it are left out (see "Two window colours"). A login that expires inside the range gets a dotted `--lvl-bad` vertical line. Nothing else is drawn in the future. Hover hints on these lines are not built on the card (its window is non-focusable and mouse-only through its own page); the card's wrapping line `Grok resets Mon 10:12` already names each reset. The dashboard plan chart has no reset-line hints (no reset lines); it keeps expiry and even-pace hints.
     - **Y (T-CARD-SPARK20).** Short-class windows in `spark()` (`cls === "short"`, period ≤ 1 day, usually `5h`) **snap y** the same way as week-only last 5 h (item 2). `% left` from every point in `segs`, plus each meter's present `left` so the now-dot stays in range; clamp 0–100. Snap `lo` / `hi` as item 2 (`20 × floor(min/20)` / `20 × ceil(max/20)`; if `lo = hi` then 100 → 80–100 else `hi = lo + 20`; closed at the floor; always ≥1 band). Map `y(v) = H − ((v − lo) / (hi − lo)) × H` with `H = 30`. **Ylab** is item 2 ticks (`{n}%` on the 20% grid; ≤3 all, else ends plus middle; not sample min/max; not E58's one-decimal rule). Reuse `.shortplot` / `.ylab`; the five-label axis sits under the plot (`.shortplot .axis` column 2), not under the ylab. **Week-class** `spark()` (including Grok's week / Bot block) stays **0–100% left**, full-width, no ylab, full warn/bad bands. Empty segs and no present `left`: keep 0–100, no ylab. Do not route a real `5h` through `spark.short`. T-CARD-ZOOM-SHORT / A299 sample min/max y shipped; this supersedes that mapping — do not rewrite A236/A299 as if min/max never shipped.
     - **Bands.** Short-class: `--band-warn` (`LV.warn`–`LV.bad`) and `--band-bad` (0–`LV.bad`) **only if they intersect `[lo, hi]`**, clipped (same as last 5 h). Week-class: faint bands at 10–20% and 0–10% as today. Sampling holes get **no `--gap` band**.
     - **Consumption stays on a real short window.** Header remaining % (line 1), present-value dot, now-line, future third, reset dashes, faint 100% refill line, five-label time axis. Clip or omit any of those whose y is off-plot (the 100% refill line is omitted when 100 is outside `[lo, hi]`). **Do not** strip remaining % from the 5h header. **Do not** add remaining % / even-pace / future third / 5h-limit copy to week-only last 5 h (item 2). Even-pace shade is still R11 (not on the card); if it were drawn, clip it like bands — do not add it here.
     - The line is 1.5 pt in the window's colour (`--win-week` for `week*`, `--win-short` for every other key). **Measured** stretches (one `query` segment) are **solid**. **Inferred** joins (R6 exception) are **slightly dotted** (`stroke-dasharray: 1.6 3.2`) in the same colour and opacity. The level colour stays on the present-value dot (at zoomed y). Do not add a tooltip; hover hints are not built on the card.
     - The last point is a 2.2 pt dot in the level colour, at zoomed y.
     - Sampling holes and remaining refills are drawn as R6 says (join vs break).
   - **Line 2.** 11 pt `--text-2`: `resets 15:00` on the left and `in 1 h 12 m` on the right. When the provider sends no reset time (MiniMax today), line 2 is left out.
4. **Time axis.** Under each **window** sparkline (`spark()`), five labels across its whole span at 0, 1/3, 2/3 (exactly `now`), 5/6 and 1 of the width: start, mid-past, `now`, mid-future, end. A small `reset` label (in the line's window colour) sits under a reset line, and `expires` under the login's, when it clears every tick and the labels already placed. The sparkline's aria-label says `over the last 5 hours and the next 2.5 hours; resets at 15:10` (or 24 and 12 hours), with the reset clause only when the reset is in range (`the week resets at …` when it is the week's line on a short window's sparkline) and `; login expires at …` when the expiry is in range. Sampling holes and remaining refills follow R6 inside each span (dotted join vs break; no `--gap` band on the card). The week-only last-5-h chart's axis is only `5 h ago` / `now` (item 2).
5. **Login and freshness**, separated by a hairline, 12 pt `--text-2`, each with a 13 pt Lucide glyph:

| Login state | Glyph | Text |
|---|---|---|
| a refresh token is stored (Claude, ChatGPT, Grok) | `refresh-cw` | `Login renews automatically · expires 22:32` (the access token's time; "expires" is its next renewal point) |
| no refresh token, expiry known (Gemini) | `clock` | `Login expires Thu 14:32` |
| expired and renewal failed, or not signed in | `circle-alert`, in `--lvl-bad-text` | `Login expired — Sign in` (`Sign in` is a link: it opens the dashboard, which carries the sign-in controls from Accounts) |
| a static key (MiniMax) | `key-round` | `Plan key · does not expire` |
| expiry unknown | `clock` | `Login expiry unknown` |

   Then `Last checked 13:48`, the time of the last fresh answer. When the answer shown is held, the line reads `Last checked 13:48 · held until 14:12 (HTTP 429)`.

**Two window colours (2026-12-10).** The operator: "for graphs, choose two colors 1 for week 1 for 5hr (or whatever the sub-week window is, that could vary by provider), so that the solid line represents current value, the dashed lines can represent resets. a week reset will supersede a sub-week window reset, so only the week reset needs to be shown. Also however expiry can be shown with a different style". Class colours hold for both the card sparklines and the dashboard's "Plan left over time" chart. Dashed reset lines remain on the card; the dashboard plan chart dropped them (pace wedges only).
- **Classes.** `windowClass(key, resetsAt, now)` (one function and one period table, `tray/sparkspan.mjs`, pasted byte for byte into `app.html` and checked equal by a test) classifies by **period**, not name. A window is **short** only when its period is at most one day, otherwise **week** (the long class, purple). Periods: `5h` = 5 h (short); `week*` = 7 d (long); Grok `included` = the billing period (long, no repeat); Grok `bot` = the Grok Bot meter (long, no repeat). Any other key has no known period: it is long when its next `resetsAt` is more than a day away, short otherwise. That last rule is a heuristic, not a fact about the provider. The operator, 2026-12-10, looking at the Grok hover card: *"grok bot, doesn't seem to use the same template, and the labels and colors off"*. Both Grok windows were drawn blue; they are now the week colour.
- **Past span follows the class.** A short window's past is its own period, at most 5 h; a long window's is 24 h. The future is half the past.
- **Labels.** `included` is shown as **Grok usage** wherever a window label is drawn (glance rows, card, dashboard tiles, legend and aria-labels); `bot` is **Grok Bot**. Keys are unchanged in data and history. (Until 2026-12-10 `included` read "Credits".) Two same-class windows on a card (Grok usage and Grok Bot, both long) both use the week colour, since each card sparkline is separate; the dashboard chart draws the second at lower opacity and the legend names each.
- **Grok meters share one period row (2026-12-10).** The operator, looking at the glance and the Grok hover card: *"it shouldn't be grok bot and grok as separate, it should stick to the sub-week and week windows for each, just more compact I think"*. Research: both Grok meters reset **weekly** (`included` is the shared weekly pool; `bot.usage` is a weekly Grok Bot meter), and `parse.mjs` / `fetch-usage.mjs` expose no sub-week Grok window (the cookie-only chat rate limit is not read). So Grok uses the same period-labelled rows as every provider, with the meters of one period packed into one row. A `GROUP` table (`included` is `["week","Grok"]`, `bot` is `["week","Grok Bot"]`, identical in `glance.html`, `card.html` and `app.html`, checked by a test to hold only week-class keys) names the period and the short in-group name. Only grouped keys pack; Claude, ChatGPT, MiniMax and Gemini have one window per period and draw exactly as before, and a sub-week Grok window would get its own row under the same rule. Data keys and history are unchanged, and aria-labels keep the full names (`Grok usage, 96% left; Grok Bot, 80% left`). The meter is named "Grok Bot" everywhere except the glance's 58px % column, the one tight spot, where it shortens to "Bot" (operator, 2026-12-10: *"Bot == GrokBot except where space is really tight"*).
  - **Glance.** The row label is `week`, alone in the standard label column in the same style as `5h` and `week` elsewhere. The operator: *"format the grok and grok bot in such a way that is consistent with other accounts in the heading, window so that the label to the left of the usage bar says 'week', consistent with others"*. The two thin stacked bars (3 pt, 2 pt apart) sit in the standard bar column, so they start and end where every other account's bars do (a subgrid shares the row's three columns). The meter names ride with the % in the 58 pt right column: `Grok 86%` over `Bot ⚠ 15%`, 10/10, names in the secondary text colour, each % with its R2 glyph and colour. Each bar is a plain remaining fill (level colour = % left), the same shape as every other account: no Chat/Build/Other product segments on the bar and none in its aria-label (T-GLANCE-PLAIN). The two thin bars are two meters, not product slices. The glance has no Chat/Build caption. The hover card does not caption the split either (T-CARD-GRAPHS: graphs only).
  - **Card.** One block per period. `week` header with `Grok 96% · Grok Bot 80%` (the % at a normal card % size and weight, each in its own level colour; the names in the secondary text colour), one sparkline holding both series (Grok solid in the week colour, Bot the same colour at 45% opacity — a second series is never dashed as its style; **dashed vertical** still means a reset; **slightly dotted along the line** means inferred, R6), a dashed reset line per meter in range in that meter's shade, and a wrapping line `Grok resets Mon 10:12 · Grok Bot resets Tue 23:39`. Graphs only, same shape as MiniMax/Claude: no remaining bar, no Chat/Build caption (operator, 2026-12-17: *"the popup should be graphs"*).
  - **Dashboard.** One `week` tile with two compact meters inside (name in the secondary text colour, % left, bar, caption, reset). The chart already draws both series; its legend, tooltip and table name them `Grok` and `Bot`.
- **Grok usage parts (2026-12-10).** The operator: *"do some research into whether a grok account treats grok general usage and grok build/grok bot differently. If so, we need to be able to visualize those as two parts of the same account"*. Research (medium confidence): since June 2026 xAI has one shared weekly pool across Chat, Build/CLI, Imagine and Voice, shown as a percentage with a per-product breakdown (docs.grok.com/grok/faq). `included` is that pool (`cli-chat-proxy.grok.com/v1/billing?format=credits`). `bot` is a separate weekly meter (`bot.usage` on the computer hub); whether Bot also draws from the pool is contested, so it stays its own window and is not part of the split.
  - **Source.** CodexBar reads the same response as `config.creditUsagePercent` plus `config.productUsage: [{product, usagePercent}]`, with `product` `GrokChat` or `GrokBuild` (github.com/steipete/CodexBar: `Sources/CodexBarCore/Providers/Grok/GrokCreditsProxyFetcher.swift`, `Tests/CodexBarTests/GrokProductUsageTests.swift`; issue #4432). Its fixture: total 6 = `GrokChat` 4 + `GrokBuild` 2. Minion uses those names. Product names are matched case-insensitively by containing `build` or `chat`; any other product (Imagine, Voice, API) is lumped into `other`.
  - **Data.** `parseGrok` returns `included: [used, end, { parts: { chat, build, other } }]` (used percent each; numbers only). Like CodexBar, a split is dropped, leaving the plain `[used, end]`, when it is absent, has a malformed entry, sums more than 1 point away from `creditUsagePercent`, or the total is 0. `glanceRows` and the card payload carry `parts` on the window only when all three are finite numbers. History stores the total only: `record` keeps the first two elements of every window, so the split is never written.
  - **Drawing.** The remaining bar's fill is the total % left, in the level colour (R1, R4). Product slices are not part of that fill on the glance.
    - **Glance (T-GLANCE-PLAIN).** Operator, 2026-12-18, on the Grok week bar (gold remaining, Chat/Build/Other used segments, ⚠ 24%): *"for the summary lines, no need for the segments showing usage, that can be in the details for the account."* Assumption: the glance answers how much is left; Chat vs Build vs Other is account detail, and it already lives on the dashboard tile. `winBar` draws one level-coloured fill at % left and does not append product `<u>` segments (`c` Chat, `b` Build, `o` Other). Bar aria and `describe` name the window and % left, plus warn/bad (`week 24% left, getting low` or `, low`). They do not say `Chat N% used, Build N% used`. No caption under the glance bar. `parseGrok` still returns `parts` when the split is valid, and the glance payload may still carry `parts` (the dashboard needs them). The glance painter ignores `parts` for drawing and aria. Grok+Bot grouping is unchanged: one `week` row may still show two thin bars. Those are two meters, not product segments. T-CARD-GRAPHS "glance grok-split stacked bars stay" means those two meters stay; the product segments leave the glance.
    - **Glance (T-GROK-BARS).** Operator, 2026-12-18: Grok default glance had no 5h/week bars; caption `Grok Bot shares this allowance · billing un…`; MiniMax still 5h 100% / week 99%. Not a T-GLANCE-PLAIN painter bug: `winBar` still draws a plain remaining fill when `windows` exist. **Requirement this keeps:** `docs/REQUIREMENTS.md` — the glance is a quick look at plan remaining (no new F#).
      **Cause (today).** `parseGrokBot`: `isUnified === true` → `{ windows: {}, line: "Grok Bot shares this allowance" }` (Bot is not a second meter). `combineGrok`: if `billing?.error || billing?.ok === false` and bot has a line → `{ ok: true, line: "${bot.line} · billing unavailable", windows: { ...bot.windows } }` — empty when unified. `refresh.mjs` `gate`: every answer `held.set(id, usage)`, including this empty ok. `glanceRows`: windows only if `ok`. `glance.html`: bars only when `row.state === "ok" && row.windows.length`; else noline + `glyph("bad")` + `row.line`. The combine comment "either half can fail without hiding the other" is true when Bot has a meter; unified has none, so billing-down hides the week bar.
      **Rule.** When Bot shares the allowance (`isUnified`) and billing is unavailable:
      1. **Last stored `included` exists on this Mac** → glance still draws that week remaining bar (plain fill, T-GLANCE-PLAIN; `included` grouped as `week` as today). Row stays `ok`. `line` may mention billing (`Grok Bot shares this allowance · billing unavailable`). No extra caption row under the bar. No invented percent. Source, in order: this process's `held` (refresh R8), else the newest **fetched** `plan-` sample for that account that has `w.included` (`tray/history/store.mjs` `plan-YYYY-MM.jsonl` under `historyDir()` — same files as `newestWeb`; skip `err` lines, `src: "web"`, and lines with no `included`). Not `query()` (buckets). Not a new file. `combineGrok` still returns empty `windows`.
      2. **No stored `included`** (never used, or history empty of that key) → caption only (noline, that line). After `just run` this is still a bar when history has `included`. No invented `included`, 0%, or 100%.
      3. **Billing ok + unified** → `included` week bar as today; Bot is not a second meter.
      4. **MiniMax and Claude** → unchanged, including R4 (a 429 still overwrites last-good and the row is `HTTP 429`).
      History still records the real fetch (`onAnswer` sees empty windows; do not write last-good as a fake sample). Empty-ok lines must not hide an older `included` when reading. E41 tiles and T9 chrome stay T-E41-BUILD.
    - **Dashboard.** The account tile keeps the used-side split: to the right of the level-coloured fill, Chat and Build (two shades of the level colour) and Other (grey, only when 0.5% or more), plus the caption under the bar (`Chat 4% · Build 2%`, plus `· Other 1%` when Other is drawn). Tile aria still names each part: `Grok usage 94% left; Chat 4% used, Build 2% used`. With no `parts` the tile draws as before. The big figure stays the total % left.
    - **Hover card.** Unchanged (T-CARD-GRAPHS / A233–A234): graphs only (header + sparkline + axis). No remaining bar, no Chat/Build caption.
  - **Not verified live.** The field names are from CodexBar's source and tests; no API was called and no token was read for this change (fixture tests only).
- **Colours.** `--win-short` is blue, `#007aff` light and `#0a84ff` dark; `--win-week` is purple, `#8944ab` light and `#bf5af2` dark (6.04 and 4.07 against `--surface`). It was orange until the operator, 2026-12-10: *"use colors that are more different, red and orange are very similar"*: orange sat next to the red of `--lvl-bad` (low usage, login expiry). Blue and purple are well apart from the green, yellow and red level colours (R1) and the grey of now; blue is at least 3:1 too (4.02 light, 3.94 dark).
- **Lines.** Each window's history is in its class colour. **Measured** stretches (one `query` segment) are **solid**; **inferred** joins between those segments (R6 exception) are **slightly dotted** in the same colour and opacity — on the dashboard plan chart **and** on hover-card 5h / week / other-key sparklines. Two windows of one class (`week` and `week opus`) share the colour, and the dashboard tells them apart by opacity and legend, never by dash — dash/dot **along** a window line now means inferred. The card still uses dashed **verticals** (`3 2`) for in-range resets; do not confuse those with inferred dash along the line. The level-coloured present-value dot and the warn and bad bands are unchanged. R6 `--gap` bands stay on **E41 tiles** only; the dashboard plan chart (24 h / 7 d / 30 d / 3 mo) and the hover-card sparklines have none on sampling holes (R6 exception).
- **Resets (card).** Dashed vertical lines in the window's colour, in the future third only, on the glance card sparklines.
- **Resets (dashboard plan chart).** None drawn. No past `^` triangles, no future dashed or dotted *reset* lines (operator: *"I don't think the ^ markers are necessary or the dotted lines. The pace background is enough."*). Pace wedges stay. The solid now line stays. Login-expiry dotted line stays (it is not a reset).
- **Supersession.** If a week reset is in the future range, the **card** draws the week reset line and no short-window reset at or after it (those before it still are). On the dashboard, week reset only cuts the 5h pace wedges (R14); it is not a dashed line. The faint 100% line (not drawn at 13 mo or All; operator, 2026-12-10) starts at the first remaining refill in range, and at the week reset if that comes first, because the week reset resets everything. The `5h` card sparkline therefore shows its own reset in blue and the week's in purple when both are in its range.
- **Login expiry** is a different style: a dotted `--lvl-bad` **vertical** line (`stroke-dasharray: 0.1 3.2`; `expires`, `expired` with a time still ahead; `renews` auto-renews and is not drawn), with a small `expires` label where it clears the ticks, and a mention in the aria-label. The dashboard's legend reads: **solid** = measured window; **slightly dotted along the line** = inferred; **dotted vertical** = login expires (only while an expiry is drawn). No `reset` key.

**Why 5 h for the `5h` sparkline and 24 h for the rest.** The operator, 2026-12-10: "in the hover, I think for the 5hr graph, showing the last 5 hr window would be best. For week the last 24hrs."
- The `5h` window resets every five hours, so its current cycle is the last 5 h: the line shows this window's pace and how far it has fallen, not four earlier cycles.
- The week window moves slowly; 24 h is where its movement shows. Over 7 d the line is long and flat, and the dashboard carries that trend.
- Any other key (Grok `included` and `chat *`, Gemini models, a web `bot`) keeps 24 h.
- 24 h of history exists after the app's first day; the 5 h span needs only five hours.
- Each block carries its own time axis, so two spans never share one set of labels.
- **The future third.** The operator, 2026-12-10: "I'd like the time graphs to not use the right edge as 'now', but instead about two thirds of the way with a vertical line showing now, so that the reset time, if coming within the upcoming window can be also shown as a vertical line." The past span is unchanged; the right third (half the past) shows what is coming, so a reset inside it is a line, not just text. `spark.windows[key]` carries `{ from, to, now, segs }` with `to = now + past / 2`.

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

**Size.** The window keeps its 440 pt minimum width (`b56f4654`) and is resizable. When it opens on the dashboard and is shorter than 600, it grows to 600 tall. Charts stretch with the width.

**Layout, top to bottom** (page padding 20, gaps of 14):
1. **Back.** A plain accent button, Lucide `chevron-left` + `Accounts`. Esc and ⌘[ do the same thing. The window title becomes the account's name, and becomes `minion` again on Accounts.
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

The operator, 2026-12-10: "can you apply the same 'now' layout for the time graph in the accounts page as well". The layout is the glance card's (see the future third under the card's time axis).

| Element | Spec |
|---|---|
| y axis | 0–100% left. Gridlines and labels at 0, 50 and 100, plus labels at 10 and 20. Bands at 10–20 (`--band-warn`) and 0–10 (`--band-bad`). |
| x axis | Ticks: hours every 4 (24 h), days (7 d), weeks (30 d), months (13 mo), continuing across the future third. Labels in local time, 10 pt `--text-2`. "now" is a tick of its own, exactly two thirds across, labelled `now`; a tick label that would touch it is left out. |
| Now and the future | The selected range is the past and fills the left two thirds; the right third is the future, half the range (24 h shows 12 h ahead, 7 d shows 3.5 d, 30 d shows 15 d). A thin `--text-2` vertical **solid** line marks now. Lines and data stop at now, and hovering never reads past it. **No future dashed or dotted reset lines** (operator: *"I don't think the ^ markers are necessary or the dotted lines. The pace background is enough."*). Pace wedges continue into the future third (R14, R19). A login expiring in range still gets a dotted `--lvl-bad` line and an `expires` label where it clears the ticks (it is not a reset). From the first remaining refill in range, a faint flat line at 100% left (`--lvl-ok`, 35% opacity) runs to the right edge. The aria-label adds the future span and the reset times (spoken, not drawn). |
| Lines | One per window, 1.6 pt, in its window colour (`--win-short` blue, `--win-week` purple; never the level colours). A second window of the same class is the same colour at lower opacity. **Measured:** solid along consecutive good samples that `query` kept in one segment (≤15 min). **Inferred:** slightly dotted (`stroke-dasharray: 1.6 3.2`) joining two consecutive query-segments of that window when no remaining refill sits between them (R6 exception). A refill is a break: no solid or dotted diagonal through the jump from near-0 to 100%. Error samples are omitted. |
| `5h` at 7 d and longer | Hidden by default, because at those spans it is a smear (R7 keeps its lows). Its legend key is shown struck through, and clicking it shows the line. At 24 h it shows, with 5h pace wedges (R14). |
| Reset markers | **None.** No past 7 pt `^` triangles under the x axis, no future dashed reset lines, no legend `reset` key (operator: *"I don't think the ^ markers are necessary or the dotted lines. The pace background is enough."*). Login-expiry dotted line keeps its hit area and hint (`Login expires 13:54`). Pace-wedge hover in the future third still says `Even pace: 100% used by reset <time>`. |
| Gaps | **No `--gap` band and no `no data` on 24 h / 7 d / 30 d / 3 mo for sampling holes** (operator: *"why are there empty gaps in the usage"* / *"fill the gaps … slightly dotted line to indicate they are inferred"*). Draw inferred joins as R6 says; do not shade `--gap` for laptop sleep or a missed round. Time before the first sample in range stays empty (no invented start). **All** (history R17) may still band missing calendar days/weeks — calendar buckets, not 5-minute sampling holes. |
| Hover readout | A dashed vertical crosshair at the pointer time (not past now). Each visible line is read by interpolating along the **drawn** polyline at that time (solid or slightly dotted; operator: join point to point). Tooltip: time and each window's interpolated `n% left`. Not `no data` in a sampling hole. Across a refill jump, each side of the instant keeps its own value (no interpolated diagonal through the discontinuity). The tooltip flips to the left of the crosshair near the right edge. |
| Keyboard | The chart is focusable. ← and → move the crosshair one recorded sample at a time, and Home and End jump to the ends. |
| Legend | Under the chart. One key per window (a **solid** line sample, then the name). Each key toggles its line. A **slightly dotted** sample labelled `inferred` while any inferred join is drawn. **No reset triangle / dashed-reset key.** `login expires` (dotted **vertical**, `0.1 3.2`) only while an expiry line is drawn. |
| Accessible name | `<name>, plan left over the last 7 days`, plus a visually hidden table of each window's last value and lowest value in the range. |

**Empty and loading.**
- **Loading** (the history call has not answered). The chart box shows its axes with no lines, and `Loading…` centred in `--text-2`. There is no spinner, so reduced motion needs no special case.
- **No plan history in range** (a new account, or the app was off). The axes, then `No usage recorded in the last 7 days.` and, in 12 pt, `minion records usage every 5 minutes while it runs.`
- **Tokens by repo, before E36 part 2.** A Lucide `chart-no-axes-column` glyph, `No token history yet` (13 semibold), and `Token use by repo appears here once minion reads this Mac's session logs.` After part 2 is built, with nothing in range: `No sessions on this Mac used <name> in the last 7 days.` The chart and its table then follow history spec "The view" item 2, filtered to this account.
- **A removed account.** The glance cannot show it, so the dashboard cannot open on it. If it is removed while open, the view returns to Accounts.

**Back to Accounts.** Back, Esc or ⌘[ switches the view in place, with no window resize.

## Grok chat windows (E35.19)
The data side is `docs/specs/minion-accounts.md` "Grok chat limits (E35.19)". This section covers only how it shows.
- **One row, more windows.** A Grok account stays one glance row. Its windows, in order, are `included` (the CLI pool), then `chat auto`, `chat fast`, `chat expert` and `chat heavy`, for whichever modes answered.
- **Glance (R3, unchanged).** Grok has no `5h` or `week`, so the glance shows its first two windows: `included` and `chat auto`. Any other `chat *` window below 20% left adds a line, as Claude's Opus week does. When the CLI is not signed in, the first two are `chat auto` and `chat fast`.
- **Week-only last 5 h.** Because Grok has no 5h window, the hover card still draws the week meter's last 5 hours above the week spark (Hover item 2). That chart is the week meter on a 5 h x-axis, not a 5h window. Its y snaps to 20% bands (item 2 / T-CARD-SPARK20); the week spark under it stays 0–100% left. A real `5h` spark (Claude/MiniMax) snaps the same way in `spark()` (item 3) **and** keeps remaining % on the header — that is the only consumption difference from this block.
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
| `card-show` | push, main → card | `{ id, provider, name, windows: [{ key, left, resetsAt }], spark: { windows: { key: { from, to, segs: [[t, left], …][], refills: [ms] } }, short: { from, to, points: [[t, used%], …], rise } \| null } }, login: { state: "renews" \| "expires" \| "expired" \| "key" \| "unknown", at }, web: { state: "signedin" \| "expires" \| "expired" \| "check" \| "none", at } (Grok only, E35.19), checkedAt, heldUntil, heldWhy }`. `spark.windows[key]` is `query("24h", id)` mapped to % left and clipped to that window's own past span: `now − 5 h` for `5h`, `now − 24 h` for every other key, with `to = now + past / 2` (`sparkspan.mjs`). `refills` is `pastResets` on that window's samples in `[from, now]` — the same remaining-refill timestamps `drawChart` calls `resetsOf`. `query` still splits segs at 15 min; the join is at draw time. `spark.short` is `shortUse` on that history: week-class-only logins, last 5 h of the week meter as `[t, used%]`, `to = now` (no future third); null when any window is short-class. The card painter maps used → % left. `heldWhy` is a status word like `HTTP 429`. |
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
- **`docs/specs/minion-accounts.md`.** The R9 sentence above.

## Scenarios
- **Claude Max at 6% on 5h.** The glance shows a short red bar, `6%` in red semibold behind the `circle-alert` glyph, and the week bar green at 41%. The Opus week (72%) is not shown. The operator rests on the row. 400 ms later the card shows the 5h sawtooth **y-zoomed to that span's % left** with top/bottom ylab, three resets today, the last point red on the now-line, remaining **6%** still on the 5h header, `resets 15:00 · in 1 h 12 m`, and `Login renews automatically · expires 22:32`. The week spark under it stays 0–100%.
- **The Sonnet week drops to 18%.** The Claude row grows a third line, `sonnet`, in yellow with the `triangle-alert` glyph, because of R3. When the week resets, that line goes again.
- **Grok is not signed in.** Its row reads `Not signed in · open to sign in`. A click opens its dashboard with the sign-in controls under the header and an empty plan chart (`No usage recorded …`).
- **Grok with both sign-ins.** The glance row shows `included 82%` and `auto 64%`. After the operator spends Expert, a third line `expert 0%` appears in red, and the card's block reads `chat · expert` with `resets 15:40 · in 1 h 57 m` (E35.19). The card's **last 5 h** chart (above the week spark) zooms y to that span's % left and labels top and bottom; its header has no remaining %. Warn/bad bands are omitted while the week sits well above 20%.
- **Grok week at 24% left, with Chat and Build spend (T-GLANCE-PLAIN).** `included` is 24% left at level warn (gold fill, `triangle-alert`). The operator's glance showed ⚠ 24%, so the yellow line sits above 24; the default lines stay 20 and 10 (R1), and this scenario does not move them. `parts` is Chat 70, Build 4, Other 2 (used percents; they sum to 76). The glance Grok meter is one plain warn fill, 24% of the track: no `<u class="c">`, `<u class="b">` or `<u class="o">`. The % column reads `Grok ⚠ 24%`. The row's accessible name says `week 24% left, getting low` and does not say `Chat 70% used` or `Build 4% used`. A Bot meter on the same `week` row, when present, is a second thin bar (another meter, not a product segment). The dashboard tile still splits the used side and captions `Chat 70% · Build 4% · Other 2%`; its bar aria still names the parts. The hover card is still graphs only.
- **Good: Grok unified, billing down, last-good week (T-GROK-BARS).** A previous answer this process had `included` at 1% used (99% left). This round Bot is unified and billing is HTTP 500. The glance Grok row still shows the week remaining bar at 99% (plain fill). It is not noline. MiniMax on the same glance still shows its 5h and week bars.
- **Good: `just run`, billing already down, history has `included` (T-GROK-BARS).** The operator's screenshot: first fetch this process is empty ok (`Grok Bot shares this allowance · billing unavailable`). A prior session wrote `included` on a `plan-` line. The glance still draws that week remaining bar. Caption may mention billing. Not noline.
- **Good: no stored `included` (T-GROK-BARS).** Never used, or history has no `included` for this account. First answer is empty ok. The row is noline with that caption. No invented %.
- **Good: billing ok, unified (T-GROK-BARS).** `included` week bar as today. No Bot meter.
- **Bad: this is not T9 / not R4 (T-GROK-BARS).** A 429 still overwrites last-good and the row reads `HTTP 429` (refresh R4). This slice does not draw a clock, `held · 14m old`, or hollow points.
- **Good: Grok last 5 h vs week.** The week spark sits at ~80% left with yellow 10–20 and red 0–10 visible at the bottom (still 0–100%). The last 5 h line is the same week colour, zoomed so a 2-point week move (e.g. 81% → 79% left) fills the 30 pt plot, labelled `81%` at the top and `79%` at the bottom. Header is `last 5 h` with **no remaining %**. Claude (has `5h`) has no last-5-h block; its `spark()` 5h chart zooms the same way **and** keeps remaining % on the header.
- **Good: Claude 5h zooms like Grok last 5 h (T-CARD-ZOOM-SHORT).** 5h samples 81% then 79% left. The 5h spark fills the 30 pt plot (`y` 0 and 30, not `H-(v/100)*H` ≈ 5.7/6.3). Ylab `81%` top / `79%` bottom. Header still has remaining % (e.g. `79%`). Now-line, future third, reset dashes, present-value dot, five-label axis stay. Warn/bad bands omitted while both values sit well above 20%. Week spark under it is still 0–100% with full bands. Grok last 5 h still has no remaining % on its header.
- **Bad: 5h zoom by dropping remaining %.** The 5h header reads like Grok last 5 h (name only, no %). That is not this task.
- **Bad: week spark also zooms.** The week `spark()` maps `[lo, hi]` instead of 0–100, or Grok last 5 h gains a remaining %.
- **Bad: the laptop slept 02:10–06:40.** E41 **tiles** still break across that span and show a faint `--gap` band; nothing is drawn as 0%, and nothing joins the two tile sides (T7; A193 DIVERGEs if they join). Glance **row bars** are unchanged. On the hover **card** sparklines (5h, week, other-key) and the dashboard plan chart (24 h / 7 d / 30 d / 3 mo) the two known samples join with a **slightly dotted** inferred segment in the window colour; measured stretches on either side stay solid; there is no `--gap` band (R6 exception). Dashboard hover on the span interpolates, not `no data`; the card has no sparkline tooltip. If a remaining refill sits in that span, there is no segment through it (no dotted diagonal near-0 → 100%).
- **Bad: a 429.** Intended: the glance keeps showing the last good numbers, as E41's T9 specifies (not built; today the row becomes an error row reading `HTTP 429`). The card reads `Last checked 13:48 · held until 14:12 (HTTP 429)`, so a stale number is never mistaken for a fresh one.

### Where the code differs (T-CARD-INFER)

- `tray/card.html` `spark()` (~163–204): `GAP_MS = 3_600_000`; comment "Gaps are never joined (R6)"; a `--gap` rect between consecutive segs when `b - a >= GAP_MS`; one **solid** 1.5 pt path per query-seg; no `stroke-dasharray: 1.6 3.2` along the line. Reset verticals are already `3 2`; login expiry is already `0.1 3`.
- `tray/sparkspan.mjs` `sparkWindows`: payload has `from, to, now, segs, cls, resets, weekAt, fullAt, expiresAt, pace` and **no** `refills`. `segs` are `[t, left]` (reset timestamp dropped), so the card cannot run `pastResets` itself.
- `tray/app.html` `drawChart` (~4365–4396) already joins: `refillBetween`, `polylinesOf`, solid path per query-seg, then 2-point `stroke-dasharray: 1.6 3.2` when no remaining refill. Do not retouch it.
- E41 tile painters (glance T7) still split; glance row bars still T6. Unchanged on purpose.

### The test that fails today

`tray/card-spark.test.mjs` — parse/extract `function spark(` from `tray/card.html` (same shape as `tray/pagehead.test.mjs`: read the HTML, extract the function, no Electron, no `cd tray && node --test` whole suite). Keep-green is this file only (plus existing `sparkWindows` deepEqual if `refills` is added).

Red today:
1. Two consecutive good segs of one window, hole ≥15 min, no remaining refill → separate solid paths and a `--gap` rect if ≥1 h. After: solid measured + one 2-point path with `stroke-dasharray: 1.6 3.2` in the window colour; no `--gap` rect on that hole.
2. Near-0 then 100% in the hole (a remaining refill in `refills`) → still two unjoined paths, no dotted diagonal.
3. Reset vertical still `3 2`; login expiry still `0.1 3` (not along-the-line inferred dash).
4. Tile remainder: E41 week tile still splits (A193); this file does not paint tiles.

### Coder (T-CARD-INFER)

- **`tray/card.html` `spark()` only** for the join: drop the `--gap` loop; solid 1.5 pt per query-seg; 2-point inferred path `1.6 3.2` when `!refillBetween(p.refills, a[0], b[0])`. No tooltip. Do not change glance row bars.
- **`tray/sparkspan.mjs` `sparkWindows`:** add `refills: pastResets(hist?.[key] ?? [], from, to)` on each window (additive; do not touch `shortCycles` / T-CHART-PACE 5h wedge). Existing `sparkWindows` deepEqual tests gain `refills: []` (or the computed list). Card CSP is `script-src 'unsafe-inline'` with no modules, so do not paste `pastResets` into `card.html`.
- **Do not edit** `tray/app.html`, E41 tiles, `query` / `store.mjs`, `docs/ACCEPTANCE.md`, `docs/TODO.md`. Do not close T-CHART-PACE. Never kill operator pid 10329.

### Where the code differs (T-CARD-GRAPHS)

- `tray/card.html` `show()` (~409): `for (const x of ws) if (x.parts) b.append(segBar(x), el("div", "parts", partCaption(x)));` — that is the remaining bar and `Chat 4% · Build 53% · Other 14%` on the Grok week block. Helpers `segBar` / `partCaption` / `partSegs` ~248–278.
- Glance `glance.html` keeps the grok-split two meters (Grok and Bot, thin bars on one `week` row). That keep is not the Chat/Build/Other `<u>` segments; those leave the glance (T-GLANCE-PLAIN). `app.html` dashboard tile captions stay.

### The test that fails today (T-CARD-GRAPHS)

`tray/card-graphs.test.mjs` — parse/extract the window-block painter from `tray/card.html` `show()` (same HTML-extract shape as `tray/card-spark.test.mjs`; no Electron; not the whole tray suite). Keep-green of the dashboard caption and `parseGrok` parts is source presence, not a new painter. Glance `partSegs(` is not that keep (T-GLANCE-PLAIN).

Red today:
1. Grouped Grok `week` with `parts` on `included` → the block appends `.sbar` (`segBar`) and a `.parts` caption (`partCaption`). After: header `Grok % · Grok Bot %` + sparkline + axis only; that `if (x.parts)` append is gone.
2. `spark()` still runs for that block (graphs stay).
3. `tray/app.html` dashboard still appends `partCaption`. Do not drop `parseGrok` parts. The two Grok/Bot meters stay on the glance. Product `<u>` segments do not: glance `partSegs` is not a keep (T-GLANCE-PLAIN).

No A# yet (QA after this amend).

### Where the code differs (T-CARD-SHORT-ZOOM) — closed on disk

A236/A237 landed in `tray/card.html` (`71e5418`). Extract `cd tray && node --test card-short.test.mjs` is green. This block is the closed zoom, not the live gap (that is T-CARD-SHORT-LIVE below).

- `tray/card.html` `show()` ~344–374: `lefts` from `100 − used`, `lo`/`hi` of those, pad `hi − lo ≥ 1`, `y(v) = H − ((v − lo) / (hi − lo)) × H`. Warn/bad rects only when they overlap `[lo, hi]`. Path `fill: none`, `y(100 − u)`. `.shortplot` grid is ylab | spark; `.ylab` is `yfmt(hiL, loL)` then `yfmt(loL, hiL)`. Header `last 5 h` plus optional `none`. Axis `5 h ago` / `now`. `H = 30`.
- `tray/sparkspan.mjs` `shortUse` still `{ from, to, points: [t, used%], rise }`. `tray/main.mjs` ~339 still `spark: { windows, short: shortUse(...) }`. Do not reopen the painter.

### The test that fails today (T-CARD-SHORT-ZOOM)

Closed: `tray/card-short.test.mjs` A236/A237 extract of disk `show()`. Keep-green for T-CARD-SHORT-LIVE; it does not prove the live window.

### Coder (T-CARD-SHORT-ZOOM)

Closed. Do not retouch the last-5-h painter for T-CARD-SHORT-LIVE.

### Where the code differs (T-CARD-SHORT-LIVE)

- **Live window is A235; disk is zoom.** Operator 2026-12-18 screenshot (Grok default hover + glance ⚠ 21%): last 5 h has **no** left % labels, spark **full width** under `last 5 h` (layout is not `.shortplot`), thin purple line on a **full-height cream** band, x `5 h ago`/`now`. That cream is A235's 0–100 `--band-warn`/`--band-bad` rects, not the current path (`fill: none`) and not a 10–20 strip clipped to `[lo, hi]`.
- **`tray/main.mjs` `ensureCard()` ~276–297:** `new BrowserWindow` then `card.loadFile(path.join(here, "card.html"))` **once**. Later hovers only `webContents.send("card-show", payload)` (`~1177`). No mtime check, no `reload`, no second `loadFile`. The in-memory document stays the one from process start.
- **Measured 2026-12-18:** live Electron is this checkout's `tray/node_modules/electron/dist/Electron.app` with argv `…/Electron /Users/user/src/minion/tray`, started **2026-12-17 23:18:26**. Zoom commit `71e5418` is **23:43:25** the same night. Not a packaged `Minion.app`. Glance ⚠ 21% is the week's remaining; it is not T-GROK-BARS-after-restart (`40a058f` is 2026-12-18 11:12, still after this process start).
- **Not the payload.** `cardPayload` already sends `spark.short`. The last-5-h header is on screen, so `shortUse` returned points. **Not an extract miss in `show()`.** Disk `show()` already builds `.ylab`. CSS `.ylab` is 10px `--text-2` (same as `5 h ago`, which is visible); a 0-width ylab would still leave the spark inset if `.shortplot` were in the live DOM. The live layout has no ylab column, so the live document is the pre-zoom HTML.
- **`tray/sparkspan.mjs` `shortUse`, `tray/card.html` painter, glance, E41, dashboard:** not this gap.

### The test that fails today (T-CARD-SHORT-LIVE)

`tray/card-live.test.mjs` — no Electron; not the whole tray suite. Read `tray/main.mjs` `ensureCard` (and the `card-show` send in `hoverCard.measure`). `cd tray && node --test card-live.test.mjs card-short.test.mjs`. Keep-green: `card-short.test.mjs` stays green (disk painter already zooms). No A# (QA next).

Red today:
1. `ensureCard` contains one `loadFile` of `card.html` and no `mtime` / `reload` / second load. After: when `card.html`'s mtime is newer than the last successful load, the next hover reloads that file from disk, **waits for `did-finish-load`**, then sends `card-show` (a send during reload paints the old document or a blank one). Disk `show()` already lacks A235's `y = (v) => H - (v / 100) * H`; do not assert that as red.

Proof of this task is the live Grok hover after that reload (`.ylab` top/bottom % left, `.shortplot`, zoomed line, fill none), not the extract suite alone. Do not launch Electron in the test. Do not `pkill`.

### Coder (T-CARD-SHORT-LIVE)

- **`tray/main.mjs` `ensureCard` / hover `card-show` path:** reload `tray/card.html` from disk when its mtime is newer than the last load; wait until the document is ready; then send the payload. First create still `loadFile`s once. Do not destroy the window. Do not `pkill` Electron / `start.mjs`.
- **`tray/card-live.test.mjs`:** the red test above.
- **Do not edit** `tray/card.html` last-5-h `show()` (already A236/A237), `tray/sparkspan.mjs`, `tray/glance.html`, `tray/app.html`, E41, `docs/ACCEPTANCE.md`, `docs/TODO.md`.
- **Coder check (not a kill):** `ps -o lstart,etime,args -p <Electron pid>` vs `git log -1 --format=%ci -- tray/card.html`; in the live card document, `.shortplot` / `.ylab` absent today, present after the reload.

### Where the code differs (T-GLANCE-PLAIN)

- `tray/glance.html` `winBar` (~183–206): always calls `partSegs(bar, w)`, which appends `<u class="c|b|o">` on a window with `parts`. When `w.parts`, the bar aria-label is `LABEL + " N% left; " + partAria`.
- `tray/glance.html` `describe` (~241): appends `", " + partAria(w)` when `w.parts`.
- `tray/app.html` dashboard tile (`tileBars` / `paintAcct`, ~3741–3784): `partSegs` and `partCaption` — keep both. Tile aria still names the parts.
- `tray/card.html`: no remaining bar and no parts caption (T-CARD-GRAPHS already). Do not put them back.

### The test that fails today (T-GLANCE-PLAIN)

Glance `winBar` on a window with `parts` still appends `<u class="c|b|o">`. `describe` and the bar aria still add `Chat N% used, Build N% used`. After the coder pass those `<u>` nodes are absent on the glance, and glance aria/describe do not name product used percents. Dashboard `partCaption` and `parseGrok` parts stay.

`tray/card-graphs.test.mjs` A234 `assert.match(glance, /partSegs\(/)` passes today. It treats product segments as part of "stacked bars stay". That glance clause is not a keep. The two-meter layout stays; the `<u>` nodes do not. Do not drop the A234 checks for dashboard `partCaption` or `parseGrok` `parts:`.

No A# yet (QA after this amend).

### Where the code differs (T-GROK-BARS)

- `tray/usage/parse.mjs` `parseGrokBot`: `isUnified === true` → `{ windows: {}, line: "Grok Bot shares this allowance" }`. Keep. Do not copy `planUsagePercent` into `included`.
- `tray/usage/parse.mjs` `combineGrok`: billing down + bot has a line → `{ ok: true, line: "${bot.line} · billing unavailable", windows: { ...bot.windows } }`. Unified → empty `windows`. **Keep that shape** (no invented `included`). The keep of last-good is `gate`, not combine. The comment on `combineGrok` must say: either half can fail without hiding the other *meter*; when Bot shares the allowance there is no Bot meter, so billing-down must not hide last-good `included` on the glance (refresh R8).
- `tray/refresh.mjs` `gate`: every answer `held.set(id, usage)`, including this empty ok. **After:** when `provider === "grok"` and the new answer is `ok` with no windows: (1) if held already has `included`, keep those windows and the new `line`; (2) else read the newest fetched `plan-` sample for that id with `w.included` (`store.mjs`, same walk shape as `newestWeb`, not `query`) and use that `included` pair; (3) else leave windows empty. Do not do this for `ok: false` / 429 (R4). Do not do this for MiniMax or Claude. `onAnswer` still sees the real fetch (empty windows), then the merge for `held` only.
- `tray/history/store.mjs`: no new file. A small read of last fetched `included` (skip `err`, `src: "web"`, empty `w`) is enough; `newestWeb` is the pattern. Do not record last-good as a new sample.
- `tray/refresh.mjs` `windows()` / `glanceRows`: already pass held windows when `ok`. Unchanged once `gate` keeps `included`.
- `tray/glance.html` paint: `row.state === "ok" && row.windows.length` → bars; else noline + `glyph("bad")` + `row.line`. Unchanged (T-GLANCE-PLAIN). No T9 chrome.

### The test that fails today (T-GROK-BARS)

`tray/usage/accounts.test.mjs` — same `createRefresher` + stub `snapshot` harness as the existing 429 test. `cd tray && node --test usage/accounts.test.mjs` only.

Red today:
1. Grok id, round 1: `{ ok: true, line: "included 99% left", windows: { included: [1, null] } }`. Round 2: `combineGrok({ error: "HTTP 500" }, parseGrokBot({ isUnified: true }))`. Today `refresher.windows()[id]` is `{}` (no `included`). After: `included` still `[1, null]`. `glanceRows` for that row: `state === "ok"`, one window, `left === 99`.
2. **Restart.** Scratch `IAHP_USAGE_ROOT`. `record(id, t, { included: [1, null] })` writes a `plan-` line. **New** `createRefresher` (empty `held`). First Grok answer is that empty-ok. Today `windows()[id]` has no `included`. After: `included` still `[1, null]`, glance `ok` with `left === 99`. This is the operator's `just run` screenshot.
3. No stored `included` (no `plan-` line with that key, empty `held`): glance windows length 0; `line` matches `/shares this allowance/` and `/billing unavailable/`. No invented percent.
4. Keep-green: MiniMax/Claude 429 still overwrites (existing test b). `tray/usage/parse.test.mjs` "a unified Grok Bot shares the plan allowance" still has no second meter when billing is ok. Combine of billing-down + unified still has empty `windows`. An empty-ok `record` must not hide an older `included` when reading.

No A# yet (QA after this amend).

### Where the code differs (T-CARD-ZOOM-SHORT) — closed on disk

A299 landed sample min/max zoom on short-class `spark()` (`d7c92d3` / living `card-spark.test.mjs` A299). Last 5 h already A236/A237. **Y mapping superseded by T-CARD-SPARK20.** Then-true (do not rewrite A236/A299 as if min/max never shipped):

- Pre-A299: `spark()` `y = H - (v / 100) * H`, full LV bands, bare svg.
- After A299: `lo`/`hi` = sample min/max % left, pad `hi − lo < 1` → `hi = lo + 1`, ylab two sample % (`81%` / `79%`; one decimal when integers would match), `.shortplot` / `.ylab`, clipped bands. Last 5 h `show()` the same pad + two-span ylab.

### The test that fails today (T-CARD-ZOOM-SHORT)

Closed: `tray/card-spark.test.mjs` A299 extract of disk `spark()`. Keep-green of joins + `card-short.test.mjs` A236/A237 is then-true for sample ylab; (ao) supersedes those y asserts.

### Coder (T-CARD-ZOOM-SHORT)

Closed. Do not retouch as 0–100. T-CARD-SPARK20 owns the next y change on both painters.

### Where the code differs (T-CARD-SPARK20)

- `tray/card.html` `spark()` (~191–196, 243–244): `loL`/`hiL` = `Math.min`/`Math.max` of segs + present `left`; `if (hi - lo < 1) hi = lo + 1`; `yfmt` two sample %; ylab two spans `yfmt(hiL, loL)` then `yfmt(loL, hiL)`. 81/79 path fills the plot (y 0 and 30); ylab `81% 79%`.
- `tray/card.html` `show()` last-5-h (~375–377, 380, 393–394): same sample min/max, same pad, same two-span `yfmt`. 81/79 ylab `81% 79%`.
- Snap is missing: no `20 × floor` / `20 × ceil`, no closed-at-floor one-band, no N `{n}%` ticks, no ends-plus-middle. `.shortplot` / `.ylab` / `H = 30` / clipped bands / consumption split already exist — keep. Week-class `spark()` already 0–100, no ylab — keep.
- Glance row bars, dashboard Plan left, E41 tiles, `sparkspan.mjs`, scheduler: not this gap.

**81/79 vs rec ASCII.** Formula on 79 and 81 is `lo = 60`, `hi = 100` (79 sits in 60–80, 81 in 80–100; the span crosses 80). Rec ASCII that draws 80–100 for “81% then 79%” is the flat-81 band, not this pair. Operator: a trend that spans across a 20% line takes however many bands fit. Pin (ao) uses the formula: 81/79 → 60–100, ylab `100%` / `80%` / `60%`. 81-only stays 80–100, ylab `100%` / `80%`.

### The test that fails today (T-CARD-SPARK20) — pin (ao)

`(ao): sub-week sparks snap y to 20% bands; ylab is 20% ticks` — HTML-extract of `function spark(` and last-5-h `show()` from `tray/card.html` (same extract as A299 / A236; no Electron; not the whole tray suite). Fold into `tray/card-spark.test.mjs` and `tray/card-short.test.mjs`. `cd tray && node --test card-spark.test.mjs card-short.test.mjs`. Keep-green: inferred joins (A230–A232); week-class 0–100 no ylab; last-5-h header still no remaining % (A301); real 5h header still has remaining % (A300). Do not rewrite A236/A299 as if min/max never shipped — those living extracts that lock sample ylab (`81% 79%`) are then-true; (ao) supersedes their y mapping.

Red today:
1. Short-class `spark()` 12–18% left, `H === 30`. Today ylab two sample % (`18%` / `12%` or one-decimal); path fills that 6-point span. After: `[lo, hi] = 0–20`; ylab `20%` / `0%`; `y(v) = H − (v / 20) × H`.
2. Same painter 81 then 79% left. Today ylab `81% 79%`, path y 0 and 30. After: 60–100, ylab `100%` / `80%` / `60%` (three ticks); 81 and 79 do not fill the plot. 81-only: 80–100, ylab `100%` / `80%`.
3. 22–58% left → 20–60, ylab `60%` / `40%` / `20%`. 5–95% left → 0–100, ylab `100%` / `40%` / `0%` (ends plus middle; not `50%`).
4. Last-5-h `show()` on the same fixtures: same snap and ylab; header still `last 5 h` with no remaining %; x still `5 h ago` / `now`.
5. Week-class `spark()` still 0–100, no ylab. Warn/bad only if they intersect snapped `[lo, hi]`, clipped (81/79 60–100 still omits 0–20 bands).

No A# in this file (QA after this amend). Do not invent F#. Never Electron. Never `pkill`.

### Coder (T-CARD-SPARK20)

- **`tray/card.html` `spark()` and last-5-h `show()`:** same snap helper (or the same two lines) for `lo`/`hi`; replace the two min/max ylab spans with N `{n}%` spans (item 2 ticks). Keep `.shortplot` / `.ylab` / `H = 30`. Clip bands (and even-pace if present) to snapped `[lo, hi]`. Aria names the snapped range. Do not route last 5 h through `spark()`. Do not add remaining % to last 5 h. Do not strip remaining % from real 5h. Do not grow `.spark` height. Week-class unchanged.
- **Extract (ao)** as above. Living A236/A299 y-asserts that require sample ylab need to move to (ao); do not rewrite those A# blocks.
- **Do not edit** `tray/glance.html`, `tray/app.html`, E41, `tray/sparkspan.mjs`, `docs/ACCEPTANCE.md`, `docs/TODO.md`. Never `pkill` except the operator's own `just run`.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| The card is a separate window beside the glance | Rows never move under the pointer, and the glance stays 320 wide | A card inside the glance, which grows the window and shifts the rows |
| `5h` sparkline spans 5 h; `week` and other keys span 24 h | Operator, 2026-12-10: "in the hover, I think for the 5hr graph, showing the last 5 hr window would be best. For week the last 24hrs." The 5h line shows the current cycle; the week line moves visibly in 24 h | One 24 h span for every block (the earlier rule), which showed four old 5h cycles; 7 d, which is a flat smear for the week |
| The glance shows `5h` + `week`, plus any window under 20% | Two bars keep five accounts near 330 pt tall, and a warning is never hidden | Every window, which doubles Claude's height for numbers that are rarely low |
| y is % left everywhere | The glance, the card and the dashboard read the same way, and the threshold bands sit at the bottom | % used, as the history spec says, which flips meaning between the glance and its own chart |
| A bucket keeps its lowest % left | Colours warn about running out, and a mean hides the lows | A mean, which is smoother and hides near-misses |
| The dashboard is a view in the app window | One window, as in the onboarding spec, with one place for sign-in state | Its own window per account |
| Thresholds are strict (`< 10`, `< 20`) | The operator said "below" | `≤`, which turns a window yellow at exactly 20 |
| The light theme's yellow is a dark gold `#b58100` | A true yellow cannot reach 3:1 on white | `#ffcc00`, which nearly vanishes on white |
| Series colours are never red, yellow or green | In the charts, colour names a window; red and yellow name a level | Level-coloured lines, which make two meanings of one colour |
| Week-only last 5 h zooms y to the span and labels top/bottom | Operator 2026-12-17: *"can the sparkgraph for last sub-week window for those that don't have sub-week quota, be zoomed in vertical axis to see the changes in the window with top and bottom labelled"*. A 2-point week move on T-CARD-SHORT-SCALE / A235's **0–100% left** y is a smear. Still not a 5h limit (no remaining % on the header; x is 5 h ago → now). Warn/bad bands only when they fall in `[lo, hi]`. The week `spark()` stays 0–100%. Closed on disk (A236/A237). | Keep A235 0–100% left y with full bands |
| Every hover-card short-class spark zooms y the same way | Operator 2026-12-22: *"for all sub-week sparklines can you 'zoom' them in like you do the grok one. make it universal. The only difference would be that there's no consumption indications for the accounts that don't have sub-week windoes"*. Then-true at E58: real `5h` `spark()` was still 0–100. A299 shipped sample min/max zoom; remaining % / now / future / resets stay on a real short window. Week-only last 5 h still has none of those. Week `spark()` stays 0–100%. Do not rewrite A236/A237. **Y mapping superseded by T-CARD-SPARK20.** | Keep 5h on 0–100; or strip remaining % from 5h to match Grok |
| Sub-week hover y snaps to 20% bands | Operator 2026-12-22: *"I'd like the subwindow sparklines to show segments of 20% … labels on the left will just show an increment of 20"*. E58 min/max (`81%`/`79%`) fills the plot with a 2-point wiggle and reads as a remaining-quota pair. Glance already ticks 20% (R4). Both sub-week painters; week spark stays 0–100%. Rec `docs/research/hover-card-spark-20.md`. | Keep sample min/max ylab; grow H for six ticks; snap the week spark |
| The live card window reloads `card.html` when the file is newer than the last load | Operator 2026-12-18: T-CARD-SHORT-ZOOM is on disk, but the hover was still A235 (no ylab, full-width cream 0–100). `ensureCard` `loadFile`s once; this checkout's Electron started 2026-12-17 23:18:26, zoom `71e5418` at 23:43:25. Extract green is not live proof. | Keep one load for the process life (today's `ensureCard`); agent `pkill` of the operator Electron |
| Glance remaining bars do not draw Chat/Build/Other segments | Operator 2026-12-18: summary lines show how much is left; product slices are account detail. A 24% remaining bar that also stacks used slices reads as a usage chart. The dashboard tile keeps the split and the caption. Hover stays graphs only. Two Grok/Bot meters on one `week` row stay; `parseGrok` still returns `parts`. | Keep `partSegs` on the glance bar, which is what made the 24% bar look stacked |
| When Bot shares the allowance and billing is down, keep last-good week remaining on today's glance, including across `just run` | Operator 2026-12-18: Grok bars gone after restart, MiniMax still painted. In-process `held` is empty on first fetch. Last fetched `included` already lives on `plan-*.jsonl`. Caption-only only when that key was never stored. Not T9; a 429 still overwrites (R4). | Keep only this process (does not change the screenshot); invent a percent; treat this as a 429; or pull E41 T9 chrome |

## Proposed, not built
Promote any of these only on the operator's say-so.
- A chart button on each Accounts row that opens the dashboard (today the only way in is the glance).
- Showing the lowest level on the menu-bar icon itself (a red or yellow dot), so a warning shows without a click.
- A notification when a window crosses into yellow or red.
- Prev and next account arrows on the dashboard.
- Remembering the dashboard's range on disk.
- Carried over from the history spec: money estimates · exporting the history · alerts on a trend.
- From the E41 mockup, not done:
  - absolute units on the sub-line (`390 / 500 kWh`): no provider sends them;
  - the percentage repeated beside the ring;
  - the blue→violet and teal gradient arcs;
  - the fixed dark navy tile background;
  - a smoothed trend curve;
  - long titles (`WEEKLY TARGET`, `LAST 5 HOURS`) in place of window names;
  - bar labels `1h…5h` in place of clock hours.
- From E41's own choices: `5h` bars as % used in each hour (the change, "how hard was I working") in place of the lowest % left · a per-tile click target · a ring sweep on open (beyond R10).

*Amendment 2026-12-14 (operator: "the usage icon is not staying in sync with the real activity status"; "the popup should update its icon and show 'working', 'idle' as well").* The account hover card's header tints its icon green and says **working** while that account is on the working-now list (`docs/specs/minion-live.md`); it says **idle** when the extras section (**In use on this Mac** on darwin, **In use on this computer** otherwise) lists an agent but that account is not on the list; otherwise nothing. Those header words stay **working** and **idle**. An open card redraws when the list changes. *(The 30 s window and open/closed cadence are that spec, not a second clock here.)*

*Amendment 2026-12-15 (Help; operator: "I think a help section in the pane would be useful. Explaining why works best with tmux, what tmux does. A little blurb on how agents tracked. What plugins allow. Usage vs activity. Only TLDR with links to the website for more information.").* The popover's **…** menu gains **Help** (between Settings… and Quit), which opens the main window on its **Help** page; the macOS Help menu carries **Minion Help** for the same page. Help is the last entry of the main window's sidebar, set apart from the dashboards (it is not a setting). One card per topic (usage versus activity, how agents are tracked, why tmux helps, what plugins can do, privacy), each a one- or two-sentence TLDR and **Learn more ›**, which opens `https://snowcreeksoftware.com/minion/help.html#<topic>` in the browser. `tray/helptopics.test.mjs` fails if a card points at an anchor the website page lacks.
