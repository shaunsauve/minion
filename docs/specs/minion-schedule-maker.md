# Schedule maker

Canonical requirements for **New job**, **Edit job**, **Schedule…**, **Add schedule**, and **Edit schedule**. Isolated **New schedule** (when + prompt + project with no job) is gone — `docs/specs/minion-jobs.md`.

This file is the form: what the person must be able to do, what is stored, and the words on the screen. Layout, spacing, and chrome are **not** in this file — those come from a design rec written from this spec, with no previous editor as a source.

Engine, list, runs, and SC1–SC18 stay in `docs/specs/minion-plugins.md`. Job vs schedule split stays in `docs/specs/minion-jobs.md`. Custom **storage and nextRun** stay in SC16 there. **Run in** storage and fire-time stay in SC17. Hidden progress/result instruction is SC18 — **not a form field**. This file owns what the form promises.

---

## One task

**New job:** name the work, pick a project, write the prompt, Save. Optionally attach **one** first when in that same flow. A job then exists. A first schedule, if any, is **turned off** until they show the command and turn Enabled on.

**Schedule an existing job:** pick the job (Scheduler **Schedule…**) or arrive with `jobId` (job page **Add schedule**), say when, Save. No prompt of its own. No schedule without a job. On **Schedule…** only, **New job** leaves this dialog and opens New job (does not save a job here).

---

## Always

1. **Child OS window.** New job, Edit job, Schedule…, Add schedule, and Edit schedule open one modal child window of the app (`parent` + `modal`). The list stays in the app. Not a pane sheet. Not `coverWindow`. One editor at a time: a second `openDialog` from a topic page focuses the open child and does not reload. Schedule… **New job** is not a second stack: the child calls the same `window.minion.ui.openDialog`; host `openPluginDialog` (`tray/main.mjs`, IPC `plugin-open-dialog`, preload `page-preload.cjs`) closes that child because `event.sender` is its `webContents`, then creates `editor.html` `query: { mode: "job" }`. Do not nest. Do not `loadURL` the live Schedule… window.
2. **No isolated New schedule.** A form must not save `when` + `prompt` + `project` without a job. Scheduler heading is **Schedule…** (pick an existing job, then when — or **New job** on that Job row, which leaves this dialog and opens New job). Create work is still New job (Jobs heading or that jump). Isolated **New schedule** stays gone.
3. **Job vs schedule fields.** Job form: name, project, prompt, More options (agent, login, model, mode, Run in, timeout, Show command). Optional first when on **create** only. Schedule form: `when` + Enabled + SC1; **Schedule…** also has a job picker. Schedule form has no prompt, project, or agent.
4. **Simple Save is off.** Saving a schedule with More options closed writes `enabled: false`. It does not run until Enabled is on. Saving a job with no when is an unscheduled job (**Run now** still works).
5. **SC1.** Enable of a **schedule** is allowed only after **Show command** for the *current* **job** command. Changing name, project, prompt, agent, login, model, mode, timeout, trigger, Run in, or the picked tmux session invalidates previews of every schedule of that job. Changing `when` invalidates that schedule’s enable preview. New session preview is the spawn line; Existing session preview is the inject line (SC17).
6. **One firing per job at a time.** Extra steps live in the prompt (or its skill), not as a chain of jobs. Several schedules of one job are several *whens* of the same prompt (`docs/specs/minion-jobs.md`).
7. **Local calendar.** Date and time are local. DST: 07:30 stays 07:30 (SC5).
8. **Project is an id.** The field shows the project **name**. The **job** stores `projects.list()` **id**, never a raw path (SC8, SC15). Four flip-able sources on this one field (Agents, Projects, New, Folder). Filter on the open list is subsequence on name and path (SC15).
9. **Short values hug.** Date, time, Repeat, numbers, and short selects are as wide as their content. Name, Project, Prompt, and the command preview use the full row.
10. **Same window for Custom.** Custom recurrence is nested in this window. Not a third OS window.
11. **Harness is not the first step.** Agent, login, model, mode, Run in, timeout, Show command, and Enabled are not on the first screen of New job.
12. **Help is overlay.** The Usage `.qbtn` (U15, 15×15 muted ring) next to a field shows that field’s copy as a popup on hover or keyboard focus. Chrome is Usage `.hint` (fixed, dark 11px). Escape dismisses it. Click does not grow, hide, or move the form. Not a new control.

---

## First screen (New job, More options closed)

Required unless noted. Defaults are for create.

| Field | Required | Default | Notes |
|---|---|---|---|
| **Name** | yes | empty | ≤ 60 characters |
| **Date** | when enabled (`once`, `weekly`, Custom `every > 1`, `monthly`, `yearly`) | today, or tomorrow when today's 07:30 has passed (T-LIVE-1224-FIXES), local | Hidden on Edit job, On a trigger, and Custom minutes. Disabled (value preserved) when Repeat does not use a date (Daily, Every weekday, Custom day/week `every === 1`) and on load-only On these dates. Label switches to **Start date** when anchoring a series (Custom `every > 1`, monthly, yearly); **Date** otherwise |
| **Time** | when enabled | 07:30 | Hidden on Edit job, On a trigger, and Custom minutes. Disabled on load-only On these dates |
| **Repeat** | no | none (unscheduled) | Optional first when. Omit = no schedule. Closed list (table below) when present. Not a Timing wall of engine kinds |
| **Project** | yes | empty | One combobox, four sources (next section). SC15 |
| **Prompt** | yes | empty | Every step of the run goes here. **Operator copy only** — Minion appends a hidden instruction (SC18) that is not a field and is not editable here; it appears in Show command because that is what runs. |
| **More options** | no | closed | Open when editing a trigger |
| **Cancel** | | | Discards. Escape: close the project list first, then Custom if open, then the window |
| **Save** | | | Only primary action |

No Agent, Login, Model, mode, Run in, timeout, Show command, or Enabled on this screen.

**Edit job** is the same fields without Repeat / Date / Time (when is **Add schedule** / **Edit schedule**).

## Schedule form (Schedule… / Add schedule / Edit schedule)

Required unless noted.

| Field | Required | Notes |
|---|---|---|
| **Job** | yes on **Schedule…** | Native select of existing job names (store `job.id`). Shown only when Schedule… and `jobId` is not already known. Hidden on **Add schedule** / **Edit schedule**. Labeled **New job** after the select — visible with jobs and without; not an option inside the select. Empty: select stays visible and **disabled**; helper **No jobs yet.**; Save refused with field error **Job is required.** (focus **New job**). Click **New job**: close Schedule… then open New job (`query: { mode: "job" }` only — do not pass Date / Time / Repeat). Rec: `docs/research/scheduler-maker.md` delta T-SCHED-SCHEDJOBNEW. |
| **Date** / **Time** / **Repeat** | as New job | Same Repeat table and Custom nested. Stored on the **schedule**, not the job. |
| **More options** | no | Trigger, Show command, Enabled. No Agent / Project / Prompt. |
| **Save** | | Writes `jobId` + `when` + `enabled`. |

---

## Project sources

One **Project** label. A source switch (segmented, four values) sits in that field, then the combobox. The switch is **form chrome, not stored**. Stored: project **id** + `runHow` (SC8, SC17).

| Source | List / action | Disk | Run in |
|---|---|---|---|
| **Agents** | Live agent CLIs that occupy a tmux pane (AG3 command set ∩ scheduler `tmux list-panes`: `#{session_id}`, cwd realpath, session name). One row per session. | If that cwd is not already a listed project, host `projects.add({ path: cwd })` then pick its id. | **Sets** More-options **Run in** to Existing session and the attach pick to that `#{session_id}` + cwd (SC17). Does not wait for More options to be opened. |
| **Projects** | Today’s combobox: `projects.list()` name + path, subsequence rank (SC15). | None. Id already in `projects.json`. | **Does not** change `runHow`. |
| **New** | Action, not a list. Host native directory picker **with** `createDirectory`, title **New project folder**, one folder. Then host `projects.add({ path })` (mkdir only if the path is still missing — host, never the plugin). | New directory (if created) + listed project (R28). | **Does not** change `runHow`. |
| **Folder** | Action, not a list. Host native directory picker of an **existing** directory (`openDirectory` only, no `createDirectory`), title **Choose project folder**, one folder. Then host `projects.add({ path })`. | Listed project (R28). No mkdir. | **Does not** change `runHow`. |

**Click-away.** Pointerdown whose target is outside the Project field (source switch + `#project` + `#projectList` + the New/Folder controls in that field) collapses the open list **without committing**. Tab, Escape, and a committed option still collapse. Option `mousedown` still `preventDefault` so the field keeps focus. Holds when the list shows agent rows, project rows, mixed rows, or a status line. (T-SCHED-COMBO implements; this clause keeps the rule for four sources.)

**Empty / cancel / refuse** (status `role="status"`, not an option):

| Case | Copy |
|---|---|
| Agents, no tmux-backed live agent (tmux missing, no server, no agent pane) | No live agents in tmux. |
| Projects, `list()` empty | No projects yet. New or Folder, or add one in Projects. |
| Typed filter, no hit | No matching project (Projects) / No matching agent (Agents) |
| Picker **Cancel** | No change to the pick, `runHow`, or the list. |
| Create/add refused (home folder, not a directory, mkdir failed, already a file, caps) | The host sentence in the Project status (R19/R28). Pick unchanged. |

**Load (edit).** Source switch defaults to **Projects**. Field shows the stored project’s name. If `runHow.kind` is `attach`, More options **Run in** is Existing session and the session pick is restored against the live list (SC17). Do not auto-flip the switch to Agents.

**Changing source or pick.** Agents → implies attach as above. Projects / New / Folder → leave `runHow.kind` as-is. If it is attach, refresh the session list for the **new** project; if the previous session’s cwd is not that project, clear the session pick (cannot Save attach without a live pick). Invalidates Show command (SC1).

---

## Repeat

Closed options on the first screen:

| Label | Stored `when` | Date / Time |
|---|---|---|
| Does not repeat | `{kind:"once", at}` from Date+Time (`YYYY-MM-DDTHH:MM` local) | Date + Time enabled |
| Daily | `{kind:"daily", time}` — Date is not a series start | Date disabled (value preserved), Time enabled |
| Weekly on {weekday} | `{kind:"weekly", days:[that weekday], time}` — weekday comes from Date | Date + Time enabled |
| Every weekday | `{kind:"weekly", days:["mon","tue","wed","thu","fri"], time}` | Date disabled (value preserved), Time enabled |
| Custom… | nested Custom (next section) | Minutes: both hidden. Day/Week `every === 1`: Date disabled, Time enabled. Day/Week `every > 1`, Monthly, Yearly: Date (labelled **Start date**) + Time enabled |
| On these dates | **load only** for existing `dates` records. Custom Done replaces them. New Custom never writes `dates` | Date + Time both disabled |
| On a trigger | **not in this list.** Set from More options when Source ≠ none. Repeat is then disabled; Date/Time hidden | Both hidden |

**Hint under Repeat:** true next local occurrence computed from the active `when` (`First run {Weekday} {D} {Mon} {YYYY}, {HH:MM}`), “In the past — pick a future date or time” when `once` is in the past, “No upcoming runs” when `until` has passed or `dates` has no future entry, “Every N minutes, starting when enabled” for Custom minutes, or “Runs only when you start it” if On a trigger. Hidden on Edit job.

**Load (edit) reverse map**

- `once` → Does not repeat; Date+Time from `at`
- `daily` with no `every`>1 and no Ends → Daily
- `weekly` whose days are exactly Mon–Fri, every 1, no Ends → Every weekday
- `weekly` with exactly one day, every 1, no Ends → Weekly on {day} (Date set to the next that weekday)
- any other clock (`every`>1, Ends, monthly, yearly, interval, other weekday sets) → Custom, fields filled
- `dates` → On these dates
- `trigger` → On a trigger; More options open; Source/Event filled

Done that equals a first-screen preset may show that preset. Custom… stays selected when N≠1, unit is minutes/month/year, weekdays are a non-preset set, or Ends is not Never.

---

## Custom recurrence

Inspiration: Google Calendar Custom recurrence — Repeat every N + unit, Repeat on weekday chips, Ends Never / On / After. Structure, not branding. Minutes is Minion-only.

Title **Custom recurrence**. **Cancel** restores Repeat as it was. **Done** writes Repeat’s closed label and `when`.

| Block | Control | Hide when |
|---|---|---|
| Repeat every | integer N + unit **minutes \| day \| week \| month \| year** | never |
| Repeat on | seven chips S–S, Sunday first, ≥1 selected | unit is not week |
| Ends | **Never** / **On** {date} / **After** {N} occurrences | never (clock series only) |

Open from Custom…: unit **week**, N **1**, Repeat on = Date’s weekday, Ends **Never**.

**Minutes:** N ≥ 15. Helper “at least 15”. Parent Date/Time hide; the interval is the clock. Ends still apply.

**Storage** (no `unit` field; unit picks `kind`). Full nextRun rules: SC16.

| Unit | N | `when` |
|---|---|---|
| minutes | ≥15 | `{kind:"interval", everyMin:N}` |
| day | 1 | `{kind:"daily", time}` |
| day | N>1 | `{kind:"daily", time, every:N, from}` |
| week | 1 | `{kind:"weekly", days, time}` |
| week | N>1 | `{kind:"weekly", days, time, every:N, from}` |
| month | ≥1 | `{kind:"monthly", time, from, every:N}` (`every` omitted if 1) |
| year | ≥1 | `{kind:"yearly", time, from, every:N}` (`every` omitted if 1) |

`from` is first-screen Date (`YYYY-MM-DD`). Required when `every` > 1, and always for month/year.

**Ends** (clock kinds only; never on `once` / `dates` / `trigger`; never both):

| Ends | Stored |
|---|---|
| Never | neither |
| On | `until:"YYYY-MM-DD"` inclusive last day |
| After N | `count:N` ≥ 1, series **total**. `occurred` on the schedule, reset when `when` changes |

Exhausted until/count disables like `once`.

**Closed Repeat label after Done:** Every {N} minutes · Daily · Every {N} days · Weekly on {days} · Every {N} weeks · Monthly / Every {N} months · Yearly / Every {N} years · plus “until {date}” or “N times” when Ends is not Never.

**Not in Custom:** trigger, “on these dates” as a unit, nth-weekday monthly, a third window.

---

## More options

Closed first. Native disclosure. Open when editing a trigger. Opening does not change context.

Order:

1. Agent
2. Login
3. Model (optional)
4. Permission mode — caveat always visible (not only when bypass is selected)
5. **Run in** — New session (default) or Existing session
6. Timeout (minutes, default 30, max 240)
7. Trigger source + event — Source (none) restores clock Repeat. Source set → `when.kind:"trigger"`
8. **Show command** + status + **Enabled** (SC1, one beat)
9. Command preview after Show command

Unsupported CLIs appear disabled with the SC2 reason.

Create default for Permission mode is **bypassPermissions** (SC3). A loaded record keeps its stored mode.

**Permission mode caveat** (always visible): A scheduled run has no one to approve tools. Bypass permissions (or this agent's equivalent) is what actually works; anything that would have asked is denied.

`bypassPermissions` still also shows: this run can change any file and run any command without asking.

**Run in.** **New session** (default): today's headless spawn (`-p`, print and exit). Not a new tmux session. **Existing session**: pick a **live** tmux session whose pane cwd realpath is this draft's project. Sessions whose cwd is not that project are not listed. Picker shows the session **name**; the record stores `#{session_id}` + cwd realpath (SC17). Empty list: **No tmux session in this project.** Attach uses that session's own permission mode; the Permission mode field is for New session. Changing Run in or the pick invalidates Show command. A first-screen **Agents** pick sets Existing session and that session (Project sources); Projects / New / Folder do not.

---

## Words

Sentence case. Product words: schedule, project, agent, login.

| Element | String |
|---|---|
| Window | New job / Edit job / Schedule… / Add schedule / Edit schedule |
| Cancel | Cancel |
| Save | Save |
| Job (Schedule… picker) | Job |
| New job (Schedule… Job row) | New job |
| Empty jobs (Schedule… helper) | No jobs yet. |
| Save refused, no job | Job is required. |
| Name, Date, Time, Repeat, Project, Prompt | as named |
| Repeat options | Does not repeat · Daily · Weekly on {weekday} · Every weekday · Custom… |
| Custom title | Custom recurrence |
| Repeat every / Repeat on / Ends | as named |
| Unit | minutes · day · week · month · year |
| Ends | Never · On · After · occurrences |
| Minutes helper | at least 15 |
| Custom primary | Done |
| More options | More options |
| Show command | Show command |
| Enabled | Enabled |
| Foot, off | Saves turned off. It will not run yet. |
| Foot, on | Will run on schedule. |
| Project sources | Agents · Projects · New · Folder |
| Empty projects (typed) | No matching project |
| Empty agents (typed) | No matching agent |
| Empty projects catalog | No projects yet. New or Folder, or add one in Projects. |
| Empty agents catalog | No live agents in tmux. |
| Prompt help | Usage `.qbtn` (U15). `aria-label` is the hover string: **Every step of the run goes here.** Hover or keyboard focus shows that copy in Usage `.hint`. Escape dismisses. Click does not change the form. No extra sentence about MCP or a hidden footer on the form. |
| Mode warn | this run can change any file and run any command without asking |
| Mode caveat | A scheduled run has no one to approve tools. Bypass permissions (or this agent's equivalent) is what actually works; anything that would have asked is denied. |
| Run in | Run in |
| Run in options | New session · Existing session |
| Attach empty | No tmux session in this project |
| Attach hint | Uses the session's own permission mode |

**Not on screen:** Submit, OK, Advanced, Timing, “Show the command first.”, “Every day at” as the only When, a six-kind Timing select.

---

## Window

Host `openDialog` loads this plugin’s `editor.html`. Height hugs the simple form; the body scrolls; head and foot stay put; the foot never covers a field. The window may sit outside the parent.

Tokens: existing plugin `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. No second palette.

Exact size, grouping, and chrome: the current design rec written from **this** file.

---

## Not this

- Any layout copied from a previous `editor.html`, `page.css`, or `docs/research/scheduler-*.md`
- Timing `<select>` of six engine kinds on the first screen
- Custom as three radios (minutes / weekly / dates)
- `coverWindow` / pane-clipped sheet
- Monthly / Yearly as first-screen Repeat presets
- nth-weekday monthly
- New `dates` from Custom
- Enable on simple Save
- Usage-plan alerts in `notify.jsonl` (scheduler notifies only)
- A new tmux session for **New session**
- Listing tmux sessions whose pane cwd is not this project
- Icebox `server_schedule.py` / `server_sessions.py` as the attach engine
- A form field, toggle, or Words row for the hidden SC18 instruction (Prompt stays operator copy; Show command is where the appended text is visible)
- A raw filesystem path stored as `project` (SC8: id from `projects.list()` only)
- The plugin `mkdir` / writing a folder outside `minion.dataDir` (P6) — New/Folder/agent-cwd go through the host
- Importing Activity / unstripping `activity.now` (Phone) to fill Agents
- Isolated **New schedule** (when + prompt + project, no job)
- Per-schedule prompt or schedule nicknames
- T-SCHED-AGENT (`schedule_add`)

---

## Pointers

| What | Where |
|---|---|
| Job vs schedule, 0..N, migration | `docs/specs/minion-jobs.md` |
| Engine, list, SC1–SC18, Custom nextRun | `docs/specs/minion-plugins.md` Plugin: scheduler |
| Run in New / Existing | SC17 there |
| Hidden progress/result MCP instruction | SC18 there — not a field on this form |
| Project combobox, four sources, click-away | SC15 there; host `projects.add` / `ui.pickFolder`; R28 in `minion-projects.md` |
| Child window host | SC14 there; this file owns the **form** |
| Historical layout recs | `docs/research/scheduler-*.md` — **not requirements** |
