# Jobs (the thing you schedule)

Canonical requirements for **T-SCHED-JOBENT** and **T-SCHED-JOBSLUG**. A **job** is the work. A **schedule** is only *when* that job fires.

This file owns the split: storage, ids (short job slug, `{jobId}###` run ids, `run.jobId`), fire lock, list/page/calendar/maker surfaces, and migration. Layout is a designer rec from this spec (`docs/research/scheduler-jobs.md` stays the Jobs-page rec until it is rewritten against this file). Engine kinds, SC1–SC18 reports, glance title **Scheduled**, T-SCHED-AGENT, TCP: not this. Never `pkill`.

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
6. **Jobs list is one row per job.** Columns **Name | Job Id | Last run | Status**. Job Id is stored `job.id` (muted `--text-2`, not a chip; still shown when name equals id). Last run and Status are across **all** schedules of that job (and Run now). Last run with `at`: History Start `YYYY-MM-DD HH:MM` plus ` (relAgo)` (SC19 Jobs topic). Never-run / missing `at`: Last run **—**. Status **never run**. No Project, no Summary on the list. No “(off)” on the name (enabled lives on each schedule).
7. **Job page is the work.** Prompt (operator copy, no SC18 footer). **Schedules** (each row: when label, enable, edit when, delete that schedule). History (all runs of the job). History **Log** button (SC19). Heading: **Edit job** / **Run now** or **Cancel** / **Delete job**. **Add schedule** on this page.
8. **Calendar chips the job.** Time + **job** name. Same job may appear N times in a range (one chip per enabled occurrence). Click → that **job** (`openTopic` `job` + `jobId`). Trigger-only still **On trigger**. Disabled schedules still chip muted.
9. **MCP `scheduleId` is the job.** Tools `schedule_progress` / `schedule_result` keep the argument name `scheduleId`; the value is the **short job id** of the live run. Footer, SC12 file `.minion/schedule-results/<jobId>.json`, trigger file, and `runs/<jobId>/` all use that **job id**. Do not add a second MCP field this pass (no run-id argument).
10. **Keep run files.** `plugin-data/scheduler/runs/<jobId>/runs.json` + `<runId>.log` stay the only history store (SC9 `keepRuns` + 30 days). `runId` is `{jobId}` plus a padded increment (`nightly-review001`). Each run record stores `jobId` + `id`. Association is that field, not only the folder. Do not invent a second store. Do not rewrite A256–A293.

---

## Ids and store

**`jobId`.** Short slug of the **name at create**. Durable identity of the work. Hash `#<jobId>` on the hidden job topic. Glance row `open`. `runs/<jobId>/`. MCP `scheduleId` **value** (the argument **name** stays `scheduleId`). Rename does **not** change `id`. Not a ULID.

**Slug (create and ULID migrate).** One function; no other identity rule.

1. Lowercase the name (`String.toLowerCase()`).
2. Every character that is not `[a-z0-9]` becomes `-` (whitespace, punctuation, other letters).
3. Collapse consecutive `-` and trim leading/trailing `-`. That string is the **slug**.
4. Empty slug → base `job`.
5. Else if slug length ≤ 16 → base = slug.
6. Else if the trimmed name splits on whitespace (`/\s+/`) into **≥ 3** tokens: each token’s **initial** is its first `[a-z0-9]` after lowercasing the token (skip the token if none). Join initials with no separator; apply steps 2–3. If fewer than 3 initials remain or the result is empty, fall through to step 7. Else base = that initials string.
7. Else base = first 16 characters of the slug, then trim trailing `-`. Empty → `job`.

**Collision.** Against existing `jobs[].id` and ids already assigned in this persist/migrate pass: if `base` is free, use it; else `base-2`, `base-3`, … (hyphen + decimal starting at 2, never `-1`). The suffix may make the id longer than 16. New job: compute this even if the draft carries an `id`, unless that id already names a job in the store (then it is an update; rename still does not rewrite `id`). `preview` of an unsaved draft returns the would-be slug so SC1 `save({ …, id: preview.id })` still matches.

| name | slug | rule | id |
|---|---|---|---|
| `nightly-review` | `nightly-review` (15) | ≤16 | `nightly-review` |
| `Nightly Review` | `nightly-review` | ≤16 | `nightly-review` |
| `Daily backup job` | `daily-backup-job` (16) | ≤16 | `daily-backup-job` |
| `Daily backup jobs` | `daily-backup-jobs` (17) | 3 words → initials | `dbj` |
| `Review yesterday's commits and list risks` | long | 6 words | `rycalr` |
| `CI` | `ci` | ≤16 | `ci` |
| `!!!` | empty | empty → `job` | `job` |
| second job named `nightly-review` | | collision | `nightly-review-2` |

**`runId`.** `{jobId}` + incrementing integer, **no separator**, at least 3 digits: `nightly-review001`, `nightly-review012`, `nightly-review999`, `nightly-review1000`. After 999, extra digits (width grows; never wrap). Persist **`runSeq`** on the job (integer, default 0): last sequence number issued. Next run: `n = runSeq + 1`, write `runSeq = n`, format `n` as decimal padded to 3 (then unpadded extra digits). `keepRuns` prune must **not** reuse numbers — `runSeq` is not `runs.json.length`.

Every history row (spawn, skip, miss, fail-before-start) consumes one sequence number. The run record stores **`jobId`** and **`id`** (the run id). Association is this field, not only the folder. `start` stays local ISO for History **Start**.

**`RUN_ID`.** `/^[a-z0-9]+(?:-[a-z0-9]+)*[0-9]{3,}$/` (slug then ≥3 digits). Reject `..`, `/`, and the old ISO shape. `logOf` gates on this **and** `findJob(jobId)`.

**Logs.** `plugin-data/scheduler/runs/<jobId>/<runId>.log` (0600). Example: `runs/nightly-review/nightly-review001.log`.

**`scheduleId`.** Distinct Crockford ULID per when-row (`newId()` as today). Never rewritten to a slug. Never equal to `jobId` except by accident of an old 1:1 migrate (after v1 migrate they **differ** — old id was the job; the when-row got a **new** id; T-SCHED-JOBSLUG then slugs the **job** only). Engine fire iterates schedules; skip/running maps key on **jobId**.

Canonical file: `plugin-data/scheduler/jobs.json` (atomic, 0600):

```json
{
  "version": 2,
  "jobs": [
    {
      "id": "nightly-review",
      "name": "nightly-review",
      "runSeq": 0,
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
      "jobId": "nightly-review",
      "enabled": true,
      "when": { "kind": "daily", "time": "07:30" },
      "nextRun": "2026-12-23T07:30:00-08:00",
      "occurred": 0
    }
  ]
}
```

Run row in `runs/nightly-review/runs.json` (newest first, as today): `{ "id": "nightly-review001", "jobId": "nightly-review", "start": "…", "result": "ok", "log": true, … }`.

`list()` returns `{ jobs, schedules, projects, accounts, clis, sources }`. `jobs[]` is `view(job)`: `running` / `progress` from the job-keyed live map; `lastRun` on the job; `projectName` / `accountName` as today. `schedules[]` is the when-rows (`id`, `jobId`, `enabled`, `when`, `whenLabel`, `nextRun`, `occurred`) plus job `name` for chips. Jobs UI paints `data.jobs`, never one row per `data.schedules`.

`runsOf(jobId)` / `log { id: jobId, run }` / `runNow(jobId)` / `cancel(jobId)` / `removeJob(jobId)`. Schedule CRUD: `saveSchedule` / `removeSchedule(scheduleId)` — delete schedule does **not** delete the job or `runs/<jobId>/`. Delete job removes the job, every schedule with that `jobId`, and the run folder (same as today’s `remove` of a 1:1 row).

---

## Migration

**v1 `schedules.json` → `jobs.json` (T-SCHED-JOBENT, landed).** On load: if `jobs.json` is absent and `schedules.json` exists with version-1 rows (a row has `prompt` or `project` next to `when`):

1. Each old row → one **job** whose `id` is the old `id` (so `runs/<old id>/` is findable for the next pass). Copy name, project, agent, prompt, runHow, timeoutMin, lastRun.
2. Each old row → one **schedule** with a **new** ULID, `jobId` = old id, `when` / `enabled` / `nextRun` / `occurred` from the old row.
3. Write `jobs.json` version 2. Do not rewrite log **bytes**.
4. Leave `schedules.json` on disk unread after a successful write (do not delete in this pass; do not merge it again).

A row that cannot split (missing id) is skipped and logged; the rest migrate.

**ULID job ids → slugs (T-SCHED-JOBSLUG).** After load — including immediately after a v1 migrate in the same `start` — every job whose `id` matches engine `newId()` (length 26, alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`) is a ULID job:

1. Compute the slug from the **current** `name` (algorithm above), colliding against ids already slugged in this pass.
2. Point every schedule with `jobId === oldId` at the new job id. **Schedule `id` stays the ULID.**
3. If `runs/<oldId>/` exists, **move** it to `runs/<newId>/` (do not copy; do not rewrite log bytes). Missing folder is fine (never-run).
4. In that folder’s `runs.json`, sort by `start` ascending (oldest first). Each run `id` that matches today’s ISO `runIdOf` (`/^[0-9TZ.-]+$/`, e.g. `2026-12-22T18-30-00.000Z`) becomes `{newJobId}` + sequence (`001`…) in that order. Stamp `jobId` on every run record. Rename `{oldRunId}.log` → `{newRunId}.log` when the file exists.
5. Set job `runSeq` to the count of runs that received a new id (last sequence issued). No runs → `runSeq` 0.
6. Persist `jobs.json`.

Idempotent: a job whose id is already a slug is left alone. Empty name / empty slug uses `job` / `job-2` / …. Do not invent a second history store.

---

## Create and schedule (no isolated New schedule)

| Entry | What it creates | Form |
|---|---|---|
| Jobs heading **New job** | A job. Optional **one** first schedule in that same flow. | Job fields (name, project, prompt, More options: agent, login, model, mode, Run in, timeout, Show command). Optional Repeat / Date / Time as today’s first-screen when chrome. Save without a when is a valid unscheduled job. |
| Job page **Edit job** | Updates job fields only. Does not create or edit a `when`. | Same job fields. Title **Edit job**. |
| Job page **Add schedule** | A schedule with `jobId` already known. | When + Enabled + SC1 Show command (preview is the **job** command). No prompt, project, or agent fields. Title **Add schedule**. |
| Scheduler card chrome **Schedule…** | A schedule of an **existing** job, or jump to create work in **New job**. Replaces isolated **New schedule**. | Pick a job, then when. Job row has labeled **New job** (jobs exist and empty). Click closes Schedule… then opens New job; Date / Time / Repeat are not carried. Empty: **No jobs yet.**; select disabled; Save **Job is required.** Title **Schedule…**. |
| Job page Schedules row **edit when** | Updates that schedule’s `when` / enabled. | When only. Title **Edit schedule**. |
| Job page **Delete job** | Job + all its schedules + `runs/<jobId>/`. | Confirm stays today’s delete. |
| Schedules row delete | That schedule only. | Job remains, including zero schedules. |

Child `BrowserWindow` (SC14) still one editor at a time. Two shapes may share `editor.html` with a mode (`job` vs `schedule`) or be two files — coder’s; the operator never sees a form that saves `when`+`prompt` without a job.

SC1 still gates **Enabled** on a schedule: Show command for the current **job** draft (or stored job). Changing job fields invalidates previews of every schedule of that job.

---

## Fire

Clock tick still walks **enabled schedules** and `nextRun` (SC5–SC7). `occurred` / Ends / `once` disable that **schedule**, not the job.

Before spawn: if `running.has(jobId)` → record `skipped: still running` on **that job’s** history (same `runs/<jobId>/`). Else if `running.size >= 3` → queue as today, queued item carries `jobId` + `scheduleId`. Spawn uses the **job**’s prompt, project, agent, runHow, timeout. Live map, finishing window, MCP cwd gate: key **jobId**.

Allocate the run id from `job.runSeq` as in Ids (`{jobId}###`), not `runIdOf(startedAt)`. The live object’s `runId` is that speakable id. Skip/miss/fail-before-start rows use the same allocator and stamp `jobId` on the record. MCP `scheduleId` **value** is the short **job** id (not the run id).

`fireTrigger` starts every matching enabled schedule whose job is not already running (else skip that job once).

Notify `name` is the job name. `notify.jsonl` keeps `scheduleId` as the job id (alias) and may also write `jobId` the same value. Skipped/missed once per day **per job**.

---

## Surfaces

**Jobs topic.** Heading: icon + Jobs + **New job** (no cog; prefs stay on Scheduler). Empty: **No jobs yet.** List **Name | Job Id | Last run | Status**. Job Id is stored `job.id` (muted, same as the job heading slug). Row click → job page.

**Job page.** Hash / `open` is `jobId`. Unknown id → Jobs list. Sidebar marks Jobs. Back **Jobs**. `.mp-sub` still project · agent · login. **Schedules** card between Prompt and History: one row per schedule of this job; empty: **No schedules.** (Run now still on the heading). Enable is a per-row control, not More options only — More options Enabled remains for the schedule editor. Designer rec owns row chrome.

**Scheduler.** Card chrome **Schedule…** (not **New schedule**; not on the title). Empty copy **No schedules yet.** still means zero when-rows (unscheduled jobs do not fill the calendar). Chip name is job `name`.

**Glance.** Title **Scheduled**. Live row `open` is `jobId`. **Next** value still `jobName in …` from the soonest enabled schedule.

---

## Out

T-SCHED-AGENT (`schedule_add`). TCP. New colour tokens. Drag. Timezone picker. Per-schedule prompt. Schedule nicknames. Concurrent runs of the same job. `pkill`. Rewriting A256–A293. Activity job chip (T-LIVE-EVENTS). MCP field for run id. History **Run** column (designer). Rewriting `id` on rename. Glance / spark / calendar chrome / icons / LASTREL.

---

## Good

- **Two times, one history.** Job `nightly-review` has 07:30 and 19:00, both enabled. Jobs list: one row. Job page History: both runs. Week calendar: two chips per day, both click to the same job.
- **Unscheduled.** New job, no when. Jobs list shows it **never run**. Run now starts it. Calendar has no chip. Add schedule later.
- **Schedule existing.** Scheduler **Schedule…** picks `nightly-review`, sets weekdays 09:00. No second prompt field. A third enabled when-row appears on that job.
- **Skip per job.** 07:30 is still running at 19:00: 19:00 records `skipped: still running` on the same History. A different job due then may still start (under MAX_CONCURRENT 3).
- **Migrate v1.** One old `schedules.json` row with three `runs/<id>/` files becomes one job (old id, then slugged) + one new schedule ULID. History still opens those runs. MCP `scheduleId` of a new run is the short job id.
- **Slug create.** New job named `Nightly Review` has `id` `nightly-review`, not a ULID. Hash `#nightly-review`. First run is `nightly-review001` with `jobId` `nightly-review`; log `runs/nightly-review/nightly-review001.log`.
- **Long name.** New job `Daily backup jobs` has `id` `dbj`; first run `dbj001`.
- **Rename.** Changing the name leaves `id` and `runs/<jobId>/` where they are.
- **Seq survives prune.** `keepRuns` 1, two finished runs: surviving file is `…002`; next run is `…003`.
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
- **Move run folders** on **v1** migrate (JOBENT: keep `runs/<old id>/` so the slug pass can find them). Slug migrate **does** move `runs/<ulid>/` → `runs/<slug>/`.
- **ULID job id** on create; ISO `runIdOf` as the run id; `RUN_ID` that rejects `nightly-review001`.
- **Run record without `jobId`** (folder-only association).
- **Reuse a pruned sequence** (`runSeq` reset from `runs.json.length`).
- **MCP run-id field** or renaming `scheduleId`.
- **Rewrite job `id` on rename.**
- **Rewrite (z) History thead** as if **Start** went away or **Log** never shipped. Designer owns a Run column; this pass is engine identity.

---

## Where the code differs

- **T-SCHED-JOBENT store split has landed.** `jobs.json` version 2; `list().jobs`; skip/live maps on `jobId`; Jobs **New job**; Scheduler **Schedule…**. Do not reopen 1:1.
- **T-SCHED-JOBSLUG — `engine.mjs` identity.** `newId()` Crockford ULID-like (26); `normalizeJob` / `takeId` assigns it on create; no `runSeq`; `runIdOf` is ISO with `:` → `-`; `const RUN_ID = /^[0-9TZ.-]+$/`; `startRun` `runId = runIdOf(startedAt)`; `addRun` `id` without `jobId`; log path `${runId}.log`; `logOf` gates `RUN_ID`. **Fix:** slug job id at create (algorithm above); persist `runSeq`; run id `{jobId}###`; each run record `{ jobId, id, … }`; logs `runs/<jobId>/<runId>.log`; `RUN_ID` accepts that shape; migrate ULID jobs + ISO run ids; move `runs/<ulid>/`. `newId()` remains for **schedule** ids only. MCP `scheduleId` argument name stays; value = short job id.
- **Not:** History thead **Run** column (designer); rewriting (z) as if **Start** went away or **Log** never shipped; rewriting (ah); MCP new field for run id; renaming rewriting id; glance; spark; calendar chrome; icons; LASTREL copy; T-SCHED-AGENT; TCP; writing A#; writing HTML/JS (pin is tests). Rec is designer. A# is QA.

---

## The test that fails today

**(ai) T-SCHED-JOBSLUG** (plain node, no Electron; never `pkill`). Fold into `tray/plugins/scheduler/engine.test.mjs` (and `page.test.mjs` only if a hash/id string is already asserted there). **Coder later; this spec does not add those files.**

**Create is a slug, not a ULID.** `save` of a new job `name: "Nightly Review"` yields `id === "nightly-review"`. Fail today: `engine.mjs` `newId()` / `takeId` — id matches `/^[0-9A-HJKMNPQRSTVWXYZ]{26}$/`.

**Long name abbreviates.** `name: "Daily backup jobs"` → `id === "dbj"` (slug length 17, ≥3 words). Fail today: ULID.

**Rename keeps id.** Change `name` on that job; `id` unchanged.

**Collision.** Two jobs named `nightly-review` → `nightly-review` and `nightly-review-2`.

**Run id is `{jobId}###`; record has `jobId`.** After `runNow` + finish: `runsOf(job.id)[0].id === "nightly-review001"` (or `dbj001`), `.jobId === job.id`. Fail today: `runIdOf` ISO (`2026-…T…Z` with `:` → `-`); run object has `id` and no `jobId`.

**`RUN_ID` accepts the new shape.** Fail today: `RUN_ID = /^[0-9TZ.-]+$/` in `engine.mjs` rejects `nightly-review001` (`logOf` throws `no such run` before the file is read). After: `logOf(jobId, "nightly-review001")` is not rejected by the regex.

**Log path.** File is `runs/<jobId>/<runId>.log` named with that run id. Fail today: `${runIdOf(startedAt)}.log`.

**`runSeq` survives prune.** `keepRuns: 1`, two finished runs: surviving run id ends in `002` (not a reused `001`). Fail today: ISO ids; no `runSeq` on the job.

**Migrate ULID + ISO.** Fixture: v2 `jobs.json` with a 26-char Crockford job id + `runs/<ulid>/runs.json` one ISO `id` + matching `.log`. After `start`: job id is the slug of `name`; folder moved; run `id` is `{slug}001`; `jobId` set; `runSeq === 1`; schedule `id` still ULID.

Do not rewrite (z) as if Log never shipped or Start went away. Do not rewrite (ah). Do not rewrite (ab) as if JOBENT never shipped. A# is QA. Never `pkill`.

**(ap) T-SCHED-SHORTID** (plain node, no Electron; never `pkill`). Fold into `tray/plugins/scheduler/engine.test.mjs`. **Coder later; this spec does not add those files.** Sequential `j1`/`j2` job ids; run ids `j1-001`; migrate slug/ULID to `jN`. (ai) stays then-true.
