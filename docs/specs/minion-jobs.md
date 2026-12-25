# Jobs (the thing you schedule)

Canonical requirements for **T-SCHED-JOBENT**, **T-SCHED-JOBSLUG** (then-true alphabet), and **T-SCHED-SHORTID**. A **job** is the work. A **schedule** is only *when* that job fires.

This file owns the split: storage, ids (sequential `jN` job handles, `{jobId}-###` run ids, `run.jobId`), fire lock, list/page/calendar/maker surfaces, and migration. Layout is a designer rec from this spec (`docs/research/scheduler-jobs.md` stays the Jobs-page rec until it is rewritten against this file). Engine kinds, SC1–SC18 reports, glance title **Scheduled**, T-SCHED-AGENT, TCP: not this. Never `pkill`.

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
6. **Jobs list is one row per job.** Columns **Name | Last run | Status** (T-SCHED-HIDEJOBID (operator 2026-12-24)). No Job Id column; stored `job.id` lives on the job page heading (`#jobId`) and in the data. T-SCHED-SHOWJOBID four-column (Name | Job Id | Last run | Status) is then-true. Last run and Status are across **all** schedules of that job (and Run now). Last run with `at`: History Start `YYYY-MM-DD HH:MM` plus ` (relAgo)` (SC19 Jobs topic). Never-run / missing `at`: Last run **—**. Status **never run**. No Project, no Summary on the list. No “(off)” on the name (enabled lives on each schedule).
7. **Job page is the work.** Prompt (operator copy, no SC18 footer; **Show full prompt** reveals the exact sent text, E79). **Schedules** (each row: when label, enable, edit when, delete that schedule). History (all runs of the job). History **Log** button (SC19). Heading: **Edit job** / **Run now** or **Cancel** / **Delete job**. **Add schedule** on this page.
8. **Calendar chips the job.** Time + **job** name. Same job may appear N times in a range (one chip per enabled occurrence). Click → that **job** (`openTopic` `job` + `jobId`). Trigger-only still **On trigger**. Disabled schedules still chip muted.
9. **MCP `scheduleId` is the job.** Tools `schedule_progress` / `schedule_result` keep the argument name `scheduleId`; the value is the **short job id** of the live run. Footer, SC12 file `.minion/schedule-results/<jobId>.json`, trigger file, and `runs/<jobId>/` all use that **job id**. Do not add a second MCP field this pass (no run-id argument).
10. **Keep run files.** `plugin-data/scheduler/runs/<jobId>/runs.json` + `<runId>.log` stay the only history store (SC9 `keepRuns` + 30 days). `runId` is `{jobId}-` plus a padded increment (`j1-001`). Each run record stores `jobId` + `id`. Association is that field, not only the folder. Do not invent a second store. Do not rewrite A256–A293. A309–A311 stay then-true (slugs shipped).

---

## Ids and store

**`jobId`.** Sequential handle `j` + 1-based decimal, **no padding**: `j1`, `j2`, … `j10`. Durable identity of the work. Hash `#<jobId>` on the hidden job topic. Glance row `open`. `runs/<jobId>/`. MCP `scheduleId` **value** (the argument **name** stays `scheduleId`). Name stays the title. **Not** a slug of the name. **Not** a ULID. **Not** unguessable. Rename does **not** change `id`. Do not reuse a deleted id.

**Alphabet (create and migrate).** One function; no other identity rule. `JOB_ID` is `/^j[1-9][0-9]*$/`.

1. Persist **`nextJobSeq`** at the `jobs.json` document root (integer ≥ 1). It is the next integer to try. Missing on load: one more than the largest `N` among existing `JOB_ID` ids, or `1` if none.
2. Next free id: let `n = nextJobSeq` (treat non-integer / `< 1` as `1`). While `j${n}` is already in `jobs[].id` (or already assigned in this persist/migrate pass), `n += 1`. The id is `j${n}`. After **persist of a new job** (or a migrate assignment), set `nextJobSeq = n + 1`. Never decrease it. Holes from deletes stay unused.
3. New job: compute this even if the draft carries an `id`, unless that id already names a job in the store (then it is an update; rename still does not rewrite `id`). `preview` of an unsaved draft **peeks** the would-be `jN` **without** bumping `nextJobSeq`, so SC1 `save({ …, id: preview.id })` still matches. Bump only when the new job is written.

| event | id | `nextJobSeq` after |
|---|---|---|
| empty store, first `save` `Nightly Review` | `j1` | `2` |
| second new job (any name) | `j2` | `3` |
| delete `j1`; third new job | `j3` (not `j1`) | `4` |
| store already has `j1` and `j5`; `nextJobSeq` missing | next create `j6` | `7` |
| migrate slug while `j1` already present | next slug → `j2` | bumped past assigned |

**`runId`.** `{jobId}-` + incrementing integer, at least 3 digits: `j1-001`, `j1-012`, `j1-999`, `j1-1000`, `j10-001`. The **dash** is required so `j1-001` is not soup with `j10`. After 999, extra digits (width grows; never wrap). Persist **`runSeq`** on the job (integer, default 0): last sequence number issued. Next run: `n = runSeq + 1`, write `runSeq = n`, format `n` as decimal padded to 3 (then unpadded extra digits). `keepRuns` prune must **not** reuse numbers — `runSeq` is not `runs.json.length`.

Every history row (spawn, skip, miss, fail-before-start) consumes one sequence number. The run record stores **`jobId`** and **`id`** (the run id). Association is this field, not only the folder. `start` stays local ISO for History **Start**.

**`RUN_ID`.** `/^j[1-9][0-9]*-[0-9]{3,}$/` (`j1-001`, grow `j1-1000`). Reject `..`, `/`, ISO (`/^[0-9TZ.-]+$/`), and old slug-concat `nightly-review001` **for new logs**. `logOf` still gates on this **and** `findJob(jobId)`.

**Logs.** `plugin-data/scheduler/runs/<jobId>/<runId>.log` (0600). Example: `runs/j1/j1-001.log`.

**`scheduleId`.** Distinct Crockford ULID per when-row (`newId()` as today). Never rewritten to `jN`. Never equal to `jobId` except by accident of an old 1:1 migrate (after v1 migrate they **differ** — old id was the job; the when-row got a **new** id; T-SCHED-JOBSLUG then slugged the **job**; T-SCHED-SHORTID then assigns `jN` to the **job** only). Engine fire iterates schedules; skip/running maps key on **jobId**.

Canonical file: `plugin-data/scheduler/jobs.json` (atomic, 0600):

```json
{
  "version": 2,
  "nextJobSeq": 2,
  "jobs": [
    {
      "id": "j1",
      "name": "Nightly Review",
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
      "jobId": "j1",
      "enabled": true,
      "when": { "kind": "daily", "time": "07:30" },
      "nextRun": "2026-12-23T07:30:00-08:00",
      "occurred": 0
    }
  ]
}
```

Run row in `runs/j1/runs.json` (newest first, as today): `{ "id": "j1-001", "jobId": "j1", "start": "…", "result": "ok", "log": true, … }`.

`list()` returns `{ jobs, schedules, projects, accounts, clis, sources }`. `jobs[]` is `view(job)`: `running` / `progress` from the job-keyed live map; `lastRun` on the job; `projectName` / `accountName` as today. `schedules[]` is the when-rows (`id`, `jobId`, `enabled`, `when`, `whenLabel`, `nextRun`, `occurred`) plus job `name` for chips. Jobs UI paints `data.jobs`, never one row per `data.schedules`. Persist writes `{ version: 2, nextJobSeq, jobs, schedules }`.

`runsOf(jobId)` / `log { id: jobId, run }` / `runNow(jobId)` / `cancel(jobId)` / `removeJob(jobId)`. Schedule CRUD: `saveSchedule` / `removeSchedule(scheduleId)` — delete schedule does **not** delete the job or `runs/<jobId>/`. Delete job removes the job, every schedule with that `jobId`, and the run folder (same as today’s `remove` of a 1:1 row).

---

## Migration

**v1 `schedules.json` → `jobs.json` (T-SCHED-JOBENT, landed).** On load: if `jobs.json` is absent and `schedules.json` exists with version-1 rows (a row has `prompt` or `project` next to `when`):

1. Each old row → one **job** whose `id` is the old `id` (so `runs/<old id>/` is findable for the next pass). Copy name, project, agent, prompt, runHow, timeoutMin, lastRun.
2. Each old row → one **schedule** with a **new** ULID, `jobId` = old id, `when` / `enabled` / `nextRun` / `occurred` from the old row.
3. Write `jobs.json` version 2. Do not rewrite log **bytes**.
4. Leave `schedules.json` on disk unread after a successful write (do not delete in this pass; do not merge it again).

A row that cannot split (missing id) is skipped and logged; the rest migrate.

**ULID job ids → slugs (T-SCHED-JOBSLUG, then-true).** After load, E65 rewrote Crockford-26 job ids to name slugs, ISO run ids to `{slug}###`, and moved `runs/<ulid>/`. A309/A310/A311 stay then-true. Do not rewrite those Checks as if slugs never existed. The live pass is T-SCHED-SHORTID below (it also catches leftover ULIDs).

**Slug / ULID / leftover job ids → `jN` (T-SCHED-SHORTID).** After load — including immediately after a v1 migrate in the same `start` — every job whose `id` does **not** already match `JOB_ID` (`/^j[1-9][0-9]*$/`) migrates: slugs (`nightly-review`), leftover ULIDs, `job` / `job-2`, initials like `dbj`. Order: current `jobs[]` order. Next free `jN` from `nextJobSeq` (skip any `jN` already present).

1. Assign the next free `jN` (algorithm in Ids). Seed `nextJobSeq` from the document or from max existing `JOB_ID` + 1 before the loop.
2. Point every schedule with `jobId === oldId` at the new job id. **Schedule `id` stays the ULID.**
3. If `runs/<oldId>/` exists, **move** it to `runs/<jN>/` (do not copy; do not rewrite log **bytes** except the filename). Missing folder is fine (never-run).
4. In that folder’s `runs.json`, sort by `start` ascending (oldest first). Rewrite **each** run `id` to `{jN}-###` in that order (`001`…). Stamp `jobId` on every run record. Rename `{oldRunId}.log` → `{newRunId}.log` when the file exists.
5. Set job `runSeq` to the last sequence issued (count of rewritten runs). No runs → `runSeq` 0.
6. Persist `jobs.json` (`nextJobSeq` included).

Idempotent: a job already `j1` is not remigrated. Do not invent a second history store.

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

Allocate the run id from `job.runSeq` as in Ids (`{jobId}-###`, e.g. `j1-001`), not `runIdOf(startedAt)`. The live object’s `runId` is that speakable id. Skip/miss/fail-before-start rows use the same allocator and stamp `jobId` on the record. MCP `scheduleId` **value** is the short **job** id (not the run id).

`fireTrigger` starts every matching enabled schedule whose job is not already running (else skip that job once).

Notify `name` is the job name. `notify.jsonl` keeps `scheduleId` as the job id (alias) and may also write `jobId` the same value. Skipped/missed once per day **per job**.

---

## Surfaces

**Jobs topic.** Heading: icon + Jobs + **New job** (no cog; prefs stay on Scheduler). Empty: **No jobs yet.** List **Name | Last run | Status** (T-SCHED-HIDEJOBID (operator 2026-12-24); Job Id column then-true). Stored `job.id` is the job heading handle only. Row click → job page.

**Job page.** Hash / `open` is `jobId`. Unknown id → Jobs list. Sidebar marks Jobs. Back **Jobs**. `.mp-sub` still project · agent · login. **Schedules** card between Prompt and History: one row per schedule of this job; empty: **No schedules.** (Run now still on the heading). Enable is a per-row control, not More options only — More options Enabled remains for the schedule editor. Designer rec owns row chrome.

**Job page Prompt box: Show full prompt (E79, operator 2026-12-24: *"there should be a way to see the system prompt as well"*).**
1. The Prompt box shows the operator's prompt as today. Below it, a closed disclosure **Show full prompt** (a `details`/`summary` or a button with `aria-expanded`).
2. Opening it calls `preview({ id: job.id, promptOnly: true })`. `preview` builds the run with the same `commandFor` a run uses and returns, besides `text`/`cmd`/`args`/`hash`, `prompt` (the exact text the agent receives) and `footer` (Minion's added part; `""` when the prompt already holds the marker). `prompt === job.prompt + footer`. `promptOnly` does not add the hash to the SC1 shown-previews: seeing the prompt is not seeing the command.
3. Inside: the operator's part as-is (monospace, same as the Prompt box), then a small muted label **Added by Minion** (`--text-2`), then `footer` as-is (leading blank lines and `---` trimmed for display only). No edit, no copy of the footer words in `job.js`. When `footer` is empty, no label.
4. If any schedule of the job is a trigger, the page passes that schedule's `when` to `preview`, so the trigger sentence shows; otherwise no `when` and the plain footer.
5. `preview` fails (project gone, agent missing): the disclosure shows that error line, not a guessed text.
6. **Editor choice:** the editor stays as is. Its Show command already holds the full sent prompt (footer included) inside the one-line command, and it is the SC1 gate. No second view there.

**Scheduler.** Card chrome **Schedule…** (not **New schedule**; not on the title). Empty copy **No schedules yet.** still means zero when-rows (unscheduled jobs do not fill the calendar). Chip name is job `name`.

**Glance.** Title **Scheduled**. Live row `open` is `jobId`. **Next** value still `jobName in …` from the soonest enabled schedule.

---

## Out

T-SCHED-AGENT (`schedule_add`; its rules are `docs/specs/minion-hub.md` S1–S6, rewritten 2026-12-25 against this file. It adds three optional job fields, `createdBy`, `createdAt` and `removedAt`, and no schedule field. An agent's `schedule_add` is a new job plus one schedule, never a schedule alone, so Always 4 holds). TCP. New colour tokens. Drag. Timezone picker. Per-schedule prompt. Schedule nicknames. Concurrent runs of the same job. `pkill`. Rewriting A256–A293. Rewriting A309–A311 as if slugs never shipped. Activity job chip (T-LIVE-EVENTS). MCP field for run id. History **Run** column (designer). Rewriting `id` on rename. Reusing deleted job numbers. Unguessable ids. Glance / spark / calendar chrome / icons / LASTREL / plus / SCHEDJOBNEW / RANGECOPY / PLUGIN-NOSTORE.

---

## Good

- **Two times, one history.** Job `j1` named Nightly Review has 07:30 and 19:00, both enabled. Jobs list: one row (job page heading `j1`). Job page History: both runs. Week calendar: two chips per day, both click to the same job.
- **Unscheduled.** New job, no when. Jobs list shows it **never run**. Run now starts it. Calendar has no chip. Add schedule later.
- **Schedule existing.** Scheduler **Schedule…** picks `j1`, sets weekdays 09:00. No second prompt field. A third enabled when-row appears on that job.
- **Skip per job.** 07:30 is still running at 19:00: 19:00 records `skipped: still running` on the same History. A different job due then may still start (under MAX_CONCURRENT 3).
- **Migrate v1.** One old `schedules.json` row with three `runs/<id>/` files becomes one job (old id, then `jN`) + one new schedule ULID. History still opens those runs. MCP `scheduleId` of a new run is the short job id.
- **Short create.** New job named `Nightly Review` has `id` `j1`, not `nightly-review`, not a ULID. Hash `#j1`. First run is `j1-001` with `jobId` `j1`; log `runs/j1/j1-001.log`.
- **Name is not the id.** New job `Daily backup jobs` still has `id` `j2` (next sequence), not `dbj`.
- **Rename.** Changing the name leaves `id` and `runs/<jobId>/` where they are.
- **Seq survives prune.** `keepRuns` 1, two finished runs: surviving file is `j1-002`; next run is `j1-003`.
- **Delete a when.** Removing 19:00 leaves the job, 07:30, and all history.
- **Delete the job.** Schedules and `runs/<jobId>/` go. Jobs list drops the row. The next create is still `j{nextJobSeq}`, never the deleted number.

- **Full prompt (E79).** Job `j1`, prompt "Count open PRs; return `openPrs`." Show full prompt: that line, then **Added by Minion**, then the footer naming `schedule_result`, the literal `{"ok": true, "summary": …, "data": {…}}` shape, and `.minion/schedule-results/j1.json`. Same characters as in Show command. Enabling a schedule still needs Show command.

## Bad

- **Isolated New schedule.** Heading or dialog that saves when+prompt+project with no job.
- **Two jobs from two clocks.** 07:30 and 19:00 as two Jobs rows with two Histories for the same prompt.
- **Schedule orphan.** `schedules[]` row with empty or unknown `jobId`.
- **List 1:1.** Jobs paints `list().schedules` (one row per when).
- **Two live runs of one job.** 07:30 and 19:00 overlapping processes.
- **Per-schedule prompt.** A when-row storing its own `prompt`.
- **Chip opens a schedule id** that is not the job topic hash.
- **Move run folders** on **v1** migrate (JOBENT: keep `runs/<old id>/` so a later id pass can find them). SHORTID migrate **does** move `runs/<oldId>/` → `runs/<jN>/`.
- **Slug or ULID job id** on create; no-dash `{jobId}###` as the run id; `RUN_ID` that rejects `j1-001` or still accepts `nightly-review001` for **new** logs.
- **Run record without `jobId`** (folder-only association).
- **Reuse a pruned sequence** (`runSeq` reset from `runs.json.length`).
- **Reuse a deleted job number** (`nextJobSeq` walking holes).
- **MCP run-id field** or renaming `scheduleId`.
- **Rewrite job `id` on rename.**
- **Rewrite (z) History thead** as if **Start** went away or **Log** never shipped. Designer owns a Run column; this pass is engine identity.
- **Rewrite A309/A310/A311** as if slugs never shipped.
- **Footer copied into the page (E79).** `job.js` holds its own footer text; it drifts from what runs.
- **Full prompt as an edit field (E79)** or as a way round SC1 (opening it lets a schedule enable).

---

## Where the code differs

- **T-SCHED-JOBENT store split has landed.** `jobs.json` version 2; `list().jobs`; skip/live maps on `jobId`; Jobs **New job**; Scheduler **Schedule…**. Do not reopen 1:1.
- **T-SCHED-JOBSLUG identity has landed (then-true).** Slug job id at create; `runSeq`; `{jobId}###` run ids; run record `jobId`; ULID→slug migrate. Pin (ai) and A309–A311 stay then-true. Do not rewrite those Checks as if slugs never existed.
- **T-SCHED-SHORTID — `engine.mjs` identity.** `jobIdFor` / `slugBase` still yields `nightly-review`; `nextRunId` concatenates without dash (`${job.id}${pad}`); `persist` is `{ version: 2, jobs, schedules }` with no `nextJobSeq`; `RUN_ID` is `/^[a-z0-9]+(?:-[a-z0-9]+)*[0-9]{3,}$/` (accepts `nightly-review001`, rejects `j1-001`); `migrateUlidJobs` only rewrites Crockford-26 ids to slugs. **Fix:** sequential `jN` at create; persist `nextJobSeq`; run id `{jobId}-###`; `RUN_ID` `/^j[1-9][0-9]*-[0-9]{3,}$/`; migrate every non-`JOB_ID` job to `jN` (move `runs/`, rewrite run ids with a dash). `newId()` remains for **schedule** ids only. MCP `scheduleId` argument name stays; value = short handle.
- **E79 — job page.** `tray/plugins/scheduler/job.html` `#promptBox` is `<h2>Prompt</h2>` + `<pre id="prompt">`; `job.js` paints stored `s.prompt` only and never calls `preview`; `engine.mjs` `preview` returns `{text, cmd, args, env, cwd, warning, hash, id}` with no `prompt`/`footer` and always `previews.add`. Footer text lives in `result.mjs` `resultFooter`; the hash lines are `engine.mjs` `commandFor` (attach `sha({ runHow…, prompt, … })`, new `sha({ cmd, args, env, cwd })`). **Fix:** Surfaces § Show full prompt; footer + approval rule in `docs/specs/minion-plugins.md` SC1 / SC18.
- **Not:** History thead **Run** column (designer); rewriting (z) as if **Start** went away or **Log** never shipped; rewriting (ah); rewriting (ai) as if slugs never shipped; MCP new field for run id; renaming rewriting id; glance; spark; calendar chrome; icons; LASTREL copy; T-SCHED-AGENT; TCP; writing A#; writing HTML/JS (pin is tests). Rec is designer. A# is QA.

---

## The test that fails today

**(ai) T-SCHED-JOBSLUG** (then-true; slugs shipped). Plain node, no Electron; never `pkill`. Fold into `tray/plugins/scheduler/engine.test.mjs` (and `page.test.mjs` only if a hash/id string is already asserted there). **Do not rewrite these Checks as if slugs never existed.** **Coder later; this spec does not add those files.**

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

**(ap) T-SCHED-SHORTID** (plain node, no Electron; never `pkill`). Fold into `tray/plugins/scheduler/engine.test.mjs`. **Coder later; this spec does not add those files.** (ai) stays then-true.

**Create:** `save({ name: "Nightly Review", … })` → `id === "j1"` (not `nightly-review`, not a 26-char ULID). Second new job → `j2`. Fail today: `engine.mjs` `jobIdFor` / `slugBase` still yields `nightly-review`.

**Rename** does not change `id`.

**Run:** after `runNow` + finish, `runsOf` row `id === "j1-001"` and `jobId === "j1"`; log `runs/j1/j1-001.log`. Fail today: `nextRunId` concatenates without dash (`nightly-review001`).

**`RUN_ID`:** today’s slug-concat regex `/^[a-z0-9]+(?:-[a-z0-9]+)*[0-9]{3,}$/` must be updated to `/^j[1-9][0-9]*-[0-9]{3,}$/` so it accepts `j1-001` (and grow `j1-1000`) and rejects `nightly-review001` for new logs. `logOf` still gates on `RUN_ID` **and** `findJob(jobId)`.

**`runSeq`:** prune does not reuse `001`. Fail today: surviving run is `…002` only if slug-concat; after, surviving is `j1-002`, next is `j1-003`.

**Preview:** unsaved draft `preview` returns the would-be `jN` so SC1 `save({ …, id: preview.id })` still matches; does not bump `nextJobSeq` until persist.

**Migrate:** v2 `jobs.json` with slug job `nightly-review` + `runs/nightly-review/nightly-review001.log` → after `start`, job id `j1`, folder `runs/j1/`, run `j1-001`, `jobId` `j1`, `runSeq === 1`, schedule `id` still ULID, schedule `jobId` `j1`. A job already `j1` is not remigrated. Persist includes `nextJobSeq`.

Do not rewrite (z) as if Log never shipped or Start went away. Do not rewrite (ah). Do not rewrite (ab) as if JOBENT never shipped. Do not rewrite (ai) as if slugs never shipped. A# is QA. Never `pkill`.
