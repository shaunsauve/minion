# Handoff: New schedule / Edit schedule

**Source:** `docs/specs/minion-schedule-maker.md` only. Not a previous editor, not a historical rec. **T-SCHED-SCHEDJOBNEW** delta below is the layout source for Schedule… `#jobPick` (`editor.js` comments point here).

**One task:** name a run, say when it fires, pick a project, write the prompt, Save.

---

## Delta: T-SCHED-SCHEDJOBNEW — New job on Schedule… Job field

**Asked (operator 2026-12-22).** Schedule… Job select is existing-only (`live-ok`). Empty copy sends them to New job on the Jobs page. They want a way in this dialog to create a job, by jumping to New job.

**One task on this control:** attach a when to a job — pick an existing one, or leave this dialog and create the work in New job.

**Stub (2026-12-22).** Control chosen: labeled **New job** button on `#jobPick`, not an option in the Job select. Visible with jobs and without. Click closes Schedule… then opens New job. Full ASCII, copy, a11y, Do not: this section, completing next.

**Pick (rank).** Labeled **New job** beside the Job select (labeled-tool weight: words, hug, Cancel chrome). Not a “New job” option inside the native select — that option is not a job, and choosing it would change context on input (3.2.2). Calendar.app “create instead of pick” is a reference, not a template.

**Unit system:** logical units = CSS px at 1×. Type 13 / 18 from the plugin token sheet. No new tokens.

**Platform mapping (named, not coded):** one modal child OS window (`parent` + `modal`) via host `openDialog`. In-window: native labels, native disclosure, native date/time, native select. Stop.

---

## Tokens (existing only)

From `tray/plugins/protocol.mjs` `TOKENS_CSS`. No second palette.

| Token | Light | Dark | Role here |
|---|---|---|---|
| `--text` | `#1d1d1f` | `#f2f2f2` | Body, labels, primary Save fill |
| `--text-2` | `#6e6e73` | `#a1a1a6` | Hint, foot off-state, field border (1.4.11) |
| `--surface` | `#fff` | `#2a2a2a` | Window fill, Save label |
| `--bg` | `#ececec` | `#1e1e1e` | Unused in this window (muted on `--bg` light fails 1.4.3) |
| `--sep` | `rgba(0,0,0,.1)` | `rgba(255,255,255,.1)` | Foot rule only — **not** control bounds (1.25:1 / 1.36:1) |
| `--hover` | `rgba(0,0,0,.04)` | `rgba(255,255,255,.05)` | Field fill, chip idle, row hover |
| `--accent` | `#007aff` | `#0a84ff` | Focus ring only. **Not** 13px filled-button text |
| `--ok` | `#248a3d` | `#30d158` | Not 13px sentence text (light 4.40:1) |
| `--bad` | `#c62828` | `#ff7b72` | Error text |
| `--bad-bg` | `#fde7e7` | `#3d2222` | Error field fill |
| `--r-ctl` | 6 | 6 | Fields, chips, buttons |
| `--r-box` | 10 | 10 | Unused (no nested card) |
| `--font` | system UI | system UI | All type |

Type: 13 / 18. Headings 15 / 20, weight 600. No 13px `--accent` fill.

---

## Contrast (computed from those hexes)

| Pair | Light | Dark | 1.4.3 13px | 1.4.11 3:1 |
|---|---|---|---|---|
| `--text` on `--surface` | 16.83 | 12.82 | pass | pass |
| `--text-2` on `--surface` | 5.07 | 5.58 | pass | pass |
| `--surface` on `--text` (Save) | 16.83 | 12.82 | pass | pass |
| `--bad` on `--surface` | 5.62 | 5.69 | pass | pass |
| `--bad` on `--bad-bg` | 4.75 | 5.74 | pass | pass |
| `--accent` on `--surface` | 4.02 | 3.94 | **fail 13px** | pass |
| white/`--surface` on `--accent` | 4.02 | 3.94 | **fail 13px** | pass |
| `--ok` on `--surface` | 4.40 | 7.10 | **fail light 13px** | pass |
| `--text-2` on `--bg` | 4.29 | 6.48 | **fail light 13px** | — |
| `--sep` on `--surface` | 1.25 | 1.36 | n/a | **fail** — do not use as control edge |
| `--accent` ring on `--hover` fill | 3.68 | 3.36 | n/a | pass |

**Save:** fill `--text`, label `--surface`. Never `--accent` fill at 13px.

**Enabled on:** sentence uses `--text` (copy is the signal). `--ok` is not the 13px color.

---

## Layout tree

Preferred width hugs the simple form (~36ch of Prompt plus 16 padding each side). Height hugs first screen with More options closed. Body scrolls; head and foot do not. Foot never covers a field (`scroll-padding` 12). Window may sit outside the parent.

```
layout: schedule-maker
direction: vertical
sizing: hug
children:
  - region: chrome-title
    sizing: hug
    notes: OS title bar. String = New schedule | Edit schedule
  - region: head
    sizing: hug
    scroll: none
    children:
      - heading: same string as OS title, 15/20/600, --text
  - region: body
    sizing: fill
    scroll: vertical
    children:
      - region: identity
        direction: vertical
        children: [label Name, field Name fill]
      - region: when
        direction: vertical
        children:
          - row: Date hug + Time hug (one local clock)
          - field Repeat hug
          - hint --text-2
      - region: work
        direction: vertical
        children:
          - label Project + combobox fill
          - label Prompt + ? + textarea fill
      - region: more
        notes: native disclosure, closed on create
  - region: foot
    sizing: hug
    scroll: none
    children:
      - status --text-2 (off) or --text (on)
      - Cancel hug
      - Save hug (primary)
```

### Narrow (320)

```
layout: schedule-maker-320
direction: vertical
sizing: fill
notes: no two-axis scroll. Date then Time stack. Repeat still hug. Name/Project/Prompt fill. Foot wraps status above Cancel+Save. Custom chips wrap, stay 24×24.
```

### Hug rules

| Control | Width |
|---|---|
| Date, Time, Repeat, N, unit, Ends date, timeout, short selects | hug content |
| Name, Project, Prompt, command preview | fill the row |
| Cancel, Save, Done, weekday chips | hug, min 24×24 target |

---

## First-screen ASCII (create, More options closed)

```
+-- New schedule --------------------------------------+
| New schedule                                         |
+------------------------------------------------------+
| Name                                                 |
| [________________________________________________]   |
|                                                      |
| Date              Time                               |
| [2026-12-21]      [07:30]                            |
|                                                      |
| Repeat                                               |
| [Does not repeat ▼]                                  |
| First run 21 Dec 2026, 07:30                         |
|                                                      |
| Project                                              |
| [________________________________________________]   |
|                                                      |
| Prompt                                            ?  |
| [                                                ]   |
| [                                                ]   |
| [                                                ]   |
|                                                      |
| ▸ More options                                       |
+------------------------------------------------------+
| Saves turned off. It will not run yet.  Cancel  Save |
+------------------------------------------------------+
```

Fields on this screen, and only these: **Name, Date, Time, Repeat, Project, Prompt, More options, Cancel, Save**. No Agent, Login, Model, mode, timeout, Show command, Enabled.

---

## Custom nested layer (same window)

Not a third OS window. Repeat → Custom… replaces **body** with this layer. Head (New/Edit schedule) and the OS title stay. Foot of the parent is hidden while Custom is open; Custom carries Cancel | Done.

```
+-- New schedule --------------------------------------+
| New schedule                                         |
+------------------------------------------------------+
| Custom recurrence                                    |
|                                                      |
| Repeat every                                         |
| [1]  [week ▼]                                        |
|                                                      |
| Repeat on                                            |
| [S] [M] [T] [W] [T] [F] [S]                          |
|                                                      |
| Ends                                                 |
| (•) Never                                            |
| ( ) On     [date]                                    |
| ( ) After  [N] occurrences                           |
+------------------------------------------------------+
|                              Cancel            Done  |
+------------------------------------------------------+
```

**Structure** (Calendar Custom recurrence, not branding): Repeat every N + unit, Repeat on weekday chips, Ends Never / On / After. Minutes is Minion-only.

| Block | Show |
|---|---|
| Repeat every | always. N hug + unit hug: minutes · day · week · month · year |
| Repeat on | unit = week only. Seven chips S–S, Sunday first, ≥1 on |
| Ends | always on this layer. Never / On {date hug} / After {N hug} occurrences |
| Minutes helper | unit = minutes: **at least 15**. Parent Date/Time hide |

Open from Custom…: unit week, N 1, Repeat on = Date’s weekday, Ends Never.

**Cancel** restores Repeat as it was (and the clock fields). **Done** writes Repeat’s closed label and `when`, then returns to the first screen. Escape: project list first, then this layer, then the window.

---

## More options

Native disclosure. Closed on create. Open when editing a trigger. Opening does not change context.

Order inside, each labelled:

1. Agent (hug select)
2. Login (hug select)
3. Model (optional, hug)
4. Permission mode (hug). `bypassPermissions` shows: *this run can change any file and run any command without asking*
5. Timeout (minutes, hug, default 30, max 240)
6. Trigger source + event. Source (none) restores clock Repeat. Source set → `when.kind:"trigger"`, Repeat disabled, Date/Time hidden
7. **Show command** + status + **Enabled** (SC1, one beat)
8. Command preview (fill) after Show command

Unsupported CLIs: disabled, SC2 reason in text beside the control.

---

## Copy (spec Words table — do not invent)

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
| Unit | minutes · day · week · month · year |
| Ends | Never · On · After · occurrences |
| Minutes helper | at least 15 |
| Custom primary | Done |
| More options | More options |
| Show command | Show command |
| Enabled | Enabled |
| Foot, off | Saves turned off. It will not run yet. |
| Foot, on | Will run on schedule. |
| Empty projects | No matching project |
| Prompt help | accessible name **About Prompt** (visible `?`) |
| Mode warn | this run can change any file and run any command without asking |

**Not on screen:** Submit, OK, Advanced, Timing.

Prompt `?` body (spec first-screen note, not a new product word): every step of the run goes here.

**Repeat hint** (spec, not Words table): first run in local time; or **Runs only when you start it** when On a trigger.

**Closed Repeat after Custom Done:** Every {N} minutes · Daily · Every {N} days · Weekly on {days} · Every {N} weeks · Monthly / Every {N} months · Yearly / Every {N} years · plus “until {date}” or “N times” when Ends is not Never.

Load-only Repeat values (not in the create list): On these dates; On a trigger (from More options).

---

## Components

### Name

```
component: name
role: input
states: [empty, typing, 60 chars, error-empty, error-long, focused, disabled]
slots: [visible label Name, value]
interactions:
  - trigger: key
    effect: edit; >60 rejected or error-long
accessible_name: Name
```

Fill. Required. Create default empty.

### Date / Time

```
component: date
role: input
states: [default today, picked, hidden-trigger, hidden-minutes, error-missing, focused]
accessible_name: Date

component: time
role: input
states: [default 07:30, picked, hidden-trigger, hidden-minutes, error-missing, focused]
accessible_name: Time
```

Hug. Hidden when Repeat is On a trigger, or Custom unit is minutes. Local calendar. DST: 07:30 stays 07:30.

### Repeat

```
component: repeat
role: input
states: [closed, open, disabled-trigger, custom-selected, load-dates, focused]
slots: [label Repeat, closed value, list]
accessible_name: Repeat
```

Hug to the closed label. Create default: Does not repeat.

List (create): Does not repeat · Daily · Weekly on {weekday} · Every weekday · Custom…

Choosing Custom… opens the nested layer; Repeat stays on Custom… until Done or Cancel.

On a trigger: not in this list; disabled closed label **On a trigger**.

On these dates: load only.

### Project

```
component: project
role: input
states: [empty, typing, list-open, match, empty-list, selected, error-missing, focused]
slots: [label Project, name shown, id stored]
accessible_name: Project
```

Fill. Combobox, SC15 subsequence on name and path. Empty list: **No matching project**. Shows name, stores `projects.list()` id.

### Prompt

```
component: prompt
role: input
states: [empty, typing, long, error-missing, focused]
slots: [label Prompt, help ?, value]
accessible_name: Prompt
help_control_name: About Prompt
```

Fill. ~4 lines, grows then scrolls in-field. `?` is a control, not a tooltip-only.

### More options

```
component: more-options
role: interactive
states: [closed, open, open-trigger-edit, focused]
accessible_name: More options
```

Native disclosure. Does not submit. Does not jump focus into the first inner field (3.2.1).

### Save / Cancel / Done

```
component: save
role: interactive
states: [default, hover, focused, busy]
accessible_name: Save
notes: only primary. Simple Save writes enabled false.

component: cancel
role: interactive
states: [default, hover, focused]
accessible_name: Cancel
notes: discards. In Custom, restores Repeat.

component: done
role: interactive
states: [default, hover, focused, error-custom]
accessible_name: Done
```

Pointer: action on release (2.5.2). Busy: second press is not a second save.

### Weekday chips

```
component: weekday-chip
role: interactive
states: [off, on, focused, wrap-320]
accessible_name: Sunday … Saturday (visible S–S)
notes: 24×24 min. Color is not the only on-state — selected uses weight + --text fill + --surface letter, unselected --hover + --text.
```

### Ends

Three radios, names Never / On / After. On reveals date (hug). After reveals N (hug) + **occurrences**. Never hides both.

---

## Interaction

```
interaction: save-create
trigger: Save
feedback: busy on Save
result: schedule exists, enabled false, window closes
reduced_motion: no motion

interaction: open-custom
trigger: Repeat = Custom…
feedback: body replaced by Custom recurrence
result: nested layer; parent foot hidden
non_pointer: keyboard on Repeat list
reduced_motion: instant swap, no slide

interaction: custom-cancel
trigger: Cancel or Escape (after lists closed)
feedback: layer gone
result: Repeat restored as before Custom…

interaction: custom-done
trigger: Done
feedback: layer gone
result: Repeat closed label + when written; first screen

interaction: enable
trigger: Enabled on, only after Show command for current draft
feedback: foot = Will run on schedule.
result: invalidating any of name, when, project, prompt, agent, login, model, mode, timeout, trigger clears preview and Enabled
non_pointer: checkbox + Show command button

interaction: escape
trigger: Escape
result: close project list → else close Custom → else close window
```

No drag. No character-key shortcuts. No timeout on the form. No motion past 5s.

---

## States

### Create

Name empty. Date = today local. Time = 07:30. Repeat = Does not repeat. Project empty. Prompt empty. More options closed. Foot: **Saves turned off. It will not run yet.** Hint: first run from Date+Time.

### Edit clock

Window **Edit schedule**. Fields from reverse map (`once` → Does not repeat, `daily` plain → Daily, Mon–Fri → Every weekday, one weekday → Weekly on {day}, else Custom with fields filled, `dates` → On these dates). More options closed unless trigger. Enabled reflects the record; foot matches.

### Edit trigger

More options **open**. Source/Event filled. Repeat disabled, **On a trigger**. Date/Time hidden. Hint: **Runs only when you start it**.

### Custom

Nested layer as ASCII. Cancel restores. Done commits. Minutes: helper **at least 15**; Date/Time on the parent hide after Done.

### Error

Error in **text** on the field, `--bad` on `--surface` (or `--bad-bg` fill). Focus stays. Save does not close.

| Condition | Text (field name from spec) |
|---|---|
| Name empty | Name is required. |
| Name > 60 | Name must be 60 characters or fewer. |
| Date/Time required but empty | Date and time are required. |
| Project empty | Project is required. |
| Prompt empty | Prompt is required. |
| Minutes N < 15 | at least 15 |
| Repeat on none | Repeat on needs at least one day. |
| After N < 1 | occurrences must be at least 1. |

Empty projects list: **No matching project** (not an error on Save).

### 320 width

Vertical stack. Hug fields stay hug. Fill fields fill. Chips wrap. Foot stacks. No horizontal page scroll.

### 200% text

13 → 26, 18 → 36. Labels wrap. Hug fields grow with glyphs. Fill fields wrap. Head and foot still pinned; body scrolls. Nothing clipped. Save remains reachable.

---

## Repeat → storage (for the implementer)

From the spec; engine nextRun stays in SC16.

| Closed Repeat | `when` |
|---|---|
| Does not repeat | `{kind:"once", at}` Date+Time `YYYY-MM-DDTHH:MM` local |
| Daily | `{kind:"daily", time}` |
| Weekly on {weekday} | `{kind:"weekly", days:[that day], time}` weekday from Date |
| Every weekday | `{kind:"weekly", days:["mon","tue","wed","thu","fri"], time}` |
| Custom Done | unit table below |
| On these dates | load only; Custom Done replaces |
| On a trigger | from More options; not in Repeat list |

Custom unit → kind (no `unit` field):

| Unit | N | `when` |
|---|---|---|
| minutes | ≥15 | `{kind:"interval", everyMin:N}` |
| day | 1 | `{kind:"daily", time}` |
| day | N>1 | `{kind:"daily", time, every:N, from}` |
| week | 1 | `{kind:"weekly", days, time}` |
| week | N>1 | `{kind:"weekly", days, time, every:N, from}` |
| month | ≥1 | `{kind:"monthly", time, from, every:N}` (`every` omitted if 1) |
| year | ≥1 | `{kind:"yearly", time, from, every:N}` (`every` omitted if 1) |

`from` = first-screen Date. Required when `every`>1 and always for month/year.

Ends: Never = neither; On = `until:"YYYY-MM-DD"` inclusive; After = `count:N` ≥1. Never both. Not on `once` / `dates` / `trigger`.

---

## Accessibility (WCAG 2.2 AA)

| Criterion | Verdict |
|---|---|
| 1.1.1 | pass — `?` named About Prompt; chips named Sunday–Saturday; no images |
| 1.3.1 | pass — heading, labels, Ends radios grouped, Custom title |
| 1.3.4 | pass — no orientation lock |
| 1.3.5 | not evaluated — Name is schedule name, not personal-name autofill |
| 1.4.1 | pass — selected chip uses fill+weight; error uses text; Enabled uses label |
| 1.4.3 | pass **if** Save is `--text` fill / `--surface` text; `--accent` 13px fill **fails** — do not |
| 1.4.4 | pass at spec — 200% state above; measure on render |
| 1.4.5 | pass — no images of text |
| 1.4.10 | pass at spec — 320 tree; measure on render |
| 1.4.11 | pass if field/chip/button edges use `--text-2` (5.07 / 5.58) and focus uses `--accent` (3.68 / 3.36 on `--hover`). `--sep` as field border **fails** |
| 1.4.12 | pass at spec — wrapping labels, hug grows; measure on render |
| 1.4.13 | pass — Prompt help is a control, not hover-only |
| 2.1.1 | pass — every action has a key path (tab, list, space/enter, escape) |
| 2.1.2 | pass — Escape leaves Custom and the window |
| 2.1.4 | n/a — no character-key shortcuts |
| 2.2.1 | n/a — no timeout |
| 2.2.2 | n/a — nothing auto-updates past 5s |
| 2.3.1 | pass — no flash |
| 2.4.3 | pass — Name → Date → Time → Repeat → Project → Prompt → More options → (inner) → Cancel → Save. Custom: Repeat every → Repeat on → Ends → Cancel → Done |
| 2.4.4 | n/a — no standalone links |
| 2.4.5 | not evaluated — one dialog, not a site map |
| 2.4.6 | pass — labels from Words table |
| 2.4.7 | pass — `--accent` ring, 2px, offset 2 |
| 2.4.11 | pass — no sticky over focused fields; foot is below, body `scroll-padding` 12 |
| 2.5.1 | n/a — no path gesture |
| 2.5.2 | pass — activate on release |
| 2.5.3 | pass — visible label is in the accessible name |
| 2.5.4 | n/a |
| 2.5.7 | n/a — no drag |
| 2.5.8 | pass — 24×24 min (or spacing) on chips, Cancel, Save, Done, `?`, disclosure |
| 3.1.1 | pass — window lang from app |
| 3.2.1 / 3.2.2 | pass — focus/input do not swap windows; Custom is explicit Repeat choice |
| 3.2.3 / 3.2.4 | pass — Cancel/Save names match the product |
| 3.2.6 | n/a — no help widget on other screens in this rec |
| 3.3.1 | pass — errors name the field in text |
| 3.3.2 | pass — labels always visible; minutes helper before fail |
| 3.3.3 | pass — minutes helper is the suggestion |
| 3.3.4 | n/a — Save is not a legal/financial delete; Cancel discards |
| 3.3.7 | pass — Date weekday feeds Repeat on; not re-asked as text |
| 3.3.8 | n/a |
| 4.1.2 | pass — roles/names/states in component specs |
| 4.1.3 | pass — foot status and Show command result are status text |

Rendered contrast, real tab order, AT announcement: **not claimed** — perceptual channel after build.

---

## Decisions

1. **One column, when-block then work-block.** The task is linear. Date+Time share a row because they are one local clock; Repeat sits under them hugging so it is not a stretched “kind” wall.
2. **Custom replaces the body, same window.** Calendar structure (Repeat every / Repeat on / Ends) without Calendar chrome. Cancel restores, Done commits.
3. **Primary is inverted `--text` fill**, not `--accent`, because `--accent` at 13px fails 1.4.3 in both themes (4.02 / 3.94).
4. **Field edges `--text-2`**, not `--sep` (1.25:1).
5. **No `--bg` canvas** in this window so `--text-2` hints stay ≥4.5.
6. **More options stays a disclosure**, closed until trigger-edit, so harness is not the first step.

---

## Deliberately unspecified

- Exact pixel window size (hug the simple form).
- Native vs styled date picker internals (native is enough).
- Animation (none required; reduced motion = instant).
- List page, engine, SC16 nextRun, Monthly/Yearly first-screen presets, nth-weekday, Enable on simple Save.

---

## Open questions

None that block build. Who decides remaining engine edge cases: existing SC16, not this rec.

---

## What `/coder` builds

Replace the New/Edit form to match this rec. Do not copy a previous layout. Verify by reading this file against `docs/specs/minion-schedule-maker.md`: every first-screen field, hug vs fill, Custom nested, Words table, token pairs.

**Next check:** `/reviewer` against this rec; perceptual channel at 320 and preferred width, keyboard only, both themes.
