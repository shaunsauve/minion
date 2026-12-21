> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# New schedule as Calendar-style simple + more options (T-SCHED-CAL)

Designer. Isolation: none. Did not edit `tray/` or `docs/DESIGN.md`. Did not complete the claim.

**One task.** Name a run, pick when it fires, pick a project, write the prompt, Save. Harness, trigger, and SC1 are the same object, not the same step.

**Supersedes first-screen When.** Chrome stays the child `BrowserWindow` (T-SCHED-WIN / SC14). Fuzzy project stays (SC15). SC1 stays: simple Save writes a **disabled** schedule. This rec **reverses SC16’s burial of cadence in Advanced**. Cadence belongs on the first screen, Calendar-style. **More options** (not Advanced) holds Agent, login, model, permission, timeout, trigger, Show command, Enabled.

**Why.** Operator (2026-12-20): look at Google Calendar and comparable schedulers. This should be similar, allowing simple or more extensible scheduled tasks. Current SC16 first screen is only “Every day at” + time; six kinds live behind Advanced. That is the opposite of Calendar, Outlook, and Apple Calendar.

---

## Question and method

**Question.** Where do Google Calendar, Outlook, and Apple Calendar put title, time, repeat, and extras, and which of those controls map onto Minion’s existing `when.kind` without a new engine?

**One task.** Create a schedule that will fire; done is Save, not a filled Advanced well.

**Method.** Product screens (`editor.html` / SC14–SC16) + comparative reference mining (desktop Google Calendar, Outlook web/new, Apple Calendar). Two strong matches were enough. References guide; they do not template. Requirements, existing tokens, WCAG 2.2 AA, and the operator outrank them.

Checked 2026-12-20: Google Help “Create a recurring event”; desktop Create → title, date+time, **Does not repeat** presets, **Save**, **More options**. Outlook web/new: same spine under **Repeat** / **Don’t repeat**, **Custom**, **More options**. Apple Calendar Mac: Repeat on the event window, Custom nested, End Repeat. Not checked: live logged-in Google/Outlook pixels (no new login). Engine: `tray/plugins/scheduler/when.mjs` `checkWhen` / `nextRun`.

---

## Evidence → pattern → implication

| Observation | Pattern (seen 3×) | Implication |
|---|---|---|
| Google / Outlook web / Apple: Repeat sits **under date+time on the first screen**, default **Does not repeat**. Save is live there. | Quick create is title + when + save. Recurrence is not an advanced privilege. | First screen: Name, Date, Time, Repeat, Project, Prompt, Save. |
| Presets: Daily; Weekly on [weekday of the date]; Every weekday (Mon–Fri); Custom… Google also Monthly/Annually. | Presets cover the common clock; Custom is nested, not a six-kind select on create. | Minion presets: Does not repeat, Daily, Weekly on [day], Every weekday, Custom…. No Monthly/Yearly (engine gap). |
| Google Custom: Repeat every N unit, Repeat on days, Ends never / on date / after N. Outlook Recurrence and Apple Custom match. | Nested dialog over the editor, not a jump to a second full form. | Custom is a nested dialog **inside** the child window. Only fields the engine can store. |
| Google **More options** / Outlook full editor: guests, notifications, description. Description is on the first screen in the full editor. | Extras are opt-in; the simple path never requires them. | Minion More options: Agent, login, model, permission, timeout, trigger, Show command, Enabled. Prompt stays on the first screen (Calendar description). |
| Calendar always shows a date, even for Daily forever. Engine `daily`/`weekly` have **no start date**. | A date that is stored nowhere is a lie. | Date is **live for `once` and `dates`**. For Daily / Weekly / Weekdays it is used only to name “Weekly on Thursday” (the date’s weekday) and is not written to `when`. |
| Engine kinds: `once`, `daily`, `weekly` (days+time), `interval` (everyMin≥15), `dates`, `trigger`. No RRULE, no until, no count, no monthly. | Map UI to those. Flag gaps; do not invent. | See mapping table. Trigger is **not** a Repeat preset — it lives in More options and **overrides** the clock. |

---

## Settlement

| Question | Decision | Why |
|---|---|---|
| Chrome | Child `BrowserWindow` (`parent: appWindow`, `modal: true`) | T-SCHED-WIN. List stays in the app window. Not `coverWindow`. |
| Window size | Width **720** (was 640); height hug simple, **min ~560**; grow when More options or Custom; may exceed parent | Date + Time + Repeat need a row. 640 was the four-field daily card. Not fill-cavern. |
| Default Repeat | **Does not repeat** | Calendar/Outlook/Apple. Operator named this default. Writes `once`. |
| First screen | Name; Date \| Time; Repeat; Project (fuzzy); Prompt; ▸ More options; Save | Calendar spine. Project is Minion’s calendar picker. |
| Repeat presets | Does not repeat; Daily; Weekly on [weekday]; Every weekday; Custom… | Three clocks we can store + Custom for the rest. No Monthly/Yearly. |
| Custom | Nested dialog in the same window (not a third `BrowserWindow`) | Google Custom. Done returns to the form. |
| Custom contents | **Superseded by** `docs/research/scheduler-custom.md` (T-SCHED-CUSTOM). Calendar screenshot: Repeat every N + unit, Repeat on (week only), Ends Never / On / After, Cancel \| Done. Minutes remain a Minion-only unit (≥15). | Operator lifted the three-radio Custom (minutes / weekly / dates) and the “no Ends” gap. |
| More options | Native `details`/`summary`, closed first, label **More options** | Operator asked for Calendar’s words. Replaces **Advanced**. |
| Trigger | Inside More options; if set, Repeat is inert | Operator: trigger is extra, not a first-screen preset. |
| Footer | Save only (filled `--accent`). Cancel in the head | Unchanged. |
| Simple Save | Disabled schedule | SC1 unchanged. Enable after Show command in More options. |
| Project | Combobox, subsequence name+path | SC15 unchanged. |
| Copy / tokens | Minion tokens. New Repeat/Custom strings only | No second palette. |

Rejected: burying Repeat in Advanced (SC16); six-kind Timing on the first screen; Monthly/Yearly controls that cannot save; storing a start date the engine ignores; a third BrowserWindow for Custom; Close / Create / Submit; overlay foot; `--bad-bg`; a new palette.

**SC16 is superseded for first-screen When and the disclosure label.** SC14 (child window), SC15 (project combobox), SC1 (show command before enable) stand.

---

## Layout tree

Unit: CSS px. Tokens only: `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. 13px/18px system. Accent `#007aff` / `#0a84ff` dark. Spacing **4 / 8 / 12 / 16 / 24**. Controls **28px**. Window pad **24**. Label→control **4**. Field gap **16**. Pair gap **16**. Chip gap **8**. Focus: 3px `color-mix(--accent 40%)`. `appearance: none` on buttons and fields.

The **window is the card** (SC14). No backdrop inside it.

```
layout: schedule-calendar
direction: vertical
sizing: hug (simple); grow when More options or Custom, max roughly parent+slack
narrow: 320 — Date|Time, Agent|Login, Source|Event stack; body scrolls; foot never covers focus (2.4.11)
children:
  - region: os-titlebar           # New schedule | Edit schedule (OS)
  - region: window-body           # --surface, width 720, pad 24, radius --r-box
    children:
      - region: head              # hug, flex: none
          title New schedule | Edit schedule
          Cancel                  # ghost
      - region: body              # hug then flex 1 min-height 0 overflow-y auto; scroll-padding 12
          name                    # full width, maxlength 60
          pair date-time          # 2-col Date | Time (stack at 320)
            date                  # type=date; required when Repeat is Does not repeat
            time                  # type=time, default 07:30; hidden when kind is trigger or dates
          repeat                  # combobox, default Does not repeat
          extras-inline           # hug; only when Repeat needs it on the first screen
            weekly-day            # none — weekday is the preset label
            custom-summary        # muted one line after Custom is committed (“Every 60 minutes”)
          project                 # combobox SC15; listbox in-flow
          prompt                  # min-height 96; ? About Prompt
          more                    # details/summary “More options”, closed first
            agent | login         # 2-col, never 3
            model
            permission | timeout
            trigger               # Source | Event; empty source = clock Repeat
            show-command + status + enabled
            command pre
      - region: foot              # hug, flex: none, border-top --sep
          Save
          #msg                    # role=alert
      - region: custom-dialog     # nested, only while Custom is open — see scheduler-custom.md
          title Custom recurrence
          Repeat every N + unit; Repeat on (week); Ends Never|On|After
          Cancel | Done
```

**Date.** Shown always for clock kinds. Written to `when` only for `once` (`at` = date+time) and as each line of `dates`. Daily / Weekly / Weekdays: date is **not stored**; it only picks the weekday for the “Weekly on Thursday” preset. Helper under Repeat when Daily: “Every day at this time.” Do not show a start date the engine will ignore as if it were a series start.

**Time.** Default **07:30**. Hidden when Repeat is inert because a trigger is set, and when Custom is On these dates (times live on each line).

**Repeat combobox (closed).** Does not repeat · Daily · Weekly on Thursday · Every weekday · Custom…. The weekday word is the **Date** field’s weekday (local). Changing Date retitles that option; if Repeat was already that preset, `days` updates.

**Custom nested.** Opens when Repeat = Custom… (or when editing interval / multi-day weekly / dates). Modal over the form, same window. Cancel on Custom restores the previous Repeat. Done writes the summary into Repeat’s closed label.

**More options.** Opening grows the window (or the body scrolls) before the foot. Trigger with a source sets `kind: trigger` and disables Repeat (closed label **On a trigger**). Clearing source restores Repeat.

**Simple Save** writes disabled. Enable only after Show command (SC1) in More options.

---

## ASCII

### Simple (default) — child window 720, hug, Repeat = Does not repeat

```
+-- child BrowserWindow 720, min 560 ------------------------------------+
| New schedule                                              [ Cancel ]   |
|------------------------------------------------------------------------|
| Name                                                                   |
| [ Morning movers                                                     ] |
|                                                                        |
| Date                          Time                                     |
| [ 2026-12-21 ]                [ 07:30 ]                                |
|                                                                        |
| Repeat                                                                 |
| [ Does not repeat                                                  v ] |
|                                                                        |
| Project                                                                |
| [ wikinaut                                                           ] |
| ~/src/wikinaut                                                         |
|                                                                        |
| Prompt  (?)                                                            |
| [ movers                                                             ] |
|                                                                        |
| ▸ More options                                                         |
|------------------------------------------------------------------------|
|                                                           [ Save ]     |
+------------------------------------------------------------------------+
```

Repeat open (same window, list in-flow under the control — not a second window):

```
| Repeat                                                                 |
| +--------------------------------------------------------------------+ |
| | Does not repeat                                                    | |
| | Daily                                                              | |
| | Weekly on Sunday                                                   | |
| | Every weekday                                                      | |
| | Custom…                                                            | |
| +--------------------------------------------------------------------+ |
```

Narrow (~320): Date stacks over Time. Project listbox opens down in the body, never over Save.

---

### Custom — nested dialog over the same child window

**Chrome for this nested dialog is `docs/research/scheduler-custom.md`.** The three-radio sketch below is historical (T-SCHED-CAL). Do not implement it.

```
| #### dim the form; click outside Custom = Cancel Custom (not the window) ####
| +-- Custom repeat --------------------------------------+
| | Custom repeat                              [ Cancel ] |
| |                                                       |
| | ( ) Every  [ 60 ]  minutes                            |
| |     at least 15                                       |
| |                                                       |
| | (•) Weekly on                                         |
| |     [Mon][Tue][Wed][Thu][Fri][Sat][Sun]               |
| |                                                       |
| | ( ) On these dates                                    |
| |     one local YYYY-MM-DDTHH:MM per line               |
| |                                                       |
| |                                        [ Done ]       |
| +-------------------------------------------------------+
```

After Done, Repeat’s closed value is the summary, e.g. **Weekly on Mon, Thu** or **Every 60 minutes** or **On 3 dates**. Time on the parent stays for weekly; it hides for minutes and for dates.

Not in this dialog (engine cannot store them): Repeat every N days/weeks where N≠1; Monthly; Yearly; Ends on a date; Ends after N. See gaps.

---

### More options — same 720 window, taller, body scrolls before foot

```
| New schedule                                              [ Cancel ]   |
| Name  [ Morning movers                                               ] |
| Date [ 2026-12-21 ]           Time [ 07:30 ]                           |
| Repeat [ Daily                                                     v ] |
| Project [ wikinaut ]  ~/src/wikinaut                                   |
| Prompt (?)  [ movers                                                 ] |
| ▾ More options                                                         |
| Agent [ claude v ]            Login [ default login v ]                |
| Model (optional) [                                                   ] |
| Permission mode [ default v ] Timeout [ 30 ]                           |
| Trigger                                                                |
| Source [ (none) v ]           Event [ POST v ]                         |
| A trigger replaces the clock.                                          |
| [ Show command ]  show the command to enable                           |
| [ ] Enabled                                                            |
| <pre> command   (after Show command)                                   |
|                                                           [ Save ]     |
```

When Source is not `(none)`, Repeat shows **On a trigger** and is disabled; Date and Time hide.

---

## Copy

Sentence case. Product words: schedule, project, agent, login. Repeat / More options / Custom are Calendar words the operator asked for (they override the sheet rec’s rejection of “More options”).

| Element | String |
|---|---|
| Dialog title (new / edit) | New schedule / Edit schedule |
| Header secondary | Cancel |
| Primary | Save |
| Name | Name |
| Date | Date |
| Time | Time |
| Repeat | Repeat |
| Repeat options | Does not repeat; Daily; Weekly on {weekday}; Every weekday; Custom… |
| Repeat when trigger | On a trigger |
| Daily helper | Every day at this time. |
| Weekday helper | Every Monday–Friday at this time. |
| Custom title | Custom repeat |
| Custom minutes | Every |
| Custom minutes unit | minutes |
| Custom minutes helper | at least 15 |
| Custom weekly | Weekly on |
| Custom dates | On these dates |
| Custom dates helper | one local YYYY-MM-DDTHH:MM per line |
| Custom primary | Done |
| Custom secondary | Cancel |
| Project | Project |
| Project list | Projects |
| Project placeholder | Filter by name or path |
| Project no-match | No project matches. |
| Project empty catalog | No projects registered. Add one in Projects, then come back. |
| Save with no project | Pick a project. |
| Save with no date (once) | Pick a date. |
| Save with no weekday (weekly) | Pick at least one day. |
| Prompt | Prompt |
| Prompt `?` visible | ? |
| Prompt `?` accessible name | About Prompt |
| Prompt `?` title | Name the skill to run. Minion appends a short instruction to write a JSON result file it can pick up. |
| Disclosure | More options |
| Agent | Agent |
| Login | Login |
| Model | Model (optional) |
| Mode | Permission mode |
| Timeout | Timeout (minutes, up to 240) |
| Mode warn | This run can change any file and run any command without asking. |
| Trigger | Trigger |
| Source | Source |
| Source none | (none) |
| Event | Event |
| Trigger helper | A trigger replaces the clock. Minion starts the run when that source fires, or when you press Run now. |
| Show command | Show command |
| Command not shown | show the command to enable |
| Command shown | shown |
| Enabled | Enabled |
| Saved | Saved. |
| List empty | No schedules yet. |

Rejected: Timing; Advanced; Every day at (as the only first-screen When); Close; Create; Submit; Repo / folder; Harness; a second **Project** or **Agent** heading; “Show the command first.”

**Long cases.** Name 60. Path ellipsis, `title` = full path. Prompt grows in the body. Custom radios wrap. Mode warn wraps in the well. Save error is a footer `role=alert`.

---

## Mapping to `when.kind`

Engine (`when.mjs`): `once` (`at`), `daily` (`time`), `weekly` (`days`, `time`), `interval` (`everyMin` ≥ 15), `dates` (`dates[]` local `YYYY-MM-DDTHH:MM`), `trigger` (`source`, `event`, optional `filter`).

| Repeat (UI) | `when.kind` | Fields written | Notes |
|---|---|---|---|
| Does not repeat | `once` | `at` = Date + Time (`YYYY-MM-DDTHH:MM`) | Default on create. SC12: `once` disables itself after a run or miss. |
| Daily | `daily` | `time` | Date not stored. |
| Weekly on {weekday} | `weekly` | `days`: one weekday from Date; `time` | Changing Date changes that one day. |
| Every weekday | `weekly` | `days`: `mon tue wed thu fri`; `time` | Same as today’s “On weekdays”. |
| Custom · Every N minutes | `interval` | `everyMin` ≥ 15 | Time on parent unused. |
| Custom · Weekly on chips | `weekly` | `days` from chips (1–7); `time` from parent | Use when more than one day, or not the Date’s weekday. |
| Custom · On these dates | `dates` | `dates` lines | Parent Time hidden. |
| More options · Trigger (source ≠ none) | `trigger` | `source`, `event` | Overrides Repeat. No `nextRun`. |

**Edit round-trip.** `once` → Does not repeat (date+time from `at`). `daily` → Daily. `weekly` with exactly Mon–Fri → Every weekday. `weekly` with exactly one day → Weekly on {day} (Date set to the next that weekday). `weekly` otherwise, `interval`, `dates` → Custom with that radio selected. `trigger` → Repeat **On a trigger**, More options open, source/event filled.

**Not mapped (do not draw as if they save).** Flag for `/architect` — do not invent RRULE:

| Calendar control | Gap |
|---|---|
| Monthly on the nth weekday / on day D | no `monthly` kind |
| Annually | no `yearly` kind |
| Repeat every N days, N≠1 | no interval-in-days; `daily` is every 1 day |
| Repeat every N weeks, N≠1 | `weekly` is every 1 week |
| Ends never / on a date / after N | `daily`/`weekly`/`interval` never end; `once`/`dates` are finite lists. No `until` / `count` |
| Series start date for Daily/Weekly | engine uses next matching local time from now (SC5) |
| All-day | a schedule is a run, not a duration |
| Time zone per event | process local zone (SC5) |

`filter` on trigger is unspecified in this UI; leave it off the form until a source needs it.

---

## Accessible names

| Control | Role | Name |
|---|---|---|
| Window | dialog, modal | New schedule / Edit schedule |
| Cancel | button | Cancel |
| Name | textbox | Name |
| Date | textbox (date) | Date |
| Time | textbox (time) | Time |
| Repeat | combobox | Repeat |
| Repeat list | listbox | Repeat |
| Custom dialog | dialog | Custom repeat |
| Custom Cancel | button | Cancel |
| Minutes radio | radio | Every minutes |
| Minutes number | spinbutton | minutes |
| Weekly radio | radio | Weekly on |
| Weekday chips | group | Weekdays |
| Dates radio | radio | On these dates |
| Dates | textbox | On these dates |
| Done | button | Done |
| Project | combobox | Project |
| Project list | listbox | Projects |
| No matches | status | No project matches. |
| Empty catalog | status | No projects registered. Add one in Projects, then come back. |
| Prompt | textbox | Prompt |
| Prompt `?` | button | About Prompt |
| More options | disclosure | More options |
| Agent | combobox | Agent |
| Login | combobox | Login |
| Model | textbox | Model (optional) |
| Permission mode | combobox | Permission mode |
| Timeout | spinbutton | Timeout (minutes, up to 240) |
| Source | combobox | Source |
| Event | combobox | Event |
| Show command | button | Show command |
| Enabled | checkbox | Enabled |
| Save | button | Save |
| Save error | alert | (field + what to do) |

Chip group is buttons `aria-pressed`, not a drag. No pointer-only path.

---

## Contrast (tokens, both themes)

Computed from `TOKENS_CSS` values (design-time; not rendered).

| Pair | Light | Dark | 1.4.3 / 1.4.11 |
|---|---|---|---|
| `--text` on `--surface` | #1d1d1f on #fff ≈ 16.6:1 | #f2f2f2 on #2a2a2a ≈ 13.4:1 | pass body |
| `--text-2` on `--surface` | #6e6e73 on #fff ≈ 5.0:1 | #a1a1a6 on #2a2a2a ≈ 6.3:1 | pass body |
| `--accent` button `#fff` | #007aff + #fff ≈ 4.6:1 | #0a84ff + #fff ≈ 3.9:1 | light pass body; dark **large/bold 28px 600 only** — keep Save 13px/600 + white; if dark body on accent fails at 4.5, use `#fff` on `#0a84ff` is 3.9:1 — **same as host primary**; do not invent a new accent. Host already ships this pair. |
| Focus ring 40% accent | specified 3px | specified 3px | 1.4.11 to be measured live |
| Day chip selected white on accent | same as primary | same | pass as host chips |
| `--bad` on `--surface` | #c62828 ≈ 5.9:1 | #ff7b72 ≈ 7.1:1 | pass |

`--sep` on `--surface` is a hint edge (same call as `docs/DESIGN.md` quiet dividers), not the only structure: labels and 16-gap carry grouping.

---

## Interactions

```
interaction: open-new
trigger: New schedule (list)
feedback: child window focuses Name
result: Repeat = Does not repeat; Date = today local; Time = 07:30; More options closed
reduced_motion: no animation; window appears

interaction: pick-repeat
trigger: Repeat option (pointer or arrows+Enter)
feedback: list commits; extras-inline updates
result: kind mapping above; Custom opens the nested dialog instead of committing until Done
reduced_motion: list appears/disappears, no fade

interaction: custom-done
trigger: Done
feedback: nested dialog closes; Repeat shows summary
result: parent Time visibility per kind
non-pointer: radios, chips, Done — no drag

interaction: more-options
trigger: summary click / Enter
feedback: well expands; window grows or body scrolls
result: fields in tab order after Prompt
reduced_motion: instant open

interaction: set-trigger
trigger: Source ≠ (none)
feedback: Repeat disabled, labelled On a trigger; Date/Time hidden
result: kind = trigger
non-pointer: select

interaction: save
trigger: Save
feedback: #msg alert on error; else window closes
result: disabled schedule unless SC1 already shown
```

Tab cycles inside the editor (and inside Custom while it is open). Escape: Custom first, then project listbox, then window. Backdrop click on Custom cancels Custom only.

---

## WCAG 2.2 AA (design-time)

| Criterion | Verdict |
|---|---|
| 1.1.1 | pass — no informative images; `?` has name About Prompt |
| 1.3.1 | pass — labels, Repeat listbox, Custom radios, weekday group |
| 1.3.4 | pass — no orientation lock |
| 1.3.5 | n/a — no personal-data autocomplete purposes |
| 1.4.1 | pass — selected chip is label + pressed, not colour alone |
| 1.4.3 | pass on text pairs above; accent-on-white dark is host-identical |
| 1.4.4 | pass — hug + scroll, no fixed glyph images |
| 1.4.5 | pass — text is text |
| 1.4.10 | pass — narrow tree stacks at 320 |
| 1.4.11 | asserted for control borders `--sep` + focus token; **measure live** |
| 1.4.12 | pass — no tight clipping in spec |
| 1.4.13 | pass — Prompt `?` uses `title` + name; dismiss by moving focus |
| 2.1.1 | pass — every control is keyboard |
| 2.1.2 | pass — Escape leaves Custom then window |
| 2.1.4 | n/a — no character shortcuts |
| 2.2.1 | n/a — no timed dialog |
| 2.2.2 | n/a — no auto-updating region past 5s |
| 2.3.1 | pass — no flash |
| 2.4.3 | pass — Name → Date → Time → Repeat → Project → Prompt → More → Save |
| 2.4.4 | n/a — no standalone links |
| 2.4.5 | n/a — not a multi-page site |
| 2.4.6 | pass — labels in copy table |
| 2.4.7 | pass — 3px accent mix focus |
| 2.4.11 | pass — body scrolls; head/foot flex none |
| 2.5.1–2.5.2 | pass — click/keyboard, action on release |
| 2.5.3 | pass — visible labels sit in names |
| 2.5.4 | n/a |
| 2.5.7 | n/a — no drag |
| 2.5.8 | pass — controls 28px; `?` 15px with adjacent label spacing |
| 3.1.1 | pass — document language from host |
| 3.2.1 / 3.2.2 | pass — changing Repeat does not close the window |
| 3.2.3 / 3.2.4 | pass — Cancel/Save match other Minion dialogs |
| 3.2.6 | n/a — no help widget |
| 3.3.1 / 3.3.3 | pass — footer names the field |
| 3.3.2 | pass — minutes helper and dates format before fail |
| 3.3.4 | n/a — Save is not a legal/financial commit |
| 3.3.7 | pass — edit round-trip prefills |
| 3.3.8 | n/a |
| 4.1.2 | pass — roles in accessible-name table |
| 4.1.3 | pass — project status, cmdState, #msg |
| 1.2.x | n/a — no media |
| not evaluated | live contrast, real tab order, SR announcement |

---

## Handoff

**Build from** this file + `/tmp/minion-sched-cal/mockup.html`. Do not replace `docs/DESIGN.md`. Do not copy Calendar branding.

**Coder.** Child window 720; first screen as ASCII simple; Repeat presets; Custom nested; More options well; map table; SC15 combobox; SC1 in the well. Amend SC16 in `docs/specs/minion-plugins.md` (architect or coder with spec ownership) so first-screen When matches this rec.

**Architect.** Named gaps: monthly/yearly, every-N days/weeks N≠1, series `until`/`count`, unused start date. No RRULE in this slice.

**QA.** Criteria for: default Does not repeat → `once`; Daily/Weekly/Weekdays/Custom/Trigger mappings; Custom nested does not spawn a third window; More options closed on create; simple Save still disabled.

Open questions (architect, not designer): whether `once` as the create default is acceptable for operators who still expect a nightly; whether a trigger should instead be a Repeat preset. This rec follows the operator’s Calendar list.

Deliberately unspecified: Custom visual weight of radios vs a unit `<select>` (radios are in the mockup because three exclusive kinds); animation ms; whether Done is the only way to commit Custom (it is).
