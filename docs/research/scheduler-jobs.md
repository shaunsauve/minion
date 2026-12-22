# Jobs list and job page (T-SCHED-JOBS)

**Asked (operator, 2026-12-21).** Jobs section of the scheduler plugin, like Accounts: prompt plus execution history. History table to review jobs. **No Log column** (operator after click-for-details): History is Start, Duration, Result, Summary, Progress. Then *"log button in job details"*: one labeled **Log** on the History card header — not a sixth column, not heading `#ops`. Engine `log` `{ id, run }` still exists; click loads the latest run that has a log.

**One task.** Open **Jobs**, pick a job, read the operator prompt and every run. Done is review, not create.

**Canonical behaviour.** `docs/specs/minion-plugins.md` SC19 always-hold 1–8. This rec is the **layout source** for T-SCHED-JOBLIST (Name | Last run | Status) even if SC19 still names project/summary on the list. Do not reopen product locks. Do not copy `page.html` `#history`.

**Not this rec.** New schedule form, editor, engine, T-SCHED-AGENT, new tokens, `tray/` implementation. Glance title **Scheduled** and live last-cell on the Scheduler list stay SC18.

**Evidence.** Usage Accounts list (`tray/app.html` `showAccountsView`) + account dashboard (`#accountView`, `.av-back` **Accounts**). Activity hidden agent (`tray/plugins/agents/agent.html`: back, own `.mp-head`, cards). Scheduler list (`page.html` `.mp-head` + one `.mp-box` table). Tokens: `TOKENS_CSS` / `body.mp-page` / `.mp-*`. Channel: spec (markup + SC19), not a live tray.

**Follow Accounts/Agents hidden page, not the old Runs card.**

| Screen | Pattern | Jobs |
|---|---|---|
| Accounts list | Host heading, grouped rows, Add/Import | **Jobs list:** page `.mp-head` (header own), one table card, **no** Add/New/cog |
| Account dashboard | `‹` back to Accounts, name heading, cards | **Job page:** back to Jobs, name heading, Prompt + History cards |
| Agent hidden page | Back **Agents**, hash `#<id>`, unknown stays on page | Same hash/`openTopic` shape; **unknown id → Jobs list** (SC19, stricter than agent) |
| Scheduler `#history` | Second card under the timetable | **Gone.** Do not rebuild it on either Jobs screen |

---

## 1. Tokens (reuse only)

Unit system: tray / plugin tokens. Colours, type, radius, and gaps from `minion-plugin://minion.host/tokens.css` (`TOKENS_CSS`). No new token.

| Token | Use |
|---|---|
| `--text` / `--text-2` | Body and muted (project, agent · login, **never run**, **MCP**/**file**, empty) |
| `--bg` / `--surface` / `--sep` / `--hover` | Page, cards, hairlines, row hover |
| `--accent` | Back control; **running** chip (with the word **running**) |
| `--ok` / `--bad` | Result chips **ok** / fail family (with the result word) |
| `--r-box` / `--r-ctl` | Cards; back hit area |
| `--font` | 13/18 body; h1 20/26/600; card h2 13/18/600 (`.mp-bh`) |
| `body.mp-page` | Fill `#plpSlot`, column, gap 16, pad `0 0 20px`, overflow inside the view |
| `.mp-head` / `.mp-ico` / `.mp-box` / `.mp-bh` / `.mp-sub` | Title row, topic icon 28×28, cards, card titles |
| Focus | `outline: 3px solid color-mix(in srgb, var(--accent) 40%, transparent); outline-offset: 1px` (same as `.av-back` / `#back`) |

**Contrast (design-time, from token hex; both themes).** Body `--text` on `--bg`/`--surface` > 4.5:1. Muted `--text-2` `#6e6e73` on `--surface` `#fff` ≈ 4.8:1; dark `--text-2` `#a1a1a6` on `#2a2a2a` > 4.5:1. Chip text uses `--ok` / `--bad` / `--accent` on a tint of the same hue, **plus** the word (1.4.1). Do not invent a pulse on the running row (2.2.2).

**Page CSS only (not new tokens):** copy Agents `#back` / Usage `.av-back` for the job back control (accent, hug, 24 CSS px min hit — AA 2.5.8; Agents today is 22 — new screen uses 24). Table rules may match `scheduler/page.css` `.mp-box > table` (collapse, 6 8 pad, `--sep` row lines). Result chips may reuse `.chip` / `.ok` / `.down` / `.run` / `.muted` already on Scheduler. History log panel: restore `#histBox #log { margin-top: 8px }`; existing `pre` wrap/scroll. `.mp-bh` already `display:flex; justify-content:space-between` (TOKENS_CSS) — **Log** sits in that row, no new header token.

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
      - region: tools                 # empty — no New schedule, no cog
  - region: list-card                 # .mp-box fill
    sizing: fill
    scroll: vertical when rows exceed the slot
    children:
      - table                         # columns below
      - empty                         # "No jobs yet." when zero schedules
```

**Narrow form (320 CSS px).** Title stays one line (icon + **Jobs**). Table becomes stacked rows: first line **Name**, then **Last run**, then **Status** chip — still one control per job. No page-level horizontal scroll (1.4.10). Do not drop a column behind a menu.

**720 pane.** Three columns fit on one row. Name truncates with ellipsis + `title` = full name. Last run and Status do not wrap. Name must not wrap into the time.

**ASCII — empty**

```
+-- Jobs --------------------------------------+
| [ico] Jobs                                   |
+----------------------------------------------+
|  No jobs yet.                                |
+----------------------------------------------+
```

**ASCII — live list**

```
+-- Jobs --------------------------------------+
| [ico] Jobs                                   |
+----------------------------------------------+
| Name                 Last run           Status|
| nightly-review       2026-12-20 07:30      ok |
| weekly-audit         —              never run |
| backup (off)         2026-12-21 07:30 running |
+----------------------------------------------+
```

### Job page (`job.html`) — hidden, `parent: jobs`

```
layout: job-page
direction: vertical
sizing: hug (page scrolls in body.mp-page)
scroll: vertical
children:
  - region: back                      # hug; chevron + "Jobs" (SC19 ‹ Jobs)
  - region: title-row                 # .mp-head
    sizing: hug
    direction: horizontal
    children:
      - region: heading               # hug; h1 = schedule name (truncate + title)
      - region: status                # hug; last result chip or "running"
  - region: identity                  # .mp-sub hug; project · agent · login
  - region: prompt-card               # .mp-box hug
    children:
      - card-title                    # h2 "Prompt"
      - prompt-body                   # operator prompt only (schedules.json)
  - region: history-card              # .mp-box fill
    children:
      - region: history-title         # .mp-bh hug; existing flex space-between
        direction: horizontal
        children:
          - card-title                # h2 "History"
          - log-button                # labeled "Log"; hug right; hidden when no run has a log
      - table or empty                # empty: "No runs yet." Five columns. No Log column.
      - log-panel                     # <pre id="log">; hidden until Log click
```

**Narrow form (320).** Back stays first. Heading wraps under the chip. Identity wraps. Prompt card full width; long prompt wraps (no horizontal scroll). History: each run is a stacked block — **Start** as the block title, then labelled Duration, Result, Summary, Progress. No Log line in the block (not a sixth field). **Log** stays in the History `.mp-bh`, hugging the h2 — do not drop it behind a menu. `#log` wraps and scrolls inside the card; no page-level horizontal scroll (1.4.10).

**720 pane (job).** History table five columns on one row. **Log** hugs in `.mp-bh` (same as Phone **Pair a phone**). Do not move it to `#ops`. `#log` uses existing `pre` wrap/scroll; restore `#histBox #log { margin-top: 8px }` — not a new token.

**ASCII — never run**

```
‹ Jobs

nightly-review                    never run
iahp · claude · work

+-- Prompt ------------------------------------+
| Prompt                                       |
| Review the open PRs and summarise.           |
+----------------------------------------------+
+-- History -----------------------------------+
| History                                      |
| No runs yet.                                 |
+----------------------------------------------+
```

Never-run (and any job whose runs have no log): no **Log** button, no visible `#log`.

**ASCII — running (live progress cell)**

```
‹ Jobs

nightly-review                      running
iahp · claude · work

+-- Prompt ------------------------------------+
| Prompt                                       |
| Review the open PRs and summarise.           |
+----------------------------------------------+
+-- History -----------------------------------+
| History                                  Log |
| Start      Dur  Result  Summary  Progress    |
| 21 Dec 07:30  —   running  —    step 2/4     |
| 20 Dec 07:30  3 min ok  3 files  done        |
|                         MCP                  |
+----------------------------------------------+
```

---

## 3. Screens

### Jobs list

**One task.** Scan jobs (every schedule, including never-run) and open one.

**Title.** `"header": "own"`. One `.mp-head`: topic icon + **Jobs**. Host `#plpTitle` hidden. **No** New schedule. **No** settings cog (prefs stay on Scheduler). **No** `.mp-sub` lede — Accounts list has none; Scheduler’s timetable blurb does not belong here.

**Table columns.** Name | Last run | Status. The list is a scan. Drop **Summary** (MCP/progress sentence overflows 720; it already lives on History). Drop **Project** (job page `.mp-sub` already has project · agent · login).

| Column | Content |
|---|---|
| Name | Schedule name. Disabled: name then muted ` (off)` — same as Scheduler list. Truncate with ellipsis + `title` = full name. Do not wrap into Last run. |
| Last run | `lastRun.at` as readable local time, same format as History Start (`YYYY-MM-DD HH:MM`). Never-run or missing `at`: em dash **—** (not blank, not “never run” here — that phrase is the Status chip). Running: keep prior `at` if any, else **—**. Do not wrap. No live progress in this cell. |
| Status | Existing last-result chip: `running` / `ok` / `failed:…` / `missed` / `timed out` / `cancelled` / `never run`. Do not also print summary or progress on the list. Do not wrap. |

Row order: same as `list()` (do not invent a sort). Newest-run is a job-page rule, not this list. Job page History columns stay Start, Duration, Result, Summary, Progress. No Log column. **Log** is a History-header button (job page only; not this list).

**Row is the only control.** Whole row opens `ui.openTopic({ topic: "job", open: id })` (or hash). No Edit / Run now / Cancel / Delete / Runs on this page. Those stay on Scheduler.

**Glance.** `glance.topic` is `jobs`. A row `open` is the schedule id → this hidden page. Do not draw glance chrome here.

### Job page

**Reach.** Only `openTopic` / `location.hash` `#<scheduleId>`. Sidebar marks **Jobs**. Missing hash, unknown id, or deleted schedule: **Jobs list**, not a blank page, not “Job not found”.

**Back.** Visible: chevron + **Jobs** (SC19 “‹ Jobs”: the ‹ is the chevron, not a typed character — same as Accounts **Accounts** and Agents **Agents**). Activating it opens the Jobs topic (no hash). Escape does the same (Agents). After open, focus the back control (Accounts `$("avBack").focus`).

**Heading.** h1 = schedule **name** (not editable — Accounts rename is not this). Right of the row: same Last chip as the list (running / result / never run). `.mp-sub`: **project** · **agent** · **login** (login omitted if none), all muted. `project not found` if the id is gone.

**Prompt card.** h2 **Prompt**. Body is stored `prompt` from `list()` / schedules.json. Never `commandFor`, never the SC18 footer, never Show command. Whitespace preserved; wrap. Empty stored prompt: **No prompt.** Long prompt: page scrolls; do not collapse, do not max-height a second inner scroller unless the prompt is taller than the slot — then the card may scroll internally so History stays reachable (2.4.11).

**History card.** `.mp-bh`: h2 **History**, then one labeled **Log** button (visible word **Log** — not an icon-only `ibtn`). Not in heading `#ops` (those stay Edit / Run now / Cancel / Delete). Table, **newest first**, `runs` / `runsOf(id)`.

| Column | Content |
|---|---|
| Start | Local date-time the operator can read (Scheduler `fmt` shape is fine: `YYYY-MM-DD HH:MM`) |
| Duration | Finished: `N s` under 60 s, else `N min` (round). Live row: em dash **—** until finish |
| Result | Process `result`, with `detail` when result is not `ok` (`failed: grok is not on PATH`). Live: **running** |
| Summary | `outcome.summary`. After the text, muted **MCP** or **file** from `outcomeFrom`. Blank if neither (missing MCP is not a failed run) |
| Progress | Last accepted `schedule_progress` for that run. **Live row:** `list()`/`view()` `progress`; redraw on `changed`. Finished: persisted last progress. Blank if none |

**Log (header, not a column).** No Log `th`. One **Log** control on this card’s `.mp-bh`, right of **History**. Hidden when no run has a log (`r.log` and `r.id`, same as the old per-row gate). Click shows `<pre id="log">` **below the table** (inside `#histBox`, not a second `.mp-box`) with that job’s **latest** run that has a log: `call("log", { id, run })`. Hidden until click. After a successful load, `aria-label` may include that run’s Start (`Log for run started YYYY-MM-DD HH:MM`). Visible name stays **Log** (2.5.3). Do not use “View log”, “Output”, “Transcript”. Do not keep the old list `#log` on `page.html`. Do not paint a Log cell per row. Tokens: existing only; restore `#histBox #log { margin-top: 8px }`. Existing `pre` wrap/scroll (`white-space: pre-wrap`, overflow inside the card) is enough.

**Live.** Subscribe `changed`. While `running`, the newest row stays first; its Progress cell is the live summary (else the word **running** already in Result). Do not move focus. Do not animate the cell.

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
component: job-row
role: interactive
states: [default, hover, focused, running, never-run, failed, disabled-schedule]
slots: name, last-run, status
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: open hidden job for that schedule id
accessible_name: "{name}, {last-run time or never run}, {status text}". Do not put the MCP sentence in the name.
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
component: history-table
role: display
states: [empty, populated, live-run]
slots: caption/h2 "History", column headers, rows
accessible_name: table headers are Start, Duration, Result, Summary, Progress (1.3.1). No Log header.
```

```
component: history-log-button
role: interactive
states: [hidden-no-log, default, hover, focused, log-open]
slots: text "Log"
interactions:
  - trigger: click | key(Enter) | key(Space)
    effect: unhide <pre id="log"> below the table; fill with log { id, run } for the newest run that has a log
accessible_name: "Log". When a run is loaded, aria-label may be "Log for run started {Start time}" — must still contain Log (2.5.3). Not an icon-only control.
```

```
component: result-chip
role: display
states: [ok, down, run, muted]
slots: text (ok | failed… | running | never run)
accessible_name: the text itself. Colour is not the only signal.
```

**No drag.** No new gesture. Reduced motion: no sheet/chip animation; live text still replaces in place.

---

## 5. Copy (final strings)

| Place | String |
|---|---|
| Sidebar / h1 | Jobs |
| Hidden topic label (manifest) | Job |
| List empty | No jobs yet. |
| History empty | No runs yet. |
| Last / heading, never fired | never run |
| Last / result, in flight | running |
| Last run, never-run or missing at | — |
| Project missing | project not found |
| Prompt empty | No prompt. |
| Summary source | MCP · file (muted, after the summary) |
| Back visible | Jobs (with chevron) |
| Disabled name suffix | (off) |
| Duration live | — |
| Plugin call fail | the plugin did not answer (existing P9 sentence, in the list empty line — do not invent a toast) |
| History header control | Log |

Do not use: Runs, No data, No jobs, never, Job not found (as a staying page), New schedule, Settings, Show command, Harness, View log, Output, Transcript. **Log** is the History `.mp-bh` button only — not a column header, not an `#ops` icon. Do not put “never run” in the Last run cell (Status chip already says it). Em dash **—** is the Last run empty, not a banned word.

**Long text.** List Name: ellipsis + `title` = full string. List Last run and Status: no wrap, no ellipsis into the other column. Job-page summary still ellipsis if needed. Prompt wraps. Result `failed: {detail}` wraps in the History cell. `#log` wraps inside the card and scrolls vertically; never a page-level horizontal bar. **Log** stays one word; do not truncate the label.

---

## 6. States

| Screen | State | What the operator sees |
|---|---|---|
| Jobs | Empty | Title + “No jobs yet.” Table hidden |
| Jobs | Populated | Rows; each opens the job |
| Jobs | One running | That row Status **running**; Last run keeps prior `at` or **—**. No progress text on the list |
| Jobs | Load/error | Empty line holds P9 sentence if `list` fails; previous rows stay until then |
| Job | Never-run | Prompt card + “No runs yet.” No **Log** button. |
| Job | History | Table newest first. Five columns. **Log** in `.mp-bh` when any run has a log; `#log` hidden until click |
| Job | History, no log files | Same table; **Log** hidden; `#log` stays hidden |
| Job | Log open | `#log` below the table; text of the newest run with a log |
| Job | Live | Newest row Result **running**; Progress cell updates on `changed`. **Log** still targets the newest run that has a log |
| Job | Unknown / no hash | Jobs list immediately |
| Job | Looking | Optional muted “Looking…” in identity line only until first `list`/`runs`; then replace. Do not flash a blank h1 |

---

## 7. Interaction

```
interaction: open-job
trigger: Jobs row activate, or glance row with open = schedule id
feedback: row hover/focus wash (--hover)
result: job.html #id; sidebar Jobs
reduced_motion: no transition
```

```
interaction: live-progress
trigger: plugin `changed` while this job is running
feedback: job-page Progress text replaced; list Status chip updates on `changed`. No live region on Last run. List has no Summary cell.
result: same row; focus stays
reduced_motion: still replace text; no pulse
```

```
interaction: open-run-log
trigger: History **Log** activate (click | Enter | Space)
feedback: button focus/hover wash (--hover); `#log` unhides below the table
result: `<pre id="log">` shows `log` `{ id, run }` for the newest run that has a log. Button stays. `#ops` unchanged.
reduced_motion: no sheet animation; text appears in place
```

Keyboard: title (if any) → rows (tab stop per row) on the list. Job: Back, then **Log** when visible (prompt and History table are text). Focus not obscured (no sticky chrome).

---

## 8. WCAG 2.2 AA names and verdicts

| Control | Role | Accessible name |
|---|---|---|
| Jobs h1 | heading | Jobs |
| Job row | row + button/link | `{name}, {last run time or never run}, {status text}` |
| Back | button | Jobs |
| Prompt h2 | heading | Prompt |
| History h2 | heading | History |
| History Log | button | Log (visible). After load may be Log for run started {Start} |
| History table | table | headers Start, Duration, Result, Summary, Progress |
| Result chip | text | the visible word |
| Topic icon | img | decorative, alt="" |

Live Progress: `aria-live="polite"` `aria-atomic="true"` on the **job-page** Progress cell only. List Summary cell (and its live region) is gone. Status chip already updates on `changed`. Do not invent a live region on Last run. 4.1.3.

| Criterion | Verdict |
|---|---|
| 1.1.1 | Pass — icon decorative; chips are text |
| 1.3.1 | Pass — h1/h2, table headers, Prompt/History regions, Log as a named button in `.mp-bh` |
| 1.3.4 | Pass — no orientation lock |
| 1.3.5 | N/A — no input |
| 1.4.1 | Pass — result/running always a word |
| 1.4.3 | Pass at design time from token pairs above; measure on pixels later |
| 1.4.4 / 1.4.10 / 1.4.12 | Pass if narrow stacked form is built; 320 tree is required |
| 1.4.11 | Pass — focus ring token 3:1 vs surface (asserted; measure later) |
| 1.4.13 | N/A — no hover tooltip required (`title` on truncate is native) |
| 2.1.1 / 2.1.2 | Pass — row, back, Escape, Log; no trap |
| 2.2.2 | Pass — live text, no motion past 5 s |
| 2.3.1 | Pass |
| 2.4.3 / 2.4.7 / 2.4.11 | Pass — back first; no sticky chrome |
| 2.4.4 / 2.4.6 | Pass — names in the table; Log is named |
| 2.4.5 | Pass — sidebar Jobs + glance `open` + back |
| 2.5.3 | Pass — Back name contains Jobs; Log name contains Log |
| 2.5.7 | N/A — no drag |
| 2.5.8 | Pass — 24×24 min on back and on **Log** (`#histBox button` already 24); row height ≥ 24 |
| 3.2.3 / 3.2.4 | Pass — same back pattern as Accounts/Agents |
| 3.2.6 | N/A — no help control on these pages (no cog, no ?) |
| 3.3.x | N/A — no forms |
| 4.1.2 | Pass — names/roles above (Log is a named button, not icon-only) |
| 4.1.3 | Pass — job-page Progress polite; list has no live Summary |
| 1.2.x | N/A — no media |
| 2.1.4 / 2.2.1 / 2.5.1 / 2.5.2 / 2.5.4 | N/A or Pass (click on release for buttons) |
| 3.1.1 | Pass — page language is the app’s (en) |

Not evaluated on a running window: real contrast, real tab order, SR announcement of `changed`. Perceptual channel after coder.

---

## 9. Handoff

**Build.** `tray/plugins/scheduler/jobs.html` + `jobs.js` + css; `job.html` + `job.js` + css (page.css may be shared with Scheduler table/chip rules). Manifest topics already specified in SC19. `page.html` drops `#history`. Reuse `list` / `runs`. Engine `log` `{ id, run }` — call it from the History **Log** button for the newest run that has a log; do not call it from the list or `#ops`. Restore `#histBox #log { margin-top: 8px }`. No new host API. Hug like other plugin pages. Phone `.mp-bh` + labeled button is the chrome pattern.

**Map.** Logical 1 = 1 CSS px as the rest of the tray. Semantic colours = `tokens.css` light/dark. Do not write a second sheet language.

**Check.** `/reviewer` against this rec + SC19. Perceptual: empty Jobs, never-run job (Last run **—**, Status **never run**, no **Log**), job with a log (**Log** in History header, five `th`, `#log` after click), 720 three-column list fit, live job-page Progress cell, unknown hash → list. `/qa` owns A# if commissioned.

**Open.** None that block. Spec (SC19) still says no Log until architect amends; this rec is the layout source for the History header button.

**Deliberately unspecified.** Scheduler list Last-chip / Job control on the timetable (SC19 allows Last chip or a Job control to `openTopic` — coder’s; not a Jobs-page question). List Last run format is locked: History Start `YYYY-MM-DD HH:MM`.

**Do not.** Rebuild `#history` on `page.html`. Put New schedule or a cog on Jobs. Show the SC18 footer in Prompt. Stay on a blank job page for a bad id. Add a Log column. Put **Log** in `#ops`. Use an icon-only `ibtn` for Log. Hide Log behind a 320 menu.
