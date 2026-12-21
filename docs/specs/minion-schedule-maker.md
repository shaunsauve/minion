# Schedule maker

**Canonical for New schedule / Edit schedule.** Engine, list, runs, SC2–SC13 stay in `docs/specs/minion-plugins.md`. This file is the form: what it must do, not how the last editor was laid out.

**Operator 2026-12-21:** *"clean up requirements, consolidate and record them clearly. Then build the new schedule section again from scratch. Do not let the old layout influence you."*

**One task.** Name a run, say when it fires, pick a project, write the prompt, Save.

---

## Rules that always hold

1. **Child OS window.** New and Edit open one modal child `BrowserWindow`. The list stays in the app. Not a pane sheet. Not `coverWindow`. One editor at a time: a second New/Edit focuses the open one.
2. **Simple Save is off.** Save with More options closed writes `enabled: false`. It will not run until Enabled is on.
3. **SC1.** Enable is allowed only after **Show command** for the *current* draft. Changing name, when, project, prompt, agent, login, model, mode, timeout, or trigger invalidates the preview.
4. **One firing.** Extra steps live in the prompt (or its skill), not as a chain of schedules.
5. **Local calendar.** Date and time are local. DST: 07:30 stays 07:30 (SC5).
6. **Project is an id.** The field shows the project **name**; the record stores `projects.list()` **id**. Filter is subsequence on name and path (SC15).
7. **Short values hug.** Date, time, Repeat, numbers, and short selects are as wide as their content. Name, Project, Prompt, and the command preview use the full row. (Operator 2026-12-21: field options must not sit in space much larger than they need.)
8. **Same window for Custom.** Custom recurrence is nested in this window. Not a third BrowserWindow.

---

## First screen

| Field | Required | Default (create) | Notes |
|---|---|---|---|
| **Name** | yes | empty | ≤ 60 characters |
| **Date** | with Time, unless trigger | today local | Hidden when Repeat is On a trigger, or Custom unit is minutes |
| **Time** | with Date, unless trigger / minutes | 07:30 | Same hide rules as Date |
| **Repeat** | yes | Does not repeat | Closed list, not a Timing wall |
| **Project** | yes | empty | Combobox, SC15 |
| **Prompt** | yes | empty | Every step of the run goes here |
| **More options** | no | closed | Open when editing a trigger |
| **Cancel** | | | Head. Discards. Escape: close project list first, then the window |
| **Save** | | | Foot. Only primary |

No Agent, Login, Model, mode, timeout, Show command, or Enabled on this screen.

---

## Repeat

Closed options:

| Label | Stored `when` |
|---|---|
| Does not repeat | `{kind:"once", at}` from Date+Time (`YYYY-MM-DDTHH:MM` local) |
| Daily | `{kind:"daily", time}` — Date is not a series start |
| Weekly on {weekday} | `{kind:"weekly", days:[that weekday], time}` — weekday comes from Date |
| Every weekday | `{kind:"weekly", days:["mon","tue","wed","thu","fri"], time}` |
| Custom… | nested Custom; see below |
| On these dates | **load only** for existing `dates` records. Custom Done replaces them. New Custom never writes `dates`. |
| On a trigger | **not in this list.** Set from More options Source ≠ none. Repeat disabled, Date/Time hidden |

**Hint under Repeat:** first run in local time, or “Runs only when you start it” if trigger is Manual only (if that exists) / On a trigger.

---

## Custom recurrence

Inspiration: Google Calendar Custom recurrence (operator screenshot 2026-12-20). Structure, not branding.

Title **Custom recurrence**. **Cancel** restores Repeat as it was. **Done** writes Repeat’s closed label and `when`.

| Block | Control | Hide when |
|---|---|---|
| Repeat every | integer N + unit **minutes \| day \| week \| month \| year** | never |
| Repeat on | seven chips S–S, Sunday first, ≥1 selected | unit is not week |
| Ends | **Never** / **On** {date} / **After** {N} occurrences | never (clock series only) |

Open from Custom…: unit **week**, N **1**, Repeat on = Date’s weekday, Ends **Never**.

**Minutes** is Minion-only. N ≥ 15. Helper “at least 15”. Parent Date/Time hide; interval is the clock.

**Storage** (no `unit` field; unit picks `kind`):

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

**nextRun** is `when.mjs` (SC16 tables in minion-plugins.md). Exhausted until/count disables like `once`.

**Closed Repeat label after Done:** Every {N} minutes · Daily · Every {N} days · Weekly on {days} · Every {N} weeks · Monthly / Every {N} months · Yearly / Every {N} years · plus “until {date}” or “N times” when Ends is not Never.

**Not in Custom:** trigger, “on these dates”, nth-weekday monthly, a third window.

---

## More options

Closed first. Native disclosure. Order:

1. Agent
2. Login
3. Model (optional)
4. Permission mode
5. Timeout (minutes, default 30, max 240)
6. Trigger source + event — Source (none) restores clock Repeat. Source set → `when.kind:"trigger"`
7. **Show command** + status + **Enabled** (SC1, one beat)
8. Command `<pre>` after Show command

Unsupported CLIs appear disabled with the SC2 reason.

`bypassPermissions` is offered only with: this run can change any file and run any command without asking.

---

## Copy

Sentence case. Product words: schedule, project, agent, login.

| Element | String |
|---|---|
| Window (new / edit) | New schedule / Edit schedule |
| Cancel | Cancel |
| Save | Save |
| Name, Date, Time, Repeat, Project, Prompt | as named |
| Repeat options | Does not repeat · Daily · Weekly on {weekday} · Every weekday · Custom… |
| Custom title | Custom recurrence |
| Repeat every / Repeat on / Ends | as named |
| Ends | Never · On · After · occurrences |
| Minutes helper | at least 15 |
| More options | More options |
| Show command | Show command |
| Enabled | Enabled |
| Foot, off | Saves turned off. It will not run yet. |
| Foot, on | Will run on schedule. |
| Empty projects | No matching project |

---

## Window

Host `openDialog`: this plugin’s `editor.html`. Width enough for Date, Time, and a hugging Repeat on one row when the window is wide; they wrap when it is not. Height hugs the simple form; body scrolls; foot never covers a field. May sit outside the parent. Tokens: existing plugin `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. No second palette.

---

## Not this

- Layout copied from a previous editor.html / page.css / scheduler-*.md rec
- Timing `<select>` of six engine kinds on the first screen
- Custom as three radios (minutes / weekly / dates)
- `coverWindow` / pane-clipped sheet
- Monthly/Yearly as first-screen Repeat presets
- nth-weekday monthly
- New `dates` from Custom
- Enable on simple Save
- Usage-plan alerts in `notify.jsonl` (scheduler notifies only)

---

## Pointers

- Engine, list, SC1–SC13, `when` nextRun: `docs/specs/minion-plugins.md` Plugin: scheduler
- Project combobox behaviour: SC15 there
- Child window host: SC14 there; this file owns the **form**
- Historical layout recs (`docs/research/scheduler-*.md`) are not requirements
