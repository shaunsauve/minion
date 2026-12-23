# Acceptance Criteria — Minion

## Scope addendum 2026-12-09 — E41, glance tiles (A187–A209)

**What this covers.** `docs/EPICS.md` E41 (done means: the glance spec's E41 section, and these criteria), from the operator's ask of 2026-12-09: *"here's an example of what I'd like the usage to look like in the taskbar visual for each login. The headline number doesn't need to repeat."* Source: `docs/specs/minion-glance.md` § "The glance, as tiles (E41)" (rules T1–T11, the size and layout table, "What each chart reads", "Tile states", "Light and dark", "IPC"), plus `docs/specs/minion-refresh.md` R4. Nothing is built yet: every criterion is `PENDING`, and the build waits on the operator approving the mockup.

**How these are checked (shared by A187–A207).** One driven session of the real tray app, not a coded test. The agent launches the app with a **throwaway userData folder** (never the operator's `minion-watch` one) and seeded plan files, so every state is reproducible: Claude at 6% 5h / 41% week, a Sonnet week at 18%, a 429 after a good answer, a first launch, a sleep gap. It opens the glance, and reads **two channels**: the structural one (the glance page's DOM and its row payload, read through the app's own debug hook or `_shared/native_ax.py`) and the perceptual one (`screencapture -x -l <glance window id>`, one window by id, never the whole screen, judged against a written directive). Synthetic input goes to the app's own process only. Evidence is cited as `evidence:<run-id>/<file> sha256:<first 12>` plus the judge's sentence; captures stay out of git. Criteria grouped under one `Method` line are one commission and one run.

**Red-proofs are shared by failure mode.** A167-style economy: the tile renderer in `tray/glance.html` is broken once per mode (number repeated beside the ring, ring drawn as % used, a 0 drawn as a bar, a 429 overwriting windows), and every criterion that goes red is named in the first criterion of the mode. None has been run.

### A187 — The glance shows one tile per window R3 chooses, in a two-column grid
Covers:    `minion-glance.md` T1, R3 · `docs/EPICS.md` E41
Method:    journey — seeded app, glance opened, structural + perceptual
Check:     Seed Claude with `5h` and `week` only, then with the Sonnet week at 18%, then with Opus and Sonnet both below 20%. Open the glance each time.
Evidence:  the row's tile list read from the page: 2, then 3, then 4 tiles, titled `5 hours`, `week`, `week · sonnet`, (`week · opus`), in R3's order; the capture shows the name line and then the tiles, and with 3 tiles the third in the left column with the right cell empty. A provider without `5h` and `week` (Grok, Gemini) shows its first two windows.
Red-proof: break the window choice in `glance.html` so it shows every window; the 2-tile seed then shows 4 tiles and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A188 — The number appears once, in the ring's centre, with `left` under it and R2's glyph when warn or bad
Covers:    `minion-glance.md` T2, R2
Method:    journey — same session as A187
Check:     Seed 6% (bad), 18% (warn), 41% (ok), and the tile for each. Read each tile's text and capture it.
Evidence:  the tile's text contains the rounded number exactly once, inside the ring's centre element, with the word `left` under it; no number in the column beside the ring except inside the reset line's time; `circle-alert` before the 6%, `triangle-alert` before the 18%, no glyph on 41%; the capture shows the ring hole holding `100%` unclipped when seeded at 100.
Red-proof: re-add a percentage beside the ring (the mockup's repeat); the count of the number in the tile text becomes 2 and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A189 — Only the ring and each chart's newest point carry the level colour, and nothing is a gradient
Covers:    `minion-glance.md` T3, R1
Method:    journey — same session as A187
Check:     Seed 6%, 18% and 41% tiles. Read the computed fills and strokes of the arc, the chart line, the fill under it, the older bars and the newest point, then capture each tile.
Evidence:  arc and newest point resolve to `--lvl-bad`, `--lvl-warn`, `--lvl-ok` respectively (level on the unrounded value: exactly 10 is warn, exactly 20 is ok); line, area fill and older bars resolve to the `--text-2` family, `--trend-bar` and `--trend-fill`; no element's paint is a gradient; the capture agrees (grey chart, one coloured dot or bar).
Red-proof: shared with A188's broken renderer plus a level-coloured old bar; the old bar's fill reads a level colour and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A190 — A ring is % left: 12 o'clock start, clockwise, a 20% tick above the arc, a cap at any value above 0
Covers:    `minion-glance.md` T4, R4 (as restated)
Method:    journey — same session as A187, seeds 0, 1, 20, 50, 100
Check:     Seed one tile at each value. Read each arc's start angle and swept length from the page, and capture them.
Evidence:  the arc starts at 12 o'clock and sweeps `left`% of the circle clockwise (50 gives a half circle on the right side first); 100 is a full ring; 0 draws no arc, 1 draws a visible round cap; the 20% tick is at 72° clockwise from 12, 1 pt wide, and sits above the arc in paint order; the 6% capture shows the arc stopping before the tick.
Red-proof: draw the arc as % used (`100 - left`); the 6% tile shows a near-full ring and this reports DIVERGE. Shared with A188's red. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A191 — The chart kind follows the window's key
Covers:    `minion-glance.md` T5
Method:    journey — same session as A187, with a Claude, a Grok and a Gemini account seeded
Check:     Open the glance and read each tile's chart kind and axis labels.
Evidence:  `5h` has five bars; every `week*` key has a line over 7 day slots, today last; Grok `included` and `chat *`, every Gemini model and a web `bot` have a line over 24 h labelled `−24h` and `now`; every chart's y-axis is 0–100% left (a 100% value reaches the plot top, a 0 value the bottom).
Red-proof: map `included` to the 5-bar chart; the Grok tile shows bars and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A192 — A bar is its hour's lowest % left, an empty hour is a gap slot, and a measured 0 is a stub
Covers:    `minion-glance.md` T6, R6, R7
Method:    journey — seeded `plan-` samples for five clock hours
Check:     Seed hour samples such that one hour holds 81, 40 and 55 (lowest 40), one hour has no sample, one hour holds a measured 0, and the current hour holds 6. Open the glance and read the 5 h bars.
Evidence:  bar heights (value × 34/100 pt) are 40 for the multi-sample hour (not the 58.7 mean); the empty hour is a `--gap` slot the full plot height with no bar; the measured-0 hour is a 2 pt stub, distinguishable in the capture from the gap; the current hour's bar is the level colour and older bars are neutral.
Red-proof: draw a missing hour as a 0-height bar, or take the hour's mean; the gap slot disappears or the 40 reads 59 and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A193 — A chart line breaks at gaps, shades gaps of an hour or more, and is straight
Covers:    `minion-glance.md` T7, R6 · scenario "the laptop slept 02:10–06:40"
Method:    journey — seeded week and 24 h samples with a 4 h 30 m silence and an error sample
Check:     Open the glance and read the line's path and bands, and capture the week tile.
Evidence:  the path is split into separate subpaths across the silence and at the error sample (no segment joins the two sides, no point at 0); a `--gap` band spans the 4 h 30 m; a 20 min silence breaks the line with no band (more than 15 min breaks, under 1 h has no band); time before the first sample is empty with no band; the path uses straight segments only (no curve commands).
Red-proof: join across the gap; the path is one subpath and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A194 — A tile never grows on hover or focus, and the tile-row count changes only when a round changes R3's choice
Covers:    `minion-glance.md` T8, R5
Method:    gesture — synthetic pointer move and focus to the specific process, window bounds read back
Check:     Read the glance window's height and each row's rect, move the pointer over each row and Tab-focus each row, read again; then push a round that takes the Sonnet week from 21% to 18%.
Evidence:  no rect or window height changes under hover or focus (only the row background and chevron); after the round the Claude row grows by exactly one tile row (110 pt).
Red-proof: add a hover-only tile detail; the height changes on hover and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A195 — A held answer keeps its tiles, says how old it is, and draws the newest point hollow
Covers:    `minion-glance.md` T9 · scenario "ChatGPT answers 429 at 14:10" · `docs/EPICS.md` E41
Method:    journey — a fake provider endpoint on a harness port (34000–47999) answers good, then HTTP 429 with `retry-after: 180`
Check:     Run one round with a good answer, then a round that gets the 429. Open the glance, and open the card.
Evidence:  the row still has its ring, number and charts from the good answer at full strength (not faded); the reset line is a 10 pt `clock` and `held · <age>`, the age of the good answer; the newest chart point is a 1.5 pt level-coloured outline with no fill; the row's accessible label ends `held from <time>, HTTP 429`; the card reads `Last checked <time> · held until <time> (HTTP 429)` with the time from `retry-after`; the row is not an `HTTP 429` line.
Red-proof: let the 429 overwrite `windows()` (today's refresh behaviour); the row becomes the error line and this reports DIVERGE. This is also the red for A196 and A208. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A196 — Hold ends at the next good answer, any HTTP error holds, and an error with no good answer is the error line
Covers:    `minion-glance.md` T9 (last sentence), "Tile states"
Method:    journey — same fake endpoint as A195
Check:     (a) after the held state, let the next round answer good. (b) Answer a 500 after a good answer. (c) On a fresh launch with no good answer, answer 429.
Evidence:  (a) the `held` line goes, the reset line returns and the newest point is solid; (b) tiles held with `held · <age>` and the label naming `HTTP 500`; (c) no tiles, one line with `circle-alert` in `--text-2` (not red) and `HTTP 429`.
Red-proof: shared with A195. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A197 — The row stays one button, SVGs are hidden from assistive tech, and the label and description carry the reset and the charts
Covers:    `minion-glance.md` T10, R8
Method:    journey — accessibility tree read through `_shared/native_ax.py` and the page DOM
Check:     Read the Claude row's accessibility node, Tab through the glance, press Return on a row, and wait 400 ms on a focused row.
Evidence:  one focusable button per row and nothing focusable inside it; every SVG has `aria-hidden`; the label reads like `5 hours 6% left, low, resets in 1 h 12 m` for each shown window; the description holds one phrase per chart such as `week, last 7 days: from 78% to 41% left`; ↑/↓ move between rows, Return opens the dashboard, and the focus card appears after the same delay as hover.
Red-proof: drop `aria-hidden` from a ring SVG, and make the tile focusable; the tree shows extra nodes and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A198 — Under reduced motion the ring does not animate, and charts never animate
Covers:    `minion-glance.md` T11, R10
Method:    gesture — computed transition read with the preference on and off, then a frame sample
Check:     With macOS reduce motion off, change a window's value and sample the arc over 300 ms; repeat with reduce motion on. Open the glance and sample the charts.
Evidence:  reduce off: the arc's `stroke-dashoffset` changes over 200 ms; reduce on: it jumps in one frame; charts and the open itself show no sweep in either mode.
Red-proof: add a chart draw-in transition; frames differ across 300 ms and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A199 — The glance is 400 pt wide with a 2-column grid of 182 pt tiles
Covers:    `minion-glance.md` § Size and layout (Glance, Row, Tile grid, Tile)
Method:    journey — window bounds and element rects read back, capture by window id
Check:     Open the glance with one, two and three windows on a row.
Evidence:  window width 400; body padding 6; row content width 372; tile grid 2 columns with an 8 gap both ways; each tile 182 × 102 with a 0.5 pt `--sep` border, radius 10 and padding 10; one window gives one tile in the left column, three give the third in the left column and the same tile size; rings line up down the list.
Red-proof: stretch the third tile to full width; its rect is 372 wide and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A200 — Each tile's parts have the specified size, text and format
Covers:    `minion-glance.md` § Size and layout (Title, Ring, Ring centre, Beside the ring, Reset line)
Method:    journey — same session as A199, rects and computed styles read, capture judged
Check:     Open the glance with Claude, Grok (rolling window), MiniMax (no reset) and a web `bot` window seeded.
Evidence:  title 10/12 semibold uppercase `--text-2` with an ellipsis, 12 tall, 6 below; ring 64 × 64, 9 pt track and arc, arc radius 27.5, round caps; centre 16/19 semibold tabular with `left` 9/11 under it; the column beside the ring is 88 × 64 (reset 13, gap 4, plot 34, gap 2, labels 11); reset text is `resets in 1h 12m` under 24 h, `resets Tue 09:00` beyond, `back by 15:40` or `rolling · full` for Grok; MiniMax's line is empty and keeps its height; the web tile keeps the tooltip `from your browser, 14:02`.
Red-proof: shared with A199 (change the column width); a rect no longer measures 88 and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A201 — The two chart kinds have the specified geometry and labels
Covers:    `minion-glance.md` § Size and layout (Bars, Line rows)
Method:    journey — same session as A199, rects and paths read, capture judged
Check:     Read the 5 h bars and the week line on the 6% / 41% seed, and a 24 h line.
Evidence:  bars 12 wide with 7 gaps (5 slots span 88), top radius 2, height value × 34/100, older bars `--trend-bar`, newest in the level colour, labels the start hours then `now` at 9/11; week line over 7 slots 12.6 wide, 1.5 pt `--text-2` line, `--trend-fill` under it down to 0, a 2.5 pt-radius end dot at now in the level colour, today's slot drawn only up to now, labels `T F S S M T W` for that day sequence with today's in `--text` semibold; 24 h line labels `−24h` and `now`.
Red-proof: shared with A199 (change the bar gap to 6); the bars span 84 and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A202 — Row and glance heights follow the spec, and past the work-area limit the list scrolls with the gear row pinned
Covers:    `minion-glance.md` § Size and layout ("Heights", Glance row)
Method:    journey — glance bounds read back with 1, 3 and 5 logins, and on a work area of known height
Check:     Open the glance with a 2-window row, then add tile rows and logins until the content exceeds `workArea.height − 40`.
Evidence:  a 2-window row is 141 pt tall and each extra tile row adds 110; five 2-window logins plus gear row and padding come to about 745 pt; past the limit the window stops at `workArea.height − 40`, the list scrolls and the gear row stays pinned at the bottom.
Red-proof: let the window grow past the limit; its bottom leaves the work area and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A203 — Trends are built in main from two all-account `query` calls per build, and mapped per key as specified
Covers:    `minion-glance.md` § "What each chart reads" (first paragraph and mapping table), R9
Method:    read-back — a seeded month of `plan-` lines for three accounts, the `trend` helper in `tray/history/store.mjs` called through the app's glance invoke, and a count of plan-file reads
Check:     Open the glance, then push one round, with three accounts and a seed whose hours, days and gaps are known.
Evidence:  per build exactly two `query` calls (`24h`, `7d`) with no account id, so two reads of the month file (a third only when the range crosses into the previous month) whatever the account count; each row's `trend` is `{kind:"hours",from,values:[5]}` for `5h`, `{kind:"days",from,to,segs}` for `week*` (kept from local midnight 6 days ago, values `100 − used`) and `{kind:"day",from,to,segs}` otherwise; the page receives only numbers and times, never a token, email or raw body.
Red-proof: call `query` once per account; the read count becomes 6 and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A204 — With less than a day of history the axes still draw, the bars gap, and an empty range says `no history yet`
Covers:    `minion-glance.md` "Less than a day of history" · scenario "first launch"
Method:    journey — a first-launch seed with two samples in the current hour only, then an empty history
Check:     Open the glance for MiniMax in both seeds and capture the row.
Evidence:  the 5 h tile shows gap slots before the first sample and a bar at `now`; the week plot is empty up to today with a short line in today's slot and no band before the first sample; with no sample in range the plot reads `no history yet` (9 pt `--text-2`, centred) while the ring and number still show.
Red-proof: seed no history and break the empty state; the plot is blank without the sentence and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A205 — The checking, signed-out and error states draw as the Tile states table says
Covers:    `minion-glance.md` "Tile states"
Method:    journey — launch before the first round ends, then seed a signed-out login and an error with no good answer
Check:     Open the glance immediately after launch, then in each seeded state.
Evidence:  checking: two tiles `5 hours` and `week` with an empty track, `–` and no `left`, an empty reset line and an empty plot with axis labels; signed out: no tiles, `log-in` and `Not signed in · open to sign in`; error: no tiles, `circle-alert` in `--text-2` and the row's `line`; a click on a signed-out row opens the dashboard.
Red-proof: draw tiles for the signed-out row; tiles appear and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A206 — The glance follows macOS appearance with the new tokens, and every level colour keeps 3:1 against the surface
Covers:    `minion-glance.md` "Light and dark" and its token table
Method:    journey — the app run under dark and then light appearance, tokens and pixels read, capture judged
Check:     Open the glance under each appearance and read the resolved token values and the arc, track and number colours.
Evidence:  `--tile`, `--trend-bar`, `--trend-fill` resolve to the table's light and dark values; arcs are `#30d158 / #ffd60a / #ff453a` dark and `#248a3d / #b58100 / #d70015` light; the surface is grey, not navy; sampled arc pixels against the surface pixels measure at least 3:1 and the centre number at least 4.5:1 (the measurement is reported with its method).
Red-proof: set the light yellow arc to `#ffd60a`; it measures under 3:1 on white and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A207 — The glance IPC carries `trend`, the `held` state, `heldSince` and `line`, and no secret
Covers:    `minion-glance.md` § IPC, R9 · `tray/glance-preload.cjs` unchanged
Method:    read-back — the `glance` invoke result and a `glance-rows` push captured in the seeded session
Check:     Capture both payloads with a held row and a good row.
Evidence:  each window entry has `trend`; the held row has `state: "held"`, `heldSince` (ms) and `line: "HTTP 429"`; no other message changed (`card-show` and the dashboard IPC payloads equal their pre-E41 captures); `tray/glance-preload.cjs` is byte-identical to `HEAD~` of the build commit; no token, refresh token, email or raw body appears in either payload.
Red-proof: put the raw error body in `line`; the payload fails the no-body check and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run

### A208 — The refresh spec's R4 no longer describes the 429 overwrite and agrees with the glance spec's T9
Covers:    `minion-refresh.md` R4 and its 429 scenario · `minion-glance.md` T9, § "What changes, by file"
Method:    inspection — read of the two named files, then the behaviour from A195
Check:     Read `docs/specs/minion-refresh.md` R4 and the "Claude answers 429" scenario, and `refresh.mjs`'s handling of an error answer.
Evidence:  R4 and the scenario say the last good windows are kept, state `held` and `heldSince` are exposed, and the row keeps its tiles with `held · <age>`; neither says the last good answer is overwritten or that the row is an error row; the `retry-after` and `notBefore` text still holds and the card's `held until` is unchanged; the behaviour in A195 matches what R4 says.
Red-proof: the text today (R4 says "the last good answer is overwritten … the glance row is an error row") fails this, so it is red now, and it is the criterion's red. Seen by reading, 2026-12-09.
Ran-on:    inspection — read of both files, as declared
Verdict:   DIVERGE — 2026-12-09, `minion-refresh.md` R4 still describes the overwrite; owner of that spec restates it (glance spec says so)

### A209 — The card, the dashboard, the row order and the gear row are unchanged
Covers:    `minion-glance.md` E41 intro ("the card and the dashboard are unchanged"), "Order and footer", "What changes, by file"
Method:    journey — before/after captures of the card and dashboard windows, plus a diff read
Check:     With the same seed, capture the card (`card.html` window) and the dashboard by window id on the pre-E41 build and the E41 build; read `git diff --stat` of the build.
Evidence:  card and dashboard captures judged the same against the directive "same rows, sparklines, reset lines and `Last checked … held until` line"; the rows keep `accounts.json` order; the gear row is the same; the diff touches only `tray/glance.html`, `tray/main.mjs`, `tray/refresh.mjs`, `tray/history/store.mjs` and `docs/specs/minion-refresh.md` (plus tests), not `card.html`, `app.html`, `glance-preload.cjs`.
Red-proof: edit `card.html` in a copy; the diff check names it and this reports DIVERGE. Not yet run.
Ran-on:    not yet run — authored before dispatch
Verdict:   PENDING — authored 2026-12-09, not yet run
