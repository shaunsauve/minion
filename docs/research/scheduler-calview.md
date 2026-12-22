# Scheduler Day / Week / Month (T-SCHED-CALVIEW)

**Asked (operator, 2026-12-21).** schedule show daily, weekly, monthly schedule of jobs. Details can be in the job page.

**One task.** Open **Scheduler** and see when jobs fire this day, week, or month. Click a chip (or an **On trigger** row) to open that job. Done is the occurrence found; prompt, history, and ops live on the **job page**.

**Canonical behaviour.** `docs/specs/minion-schedule-views.md` Always 1–7, Heading, Chip, Job page ops. Job vs schedule split: `docs/specs/minion-jobs.md` Always 8 and Surfaces — action **Schedule…** (picks existing job then when; lives on **card chrome** after E64, not the title), chip time + **job** name, N chips same job, click → `jobId`. Jobs list / Prompt / **Schedules** / History layout: `docs/research/scheduler-jobs.md`. Do not reopen product locks. E55 / E64 / E67 in `docs/EPICS.md`. Occurrence walk is SC20 — this rec does not redesign `occurrences`.

**E64 / T-SCHED-CALCHROME (operator 2026-12-22).** Timescale and `#new` sit on the calendar card, not the page title. `#new` is its own control, not a fourth timescale. Title is h1 + `#cog` last direct child (E62). `.mp-sub` stays between `.mp-head` and `#card` and must not overlap chrome.

**E67 / T-SCHED-NEWPLUS (operator 2026-12-22, lock `9d4714f`).** `#new` is Lucide **plus** (two-stroke cross) `ibtn` — 22×22, svg 15, hover `--hover`, same as prev/next. Visible **Schedule…** is gone from that button. Hover `title` and `aria-label` **Create new schedule**. Still sibling of `.mp-seg` on `#card` chrome, not inside the segment, not on the title. Not calendar-plus (E61). Not a filled plus. Today stays a labeled button. Jobs **New job** and job **Add schedule** stay labeled words. Editor window title may stay **Schedule…**. Click still opens the Schedule… editor.

**E68 / T-SCHED-RANGECOPY (operator 2026-12-22).** `#sub` names the unit, then remaining clock ticks: **Week of 21–27 Dec 2026. 3 job invocations pending of 7 total.** **1 job invocation** when n is 1. Day of / Month of when those segments are pressed. Period after the range, not ` · `. **n** = enabled clock ticks ≥ now; **y** = all clock ticks in view; triggers out. Zero schedules: range only. Location unchanged: `.mp-sub` between `.mp-head` and `#card`.

**Not this rec.** Engine firing, SC1–SC18, Custom `nextRun` arithmetic, Jobs list, glance Scheduled, maker form, a second palette, drag, timezone picker, Year view, click-empty-to-create.

**Evidence.** Spec (calendar chrome, 720 pane, tokens only). Calendar.app Mac Help: Day / Week / Month at the top; **Today** top-right; arrows beside Today step one unit of the current view (Apple Support icl1010, 2026). Untimed / all-day sits in a strip, not a fake hour. Channel: spec + public Help, not a live Calendar.app window and not today’s Scheduler table. `job.html` heading read for ops placement only: `.mp-head` is `h1#title` + `#state`; Prompt + History cards stay. Tokens: `minion-plugin://minion.host/tokens.css` as in T-SCHED-JOBS.

**Follow Calendar.app chrome, not Calendar.app as a template.** Calendar.app keeps Day / Week / Month in the **window** toolbar. Minion puts that switch **on `#card`** (E64): those buttons change this viewer, not the page identity. Do not copy Jobs `h1 | New job` onto Scheduler’s title — Jobs is a list; Scheduler is a viewer.

| Calendar.app | Pattern | Minion |
|---|---|---|
| Day / Week / Month / Year in the toolbar | View switch is chrome, not inside the grid | `.mp-seg` **Day \| Week \| Month** on **`#card` chrome**. No Year. Not in `.mp-head` |
| Arrows + **Today** | Prev / next = one unit of the pressed view; Today jumps to local today | Same chrome row: `ibtn` prev / next, labeled **Today**. `#new` Lucide **plus** `ibtn` sibling of the seg, **not** inside `.mp-seg`; hint **Create new schedule**. Cog stays on the title (E62) |
| Week default for “what’s this week” | One default | **Week** pressed on open |
| Month = 7 weekday columns | Grid must work in the pane | 7 columns in the **720×480** plugin slot |
| All-day band above timed events | Untimed is not 00:00 | **On trigger** strip under the grid |
| Event block is title; click opens the event | Details are a second surface | Chip **time + name**; click → job page |
| “+N more” in a packed month cell | Overflow hides events | **Rejected.** Cell stacks and **scrolls**. Never drop an occurrence |
| Timed hour lanes; drag to move | Duration events, reschedule | **Rejected.** Jobs are instants; no drag (Always 7) |

---

## 1. Tokens (reuse only)

Unit system: tray / plugin tokens. Colours, type, radius, and gaps from `minion-plugin://minion.host/tokens.css` (`TOKENS_CSS`). Reuse only the table below. No invented hue for today, off, or running.

| Token | Use |
|---|---|
| `--text` / `--text-2` | Body; muted (off chips, trailing-month dates, empty, **On trigger** label) |
| `--bg` / `--surface` / `--sep` / `--hover` | Page, calendar card, cell hairlines, chip hover |
| `--accent` | Pressed `.mp-seg`; **today** date number (plus weight — 1.4.1) **and today cell/column stroke** (T-SCHED-TODAYBOX, §11); **running** via existing `chip run`; back control on the job page |
| `--ok` / `--bad` | Not on calendar chips. Job-page result chip only (T-SCHED-JOBS) |
| `--r-box` / `--r-ctl` | Calendar card; labeled **Today**; chip corners |
| `--font` | 13/18 body; h1 20/26/600; weekday labels 12/16 `--text-2`; chip 12/16 |
| `body.mp-page` | Fill `#plpSlot`, column, gap 16, pad `0 0 20px`, overflow inside the view |
| `.mp-head` / `.mp-ico` / `.mp-box` / `.mp-sub` / `.mp-seg` | Title row (h1 + `#cog` only), topic icon 28×28, calendar card, range line, Day/Week/Month on **card chrome** |
| `.ibtn` | Prev, next, `#new` Lucide **plus**, job-page Edit / Run now / Cancel / Delete. 22×22, svg 15, hover `--hover`; hit ≥ 24 CSS px via padding or gap (2.5.8). Delete `.danger-ico` |
| Focus | `outline: 3px solid color-mix(in srgb, var(--accent) 40%, transparent); outline-offset: 1px` |

**Contrast (design-time, from token hex already computed on T-SCHED-JOBS; both themes).** Body `--text` on `--bg`/`--surface` > 4.5:1. Muted `--text-2` `#6e6e73` on `--surface` `#fff` ≈ 4.8:1; dark `--text-2` `#a1a1a6` on `#2a2a2a` > 4.5:1. Do not mute with extra opacity on `--text-2` (drops below 4.5:1). Today is **600 weight** plus `--accent` on the date number, never colour alone. Off is muted **and** still shows HH:MM + name. Running uses existing `chip run` **plus** the word **running** or the progress text.

**Page CSS only (layout, not a palette):** weekday grid, cell scroll, chip one-line ellipsis. Reuse `.chip` / `.run` / `.muted` already on Scheduler. Do not add a pulse on the running chip (2.2.2).

**Pane.** Content slot **720×480** (Accounts size). Month’s 7 columns live in that width. Host sidebar is outside this rec. Horizontal page scroll is not allowed (1.4.10).

---

## 2. Layout trees

### Scheduler (`page.html`) — `"header": "own"`

```
layout: scheduler-calendar
direction: vertical
sizing: fill
scroll: vertical (body.mp-page; the grid region scrolls, not the heading)
children:
  - region: title-row                      # .mp-head — the only heading
    sizing: hug
    direction: horizontal
    children:
      - region: heading                    # hug; h1
        children:
          - icon                           # .mp-ico, clock _topic/scheduler.svg, decorative (alt="")
          - text                           # "Scheduler"
      - region: settings-cog               # #cog last direct child of .mp-head; 28×28, svg 17
        # not inside .mp-tools; no Day|Week|Month, prev, next, Today, or #new here
  - region: range                          # .mp-sub hug  #sub
    # "Week of 21–27 Dec 2026. 3 job invocations pending of 7 total."
    # Day of / Month of when those views. Period after the range, not " · "
    # omit pending/total when zero schedules; y=0 with schedules still says 0 of 0
    # between title-row and calendar-card; must not overlap chrome
  - region: calendar-card                  # .mp-box.cal fill  #card
    sizing: fill
    direction: vertical
    children:
      - region: calendar-chrome            # hug; first child of #card; wrap as a group
        direction: horizontal
        children:
          - view-seg                       # .mp-seg  Day | Week | Month  #viewDay #viewWeek #viewMonth
          - prev                           # ibtn chevron left  #prev
          - next                           # ibtn chevron right  #next
          - today                          # labeled "Today"  #today
          - new                            # ibtn Lucide plus  #new — sibling of .mp-seg, not a child; title+aria-label "Create new schedule"
      - region: grid                       # fill; min-height 0; overflow auto  #grid
        # Day | Week | Month body (below)
      - region: empty                      # shown instead of grid when copy applies
      - region: on-trigger                 # hug; flex: none; under the grid
        # omitted when list() has no when.kind === "trigger"
```

**Narrow form (320 CSS px).** Title does **not** wrap tools over the range: icon + **Scheduler** and `#cog` stay one line (h1 | cog). Range wraps on its own line, fully visible. Chrome wraps **on the card**: first wrap line typically `.mp-seg` + prev + next + **Today**; `#new` plus may drop to the next chrome line, still a sibling of the seg, still not inside `.mp-seg`. Do not drop a control into a menu. Do not move `#cog` onto the card. Month stays **7 columns** (cells shrink; chips ellipsis + cell scroll). Day is one column. Week stacks as 7 **rows** (one day per row, chips to the right of the day label) so a day is not a 40-px-wide column. No page-level horizontal scroll. Trigger strip full width under the grid, still `flex: none` (2.4.11 — not a sticky overlay that hides focus).

**Why not Calendar.app hour lanes.** Jobs are instants (`HH:MM`), not duration blocks. A 24-hour lane in a 480-tall pane hides 07:30 below the fold of “now”. Spec forbids dropping occurrences; stacked chips in the day cell (Day/Week) or month cell keep every tick reachable by scrolling **that cell**, not by hunting an hour gutter.

### Day body (default off; Week is the open default)

```
layout: day-agenda
direction: vertical
sizing: fill
scroll: vertical
children:
  - chips in time order for local [midnight, next midnight)
    # one chip per occurrence; same job may repeat (N clocks, or Custom twice)
```

### Week body (default on open)

```
layout: week-grid
direction: horizontal
sizing: fill
children:
  - 7 × day-column                    # equal fraction; locale first weekday
      children:
        - day-head                    # hug: weekday short + date number
        - day-chips                   # fill; overflow-y auto; chips stack
```

### Month body

```
layout: month-grid
direction: vertical
sizing: fill
children:
  - weekday-head                      # hug; 7 labels, locale first weekday
  - weeks                             # fill; 4–6 rows, equal fraction
      7 × month-cell
        children:
          - date-number               # hug; trailing/leading month --text-2
          - cell-chips                # fill; overflow-y auto; stack; never "+N"
```

**Month cell math at 720.** Card pad 10 12 → inner ≈ 696. Seven columns + `--sep` hairlines ≈ **98 CSS px** per cell. Date row ≈ 20. Chrome row on the card is ≈ 32–36 (ibtn 22 + gap). That height used to sit in the title; moving it into `#card` shrinks the grid by one control row. With title (one line) + `.mp-sub` + card chrome + optional trigger strip, a 6-week month leaves ≈ **24–40 px** of chip stack — one chip fully visible, the rest scroll **inside the cell**. Adjacent days stay on screen. Do not collapse to a list in the 720 pane. Cell scroll is the overflow (decision 1); do not recover height by putting chrome back on the title.

### Job page (`job.html`) — hidden, `parent: jobs` (SC19)

Ops sit on the **existing** `.mp-head`. No second Scheduler h1. Back stays **Jobs**. Prompt + **Schedules** + History: `docs/research/scheduler-jobs.md` (this rec does not restyle that card). h1 is the **job** name.

```
layout: job-page
direction: vertical
sizing: hug (page scrolls in body.mp-page)
children:
  - region: back                       # chevron + "Jobs" (T-SCHED-JOBS)
  - region: title-row                  # .mp-head — the only heading on this page
    direction: horizontal
    children:
      - region: heading                # hug; h1 = job name (truncate + title)
      - region: status                 # hug; existing #state chip (running / result / never run)
      - region: ops                    # hug; T-SCHED-OPS ibtn
        children:
          - edit-job                   # pencil; "Edit job"
          - run-or-cancel              # play if idle; square if running (not both)
          - delete-job                 # trash, .danger-ico, last; "Delete job"
  - region: identity                   # .mp-sub; project · agent · login
  - region: prompt-card                # T-SCHED-JOBENT
  - region: schedules-card             # T-SCHED-JOBENT — not this rec
  - region: history-card               # T-SCHED-JOBENT
```

**Narrow form (320).** Back first. h1 wraps under the chip; ops wrap under the chip, still trailing, still Edit job → Run now/Cancel → Delete job. Prompt + Schedules + History full width.

---

## 3. ASCII

**Week, populated (open default)** — 720 pane

```
+-- Scheduler -----------------------------------------------------+
| [ico] Scheduler                                              ⚙ |
+------------------------------------------------------------------+
| Week of 21–27 Dec 2026. 3 job invocations pending of 7 total.    |
+-- #card ---------------------------------------------------------+
| [Day|Week|Month]  ‹  ›  Today                                 [+] |
| Mon 21    Tue 22    Wed 23    Thu 24    Fri 25    Sat 26  Sun 27 |
| 07:30 ni… 07:30 ni… 07:30 ni… 07:30 ni… 07:30 ni…                |
| 12:00 st… 07:30 we…           12:00 st…                          |
|           (muted)                                                |
| On trigger                                                       |
| webhook-sync                                                     |
| nightly-pages                                          (muted)   |
+------------------------------------------------------------------+
```

**Day**

```
+-- Scheduler -----------------------------------------------------+
| [ico] Scheduler                                              ⚙ |
+------------------------------------------------------------------+
| Day of Monday 21 Dec 2026. 1 job invocation pending of 2 total.  |
+-- #card ---------------------------------------------------------+
| [Day|Week|Month]  ‹  ›  Today                                 [+] |
| 07:30  nightly-review                                            |
| 12:00  standup                                          running  |
| On trigger                                                       |
| webhook-sync                                                     |
+------------------------------------------------------------------+
```

**Month** — 7 columns, cell scroll (not +N more)

```
+-- Scheduler -----------------------------------------------------+
| [ico] Scheduler                                              ⚙ |
+------------------------------------------------------------------+
| Month of December 2026. 12 job invocations pending of 31 total.  |
+-- #card ---------------------------------------------------------+
| [Day|Week|Month]  ‹  ›  Today                                 [+] |
|  Mon    Tue    Wed    Thu    Fri    Sat    Sun                   |
|  1      2      3      4      5      6      7                     |
|  07:30  07:30  07:30  07:30  07:30                               |
|  ni…    ni…    ni…    ni…    ni…                                 |
|         07:30↓                                                   |
|         we…    (cell scrolls; 07:30 weekly-audit still there)    |
|  29     30     31     1      2      3      4                     |
|  …                    …     (muted dates = adjacent month)       |
| On trigger                                                       |
| webhook-sync                                                     |
+------------------------------------------------------------------+
```

**Empty — zero schedules**

```
+-- Scheduler -----------------------------------------------------+
| [ico] Scheduler                                              ⚙ |
+------------------------------------------------------------------+
| Week of 21–27 Dec 2026.                                          |
+-- #card ---------------------------------------------------------+
| [Day|Week|Month]  ‹  ›  Today                                 [+] |
|  No schedules yet.                                               |
+------------------------------------------------------------------+
```

No **On trigger** strip. Grid hidden. `#new` plus stays on the **card chrome**, not the title.

**Empty range — schedules exist, nothing in this unit**

```
+-- Scheduler -----------------------------------------------------+
| [ico] Scheduler                                              ⚙ |
+------------------------------------------------------------------+
| Week of 21–27 Dec 2026. 0 job invocations pending of 0 total.    |
+-- #card ---------------------------------------------------------+
| [Day|Week|Month]  ‹  ›  Today                                 [+] |
|  Nothing planned this week.                                      |
| On trigger                                                       |
| webhook-sync                                                     |
+------------------------------------------------------------------+
```

**Narrow 320 — chrome wraps on the card; title does not wrap over the range**

```
+-- Scheduler ------------------+
| [ico] Scheduler            ⚙ |
+-------------------------------+
| Day of Tuesday 22 Dec 2026.   |
| 0 job invocations pending of  |
| 1 total.                      |
+-- #card ----------------------+
| [Day|Week|Month]  ‹  ›  Today |
| [+]                           |
| (grid / empty / On trigger)   |
+-------------------------------+
```

Day copy **Nothing planned this day.** Month **Nothing planned this month.** If the only hits are trigger-only, the strip is the plan — **do not** also show the nothing-planned line (the strip is not empty). Nothing-planned is for: schedules exist, **zero** clock chips **and** zero trigger-only rows.

**Job page — ops on the existing head**

```
‹ Jobs

nightly-review                         running   [pencil] [play] [trash]
iahp · claude · work

+-- Prompt --------------------------------------------------------+
| Prompt                                                           |
| Review the open PRs and summarise.                               |
+------------------------------------------------------------------+
+-- Schedules -----------------------------------------------------+
| … T-SCHED-JOBENT rec …                                           |
+------------------------------------------------------------------+
+-- History -------------------------------------------------------+
| History                                                          |
| … T-SCHED-JOBENT table …                                         |
+------------------------------------------------------------------+
```

While `running`, play is replaced by square (**Cancel**). No list-icon. No h1 **Scheduler**.

---

## 4. Screens

### Scheduler

**One task.** See when jobs fire in the visible unit; open one.

**Title.** `"header": "own"`. One `.mp-head`: topic icon + **Scheduler** (h1), then `#cog` last **direct** child. Host `#plpTitle` hidden. No `.mp-tools` on the title. No Day | Week | Month, prev, next, Today, or `#new` in `.mp-head`. Jobs analog is h1 | **New job** with no cog — do not copy **New job** onto this title; `#new` plus is the viewer’s create action and lives on the card. **New job** stays a labeled word on Jobs.

**Card chrome, first row of `#card`, this order (E64 / Always Heading):**

1. `.mp-seg` **Day | Week | Month**. Exactly one `aria-pressed="true"`. Default **Week**. Changing the view keeps the cursor’s local date (Week of that day, Month of that day, Day = that day).
2. **Prev** — one day / week / month of the pressed view.
3. **Next** — same, forward.
4. **Today** — cursor = local today, same view. Stays enabled when already on today (no-op). Not a fourth segment. Keep the labeled button; do not restore a calendar glyph.
5. **Create new schedule** (`#new`) — Lucide **plus** `ibtn` (22×22, svg 15, hover `--hover`), **own** control, **sibling** of `.mp-seg`, never a fourth segment. No visible **Schedule…** on this button. `title` + `aria-label` **Create new schedule**. Pick an **existing** job, then when. Empty jobs: copy that sends them to **New job**; Save refused. Not isolated **New schedule**. Not calendar-plus. Trailing on the chrome row (after Today).

Reuse `.mp-tools` **inside `#card`** for gap 8 / wrap if that class already does the row; do not leave a `.mp-tools` in `.mp-head`. Existing ids stay: `#viewDay` `#viewWeek` `#viewMonth` `#prev` `#next` `#today` `#new` `#cog` `#card` `#grid` `#sub`.

**Cog.** Last direct child of `.mp-head`; **Settings for Scheduler**. Unchanged click `openSettings`. Size 28×28 / svg 17. Not on the card.

No row ops. No Name / When / Project / Agent / Next / Last table.

**`.mp-sub` range (local, maker zone, no timezone picker).** Location unchanged: between `.mp-head` and `#card`.

| View | Range copy |
|---|---|
| Day | `Day of Monday 21 Dec 2026.` (weekday + d + short month + year) |
| Week | `Week of 21–27 Dec 2026.` same month; `Week of 29 Dec 2025 – 4 Jan 2026.` when it spans |
| Month | `Month of December 2026.` |

Then `{n} job invocations pending of {y} total.` **1 job invocation** when n is 1 (locked: `1 job invocation pending of 7 total.`). Period after the range, not ` · `. **n** = enabled clock occurrences in the visible range with time ≥ now. **y** = all clock occurrences in that range (past + future, enabled + muted). Trigger-only rows are not n or y. Unscheduled jobs do not count. Omit pending/total when there are zero schedules (range only). When schedules exist and y is 0: still `0 job invocations pending of 0 total`. Locked week example: `Week of 21–27 Dec 2026. 3 job invocations pending of 7 total.`

**Grid.** Plan only. Past planned times in range still chip. Disabled still chip, muted. Do not read only `nextRun`. Cap is the engine’s `occurrences` cap — if truncated, still paint every returned tick; do not invent a “truncated” banner.

**Chip.** Button. One line: local `HH:MM` (tabular, always visible) then **job** `name` (ellipsis; `title` = `HH:MM` + full name). Same job may appear N times in a range (one chip per enabled occurrence). Click → `ui.openTopic({ topic: "job", open: jobId })`. Not on the chip: project, agent, last result, schedule id, `(off)` suffix (mute is the off signal; accessible name still says off).

**Several chips in one cell.** Stack, 4 px gap, cell `overflow-y: auto`. **Never** “+2 more”, never drop, never paginate the cell. Tab order = visual order (left-to-right days, top-to-bottom chips).

**Today in the grid.** Date number 600 and `--accent` (keep). **Week and Month also stroke the box** — §11. No `--sep` wash. No cell fill. Day view: number is N/A (one agenda); no extra box. Trailing/leading month dates `--text-2`; `.other` never takes the today stroke.

**On trigger.** Under the grid, inside the same `.mp-box`, `flex: none` so it does not scroll away with the month. Label **On trigger** (`.mp-bh` h2 or a 12 px `--text-2` label — one heading if it is a region). Rows: **job** `name` only (no fake `00:00`). Enabled default; off muted. Click → same job page (`jobId`). Sort = `list().schedules` order. Omit the whole strip when no trigger-only schedules.

**Empty.** See copy table. Plugin fail: existing P9 sentence in the empty line (`the plugin did not answer`).

**Live.** Subscribe `changed`. A due tick that is this run: that chip becomes `chip run` (progress text if SC18 has one, else **running**). Time stays on the chip. Run-now with no due tick in view: no extra chip (job page shows running). Do not move focus. Do not animate.

### Job page

**Reach.** Chip, trigger row, Jobs list, glance `open` — **`jobId`**. Unknown id → Jobs list (SC19).

**Heading tools.** After `#state`, in `.mp-head`: **Edit job** / **Run now** or **Cancel** / **Delete job**. T-SCHED-OPS `ibtn` (pencil / play / square / trash; `title` + `aria-label`; Delete `.danger-ico`). No Job list icon (already on this job). Confirm Delete only if that handle already confirms; do not add a new Scheduler-titled dialog.

**Keep.** ‹ Jobs, job-name h1, `#state`, `.mp-sub` identity. Prompt / **Schedules** / History + **Log**: `docs/research/scheduler-jobs.md`.

---

## 5. Component specs

```
component: scheduler-title
role: display
states: [default]
slots: icon (decorative), text "Scheduler", settings-cog (#cog last direct child)
accessible_name: heading "Scheduler" (h1). Icon alt="". Cog is a separate interactive (below)
```

```
component: settings-cog
role: interactive
states: [default, hover, focused, hidden]
slots: gear icon
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: window.minion.ui.openSettings()
accessible_name: "Settings for Scheduler" (aria-label + title). Last direct child of .mp-head. Not on the card.
```

```
component: calendar-chrome
role: container
states: [default]
slots: view-seg, prev, next, Today, new (#new plus ibtn)
interactions: none of its own — children are the controls
accessible_name: N/A (not interactive). Lives inside #card, above #grid. Reuse .mp-tools here only.
```

```
component: view-seg
role: interactive
states: [day, week, month]          # one pressed
slots: Day, Week, Month
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: press that view; keep cursor date; reload [from, to)
  - trigger: key(ArrowLeft) | key(ArrowRight) inside the seg
    effect: move pressed segment (optional; click is enough)
accessible_name: "Day" / "Week" / "Month". Group label "View" (fieldset or aria-label on the .mp-seg)
```

```
component: new
role: interactive
states: [default, hover, focused]
slots: Lucide plus icon (two-stroke cross; not calendar-plus, not filled)
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: pick an existing job, then when (Always 6). Not a view change. Editor title may stay "Schedule…".
accessible_name: "Create new schedule" (title + aria-label; no visible text — 2.5.3 has no visible label to match)
```

```
component: range-step
role: interactive
states: [default, hover, focused]
slots: prev chevron, next chevron, Today
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: prev/next one unit of current view; Today = local today in that view
accessible_name: "Previous day" | "Previous week" | "Previous month" (matches pressed view);
                "Next day" | "Next week" | "Next month";
                "Today"
```

```
component: occurrence-chip
role: interactive
states: [default, hover, focused, disabled-schedule, running]
slots: time (HH:MM), name, running-text (progress or "running")
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: ui.openTopic({ topic: "job", open: jobId })
  - trigger: drag
    effect: none. Pointer down+move does not write `when` (2.5.7 N/A — no drag path)
accessible_name: "{HH:MM}, {name}" ; append ", off" when disabled; append ", {progress or running}" when running
```

```
component: on-trigger-row
role: interactive
states: [default, hover, focused, disabled-schedule]
slots: name
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: same job page
accessible_name: "{name}, on trigger" ; append ", off" when disabled
```

```
component: job-ops
role: interactive
states: [idle, running, focused, hover]
slots: Edit job, Run now | Cancel, Delete job
interactions:
  - Edit job → job-mode editor (job fields only)
  - Run now → runNow(jobId) (hidden while running)
  - Cancel → cancel(jobId) (shown only while running)
  - Delete job → removeJob(jobId) (.danger-ico)
accessible_name: "Edit job" / "Run now" / "Cancel" / "Delete job" (visible title + aria-label, 2.5.3)
```

**No drag. No click-empty-to-create. No double-click day → Day view.** Reduced motion: view change is an instant replace; no slide.

---

## 6. Copy (final strings)

| Place | String |
|---|---|
| h1 | Scheduler |
| Segment | Day · Week · Month |
| Today | Today |
| Prev / Next `aria-label` | Previous day / week / month · Next day / week / month |
| #new `title` + `aria-label` | Create new schedule |
| Editor window title | Schedule… (may stay; not this chrome) |
| Cog | Settings for Scheduler |
| Zero schedules | No schedules yet. |
| Range with no clock chips and no trigger rows | Nothing planned this day. · Nothing planned this week. · Nothing planned this month. |
| Trigger region | On trigger |
| Chip time | `HH:MM` (local, zero-padded) |
| Running chip | progress `summary` if present, else **running** |
| Job Edit job / Run now / Cancel / Delete job `title` + `aria-label` | Edit job · Run now · Cancel · Delete job |
| Plugin call fail | the plugin did not answer |
| Range (Week, example) | Week of 21–27 Dec 2026. 3 job invocations pending of 7 total. |
| Range (n = 1) | 1 job invocation pending of 7 total. |
| Range (Day) | Day of Monday 21 Dec 2026. … |
| Range (Month) | Month of December 2026. … |
| Range (zero schedules) | Week of 21–27 Dec 2026. |

Do not use: Calendar, Agenda, Events, +N more, All day, midnight, on trigger as a time, Runs, Job (as a heading tool), **New schedule**, a second **Scheduler** on the job page, visible **Schedule…** on `#new`, calendar-plus on `#new`, `N on · M total`, a middle-dot join of range and counts.

**Long text.** Name ellipsis + `title` = full `HH:MM name`. Progress on a running chip ellipsis the name first, never the time. Range line wraps (unit + dates on one wrap; pending/total on the next).

---

## 7. States

| Screen | State | What the operator sees |
|---|---|---|
| Scheduler | Empty catalog | **No schedules yet.** No strip. Card chrome still there (seg, arrows, Today, `#new` plus). Title is h1 | cog |
| Scheduler | Week default | **Week** pressed; local week containing today |
| Scheduler | Day / Month | Pressed segment; range line matches |
| Scheduler | Off chip | Time + name, `--text-2` |
| Scheduler | Running due tick | That chip `chip run` + progress or **running** |
| Scheduler | Past in range | Monday 07:30 still there on Wednesday |
| Scheduler | Packed cell | Cell scrolls; every returned tick is a chip |
| Scheduler | Trigger only in range | Strip listed; grid may be nothing-planned **only if** there are no trigger rows either |
| Scheduler | Trailing month cell | Muted date; chips still if in the visible grid query |
| Scheduler | Today | Date 600 + `--accent`; Week **column** / Month **cell** 2 px `--accent` inset stroke (§11); **Today** button unchanged |
| Scheduler | Load/error | P9 sentence in the empty line; previous grid stays until then |
| Job | Idle | Edit job, Run now, Delete job |
| Job | Running | Edit job, Cancel, Delete job (`#state` **running**) |
| Job | Unknown id | Jobs list (SC19) |

---

## 8. Interaction

```
interaction: switch-view
trigger: Day | Week | Month
feedback: aria-pressed moves; grid replaced
result: same cursor date; new [from, to); chips from occurrences
reduced_motion: instant replace, no slide
```

```
interaction: step-range
trigger: Prev, Next, Today
feedback: range line updates
result: one unit of current view, or local today
reduced_motion: instant
```

```
interaction: open-job
trigger: chip or On trigger row activate
feedback: --hover wash
result: job.html #<jobId>; sidebar Jobs
reduced_motion: no transition
```

```
interaction: live-run-chip
trigger: plugin changed while a due tick in view is running
feedback: that chip’s text becomes progress or "running"
result: same chip; focus stays
reduced_motion: still replace text; no pulse
```

Keyboard: h1 → cog → Day → Week → Month → Prev → Next → Today → Create new schedule (`#new`) → chips (visual order) → trigger rows. Job: Back → Edit job → Run now/Cancel → Delete job → Log (Schedules row controls: `scheduler-jobs.md`). Focus not obscured (heading and card chrome are not `position: sticky`). Click fires on release (2.5.2). No single-character shortcuts (Calendar.app ⌘1/⌘T stay out — 2.1.4).

---

## 9. WCAG 2.2 AA names and verdicts

| Control | Role | Accessible name |
|---|---|---|
| Scheduler h1 | heading | Scheduler |
| View group | group / radiogroup | View |
| Day / Week / Month | button, pressed | Day / Week / Month |
| Prev | button | Previous {day\|week\|month} |
| Next | button | Next {day\|week\|month} |
| Today | button | Today |
| Create new schedule (`#new`) | button | Create new schedule |
| Cog | button | Settings for Scheduler |
| Chip | button | `{HH:MM}, {name}` [`, off`] [`, running` or progress] |
| On trigger heading | heading | On trigger |
| Trigger row | button | `{name}, on trigger` [`, off`] |
| Job h1 | heading | job name |
| Edit job / Run now / Cancel / Delete job | button | Edit job / Run now / Cancel / Delete job |
| Topic icon | img | decorative, alt="" |

| Criterion | Verdict |
|---|---|
| 1.1.1 | Pass — icon decorative; chips are text |
| 1.3.1 | Pass — one h1, range is text, view chrome is inside the calendar card (programmatic grouping matches visual grouping), On trigger is a heading, grid is not a data table of records |
| 1.3.4 | Pass — no orientation lock |
| 1.3.5 | N/A — no input on these screens |
| 1.4.1 | Pass — today = weight + colour + inset box (§11); off = mute + still HH:MM name; running = word |
| 1.4.3 | Pass at design time from token pairs above; measure on pixels later |
| 1.4.4 / 1.4.10 / 1.4.12 | Pass if 320 tree is built (title stays h1 \| cog; chrome wraps **on the card**; Week stacks to rows; Month keeps 7 columns with cell scroll) |
| 1.4.11 | Pass — focus ring token 3:1 vs surface (asserted; measure later). Today box: inset `--accent` on `--surface` 4.02 / 3.94 (§11); not on `--sep` |
| 1.4.13 | N/A — `title` on truncate is native; ibtn `title` is the accessible name, not a hover-only extra |
| 2.1.1 / 2.1.2 | Pass — every control is a button; no trap |
| 2.2.2 | Pass — live text, no motion past 5 s |
| 2.3.1 | Pass |
| 2.4.3 / 2.4.7 / 2.4.11 | Pass — title (h1, cog) then range (text) then card chrome then chips; trigger under grid is in-flow `flex: none`, not sticky |
| 2.4.4 / 2.4.6 | Pass — names in the table above |
| 2.4.5 | Pass — sidebar Scheduler + Jobs + glance `open` |
| 2.5.3 | Pass — visible Day/Week/Month/Today/Edit… sit in the name; `#new` is icon-only (no visible text; name **Create new schedule**) |
| 2.5.7 | N/A — no drag |
| 2.5.8 | Pass — 24×24 min on ibtn/seg/Today/chip (chip height ≥ 24; month chip is full cell width ≥ 24) |
| 3.2.3 / 3.2.4 | Pass — `.mp-seg` same as Usage; job ops same T-SCHED-OPS names |
| 3.2.6 | N/A — cog is settings, not help |
| 3.3.4 | Pass — Delete uses existing `remove` (legal/financial N/A) |
| 3.3.x else | N/A — no forms |
| 4.1.2 | Pass — names/roles above; `aria-pressed` on the seg |
| 4.1.3 | Pass — running chip text is a polite live region **or** the job page already announces progress; do not double-speak. Prefer one `aria-live="polite"` on the calendar card |
| 1.2.x | N/A — no media |
| 2.1.4 / 2.2.1 / 2.5.1 / 2.5.2 / 2.5.4 | N/A or Pass (click on release) |
| 3.1.1 | Pass — page language is the app’s (en) |

Not evaluated on a running window: real contrast, real tab order, SR announcement of `changed`, whether 98-px month chips still wrap under 200% text (1.4.4 — cell scroll is the escape). Perceptual channel after coder.

---

## 10. Handoff

**Build.** `tray/plugins/scheduler/page.html` + `page.js` + `page.css`: keep the calendar (table already gone). **Move** `.mp-seg`, `#prev`, `#next`, `#today`, `#new` out of `.mp-head` onto `#card` chrome **above** `#grid`. `#new` is Lucide **plus** `.ibtn` (22×22, svg 15, hover `--hover`), sibling of `.mp-seg`, not inside it; `title` + `aria-label` **Create new schedule**; no visible **Schedule…** on that button. Title children: `h1` then `#cog` last direct child — no `.mp-tools` in `.mp-head`. Range `#sub` stays between head and card. Range copy is **Week of** / **Day of** / **Month of** then `{n} job invocation(s) pending of {y} total.` (omit pending/total when zero schedules). Day / Week / Month bodies, **On trigger**, empty *grid* copies unchanged. `when.mjs` `occurrences` as spec (not this rec’s layout). `job.html` / `job.js`: ops in existing `.mp-head` after `#state` (not this rec). Reuse `list` / `openDialog` / `runNow` / `cancel` / `remove`. No new host API. Hug like other plugin pages. Existing tokens only.

**Map.** Logical 1 = 1 CSS px. Semantic colours = `tokens.css` light/dark. `.mp-seg` / `.mp-head` / `.mp-box` / `.ibtn` as they already exist. Chrome row may reuse `.mp-tools` **inside `#card`**. Do not write a second sheet language. Do not extend the palette.

**Check.** `/reviewer` against this rec + `docs/specs/minion-schedule-views.md` Heading (architect pin) + `docs/specs/minion-jobs.md` Always 8. Perceptual: title is h1 | cog only; range fully visible under it as **Week of 21–27 Dec 2026. 3 job invocations pending of 7 total.** (not ` · N on · M total`); `#card` chrome is `.mp-seg` + prev + next + Today + `#new` plus (plus not inside the seg; not calendar-plus); `#new` hover/name **Create new schedule**; Week default with daily 07:30 seven chips; two clocks of one job → two chips both open the same `jobId`; packed month cell scrolls and still lists every tick; trigger not at 00:00; `#new` on the card; **Today** / Jobs **New job** / job **Add schedule** still labeled words; job heading shows Edit job / Run now / Delete job and Prompt + Schedules + History; 320: chrome wraps **on the card**, title does not wrap tools over the range; range wraps on its own line. `/qa` owns A#.

**Open.** None that block. WCAG 2.2 AA holds with existing tokens, accessible name **Create new schedule** on icon-only `#new`, and all-button non-pointer path — no veto.

**Deliberately unspecified.** Exact weekday short (`Mon` vs `M`) — locale `short` / `narrow` is coder’s, first weekday is spec (`Intl` weekInfo else Sunday). Cell scrollbar width. Whether chrome uses a `.mp-tools` class vs an unlabeled flex row inside `#card` — same tree either way. Range en dash and **Week of** / **Day of** / **Month of** plus n/y are specified above — not open.

**Do not.** Leave Day | Week | Month / prev / next / Today / `#new` in `.mp-head`. Put `#new` inside `.mp-seg`. Put `#new` on the title like Jobs **New job**. Restore visible **Schedule…** on `#new`. Use calendar-plus or a filled plus. Relabel **Today**, Jobs **New job**, or job **Add schedule** as icons. Move `#cog` into `.mp-tools` or onto the card. Restore a calendar topic glyph. Drop Today or arrows. Put the range line inside the card chrome. Count trigger rows or `list().schedules` as n or y. Restore ` · N on · M total`. Rebuild the Name/When/Project/Agent/Next/Last table. Put Edit/Run/Delete on the calendar. Paint trigger at midnight. Use “+N more”. Hour-lane Day/Week. Year view. Drag. New colour tokens. Glance calendar. Second h1 **Scheduler** on the job page. Isolated **New schedule**. Chip-open a schedule id. Open `page.html` as a layout source for a follow-up rec. Touch `docs/specs/*`, `docs/ACCEPTANCE.md`, `docs/EPICS.md`, `docs/TODO.md`, or production HTML/CSS/JS from this rec.

**Decisions (ranked).**

1. **Month/Week overflow = scroll the cell, never +N more.** Spec: do not drop occurrences. Calendar.app’s +N more loses the one task (see the fire) at 98 px × 60 px.
2. **Day/Week = stacked agenda in the day, not hour lanes.** Instants + 480-tall pane; 07:30 must not sit under a “now” fold.
3. **On trigger is `flex: none` under the grid in the same card.** Always 5; stays visible while the month scrolls.
4. **Job ops after `#state` in the existing `.mp-head`.** No second heading. Play XOR square.
5. **Calendar chrome (seg, arrows, Today, `#new`) lives on `#card`, not the title (E64).** Those controls change this viewer. `#new` is a sibling of `.mp-seg`, not a fourth timescale. Title is h1 | `#cog` (E62). Range stays between them so it cannot wrap under the tools. Accept the ~32 px grid shrink; do not recover it by putting chrome back on the title.
6. **`#new` is Lucide plus `ibtn`, not a labeled Schedule… (E67).** Create-another-when is the same weight as prev/next; the words live in **Create new schedule**. Not calendar-plus (E61). Today / **New job** / **Add schedule** stay labeled.
7. **Range line is Week of x–y. n job invocations pending of y total (E68).** The operator asked for the unit named and remaining firings versus every firing in view — not “on” versus schedule-row count. Triggers stay out of n and y. Location stays `.mp-sub`.

---

## 11. Delta — today box outline (T-SCHED-TODAYBOX / E73)

**Asked (operator, 2026-12-22).** Screenshot of Scheduler **Month**: 22 is accent blue, 21 has a chip, **no stroke around the 22 cell.** *"highlight the box outline for current day of month or of week"*

**One task.** See **which box is today** at a glance. The accent number stays; it is not enough.

**Locks (already decided).** Week: outline today’s **column**. Month: outline today’s **cell**. Day view: **no** extra box. Keep the accent number. Do not fill the cell. Do not change the labeled **Today** button. Reuse `.today`. No new hue. `.other` never gets the today outline. Chips, plus, `#sub`, Day pane, Today button: unchanged.

### Stroke (pin this)

| | |
|---|---|
| Token | `--accent` (`#007aff` light / `#0a84ff` dark) — same as the today number |
| Width | **2** CSS px, solid |
| Radius | `--r-ctl` (6) |
| Placement | **Inset 1 CSS px** from the node’s outer edge. **Inside** the cell/column, **not on** the 0.5 `--sep` hairline |
| Node, Week | `.day-col.today` — **move** `.today` from `.day-head` onto `.day-col`. Number: `.day-col.today .num` still 600 + `--accent` |
| Node, Month | `.month-cell.today` (class already here). Number: `.month-cell.today .num` still 600 + `--accent` |
| Paint | Ring only. No fill, no `--hover` / `--sep` wash |
| Focus | Unrelated. Chips keep the existing 3 px `color-mix(--accent 40%)` ring. Do **not** reuse that mix for today — 40% mix on `--surface` is ~1.7:1 (fails 1.4.11) |

**Why inset, not on `--sep`.** Hairline `--sep` vs `--accent` is **3.22:1 light / 2.89:1 dark** — dark fails 1.4.11 (3:1) if the stroke *replaces* the grid. Inset 1 px leaves the 0.5 `--sep` grid outside the ring; the ring sits on `--surface` (**4.02:1 / 3.94:1**, both ≥ 3:1). The box still reads as a box *in* the grid, not a second grid.

**Why 2 px, not 0.5 / 1.** 0.5 is the hairline and would vanish. 1 is easy to lose next to `--sep`. 2 is thinner than the 3 px focus mix so a focused chip inside today is still a different ring.

**Why `--r-ctl`, not `--r-box`.** `--r-box` (10) is the calendar **card**. The cell is a control-sized region (~98 px in Month); 6 matches chips / `.mp-seg`.

The ring is paint on the node, not a second inner box that steals chip width. Cell scroll stays inside the same chips region.

### ASCII — Month (today = 22)

```
  Mon    Tue    Wed    Thu    Fri    Sat    Sun
  15     16     17     18     19     20     21
  07:30                                   07:30 l…
+------+
| 22   | 23     24     25     26     27     28
| 07:30|
+------+
  29     30     31      1      2      3      4
                         (muted .other — no today ring)
```

`+--+` is the 2 px `--accent` inset ring on `.month-cell.today`. Number 22 stays 600 + `--accent`. No fill inside the ring. Chip in the cell is unchanged.

### ASCII — Week (today = Tue 22)

```
 Mon 21      +-- Tue 22 --+  Wed 23      Thu 24
 07:30 ni…   | 07:30 ni…  |  07:30 ni…
             | 07:30 we…  |
             | (muted)    |
             +------------+
```

Ring on the whole **column** (head + chips), not the number alone.

### ASCII — Week at 320 (stacked rows)

```
 Mon 21   07:30 ni…
+----------------------------------+
| Tue 22  07:30 ni…                |
|         07:30 we…                |
+----------------------------------+
 Wed 23   07:30 ni…
```

Same node `.day-col.today`. At 320 the column **is** the row (head left, chips right). Outline that row, not a 7-col ghost.

Day view: no ring (the pane is already that day).

### Contrast (1.4.1 + 1.4.11)

**1.4.1.** Today is three marks, never colour alone: (1) 600 weight on the number, (2) `--accent` on the number, (3) 2 px `--accent` **shape** around the box. Off chips and `.other` dates stay mute + text, unchanged.

**1.4.3 (number).** `--accent` on `--surface` at 12 px is **4.02:1 / 3.94:1** — below 4.5:1 (same pair as the already-shipped today number and as T-SCHED-MAKER). Do **not** “fix” it by filling the cell or by a new hue. Weight + the new ring carry 1.4.1; 12 px accent text stays the known pair.

**1.4.11 (the ring).** Graphical object vs adjacent `--surface`: **4.02:1 light / 3.94:1 dark** — pass (≥ 3:1). Ring vs `--sep` is **not** the adjacent pair because the ring does not sit on the hairline. If implementation paints the stroke *on* the hairline, dark **fails** (2.89:1) — that is a coder miss of the inset, not a token change.

Chip `--text` / `--text-2` on `--surface` inside the ring: unchanged (body / mute pairs already pass).

Not evaluated on pixels: whether a 2 px inset still clears a 0.5 hairline after Chromium snaps; measure on a running window.

### What does **not** change

- Occurrence chips (paint, stack, click, mute, running).
- `#new` plus, `.mp-seg`, prev/next.
- `#sub` range copy.
- Day agenda pane (no today box).
- Labeled **Today** button (still words, still not a fourth segment).
- `.other` cells (muted date; **no** today ring even if that date number equals local today while viewing another month).
- Job page, On trigger strip, empty copies.

### Layout / class (narrow form)

Week 720: 7 columns; ring on today’s column.

Week **320:** 7 **rows**; ring on today’s **row** (same `.day-col.today`).

Month 720 and 320: stay 7 columns; ring on today’s cell only.

```
component: today-box
role: display
states: [week-column, month-cell, week-narrow-row, absent]
# absent = Day view, empty grid, or .other
slots: none (paint on existing day-col / month-cell)
accessible_name: N/A — not a control; today is already in the date number
```

No new interaction. Reduced motion: the ring is static paint.

### WCAG (this delta only)

| Criterion | Verdict |
|---|---|
| 1.4.1 | Pass — weight + accent number + inset box (shape) |
| 1.4.3 | Number pair unchanged (4.02 / 3.94 at 12 px); ring is not text |
| 1.4.11 | Pass **if** inset on `--surface` (4.02 / 3.94). Fail if stroke sits on `--sep` in dark (2.89) |
| 1.4.10 | Pass — 320 Week ring is the stacked row; Month stays 7-col cell ring |
| 2.4.7 | Pass — today ring is not the focus ring; chips keep the 3 px mix |
| 1.3.1 | Pass — `.today` on the column/cell matches the visual box |

### Handoff (coder)

**Build.** `page.css` (+ class move in `page.js` if `.today` is today on `.day-head`): Week `.today` on `.day-col`; Month keep `.month-cell.today`; never `.other.today` for the ring. Inset 2 px `--accent` stroke, 1 px in, radius `--r-ctl`. Keep `.num` 600 + `--accent`. Day view: no ring. Do not fill. Do not restyle `#today`.

**Map.** Logical 1 = 1 CSS px. Inset ring → whatever keeps the `--sep` hairline **outside** the accent (inset shadow, inner border on padded content — coder’s mapping). Do not use `outline` (that token is focus). Do not use `color-mix(--accent 40%)`.

**Check.** Perceptual: Month 22 has a 2 px accent **box**, not only a blue 22; Week Tuesday column boxed; Day view no box; 320 Week the **row** boxed; `.other` 1–4 in the trailing week unboxed; Today button still the word **Today**; chips unchanged. Contrast: ring vs cell `--surface` ≥ 3:1 both themes.

**Open.** None.

**Do not.** Fill the cell. Circle the number. Stroke Day view. Stroke `.other`. New colour token. Change `#today`, chips, plus, `#sub`. Sit the stroke on `--sep`. Reuse the focus mix. Touch specs, EPICS, TODO, REQUIREMENTS, ACCEPTANCE, or production files from this rec.

**Decision.** Inset 2 px solid `--accent` on `.day-col.today` / `.month-cell.today`, radius `--r-ctl`, 1 px inside the `--sep` grid — because the operator named **box outline**, colour-alone already failed that screenshot, and an on-hairline stroke fails 1.4.11 in dark.
