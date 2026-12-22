# Jobs list and job page (T-SCHED-JOBENT + T-SCHED-JOBSLUG)

**Asked (operator, 2026-12-22).** Jobs are what you schedule. No isolated New schedule. A job has project, agent, prompt, history. A job can have multiple active schedules.

**Asked (T-SCHED-JOBSLUG).** Record whether a run belongs to a job. Identify each run as `{jobId}###`. Keep job ids short in the interface. Operator must **see and say** a short job id and a run id like `nightly-review003`.

**One task.** Create a job (project, agent, prompt, …) and optionally give it a first time, or attach another time to a job that already exists. Review **one** history for that work. Never make a schedule with no job. On that History, name the run.

**Canonical behaviour.** `docs/specs/minion-jobs.md` Always 1–10, Surfaces, and Ids. This rec is the **layout source** for Jobs list, the job page (Prompt / **Schedules** / History + **Log**), and the heading tools **New job** / **Edit job** / **Add schedule**. Calendar heading **Schedule…** and chip `jobId` are a delta on `docs/research/scheduler-calview.md`. Do not reopen product locks. Do not invent tokens. Do not use today’s 1:1 list or `job.html` as a source.

**Job slug / run id (paint stored values).** Architect owns the slug algorithm, pad, `runSeq`, migrate, and log path. This rec paints `job.id` and each run’s `id` as stored. Rename does **not** change the id — the heading still shows the stored slug next to the (possibly new) name. Do not derive a second display abbreviation in the UI.

**Not this rec.** Engine kinds, fire arithmetic, MCP `scheduleId` alias, migrate internals, slug/collision/`runSeq` rules, T-SCHED-AGENT, TCP, glance chrome (title **Scheduled** stays SC18), maker field layout (job vs schedule modes — titles and “no prompt on schedule” lock here; field chrome stays the maker rec), new colour tokens, drag, timezone picker, per-schedule prompt, schedule nicknames, Activity chips, calendar chip text (still job **name**), spark, icons, calendar chrome, LASTREL, Log button location (stays History `.mp-bh`), Schedules card chrome.

**Evidence.** Spec only (`minion-jobs.md`). Tokens: `TOKENS_CSS` / `body.mp-page` / `.mp-*` as on T-SCHED-JOBS. Channel: spec, not a live tray and not today’s 1:1 markup.

**Follow the spec split, not 1:1.**

| Spec | Pattern | This rec |
|---|---|---|
| Job owns the work | One row, one page, one History | Jobs list paints `data.jobs`. Job page Prompt + History are the job’s |
| Schedule owns the clock | 0..N when-rows | **Schedules** card: one row per schedule of this job |
| No isolated New schedule | Create job, or attach when to an existing job | Jobs **New job**. Scheduler **Schedule…**. Job page **Add schedule** |
| Two clocks, one history | Same prompt, two `when` | One list row. Two calendar chips. One History |

---

## 1. Tokens (reuse only)

Unit system: tray / plugin tokens. Colours, type, radius, and gaps from `minion-plugin://minion.host/tokens.css` (`TOKENS_CSS`). No new token.

| Token | Use |
|---|---|
| `--text` / `--text-2` | Body and muted (project · agent · login, **job slug on the heading**, **Job Id on the Jobs list**, **never run**, **MCP**/**file**, empty, off when-label). History **Run** cell is body `--text`, not muted — it is the row’s speakable id. List **Job Id** is `--text-2` like the heading slug, not a chip |
| `--bg` / `--surface` / `--sep` / `--hover` | Page, cards, hairlines, row hover |
| `--accent` | Back control; **running** chip (with the word **running**); New job / Add schedule / Schedule… labels as existing labeled heading tools |
| `--ok` / `--bad` | Result chips **ok** / fail family (with the result word) |
| `--r-box` / `--r-ctl` | Cards; back hit area; heading tools |
| `--font` | 13/18 body; h1 20/26/600; card h2 13/18/600 (`.mp-bh`) |
| `body.mp-page` | Fill `#plpSlot`, column, gap 16, pad `0 0 20px`, overflow inside the view |
| `.mp-head` / `.mp-ico` / `.mp-box` / `.mp-bh` / `.mp-sub` | Title row, topic icon 28×28, cards, card titles |
| `.ibtn` | Job heading Edit job / Run now / Cancel / Delete job; schedule-row edit when / delete. 22×22, svg 15, hover `--hover`; hit ≥ 24 CSS px via padding or gap (2.5.8). Delete `.danger-ico` |
| Focus | `outline: 3px solid color-mix(in srgb, var(--accent) 40%, transparent); outline-offset: 1px` |

**Contrast (design-time, from token hex; both themes).** Body `--text` on `--bg`/`--surface` > 4.5:1. Muted `--text-2` `#6e6e73` on `--surface` `#fff` ≈ 4.8:1; dark `--text-2` `#a1a1a6` on `#2a2a2a` > 4.5:1. Heading slug, list **Job Id**, and empty copy use that pair as-is (`--text-2` on `--surface` already ≈ 4.5:1). Chip text uses `--ok` / `--bad` / `--accent` on a tint of the same hue, **plus** the word (1.4.1). Do not mute `--text-2` with extra opacity (drops below 4.5:1). Do not invent a pulse on the running row (2.2.2). Off on a schedule row is muted **and** still shows the when label.

**Page CSS only (not new tokens):** copy Agents `#back` / Usage `.av-back` for the job back control (accent, hug, 24 CSS px min hit — AA 2.5.8). Table rules may match Scheduler `.mp-box > table` (collapse, 6 8 pad, `--sep` row lines). Result chips reuse `.chip` / `.ok` / `.down` / `.run` / `.muted`. History log panel: `#histBox #log { margin-top: 8px }`; existing `pre` wrap/scroll. `.mp-bh` already `display:flex; justify-content:space-between` — **Log** and **Add schedule** sit in that row, no new header token. Enable is a native checkbox (existing control chrome), not a new switch token.

**Pane.** Content slot **720×480**. Host sidebar is outside this rec. Horizontal page scroll is not allowed (1.4.10).

---

## 2. Layout trees

### Jobs list (`jobs.html`)

```
layout: jobs-list
direction: vertical
sizing: fill
scroll: vertical (body.mp-page; list card scrolls inside the slot — P10)
children:
  - region: title-row                 # .mp-head — the only heading
    sizing: hug
    direction: horizontal
    children:
      - region: heading               # hug
        children:
          - icon                      # .mp-ico, topic colour, decorative (alt="")
          - text                      # "Jobs"
      - region: tools                 # hug; gap 8
        children:
          - new-job                   # labeled "New job"
          # no cog — prefs stay on Scheduler
  - region: list-card                 # .mp-box fill
    sizing: fill
    scroll: vertical when rows exceed the slot
    children:
      - table                         # one row per job; columns below
      - empty                         # "No jobs yet." when data.jobs is empty
```

**Narrow form (320 CSS px).** Title wraps: icon + **Jobs** on line 1; **New job** wraps under, still trailing. Do not drop **New job** into a menu. Table becomes stacked rows: labelled **Name**, then labelled **Job Id**, then **Last run**, then **Status** chip — still one control per job. No page-level horizontal scroll (1.4.10). Do not drop a column behind a menu. Do not nest Job Id inside the Name line.

**720 pane.** Four columns on one row: **Name | Job Id | Last run | Status**. Name truncates with ellipsis + `title` = full name. Job Id hug, nowrap; ellipsis + `title` = full id if a rare long id would wrap. Last run and Status do not wrap. Name must not wrap into Job Id.

**ASCII — empty**

```
+-- Jobs --------------------------------------+
| [ico] Jobs                          New job  |
+----------------------------------------------+
|  No jobs yet.                                |
+----------------------------------------------+
```

**ASCII — two clocks, one row**

```
+-- Jobs ------------------------------------------------+
| [ico] Jobs                                    New job  |
+--------------------------------------------------------+
| Name            Job Id           Last run        Status|
| nightly-review  nightly-review   2026-12-20 07:30   ok |
| weekly-audit    weekly-audit     —          never run |
+--------------------------------------------------------+
```

`nightly-review` has 07:30 and 19:00 both enabled. The list still shows **one** row. No `(off)` on the name. Name and Job Id match on these jobs — still two cells.

**ASCII — 320 stack (list)**

```
+-- Jobs --------+
| [ico] Jobs     |
|         New job|
+----------------+
| Name           |
| nightly-review |
| Job Id         |
| nightly-review |
| Last run       |
| 2026-12-20 07:30 |
| Status         |
| ok             |
+----------------+
```

Whole block is still one control. Job Id is its own labelled line, not a suffix on Name.

### Job page (`job.html`) — hidden, `parent: jobs`

Hash / `open` is **`jobId`**. Unknown id → Jobs list. Sidebar marks Jobs.

```
layout: job-page
direction: vertical
sizing: hug (page scrolls in body.mp-page)
scroll: vertical
children:
  - region: back                      # hug; chevron + "Jobs"
  - region: title-row                 # .mp-head — the only heading
    sizing: hug
    direction: horizontal
    children:
      - region: heading               # hug
        direction: horizontal
        children:
          - text                      # h1 = job name (truncate + title = full name)
          - job-id                    # stored job.id; --text-2; existing 13/18 --font; not a chip; not a copy button
      - region: status                # hug; last result chip or "running" (across all schedules + Run now)
      - region: ops                   # hug; T-SCHED-OPS ibtn
        children:
          - edit-job                  # pencil; title + aria-label "Edit job"
          - run-or-cancel             # play if idle ("Run now"); square if running ("Cancel") — not both
          - delete-job                # trash, .danger-ico, last; "Delete job"
  - region: identity                  # .mp-sub hug; project · agent · login
  - region: prompt-card               # .mp-box hug
    children:
      - card-title                    # h2 "Prompt"
      - prompt-body                   # operator prompt only (job.prompt). No SC18 footer
  - region: schedules-card            # .mp-box hug; between Prompt and History
    children:
      - region: schedules-title       # .mp-bh hug; flex space-between
        direction: horizontal
        children:
          - card-title                # h2 "Schedules"
          - add-schedule              # labeled "Add schedule"; hug right
      - schedule-rows or empty        # empty: "No schedules." (Run now still on the heading)
  - region: history-card              # .mp-box fill
    children:
      - region: history-title         # .mp-bh hug; existing flex space-between
        direction: horizontal
        children:
          - card-title                # h2 "History"
          - log-button                # labeled "Log"; hug right; hidden when no run has a log
      - table or empty                # empty: "No runs yet." Six columns: Run | Start | Duration | Result | Summary | Progress. No Log column.
      - log-panel                     # <pre id="log">; hidden until Log click
```

**Schedule row** (one per `schedules[]` with this `jobId`; several may be enabled together):

```
layout: schedule-row
direction: horizontal
sizing: hug
children:
  - when-label                        # fill; whenLabel (e.g. Daily 07:30). Truncate + title = full
  - enable                            # native checkbox; per-row, not More options only
  - edit-when                         # ibtn pencil; "Edit schedule"
  - delete-schedule                   # ibtn trash .danger-ico; deletes that schedule only
```

**Narrow form (320).** Back first. h1 then muted job id wrap under the chip; ops wrap under the chip, still trailing, still Edit job → Run now/Cancel → Delete job. Identity wraps. Prompt, Schedules, History full width. Long prompt wraps (no horizontal scroll). Each schedule row stacks: **when label** on line 1; Enable + Edit schedule + Delete on line 2, trailing. History: each run is a stacked block — labelled **Run** first (the run id), then labelled **Start**, then labelled Duration, Result, Summary, Progress. No Log line in the block. **Log** stays in the History `.mp-bh`. **Add schedule** stays in the Schedules `.mp-bh` — do not drop either behind a menu. `#log` wraps and scrolls inside the card; no page-level horizontal scroll (1.4.10).

**720 pane (job).** History table **six** columns on one row: **Run | Start | Duration | Result | Summary | Progress**. Run and Start are hug, nowrap; Run truncates with ellipsis + `title` = full run id if a rare long id would wrap. Duration hug, nowrap. Result may wrap (same as today). Summary and Progress fill; ellipsis + `title` when long. No page-level horizontal scroll. Do **not** fold Run into the Start cell — the speakable id leads. Schedule rows one line: when label | Enable | edit | delete. **Log** and **Add schedule** hug in `.mp-bh`. Do not move Log to `#ops`. `#log` uses existing `pre` wrap/scroll; restore `#histBox #log { margin-top: 8px }` — not a new token.

**ASCII — unscheduled, never run**

```
‹ Jobs

nightly-review  nightly-review    never run   [pencil] [play] [trash]
iahp · claude · work

+-- Prompt ------------------------------------+
| Prompt                                       |
| Review yesterday's commits and list risks.   |
+----------------------------------------------+
+-- Schedules ---------------------------------+
| Schedules                      Add schedule  |
| No schedules.                                |
+----------------------------------------------+
+-- History -----------------------------------+
| History                                      |
| No runs yet.                                 |
+----------------------------------------------+
```

Never-run (and any job whose runs have no log): no **Log** button, no visible `#log`. Run now still on the heading.

**ASCII — two clocks, one History (populated)**

```
‹ Jobs

nightly-review  nightly-review         ok     [pencil] [play] [trash]
iahp · claude · work

+-- Prompt ------------------------------------+
| Prompt                                       |
| Review yesterday's commits and list risks.   |
+----------------------------------------------+
+-- Schedules ---------------------------------+
| Schedules                      Add schedule  |
| Daily 07:30                         [x]  ✎ 🗑 |
| Daily 19:00                         [x]  ✎ 🗑 |
+----------------------------------------------+
+-- History -----------------------------------+
| History                                  Log |
| Run                 Start       Dur Result Summary Progress |
| nightly-review003   2026-12-21 19:00 4 min ok 3 files done |
| nightly-review002   2026-12-21 07:30 3 min ok 3 files done |
|                                              MCP           |
+----------------------------------------------+
```

h1 is the **name**; the muted word after it is stored **`job.id`**. They match on this job because the name was already short. After a rename, h1 changes and the muted slug does not. History **Run** is `{jobId}` + padded increment (`nightly-review003`), not the ISO timestamp.

While `running`, play is replaced by square (**Cancel**). Both when-rows stay. History is every run of the job (clock, trigger, or Run now). Skip of 19:00 while 07:30 is live is a History row `skipped: still running` on this same table — not a second job.

**ASCII — 320 stack (job)**

```
‹ Jobs

nightly-review
nightly-review
ok
[pencil] [play] [trash]
iahp · claude · work

+-- Prompt --+
| Prompt     |
| …wraps…    |
+------------+
+-- Schedules ------------------+
| Schedules       Add schedule  |
| Daily 07:30                   |
|              [x]  ✎  🗑        |
| Daily 19:00                   |
|              [x]  ✎  🗑        |
+-------------------------------+
+-- History --------------------+
| History                   Log |
| Run       nightly-review003   |
| Start     2026-12-21 19:00    |
| Duration  4 min               |
| Result    ok                  |
| Summary   3 files  MCP        |
| Progress  done                |
+-------------------------------+
```

---

## 3. Screens

### Jobs list

**One task.** Scan jobs (one row per job, including never-run and unscheduled) and open one.

**Title.** `"header": "own"`. One `.mp-head`: topic icon + **Jobs**. Host `#plpTitle` hidden. Heading tool: labeled **New job**. **No** settings cog (prefs stay on Scheduler). **No** `.mp-sub` lede.

**New job.** Opens the job-mode editor (SC14 child, one editor at a time). Title **New job**. Job fields (name, project, prompt, More options: agent, login, model, mode, Run in, timeout, Show command). Optional Repeat / Date / Time as today’s first-screen when chrome — one first schedule in that same flow. Save without a when is a valid unscheduled job. Isolated **New schedule** (when+prompt+project with no job) is gone.

**Table columns.** Name | Job Id | Last run | Status. **No** Project or Summary column. Name is the human title (not the slug). Job Id is stored `job.id` in its **own** cell — never inside Name. When name and id are the same string, still show both. Paint `data.jobs`, never one row per `data.schedules`. Last run and Status are across **all** schedules of that job (and Run now).

| Column | Content |
|---|---|
| Name | Job name. **No** `(off)` suffix (enabled lives on each schedule). Truncate with ellipsis + `title` = full name. Do not wrap into Job Id. |
| Job Id | Stored `job.id`. `--text-2`, existing 13/18 `--font`. Not a chip. Not a copy button. Hug, nowrap. Truncate with ellipsis + `title` = full id if a rare long id would wrap. When name and id match, still this cell. |
| Last run | Job `lastRun.at` as readable local time, same format as History Start (`YYYY-MM-DD HH:MM`). Never-run or missing `at`: em dash **—**. Running: keep prior `at` if any, else **—**. Do not wrap. No live progress in this cell. |
| Status | Existing last-result chip: `running` / `ok` / `failed:…` / `missed` / `timed out` / `cancelled` / `never run` / `skipped: still running`. Do not also print summary or progress on the list. Do not wrap. |

**Why this order.** Name is the title you scan first. Job Id is the speakable stored handle (see and say the short job id) — same adjacency as the job-page heading (name then muted slug), but a **column**, not a suffix, so a matching name+id still shows two fields. Last run and Status stay the operational scan. Folding Job Id into Name would hide the handle inside the title. Do not restore Project or Summary.

Row order: same as `list().jobs` (do not invent a sort). Newest-run is a job-page rule, not this list.

**Row is the only control.** Whole row opens `ui.openTopic({ topic: "job", open: jobId })` (or hash `#<jobId>`). No Edit / Run now / Cancel / Delete / Add schedule on this page.

**Glance.** Title **Scheduled** (not drawn here). Live row `open` is **`jobId`**.

### Job page

**Reach.** `openTopic` / `location.hash` `#<jobId>` from Jobs list, calendar chip, On trigger row, glance. Sidebar marks **Jobs**. Missing hash, unknown id, or deleted job: **Jobs list**, not a blank page, not “Job not found”.

**Back.** Visible: chevron + **Jobs** (the ‹ is the chevron, not a typed character). Activating it opens the Jobs topic (no hash). Escape does the same. After open, focus the back control.

**Heading.** h1 = job **name** (not editable here — **Edit job** opens the job-mode editor). Immediately after the h1, same `.mp-head` heading cluster: stored **`job.id`** as visible muted text (`--text-2`, existing 13/18 `--font`). Not a chip. Not a copy button this pass. `title` on that text may be the id. The id is **visible text**, never icon-only, never `aria-hidden`. Rename does not change what this text shows. When name and id are the same string, still show both (name is the title; id is the handle). Truncate the **name** first if the row is tight; the slug is already short — do not drop it. Right of the row: same Last chip as the list (across all schedules + Run now). Then ops: **Edit job** / **Run now** or **Cancel** / **Delete job**. `.mp-sub`: **project** · **agent** · **login** (login omitted if none), all muted. `project not found` if the id is gone. Looking: optional muted “Looking…” in identity only — do not flash a blank h1 or a blank slug.

**Edit job.** Job fields only. Does not create or edit a `when`. Title **Edit job**. Same job fields as New job.

**Run now / Cancel.** `runNow(jobId)` / `cancel(jobId)`. Play XOR square. Hidden/shown as today: Run now while idle; Cancel while that job is running. At most one live run per job — a second fire while running is History `skipped: still running`, not a second process.

**Delete job.** `removeJob(jobId)`: job + every schedule with that `jobId` + `runs/<jobId>/`. Confirm stays today’s delete. Accessible name **Delete job**.

**Prompt card.** h2 **Prompt**. Body is stored job `prompt`. Never `commandFor`, never the SC18 footer, never Show command. Whitespace preserved; wrap. Empty stored prompt: **No prompt.** Long prompt: page scrolls; do not collapse, do not max-height a second inner scroller unless the prompt is taller than the slot — then the card may scroll internally so Schedules and History stay reachable (2.4.11). Same prompt for every schedule of the job; a different prompt is a different job — this page has one Prompt.

**Schedules card.** Between Prompt and History. `.mp-bh`: h2 **Schedules**, then labeled **Add schedule**. One row per schedule of this job. Empty: **No schedules.** (unscheduled is allowed; Run now still works). Several rows may be enabled together.

| Slot | Content |
|---|---|
| When | `whenLabel` (engine). Trigger-only: **On trigger**. Truncate + `title` = full label. Off: `--text-2`, still the label (no `(off)` suffix). |
| Enable | Native checkbox, per row. Accessible name **Enable** plus the when label (visible Enable is in the name — 2.5.3). More options **Enabled** remains on the schedule editor. |
| Edit when | ibtn. Opens when-only editor. Title **Edit schedule**. |
| Delete | ibtn `.danger-ico`. That schedule only. Job remains, including zero schedules. History and `runs/<jobId>/` stay. |

**Add schedule.** `jobId` already known. When + Enabled + SC1 Show command (preview is the **job** command). No prompt, project, or agent fields. Title **Add schedule**. SC14 child; one editor at a time.

**History card.** `.mp-bh`: h2 **History**, then one labeled **Log** button (visible word **Log** — not an icon-only `ibtn`). Not in heading `#ops`. Table, **newest first**, `runsOf(jobId)` — all runs of the job (every schedule + Run now). **Six** columns. No Log column.

| Column | Content |
|---|---|
| Run | Stored run `id` (`{jobId}` + padded increment, e.g. `nightly-review003`). Body `--text`, existing `--font`. Hug, nowrap. Truncate + `title` = full id if it would wrap. Missing `id`: em dash **—**. Live row shows the id as soon as the run exists. |
| Start | Local date-time (`YYYY-MM-DD HH:MM`). Own column — do not drop; do not nest Run inside this cell. Hug, nowrap. |
| Duration | Finished: `N s` under 60 s, else `N min` (round). Live row: em dash **—** until finish |
| Result | Process `result`, with `detail` when result is not `ok`. Live: **running**. Skip: `skipped: still running` |
| Summary | `outcome.summary`. After the text, muted **MCP** or **file** from `outcomeFrom`. Blank if neither |
| Progress | Last accepted `schedule_progress` for that run. **Live row:** `list()`/`view()` `progress`; redraw on `changed`. Finished: persisted last progress. Blank if none |

**Why Run leads.** The operator must say `nightly-review003`. Putting Run first makes the speakable id the first cell. Start stays a full column (datetime is still how you scan *when*). Six `th` at 720 stay one row because Run and Start hug/nowrap, Summary/Progress ellipsis, Result may wrap as today. Folding Run into Start as muted monospace would hide the id inside the datetime — that fights this task. Do not restore a Log column.

**Jobs list** is **Name | Job Id | Last run | Status**. Name is the human title. Job Id is stored `job.id` in its own cell (muted `--text-2`, existing type, not a chip). Do not put Job Id inside the Name cell. Do not restore Project or Summary.

**Log (header, not a column).** Hidden when no run has a log (`r.log` and `r.id`). Click shows `<pre id="log">` **below the table** (inside `#histBox`) with that job’s **latest** run that has a log: `call("log", { id: jobId, run })`. Hidden until click. After a successful load, `aria-label` may include that run’s **Run** id (`Log for nightly-review003`) and/or Start; visible name stays **Log** (2.5.3). Do not use “View log”, “Output”, “Transcript”. Do not paint a Log cell per row.

**Live.** Subscribe `changed`. While `running`, the newest row stays first; its Progress cell is the live summary (else the word **running** already in Result). Do not move focus. Do not animate the cell.

### Scheduler heading (chrome lock; layout in calview)

Labeled **Schedule…** (not **New schedule**). A schedule of an **existing** job: pick a job, then when. Empty jobs: copy that sends them to **New job**; Save is refused. Title **Schedule…**. Empty calendar copy **No schedules yet.** still means zero when-rows (unscheduled jobs do not fill the calendar). Chip: time + **job** name; same job may appear N times; click → `jobId`.

---

## 4. Component specs

```
component: jobs-title
role: display
states: [default]
slots: icon (decorative), text "Jobs"
accessible_name: heading "Jobs" (h1). Icon alt=""
```

```
component: new-job
role: interactive
states: [default, hover, focused]
slots: text "New job"
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: open job-mode editor, title "New job"
accessible_name: "New job"
```

```
component: job-row
role: interactive
states: [default, hover, focused, running, never-run, failed]
slots: name, job-id, last-run, status
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: open hidden job for that jobId
accessible_name: "{name}, {job.id}, {last-run time or never run}, {status text}". Do not put the MCP sentence in the name. Do not append "(off)". Job Id is in the name because it is visible text, not colour-only.
```

```
component: job-back
role: interactive
states: [default, hover, focused]
slots: chevron (decorative), text "Jobs"
interactions:
  - trigger: click | key(Enter) | key(Space) | key(Escape on page)
    effect: Jobs list
accessible_name: "Jobs" (visible "Jobs" is in the name — 2.5.3). Do not name it "Back" only.
```

```
component: job-heading
role: display
states: [default, looking, renamed]
slots: h1 name, job-id (stored job.id)
accessible_name: h1 is the job **name** only. The slug is adjacent visible text (not inside the h1, not aria-hidden). When looking, do not announce an empty name.
```

```
component: job-slug
role: display
states: [default]
slots: text = stored job.id
accessible_name: the visible slug string. Colour `--text-2` is not the only signal — the glyphs are the name. Not a control this pass (no copy button).
```

```
component: job-ops
role: interactive
states: [idle, running, focused, hover]
slots: Edit job, Run now | Cancel, Delete job
interactions:
  - Edit job → job-mode editor (job fields only; title "Edit job")
  - Run now → runNow(jobId) (hidden while running)
  - Cancel → cancel(jobId) (shown only while running)
  - Delete job → removeJob(jobId) (.danger-ico; confirm stays today’s delete)
accessible_name: "Edit job" / "Run now" / "Cancel" / "Delete job" (title + aria-label, 2.5.3)
```

```
component: schedules-card
role: container
states: [empty, populated]
slots: h2 "Schedules", Add schedule, rows or empty "No schedules."
accessible_name: heading "Schedules"
```

```
component: add-schedule
role: interactive
states: [default, hover, focused]
slots: text "Add schedule"
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: open schedule-mode editor with jobId known; title "Add schedule"; no prompt/project/agent
accessible_name: "Add schedule"
```

```
component: schedule-row
role: display
states: [enabled, disabled, hover, focused]
slots: when-label, enable, edit-when, delete-schedule
accessible_name: row group "{whenLabel}" [", off" when disabled]
```

```
component: schedule-enable
role: interactive
states: [checked, unchecked, focused]
slots: native checkbox
interactions:
  - trigger: click | key(Space)
    effect: toggle that schedule’s enabled; job and other schedules unchanged
accessible_name: "Enable, {whenLabel}"
```

```
component: schedule-edit-when
role: interactive
states: [default, hover, focused]
slots: pencil ibtn
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: when-only editor; title "Edit schedule"
accessible_name: "Edit schedule"
```

```
component: schedule-delete
role: interactive
states: [default, hover, focused]
slots: trash ibtn .danger-ico
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: removeSchedule(scheduleId); job and History remain
accessible_name: "Delete schedule"
```

```
component: history-table
role: display
states: [empty, populated, live-run]
slots: caption/h2 "History", column headers, rows
accessible_name: table headers are Run, Start, Duration, Result, Summary, Progress (1.3.1). No Log header. Empty state is the sentence "No runs yet." — no table, so no headers.
```

```
component: history-log-button
role: interactive
states: [hidden-no-log, default, hover, focused, log-open]
slots: text "Log"
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: unhide <pre id="log"> below the table; fill with log { id: jobId, run } for the newest run that has a log
accessible_name: "Log". When a run is loaded, aria-label may be "Log for run started {Start time}" — must still contain Log (2.5.3). Not an icon-only control.
```

```
component: result-chip
role: display
states: [ok, down, run, muted]
slots: text (ok | failed… | running | never run | skipped: still running)
accessible_name: the text itself. Colour is not the only signal.
```

**No drag.** No new gesture. Reduced motion: no sheet/chip animation; live text still replaces in place. Enable checkbox is the non-pointer path for on/off (2.5.7 N/A — no drag).

---

## 5. Copy (final strings)

| Place | String |
|---|---|
| Sidebar / h1 | Jobs |
| Hidden topic label (manifest) | Job |
| List heading tool | New job |
| List column 2 | Job Id |
| List empty | No jobs yet. |
| History empty | No runs yet. |
| History column 1 | Run |
| Job heading slug | stored job.id (visible, muted). Not a chip label. |
| Schedules empty | No schedules. |
| Schedules h2 | Schedules |
| Schedules heading control | Add schedule |
| Last / heading, never fired | never run |
| Last / result, in flight | running |
| Last run, never-run or missing at | — |
| Project missing | project not found |
| Prompt empty | No prompt. |
| Summary source | MCP · file (muted, after the summary) |
| Back visible | Jobs (with chevron) |
| Duration live | — |
| Plugin call fail | the plugin did not answer (existing P9 sentence, in the list empty line — do not invent a toast) |
| History header control | Log |
| Job heading ops `title` + `aria-label` | Edit job · Run now · Cancel · Delete job |
| Schedule row | Enable · Edit schedule · Delete schedule |
| Trigger when-label | On trigger |
| Scheduler heading tool | Schedule… |
| Schedule… empty jobs | copy that sends them to **New job** (Save refused) |
| Editor titles | New job · Edit job · Add schedule · Edit schedule · Schedule… |

Do not use: Runs (as a page or card title — the History column is **Run**), No data, No jobs, never, Job not found (as a staying page), **New schedule**, Settings (on Jobs), Show command (in Prompt), Harness, View log, Output, Transcript, `(off)` on the Jobs list name, schedule nicknames, a second Prompt on a when-row, **Run id** as the Jobs-list id column (that word is History; the list column is **Job Id**). **Log** is the History `.mp-bh` button only. Do not put “never run” in the Last run cell. Em dash **—** is the Last run empty, not a banned word. Empty History copy stays **No runs yet.**

**Long text.** List Name: ellipsis + `title` = full string. List Job Id: hug, nowrap; ellipsis + `title` = full id if a rare long id would wrap. List Last run and Status: no wrap. Job-page h1 name: ellipsis + `title` = full name; heading slug stays fully visible (already short). History **Run**: ellipsis + `title` = full run id if it would wrap. Job-page summary still ellipsis if needed. Prompt wraps. When label ellipsis + `title`. Result `failed: {detail}` wraps in the History cell. `#log` wraps inside the card and scrolls vertically; never a page-level horizontal bar. **Log**, **New job**, **Add schedule**, **Schedule…** stay untruncated.

---

## 6. States

| Screen | State | What the operator sees |
|---|---|---|
| Jobs | Empty | Title + **New job** + “No jobs yet.” Table hidden |
| Jobs | Populated | One row per job; four columns **Name \| Job Id \| Last run \| Status**; each opens the job |
| Jobs | Two clocks same work | Still one row; Last run / Status across both |
| Jobs | One running | That row Status **running**; Last run keeps prior `at` or **—**. No progress text on the list |
| Jobs | Load/error | Empty line holds P9 sentence if `list` fails; previous rows stay until then |
| Job | Never-run, unscheduled | Prompt + **No schedules.** + **No runs yet.** No **Log**. **Add schedule** and **Run now** present |
| Job | Two enabled schedules | Two rows, both Enable checked; one History |
| Job | Zero schedules after delete | **No schedules.** Job and History remain |
| Job | History | Table newest first. Six columns **Run \| Start \| Duration \| Result \| Summary \| Progress**. **Log** in `.mp-bh` when any run has a log; `#log` hidden until click |
| Job | History, no log files | Same table; **Log** hidden; `#log` stays hidden |
| Job | Log open | `#log` below the table; text of the newest run with a log |
| Job | Live | Newest row Result **running**; Progress cell updates on `changed`. **Log** still targets the newest run that has a log |
| Job | Skip still running | History row `skipped: still running`; still one job |
| Job | Unknown / no hash | Jobs list immediately |
| Job | Looking | Optional muted “Looking…” in identity line only until first `list`/`runs`; then replace. Do not flash a blank h1 or a blank slug |
| Schedule… | No jobs | Copy sending them to **New job**; Save refused |

---

## 7. Interaction

```
interaction: open-job
trigger: Jobs row activate, or glance / chip / trigger with open = jobId
feedback: row hover/focus wash (--hover)
result: job.html #<jobId>; sidebar Jobs
reduced_motion: no transition
```

```
interaction: new-job
trigger: Jobs **New job**
feedback: --hover
result: job-mode editor, title New job; optional first when; Save without when is unscheduled
reduced_motion: no sheet animation beyond the existing child window
```

```
interaction: add-schedule
trigger: **Add schedule** or Scheduler **Schedule…** (existing job picked)
feedback: --hover
result: schedule-mode editor; jobId known; no prompt field
reduced_motion: existing child window
```

```
interaction: live-progress
trigger: plugin `changed` while this job is running
feedback: job-page Progress text replaced; list Status chip updates on `changed`. No live region on Last run.
result: same row; focus stays
reduced_motion: still replace text; no pulse
```

```
interaction: open-run-log
trigger: History **Log** activate (click | Enter | Space)
feedback: button focus/hover wash (--hover); `#log` unhides below the table
result: `<pre id="log">` shows `log` `{ id: jobId, run }` for the newest run that has a log. Button stays. `#ops` unchanged.
reduced_motion: no sheet animation; text appears in place
```

```
interaction: delete-schedule
trigger: schedule-row delete
feedback: --hover
result: that when-row gone; job, other schedules, History stay
reduced_motion: row removed in place
```

Keyboard: Jobs h1 → **New job** → rows (tab stop per row). Job: Back → Edit job → Run now/Cancel → Delete job → Add schedule → Enable / Edit schedule / Delete per row (visual order) → **Log** when visible (prompt and History table are text). Focus not obscured (no sticky chrome). Click fires on release (2.5.2). No drag.

---

## 8. WCAG 2.2 AA names and verdicts

| Control | Role | Accessible name |
|---|---|---|
| Jobs h1 | heading | Jobs |
| New job | button | New job |
| Job row | row + button/link | `{name}, {job.id}, {last run time or never run}, {status text}` |
| Back | button | Jobs |
| Job h1 | heading | job name |
| Job slug | text | stored job.id (visible `--text-2`) |
| Edit job / Run now / Cancel / Delete job | button | Edit job / Run now / Cancel / Delete job |
| Prompt h2 | heading | Prompt |
| Schedules h2 | heading | Schedules |
| Add schedule | button | Add schedule |
| Enable | checkbox | Enable, {whenLabel} |
| Edit schedule | button | Edit schedule |
| Delete schedule | button | Delete schedule |
| History h2 | heading | History |
| History Log | button | Log (visible). After load may be Log for run started {Start} |
| History table | table | headers Run, Start, Duration, Result, Summary, Progress |
| Result chip | text | the visible word |
| Topic icon | img | decorative, alt="" |

Live Progress: `aria-live="polite"` `aria-atomic="true"` on the **job-page** Progress cell only. Status chip already updates on `changed`. Do not invent a live region on Last run. 4.1.3.

| Criterion | Verdict |
|---|---|
| 1.1.1 | Pass — icon decorative; chips are text |
| 1.3.1 | Pass — h1/h2, Jobs list headers **Name**, **Job Id**, Last run, Status; History headers **Run**, Start, Duration, Result, Summary, Progress; Prompt/Schedules/History regions; named buttons in `.mp-bh`. Heading slug and list Job Id are text, not colour-only. 320 list uses visible **Name** / **Job Id** / **Last run** / **Status** labels; 320 History uses visible **Run** / **Start** labels, not order-alone |
| 1.3.4 | Pass — no orientation lock |
| 1.3.5 | N/A — no input on list/page (editors are maker rec) |
| 1.4.1 | Pass — result/running/off always a word or mute+label |
| 1.4.3 | Pass at design time from token pairs above (`--text-2` on `--surface` ≈ 4.8:1 light; > 4.5:1 dark). Heading slug and list **Job Id** use that pair with **no extra opacity**. History **Run** is `--text` on `--surface`. Measure on pixels later |
| 1.4.4 / 1.4.10 / 1.4.12 | Pass if 320 stacked form is built; 320 tree is required |
| 1.4.11 | Pass — focus ring token 3:1 vs surface (asserted; measure later) |
| 1.4.13 | N/A — `title` on truncate is native; ibtn `title` is the accessible name |
| 2.1.1 / 2.1.2 | Pass — row, back, Escape, heading tools, schedule row, Log; no trap |
| 2.2.2 | Pass — live text, no motion past 5 s |
| 2.3.1 | Pass |
| 2.4.3 / 2.4.7 / 2.4.11 | Pass — back first; no sticky chrome |
| 2.4.4 / 2.4.6 | Pass — names in the table; History **Run** header names the run-id column (not “Run now”); Jobs list **Job Id** header names the stored-id column (not “Run id”); h1 is the job name; slug is labelled by being the visible stored id |
| 2.4.5 | Pass — sidebar Jobs + glance `open` + chip + back |
| 2.5.3 | Pass — Back contains Jobs; Log contains Log; New job / Add schedule / Edit job / Delete job visible names match |
| 2.5.7 | N/A — no drag |
| 2.5.8 | Pass — 24×24 min on back, New job, Add schedule, Log, ibtns, Enable, row height ≥ 24 |
| 3.2.3 / 3.2.4 | Pass — same back pattern as Accounts/Agents; ops names consistent |
| 3.2.6 | N/A — no help control on these pages (no cog, no ?) |
| 3.3.4 | Pass — Delete job / Delete schedule are data-deleting; confirm stays today’s delete for the job |
| 3.3.x else | N/A — no forms on these pages |
| 4.1.2 | Pass — names/roles above |
| 4.1.3 | Pass — job-page Progress polite; list has no live Summary |
| 1.2.x | N/A — no media |
| 2.1.4 / 2.2.1 / 2.5.1 / 2.5.2 / 2.5.4 | N/A or Pass (click on release) |
| 3.1.1 | Pass — page language is the app’s (en) |

Not evaluated on a running window: real contrast, real tab order, SR announcement of `changed`. Perceptual channel after coder.

---

## 9. Handoff

**Build.** `tray/plugins/scheduler/jobs.html` + `jobs.js` + css; `job.html` + `job.js` + css. `list().jobs` for the table; thead **Name \| Job Id \| Last run \| Status**; Job Id paints stored `job.id` (`--text-2`, existing type, not a chip). `open` / hash is `jobId`. Heading **New job**. Job page: Prompt, **Schedules** card, History **Log**. Heading: name + muted stored `job.id`. History thead **Run \| Start \| Duration \| Result \| Summary \| Progress**. Ops: Edit job / Run now or Cancel / Delete job. Reuse `runsOf(jobId)` / `log { id: jobId, run }` / `runNow` / `cancel` / `removeJob` / `saveSchedule` / `removeSchedule`. Restore `#histBox #log { margin-top: 8px }`. No new host API. Hug like other plugin pages. Scheduler **Schedule…** + chip `jobId`: `docs/research/scheduler-calview.md` delta. Maker field chrome: existing maker rec, titles and no-prompt-on-schedule lock from this rec + `minion-jobs.md`. Slug algorithm and run-id minting: architect / engine, not this rec.

**Map.** Logical 1 = 1 CSS px. Semantic colours = `tokens.css` light/dark. `.mp-head` / `.mp-box` / `.mp-bh` / `.ibtn` as they already exist. Do not write a second sheet language. Do not extend the palette.

**Check.** `/reviewer` against this rec + `docs/specs/minion-jobs.md`. Perceptual: empty Jobs with **New job**; two enabled clocks → one list row and one History; Last run **—** / Status **never run** / **No schedules.** / no **Log** on unscheduled never-run; **Log** in History header; History **Run** cell `{jobId}###` and Start datetime both present; job heading muted slug; Jobs list **Name \| Job Id \| Last run \| Status** (four columns, one row at 720; Job Id muted `--text-2`, not a chip, not inside Name); 320 stacked **Name**, **Job Id**, Last run, Status still one control; 720 six-column History one row; 320 stacked **Run** then **Start**; unknown hash → list; Scheduler heading **Schedule…**; two chips same job name both open the same `jobId`. `/qa` owns A#.

**Open.** None that block. Schedule… empty-jobs sentence: send them to **New job**; exact wording may match existing P9/empty voice — do not invent a toast.

**Deliberately unspecified.** Exact Lucide paths (same as T-SCHED-OPS). Native checkbox vs existing plugin checkbox class. Confirm copy for Delete schedule (job delete stays today’s). Maker window size. Whether **N on** on the calendar counts chips or jobs (calview: chips + trigger rows).

**Do not.** Isolated **New schedule**. Two Jobs rows for two clocks. `(off)` on the list name. Paint `data.schedules` as the Jobs list. Put prompt on a schedule row or schedule editor. Chip-open a schedule id. New colour tokens. Extra opacity on `--text-2`. Cog on Jobs. SC18 footer in Prompt. Log column. Log in `#ops`. Icon-only Log or Add schedule. Hide Add schedule / New job / Log behind a 320 menu. Put Job Id inside the Name cell. Restore Project or Summary on the Jobs list. Chip Job Id. Drop History Start. Fold Run into the Start cell. Copy-button on the slug this pass. Concurrent runs of the same job. `pkill`. Rewrite A256–A293. Invent the slug algorithm in the UI.

**Decisions (ranked).**

1. **One Jobs row and one History for N clocks.** Spec Always 1, 3, 6, 7. Two times of the same work must not fork identity.
2. **Schedules card between Prompt and History.** Spec Surfaces. Enable is per-row so two active clocks are visible without opening More options.
3. **Add schedule in the Schedules `.mp-bh`, not a fourth heading ibtn.** Heading already holds Edit job / Run now / Delete job (T-SCHED-OPS). **New job** stays on the list heading; **Schedule…** stays on Scheduler.
4. **No `(off)` on the list name.** Enabled is per schedule. Mute the when-label on the job page instead.
5. **History Run column leads; Start stays.** Speakable `{jobId}###` is the first cell so the operator can say it. Datetime stays its own column. Heading shows stored slug muted (`--text-2`, existing type, visible text).
6. **Jobs list Job Id is its own column.** **Name | Job Id | Last run | Status.** Name is the title. Job Id is stored `job.id` (muted `--text-2`, existing type, not a chip). Same-string name and id still show both. Own cell so the handle is not hidden inside the title. 720 four columns one row; Job Id hug nowrap. 320 stacks Name, Job Id, Last run, Status — one control. Do not restore Project or Summary.
