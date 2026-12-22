# Jobs (the thing you schedule)

Canonical requirements for **T-SCHED-JOBENT**. A **job** is the work. A **schedule** is only *when* that job fires.

This file owns the split: storage, ids, fire lock, list/page/calendar/maker surfaces, and migration. Layout is a designer rec from this spec (`docs/research/scheduler-jobs.md` stays the Jobs-page rec until it is rewritten against this file). Engine kinds, SC1–SC18 reports, glance title **Scheduled**, T-SCHED-AGENT, TCP: not this. Never `pkill`.

SC19/SC20 in `docs/specs/minion-plugins.md` and the maker/views specs must not contradict this file. Where they still say 1:1 same id or isolated **New schedule**, this file wins.

---

## One task

Create a job (project, agent, prompt, …) and optionally give it a first time, or attach another time to a job that already exists. Review **one** history for that work. Never make a schedule with no job.

---

## Always

1. **Job owns the work.** Name, project, agent, login, prompt, model, `permissionMode`, `runHow`, `timeoutMin`. History of **all** runs of that job. Same prompt for every schedule of the job; a different prompt is a different job.
2. **Schedule owns the clock.** `when` + `enabled` + `occurred` / `nextRun`. `jobId` required. No prompt, project, agent, or timeout of its own.
3. **0..N schedules per job.** Zero is allowed (unscheduled; **Run now** still works). Several may be **enabled** together.
4. **No schedule without a job.** Save of a schedule with a missing or unknown `jobId` is refused. Isolated **New schedule** (a form that creates when+prompt+project with no job) is gone.
5. **At most one live run per job.** A fire (clock, trigger, or Run now) while that job is running is `skipped: still running`. Global `MAX_CONCURRENT` 3 is unchanged and still counts **jobs**. Different jobs may run together up to 3.
6. **Jobs list is one row per job.** Columns **Name | Last run | Status**. Last run and Status are across **all** schedules of that job (and Run now). Last run with `at`: History Start `YYYY-MM-DD HH:MM` plus ` (relAgo)` (SC19 Jobs topic). Never-run / missing `at`: Last run **—**. Status **never run**. No Project, no Summary on the list. No “(off)” on the name (enabled lives on each schedule).
7. **Job page is the work.** Prompt (operator copy, no SC18 footer). **Schedules** (each row: when label, enable, edit when, delete that schedule). History (all runs of the job). History **Log** button (SC19). Heading: **Edit job** / **Run now** or **Cancel** / **Delete job**. **Add schedule** on this page.
8. **Calendar chips the job.** Time + **job** name. Same job may appear N times in a range (one chip per enabled occurrence). Click → that **job** (`openTopic` `job` + `jobId`). Trigger-only still **On trigger**. Disabled schedules still chip muted.
9. **MCP `scheduleId` is the job.** Tools `schedule_progress` / `schedule_result` keep the argument name `scheduleId`; the value is the **job id** of the live run. Footer, SC12 file `.minion/schedule-results/<id>.json`, trigger file, and `runs/<id>/` all use **job id**. Do not add a second MCP field this pass.
10. **Keep run files.** `plugin-data/scheduler/runs/<jobId>/runs.json` + `*.log` stay the only history store (SC9 `keepRuns` + 30 days). Do not invent a second store. Do not rewrite A256–A293.

---

## Ids and store

**`jobId`.** ULID. Durable identity of the work. Hash `#<jobId>` on the hidden job topic. Glance row `open`. `runs/<jobId>/`. MCP `scheduleId` alias.

**`scheduleId`.** Distinct ULID per when-row. Never equal to `jobId` except by accident of an old 1:1 migrate (see Migration: after migrate they **differ** — old id stays the job; the when-row gets a **new** id). Engine fire iterates schedules; skip/running maps key on **jobId**.

Canonical file: `plugin-data/scheduler/jobs.json` (atomic, 0600):

```json
{
  "version": 2,
  "jobs": [
    {
      "id": "01JFJOB…",
      "name": "nightly-review",
      "project": "a1b2c3d4e5f6",
      "agent": { "cli": "claude", "account": "k3f9a2c1", "model": "sonnet", "permissionMode": "bypassPermissions" },
      "prompt": "Review yesterday's commits and list risks in docs/REVIEW.md",
      "runHow": { "kind": "new" },
      "timeoutMin": 30,
      "lastRun": { "at": "…", "result": "ok" }
    }
  ],
  "schedules": [
    {
      "id": "01JFSCH…",
      "jobId": "01JFJOB…",
      "enabled": true,
      "when": { "kind": "daily", "time": "07:30" },
      "nextRun": "2026-12-23T07:30:00-08:00",
      "occurred": 0
    }
  ]
}
```

`list()` returns `{ jobs, schedules, projects, accounts, clis, sources }`. `jobs[]` is `view(job)`: `running` / `progress` from the job-keyed live map; `lastRun` on the job; `projectName` / `accountName` as today. `schedules[]` is the when-rows (`id`, `jobId`, `enabled`, `when`, `whenLabel`, `nextRun`, `occurred`) plus job `name` for chips. Jobs UI paints `data.jobs`, never one row per `data.schedules`.

`runsOf(jobId)` / `log { id: jobId, run }` / `runNow(jobId)` / `cancel(jobId)` / `removeJob(jobId)`. Schedule CRUD: `saveSchedule` / `removeSchedule(scheduleId)` — delete schedule does **not** delete the job or `runs/<jobId>/`. Delete job removes the job, every schedule with that `jobId`, and the run folder (same as today’s `remove` of a 1:1 row).

---

## Migration

On load: if `jobs.json` is absent and `schedules.json` exists with version-1 rows (a row has `prompt` or `project` next to `when`):

1. Each old row → one **job** whose `id` is the old `id` (so `runs/<old id>/` stays). Copy name, project, agent, prompt, runHow, timeoutMin, lastRun.
2. Each old row → one **schedule** with a **new** ULID, `jobId` = old id, `when` / `enabled` / `nextRun` / `occurred` from the old row.
3. Write `jobs.json` version 2. Do not move run files. Do not rewrite log contents.
4. Leave `schedules.json` on disk unread after a successful write (do not delete in this pass; do not merge it again).

A row that cannot split (missing id) is skipped and logged; the rest migrate.

---

## Create and schedule (no isolated New schedule)

| Entry | What it creates | Form |
|---|---|---|
| Jobs heading **New job** | A job. Optional **one** first schedule in that same flow. | Job fields (name, project, prompt, More options: agent, login, model, mode, Run in, timeout, Show command). Optional Repeat / Date / Time as today’s first-screen when chrome. Save without a when is a valid unscheduled job. |
| Job page **Edit job** | Updates job fields only. Does not create or edit a `when`. | Same job fields. Title **Edit job**. |
| Job page **Add schedule** | A schedule with `jobId` already known. | When + Enabled + SC1 Show command (preview is the **job** command). No prompt, project, or agent fields. Title **Add schedule**. |
| Scheduler card chrome **Schedule…** | A schedule of an **existing** job. Replaces isolated **New schedule**. | Pick a job, then when. Empty jobs: copy that sends them to **New job**; Save is refused. Title **Schedule…**. |
| Job page Schedules row **edit when** | Updates that schedule’s `when` / enabled. | When only. Title **Edit schedule**. |
| Job page **Delete job** | Job + all its schedules + `runs/<jobId>/`. | Confirm stays today’s delete. |
| Schedules row delete | That schedule only. | Job remains, including zero schedules. |

Child `BrowserWindow` (SC14) still one editor at a time. Two shapes may share `editor.html` with a mode (`job` vs `schedule`) or be two files — coder’s; the operator never sees a form that saves `when`+`prompt` without a job.

SC1 still gates **Enabled** on a schedule: Show command for the current **job** draft (or stored job). Changing job fields invalidates previews of every schedule of that job.

---

## Fire

Clock tick still walks **enabled schedules** and `nextRun` (SC5–SC7). `occurred` / Ends / `once` disable that **schedule**, not the job.

Before spawn: if `running.has(jobId)` → record `skipped: still running` on **that job’s** history (same `runs/<jobId>/`). Else if `running.size >= 3` → queue as today, queued item carries `jobId` + `scheduleId`. Spawn uses the **job**’s prompt, project, agent, runHow, timeout. Live map, finishing window, MCP cwd gate: key **jobId**.

`fireTrigger` starts every matching enabled schedule whose job is not already running (else skip that job once).

Notify `name` is the job name. `notify.jsonl` keeps `scheduleId` as the job id (alias) and may also write `jobId` the same value. Skipped/missed once per day **per job**.

---

## Surfaces

**Jobs topic.** Heading: icon + Jobs + **New job** (no cog; prefs stay on Scheduler). Empty: **No jobs yet.** Row click → job page.

**Job page.** Hash / `open` is `jobId`. Unknown id → Jobs list. Sidebar marks Jobs. Back **Jobs**. `.mp-sub` still project · agent · login. **Schedules** card between Prompt and History: one row per schedule of this job; empty: **No schedules.** (Run now still on the heading). Enable is a per-row control, not More options only — More options Enabled remains for the schedule editor. Designer rec owns row chrome.

**Scheduler.** Card chrome **Schedule…** (not **New schedule**; not on the title). Empty copy **No schedules yet.** still means zero when-rows (unscheduled jobs do not fill the calendar). Chip name is job `name`.

**Glance.** Title **Scheduled**. Live row `open` is `jobId`. **Next** value still `jobName in …` from the soonest enabled schedule.

---

## Out

T-SCHED-AGENT (`schedule_add`). TCP. New colour tokens. Drag. Timezone picker. Per-schedule prompt. Schedule nicknames. Concurrent runs of the same job. `pkill`. Rewriting A256–A293.

---

## Good

- **Two times, one history.** Job `nightly-review` has 07:30 and 19:00, both enabled. Jobs list: one row. Job page History: both runs. Week calendar: two chips per day, both click to the same job.
- **Unscheduled.** New job, no when. Jobs list shows it **never run**. Run now starts it. Calendar has no chip. Add schedule later.
- **Schedule existing.** Scheduler **Schedule…** picks `nightly-review`, sets weekdays 09:00. No second prompt field. A third enabled when-row appears on that job.
- **Skip per job.** 07:30 is still running at 19:00: 19:00 records `skipped: still running` on the same History. A different job due then may still start (under MAX_CONCURRENT 3).
- **Migrate.** One old `schedules.json` row with three `runs/<id>/` files becomes one job (same id) + one new schedule id. History still opens those runs. MCP `scheduleId` of a new run is the job id.
- **Delete a when.** Removing 19:00 leaves the job, 07:30, and all history.
- **Delete the job.** Schedules and `runs/<jobId>/` go. Jobs list drops the row.

## Bad

- **Isolated New schedule.** Heading or dialog that saves when+prompt+project with no job.
- **Two jobs from two clocks.** 07:30 and 19:00 as two Jobs rows with two Histories for the same prompt.
- **Schedule orphan.** `schedules[]` row with empty or unknown `jobId`.
- **List 1:1.** Jobs paints `list().schedules` (one row per when).
- **Two live runs of one job.** 07:30 and 19:00 overlapping processes.
- **Per-schedule prompt.** A when-row storing its own `prompt`.
- **Chip opens a schedule id** that is not the job topic hash.
- **Move run folders** on migrate.

---

## Where the code differs

- **`engine.mjs`.** One `schedules.json` `{ version: 1, schedules }` — each object is `when` + `prompt` + `project` + `agent` + `id`. `running` / `finishing` / queue / `view` / `list().schedules` / `runsOf` / skip-if-running all key that **same** id. **Fix:** `jobs.json` version 2 as above; migrate; `list().jobs`; skip and live maps on `jobId`.
- **`jobs.js` / `jobs.html`.** `data.schedules` 1:1; no **New job**. **Fix:** `data.jobs`; heading **New job**.
- **`job.html` / `job.js`.** Prompt + History + Edit (opens **Edit schedule** with all fields). No Schedules card. **Fix:** Schedules card; **Edit job** / **Add schedule**; `open` is `jobId`; History `runsOf(jobId)`.
- **`page.html` / `page.js`.** Heading **New schedule**; chip `open` is schedule id (= today’s only id). **Fix:** **Schedule…**; chip name from job; `open` `jobId`.
- **`editor.html` / `editor.js`.** One **New schedule** form (name, when, project, prompt). **Fix:** job mode vs schedule mode (or two files); schedule mode has no prompt; Scheduler create picks a job.
- **`result.mjs` / MCP.** `scheduleId` already in the footer — keep the name; pass **job id**.
- **Not:** `when.mjs` `nextRun` / `occurrences` arithmetic; `command.mjs` argv; hub TCP; T-SCHED-AGENT; A256–A293; `pkill`. Rec is designer. A# is QA.

---

## The test that fails today

**(ab) T-SCHED-JOBENT** (plain node, no Electron; never `pkill`). Pin in `tray/plugins/scheduler/page.test.mjs` and `engine.test.mjs` — **coder later; this spec does not add those files.**

**1:1 store and list.** `engine.list()` after two saved rows that share one prompt/project/agent and differ only in `when` returns `jobs.length === 1` and `schedules.length === 2` with the same `jobId`. Fail today: `createEngine` persist is `schedules.json` one object per row (`when` + `prompt` + `project`); `list()` has `schedules` and no `jobs`; `jobs.js` is `const list = data.schedules || []`. Spec SC19 always-hold 2 no longer says 1:1 (this file); the **code** still is.

**Skip is per job.** `engine.test.mjs`: job with two enabled schedules; start run from schedule A; due tick of schedule B records `skipped: still running` on `runsOf(jobId)` and does not spawn a second process. Fail today: `running.has(s.id)` in `engine.mjs` — two ids means two live runs.

**No isolated New schedule.** `page.html` heading button text **Schedule…**; `jobs.html` has **New job**; `job.html` has a Schedules region. Fail today: `page.html` `>New schedule<` (`page.test.mjs` already asserts that); `jobs.html` has no New job; `job.html` is Prompt + History only.

**Chip / open is job id.** Calendar `openTopic` / `openJob` uses the job id, not the schedule id, when they differ. Fail today: one id for both (`job.js` `dataset.id = s.id` from `list().schedules`).

Do not rewrite (w)–(aa) as if Jobs/calendar/Log never shipped. Fold (ab) next to them. Do not add `schedule_add`. Do not bump permissions. Do not open a TCP port.
