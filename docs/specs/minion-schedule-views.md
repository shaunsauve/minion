# Schedule views

Canonical requirements for the **Scheduler** topic: a timetable of **when jobs fire**.

This file is the calendar: views, chips, the occurrence walk, and where details live. Layout, spacing, and chrome are **not** in this file — those come from a design rec written from this spec only (Calendar.app chrome, 720 pane, existing tokens). Do not open today’s table as a source.

Engine firing, SC1–SC18, Custom `nextRun`, Jobs list, glance **Scheduled**, and the maker form stay in `docs/specs/minion-plugins.md`, `docs/specs/minion-schedule-maker.md`, and `docs/specs/minion-jobs.md`. This file owns the Scheduler **page** and the `occurrences` contract. SC19 stays the Jobs analog. A chip is an occurrence of a **job**; click opens that job (`jobId`), not a schedule row.

---

## One task

Open Scheduler and see **when** jobs will fire this day, week, or month, or read the next 30 days as one list (**Schedule**). Click a chip to open that job. Details (prompt, project, agent, history, edit, run, delete) are on the **job page**.

---

## Always

1. **Four views.** Segmented **Day | Week | Month | Schedule** (E77). Default **Week**. Prev / next move one unit of the current view (Schedule: 30 local days). In Day, Week and Month **Today** (`#today`) jumps the cursor to local today in that view. In Schedule the button is hidden (T-SCHED-NOTODAY): choosing Schedule sets the cursor to local today, so the list opens at today.
2. **Local calendar.** Same zone as the maker (SC5). No timezone picker. Day is local midnight → next midnight `[from, to)`. Week is seven local days from the locale’s first weekday (`Intl` weekInfo, else Sunday) → +7 days. Month is that calendar month; the grid may show leading/trailing days of adjacent months (muted cells) and the query range is the **visible grid** `[first cell midnight, last cell next midnight)`. Schedule is `[cursor local midnight, +30 local days)` (calendar days via `addDays`, so a DST change does not shift the end).
3. **Plan, not history.** Each chip is a **planned** occurrence in the visible range. Last result stays on the job page. Past planned times in range still appear. Disabled schedules still appear (**muted**). The engine’s stored `nextRun` is one future instant for firing; the calendar does not read only that field.
4. **Chip is time + job name.** Off is muted. A live run uses existing `chip run` (progress text if SC18 has one, else **running**) on the matching occurrence in view. Click → job page, **job id** (`ui.openTopic({ topic: "job", open: jobId })`). The same job may appear N times in a range.
5. **Trigger-only** (`when.kind === "trigger"`): **On trigger** strip under the grid, not a fake time slot. Enabled or off (muted). Click → same job page (`jobId`).
6. **Table gone.** No Name / When / Project / Agent / Next / Last / ops table. Card-chrome `#new` is Lucide **plus** `ibtn` (hint **Create new schedule**); click opens the Schedule… editor (pick an existing job, then when) — not isolated **New schedule** (SC14 / `docs/specs/minion-jobs.md`). Visible **Schedule…** is not on that button. Settings cog stays on the title. Edit job / Run now / Cancel / Delete job live on the **job page** as T-SCHED-OPS icon buttons (`ibtn` + Lucide pencil / play / square / trash; hover `title` + `aria-label`; Delete `.danger-ico`). Prompt + **Schedules** + History stay on that page.
7. **Firing unchanged.** SC1–SC18, busy-skip, MCP, glance Scheduled, Jobs list, T-SCHED-AGENT: not this. No drag-to-reschedule. No new tokens. No glance calendar. No TCP. Never `pkill`.
8. **Today box (T-SCHED-TODAYBOX).** Week today’s **column** and Month today’s **cell** have a **2 CSS px solid `--accent`** stroke, inset **1 px** inside the `--sep` hairline, radius `--r-ctl`. Date number stays 600 + `--accent`. Day view: no today box. Schedule view: no today box (its today mark is the filled date circle, § Schedule view). `.other` never. Fill none. Labeled **Today** button unchanged. Rec: `docs/research/scheduler-calview.md` §11 (`0408dd6`).

---

## Heading

One `.mp-head` (T-SCHED-HEAD / LAYOUT / T-SCHED-COGRIGHT / T-SCHED-CALCHROME): icon + **Scheduler**. `#cog` is the last **direct** child of `.mp-head`, not inside `.mp-tools`; it stays on the first line, right. Click still `window.minion.ui.openSettings()`. Size 28×28 / svg 17. Jobs has no cog. No view tools and no `#new` in the title. Do not copy Jobs `h1 | New job` onto this title.

`#card` first child is calendar chrome: `.mp-seg` **Day | Week | Month | Schedule** (`#viewDay` `#viewWeek` `#viewMonth` `#viewSchedule`; `#viewSchedule` appended after `#viewMonth`, same `aria-pressed` pattern), `#prev`, `#next`, `#today`, then `#new` as a **sibling of the seg, not a child**. `#new` is `class="ibtn"` Lucide **plus** (T-SCHED-NEWPLUS; two-stroke cross: paths `M5 12h14` and `M12 5v14`; same 22×22 / svg 15 as `#prev` / `#next`). Visible text empty (svg only). `title` and `aria-label` both **Create new schedule**. Click still `$("new")` opens the Schedule… editor (pick existing job, then when). Id `#new` unchanged. Not calendar-plus. Then `#grid`. Keep **Today** labeled in Day, Week and Month (hidden in Schedule, § Schedule view) and keep the arrows. Do not restore a calendar glyph. Ids unchanged: `#viewDay` `#viewWeek` `#viewMonth` (plus new `#viewSchedule`) `#prev` `#next` `#today` `#new` `#cog` `#card` `#grid` `#sub`. Reuse `.mp-tools` **inside `#card`** for gap / wrap if that class already does the row; do not leave a `.mp-tools` in `.mp-head`. Rec: `docs/research/scheduler-calview.md` layout tree. Plus may follow `page.js` `ICONS.prev`/`next` (`append` ~308–309) or live in HTML.

`.mp-sub` sits between `.mp-head` and `#card` and must not overlap chrome (T-SCHED-RANGECOPY). It names the view and the visible local range, then pending vs total **job invocations** in that span. Period after the range, not a middle-dot. Do not concatenate ` on · `. Date fmt stays today’s `rangeCopy` (`21–27 Dec 2026`; month/year spans as today). En dash.

- **Week:** `Week of {x}–{y}.`
- **Day:** `Day of {weekday d Mon year}.`
- **Month:** `Month of {Month year}.`
- **Schedule:** `Schedule from {x}–{y}.` — the 30-day span in Week's `rangeCopy` date format and en dash, all three branches: same month `1–30 Dec 2026`; same year `24 Nov – 23 Dec 2026`; across years `24 Dec 2026 – 22 Jan 2027`. **y** is the last day in range (`to - 1`).
- Then `{n} job invocation pending of {y} total.` if n===1 else `{n} job invocations pending of {y} total.`
- **n** = enabled clock occurrences in the visible range with time ≥ now.
- **y** = all clock occurrences in that range (past + future, enabled + muted).
- Trigger-only rows: not n, not y. Unscheduled jobs do not count.
- Zero schedules: range only (no pending/total clause). Schedules exist and y=0: still `0 job invocations pending of 0 total`.

Empty list copy **No schedules yet.** stays when there are zero schedules. Do not move `#sub` into the card.

A range with schedules but no clock chips and no trigger-only rows: **Nothing planned this day.** / **this week.** / **this month.** Schedule view: schedules but no clock occurrences in range → **Nothing planned these 30 days.** (shown even when the **On trigger** strip has rows, because the list itself is empty).

---

## Grid

Week is seven `.day-col` (at 320 they stack as rows). Month is `.month-cell` in a 7-col grid; leading/trailing days of adjacent months are `.other` (muted date). Rec layout: `docs/research/scheduler-calview.md`.

**Today (T-SCHED-TODAYBOX).** Local today is a **box outline** on Week and Month, not only a 600 `--accent` number. Rec stroke: `docs/research/scheduler-calview.md` §11 (`0408dd6`).

- Stroke: **2 CSS px solid `--accent`**, inset **1 px** inside the `--sep` hairline, radius `--r-ctl`. Ring only — no fill, no `--hover` / `--sep` wash. Do not use `outline` (that token is focus). Do not use `color-mix(--accent 40%)`. Existing tokens only.
- Week: `.day-col.today` — **move** `.today` from `.day-head` onto `.day-col`. Number: `.day-col.today .num` still 600 + `--accent`. At 320, outline the stacked **row** (same `.day-col.today`).
- Month: `.month-cell.today` (class already on the cell). Number: `.month-cell.today .num` still 600 + `--accent`.
- Day view: no today box. `.day-agenda` has no such ring.
- `.other` never has `.today` (no ring even if that date number equals local today while viewing another month).
- Labeled **Today** (`#today`) unchanged in Day, Week and Month; hidden in Schedule view.

---

## Chip

| State | Paint |
|---|---|
| Enabled, not running | time + name |
| Disabled (`enabled: false`) | time + name, muted |
| Running, occurrence is this run’s due time | existing `chip run` (progress or **running**) |
| Run now with no due occurrence in view | no extra chip; job page shows running |

Time is local `HH:MM`. Name is the **job** `name`. Project, agent, last result, and schedule id are **not** on the chip.

Chips are buttons. Keyboard: focus + Enter/Space opens the job. Several chips in one cell stack (designer rec: scroll in the cell; do not drop occurrences).

---

## Schedule view

E77. Operator 2026-12-24, with a Google Calendar Schedule screenshot: *"add just a schedule option to the calendar that just shows a linear view like this"*. A list reads "what runs next, in order" faster than a grid and shows job names in full.

1. **Segment.** `#viewSchedule` **Schedule**, fourth in `.mp-seg`. Pressed sets `aria-pressed="true"` on it and `false` on the other three. Default stays Week.
2. **Range.** `[cursor local midnight, +30 local days)`. **No Today button (T-SCHED-NOTODAY).** `#today` is hidden in Schedule view (not rendered visible, not focusable by Tab); choosing Schedule sets the cursor to local today, so the range always opens at today. `#prev` / `#next` move ±30 days; their `aria-label` follows the existing `Previous {unit}` / `Next {unit}` pattern: **Previous 30 days** / **Next 30 days**.
3. **Same data.** Same `plan(from, to)` / `occurrences` walk, same chip states (§ Chip): enabled, off **muted**, running `chip run` on the due occurrence. A row is the existing chip (`occBtn`) laid out as a row; same `aria-label`. Trigger-only stays in the **On trigger** strip under the list.
4. **Groups.** Only local days with ≥ 1 clock occurrence get a group, in time order. Left column: the date number, then a short label `MON, WKD` — locale short month and short weekday, uppercased (`DEC, THU` in en-US). Local today's group: the number sits on a filled `--accent` circle, number `#fff` as `#save` already paints (no new token). Other days: plain number. A `--sep` hairline between groups. No group for an empty day.
5. **Rows.** To the right of the date column, one row per occurrence: dot · `HH:MM` · job name. Dot is `currentColor` of the chip state (accent for enabled, `--text-2` muted, run tint for `chip run`). Name is the **full** job name and **wraps**; no ellipsis and no 28ch cap in this view. Rows are buttons; click / Enter / Space opens the job (`ui.openTopic({ topic: "job", open: jobId })`, the chip's `openJob`). The same job may appear on many rows.
6. **Now line.** Inside today's group only: a thin `--accent` line (Day and Week draw no now line, so `--accent`) between the last occurrence with `t < now` and the first with `t >= now`; at the top of the group when all are upcoming, at the bottom when all are past. Not drawn when today has no group or is outside the range. Decorative (`aria-hidden`).
7. **Copy.** `.mp-sub` per § Heading (`Schedule from {x}–{y}.` then the pending/total clause, same n/y rules). Zero schedules → **No schedules yet.**; schedules but no clock occurrences in range → **Nothing planned these 30 days.**
8. **320 px.** The left date column stays; row text wraps; no horizontal scroll on the page or the card.

**Proposed, not built:** remembering the chosen view · infinite scroll · per-job colours · search · all-day rows.

**Good.** 24 Dec 2026 10:00, daily 07:30 `nightly-review` and daily 19:00 `backup-photos-to-the-external-drive-every-evening`: Schedule pressed; `#sub` `Schedule from 24 Dec 2026 – 22 Jan 2027. 59 job invocations pending of 60 total.`; 30 groups; first group `24` on the accent circle, `DEC, THU`, rows 07:30 then the now line then 19:00 with the full long name wrapped; next group `25` plain, `DEC, FRI`. Next → `Schedule from 23 Jan – 21 Feb 2027.` A trigger-only job is only in **On trigger**. At 320 the date column stays, the long name wraps, no sideways scroll.

**Bad.** Empty days drawn as groups ("no events"); the long name cut to `backup-photos-to-the-…`; a trigger-only job as a 00:00 row; the now line in tomorrow's group or across the whole list; today marked by the Week ring instead of the filled circle; Next moving one week; the off job dropped instead of muted; horizontal scroll at 320; **Today shown in Schedule view** (the `#today` button visible or Tab-focusable there); choosing Schedule from a paged Month leaving the range at the old cursor instead of starting today.

---

## `occurrences` (the walk)

Pure helper in `tray/plugins/scheduler/when.mjs` beside `nextRun`. No clock, no disk. The page (or a thin list helper) calls it per schedule for the visible `[from, to)`.

### Inputs

| Arg | Meaning |
|---|---|
| `w` | The schedule’s `when` object (same as `nextRun`) |
| `from` | Inclusive start, epoch ms (local midnight of the first visible cell) |
| `to` | Exclusive end, epoch ms |
| `prev` | Optional. Last scheduled instant **strictly before** `from`. Same meaning as `nextRun`’s `prev` (interval grid). Omit when unknown — do not invent a midnight grid. |
| `occurred` | Ticks of this series **strictly before** `from` (for `when.count`). Not the live `schedule.occurred` while `now` sits inside the window — that would hide past-in-range planned times. |

`trigger` is not expanded: return `[]`. The strip lists those schedules from `list()`, not from this function.

Disabled still calls this with `w`. Do not skip because `schedule.nextRun` is null.

### Output

Strictly increasing `number[]` of epoch ms, each `from <= t < to`.

### Walk

Reuse `nextRun`. Do not re-derive daily/weekly/DST/Ends.

```
cap = max(1, ceil((to - from) / (MIN_INTERVAL_MIN * 60_000)))
after = from - 1
p     = (finite prev && prev < from) ? prev : undefined
n     = occurred (integer ≥ 0, else 0)
out   = []
loop:
  t = nextRun(w, after, p, n)
  if t is null or t >= to or out.length >= cap: stop
  if t >= from: out.push(t)
  after = t; p = t; n = n + 1
return out
```

`MIN_INTERVAL_MIN` is 15 (already exported). A 15-minute Custom over a 31-day month is at most `ceil(monthMs / 15min)` chips. The cap is that formula so a 1 ms step cannot explode a month. Hitting the cap is a truncated plan, not a second firing rule.

`until` is applied inside `nextRun`. For `count`, pass `occurred` as ticks before `from`:

| `w` | ticks before `from` |
|---|---|
| `once` | 1 if `at` < `from`, else 0 |
| `dates` | how many dates parse to `< from` |
| clock with `from` / interval with a known grid instant | closed form from that origin to `from` (calendar steps or `floor` of interval steps). **Do not** walk from epoch. |
| no origin (`daily` every 1 with no `from`, never-run interval) | `0` — every in-window tick of an unbounded series shows |

### Not this function

Firing, grace, missed, skip-if-running, `decide()`. Those stay the engine. Calendar never starts a run.

---

## Job page ops

Reached as today (chip, Jobs row, glance `open` = **jobId**). Heading keeps name + project. **Prompt**, **Schedules**, and **History** stay (SC19 / `docs/specs/minion-jobs.md`).

On the heading tools (not a table column): **Edit job** (pencil → job form), **Run now** (play) or **Cancel** (square) while `running`, **Delete job** (trash, `.danger-ico`). Same handles (`runNow` / `cancel` / `removeJob`). **Add schedule** is on the Schedules card. No **Job** list icon (already on the job). Jobs **list** still has no row ops.

---

## Out

Jobs list. Glance Scheduled (still Next / live progress; not a calendar). Maker form. Engine SC1–SC18. T-SCHED-AGENT. Drag. New colour tokens. Timezone picker. TCP. Counting distinct jobs. Counting triggers in n/y. Moving `#sub` into the card. Fill the today cell (Week/Month). Circle the number (Week/Month; Schedule view's filled circle is the one exception). Stroke Day view. Today ring on Schedule view. Remembering the chosen view, infinite scroll, per-job colours, search, all-day rows (E77, Proposed, not built). `.other.today`. Sit the stroke on `--sep`. Reuse the chip focus mix for today. Restyle `#today`.

---

## Good

- **Week default.** Open Scheduler: **Week** is pressed; local week containing today; daily 07:30 shows seven chips Mon–Sun (or the locale week) at 07:30 + name.
- **Past in range.** Wednesday, Week view: Monday’s 07:30 chip is still there (plan).
- **Off muted.** Disabled daily still chips; muted. Enable is still More options, not a calendar toggle.
- **Month cap.** Custom every 15 minutes, February 2026: at most `ceil(monthGridMs / 15min)` chips, never tens of thousands.
- **Trigger strip.** `when.kind === "trigger"` does not sit at 00:00. It is named in **On trigger**. Click opens the job.
- **Click → job.** Chip of `nightly-review` opens the hidden job (`jobId`); Edit job / Run now / Delete job are on that page; Scheduler has no ops column. Two chips of the same job (07:30 and 19:00) open the same page.
- **Create new schedule.** Plus `#new` on the card chrome opens the Schedule… editor (pick an existing job, then when). It does not open a form that creates a job. Visible **Schedule…** is not on that button.
- **Running.** Due tick that started a run: that chip is `chip run`. Glance Scheduled still shows progress. Jobs history unchanged.
- **Empty.** No schedules: **No schedules yet.** One future-only `once` next month, this week: **Nothing planned this week.** Plus `#new` still on the card chrome. Unscheduled jobs do not chip.
- **Today.** In Month, cursor on November, **Today** shows this local month.
- **Week of / pending of total.** Open Scheduler Week for 21–27 Dec 2026 with schedules: `#sub` starts `Week of 21–27 Dec 2026.` then `N job invocation(s) pending of Y total.` **n** is enabled clock ticks ≥ now; **y** is every clock tick in the span. Not `21–27 Dec 2026 · N on · M total`. Triggers are not n or y. Zero schedules: `Week of 21–27 Dec 2026.` only.
- **Today box.** Month: today’s cell has a 2 px `--accent` inset ring, not only a 600 `--accent` 22. Week: today’s column (or 320 stacked row) has the same ring. Day view: no ring. `.other` unboxed. **Today** still the labeled button.

## Bad

- **Table still there.** Name / When / Project / Agent / Next / Last is not a calendar.
- **Fake slot.** Trigger-only painted at midnight or “on trigger” in a day cell.
- **History on the grid.** Last result / MCP summary on a chip.
- **Walk from now.** Recurring expansion that starts at `now` and drops Monday when today is Wednesday.
- **Uncapped interval.** 15-minute Custom, Month view, process hangs or paints > cap chips.
- **Ops only on the table.** Job page still Prompt + History only, while the calendar has no Edit/Run/Delete.
- **Drag.** Moving a chip writes `when`. Not this.
- **On · total.** `#sub` still `rangeCopy · N on · M total` with N = chips+triggers and M = `list.length` (schedule rows). Week `rangeCopy` with no **Week of**.
- **Number only.** `.day-head.today .num` / `.month-cell.today .num` colour; no 2 px `--accent` inset box on `.day-col.today` / `.month-cell.today`. `.today` still on `.day-head`. `.other` also `.today`.

---

## Where the code differs

- **`page.html` / `page.js`.** Heading **New schedule**; chip `open` is the schedule row id (today 1:1 with the job). **Fix:** Schedule… editor from `#new`; chip name from the job; `open` is `jobId`. Calendar grid of `occurrences` stays. Empty copy stays. **T-SCHED-CALCHROME:** `#viewDay` / `#viewWeek` / `#viewMonth` / `#prev` / `#next` / `#today` / `#new` still live in `.mp-head` `.mp-tools` (E62 / A306 then-true). **Fix:** those ids on `#card` chrome; `#new` sibling of `.mp-seg`; `.mp-head` is h1 + `#cog` last direct child. Bindings in `page.js` stay; only the DOM parent moves. **T-SCHED-NEWPLUS:** `#new` is still labeled **Schedule…** (`<button id="new">Schedule…</button>`). **Fix:** `class="ibtn"` Lucide plus; `title` + `aria-label` **Create new schedule**; no visible **Schedule…** on that button. Click/id/sibling-of-seg stay. **T-SCHED-RANGECOPY:** `#sub` is still `${rangeCopy(from, to)} · ${nOn} on · ${list.length} total` with `nOn = clock.length + triggers.length` and week `rangeCopy` without **Week of**. **Fix:** prefix **Week of** / **Day of** / **Month of** onto today’s `rangeCopy`; period; then `{n} job invocation(s) pending of {y} total.` **n** = enabled clock ticks in range with `t >= now`; **y** = `clock.length` (not `list.length`); triggers out of n/y; omit the clause when `list.length === 0`. **T-SCHED-TODAYBOX:** week `head.className = "day-head" + (ymd(day) === ymd(today) ? " today" : "")` — `.today` on `.day-head`, not `.day-col`; `page.css` `.day-head.today .num` / `.month-cell.today .num` colour only. **Fix:** `.today` on `.day-col`; `.month-cell.today` keeps the class and gains the rec box; never `.other.today`; Day view no box.
- **E77 Schedule view.** `tray/plugins/scheduler/page.html` `.mp-seg` has three buttons (`#viewDay` `#viewWeek` `#viewMonth`), no `#viewSchedule`. `page.js` `view` is day/week/month only: `let view = "week"` (~6), `visibleRange` / `rangeCopy` (~70–99) have no 30-day branch, `unitWord` / `setView` / `step` (~182–199) know three units; `paint` has no list branch. `page.css` has no list, group, date-circle or now-line rule; `.chip` ellipsizes at 28ch. **Fix:** § Schedule view. Reuse `plan`, `occBtn`, `runTickOf`; no change to `when.mjs`.
- **`when.mjs`.** Exports `nextRun` (one instant). No range expand. **Fix:** `occurrences(w, from, to, prev, occurred)` as above. Do not change `nextRun` arithmetic (SC5 / SC7 / SC16).
- **`job.html` / `job.js`.** Prompt + History. No Edit / Run now / Cancel / Delete. **Fix:** T-SCHED-OPS icons on that heading, same handles.
- **Not:** `engine.mjs` fire path, `command.mjs`, hub/MCP, `jobs.html` list, glance payload, maker `editor.html`, tokens.css new colours, T-SCHED-AGENT. Restart with `just run`; never `pkill`.

**The test that fails today (calendar 1:1 / New schedule):** (ab) in `docs/specs/minion-plugins.md` (T-SCHED-JOBENT). Pin (x) was the table→calendar land; do not rewrite it.

**The test that fails today (timescale / Schedule… on `#card`):** (ah) in `docs/specs/minion-plugins.md` (T-SCHED-CALCHROME). Pin (af) last-child stays. Do not rewrite A306.

**The test that fails today (plus `#new` / Create new schedule):** (ak) in `docs/specs/minion-plugins.md` (T-SCHED-NEWPLUS). Living (x)/(ab) drop the `#new` visible-label line only. Do not rewrite A296/A308.

**The test that fails today (Week of / pending of total):** (al) in `docs/specs/minion-plugins.md` (T-SCHED-RANGECOPY). Fail today HEAD `1a9664d` `page.js` `paint`: `$("sub").textContent` is `` `${rangeCopy(from, to)} · ${nOn} on · ${list.length} total` `` when `list.length` else `rangeCopy(from, to)` — week has no **Week of**; `nOn = clock.length + triggers.length`; total is schedule rows. Do not rewrite A308/A312.

**The test that fails today (today box outline):** (aq) in `docs/specs/minion-plugins.md` (T-SCHED-TODAYBOX). Fail today HEAD `0408dd6`: week `.today` on `.day-head`; CSS colour only on `.num`. Do not rewrite (al). Coder later; **do not add the test file**.
