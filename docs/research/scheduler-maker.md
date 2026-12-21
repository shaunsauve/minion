> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# New schedule — design rec (from scratch)

**Date:** 2026-12-21  
**Sources:** `docs/specs/minion-schedule-maker.md` (canonical); Calendar Custom recurrence screenshot (structure, not branding); plugin tokens `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font` (names only). Historical `docs/research/scheduler-*.md` and the previous editor layout were not read.

**Unit system:** logical pixels, 1 = 1 CSS px at 1×. Semantic tokens only. No second palette.

---

## One task

Name a run, say when it fires, pick a project, write the prompt, Save.

Done, from their side: a named schedule exists. Simple Save writes it **turned off**. It will not run until they open More options, Show command, and turn Enabled on.

Everything on the first screen serves that task. Harness, trigger, command preview, and Enabled support it quietly behind More options.

---

## Evidence → implication

| Observation | Pattern | Implication |
|---|---|---|
| Operator: one create task is name / when / project / prompt / Save | First screen is the run, not the engine | Agent, login, model, mode, timeout, Show command, Enabled stay off this screen |
| Operator: field options must not sit in space much larger than they need | Short values hug | Date, time, Repeat, N, unit, timeout size to content. Name, Project, Prompt, command preview fill the row |
| Date, Time, Repeat belong together as “when” | One wrapping when-row | Share a row when they fit; wrap when they do not. Do not stretch them to fill |
| Calendar Custom: Repeat every / Repeat on / Ends / Cancel+Done | Nested recurrence, not a third window | Custom is a layer in this child window. Minutes is Minion-only |
| SC1: Enable only after Show command for the *current* draft | Preview is a beat, not a footer duty | Show command + status + Enabled live in More options as one beat |
| Simple Save is off | Create must not surprise-run | Foot states that. Enabled is not on the first screen |

---

## Tokens (existing only)

| Token | Light | Dark | Role here |
|---|---|---|---|
| `--text` | `#1d1d1f` | `#f2f2f2` | Body, labels, primary fill (Save / Done / selected chip) |
| `--text-2` | `#6e6e73` | `#a1a1a6` | Hints, paths, foot status, unselected chip letters |
| `--surface` | `#fff` | `#2a2a2a` | Window fill, control fill, inverted label on primary |
| `--bg` | `#ececec` | `#1e1e1e` | Not used inside this dialog (list page chrome) |
| `--sep` | `rgba(0,0,0,.1)` | `rgba(255,255,255,.1)` | Field border, foot rule |
| `--hover` | `rgba(0,0,0,.04)` | `rgba(255,255,255,.05)` | Control hover, unselected chip fill |
| `--accent` | `#007aff` | `#0a84ff` | Focus ring, selected radio, links — **not** 13px filled-button text |
| `--ok` | `#248a3d` | `#30d158` | Enabled-on / will-run status |
| `--bad` | `#c62828` | `#ff7b72` | Field error text |
| `--bad-bg` | `#fde7e7` | `#3d2222` | Error field wash |
| `--r-ctl` | 6 | 6 | Controls, chips |
| `--r-box` | 10 | 10 | Window corners |
| `--font` | system UI | system UI | 13 / 18 body; 15 / 20 window title (600) |

**Why primary is `--text` fill, not `--accent` fill.** `--accent` on `--surface` is ~3.9:1 light / ~3.8:1 dark — enough for 1.4.11 (non-text, 3:1) and for a focus ring, not for 13px button copy (1.4.3 wants 4.5:1). Inverted `--text` / `--surface` is ~17:1 light / ~12:1 dark. Accent stays the one signature: focus and selected radios.

**Contrast (computed from token hex, both themes):**

| Pair | Light | Dark | Bar |
|---|---|---|---|
| `--text` on `--surface` | ~17:1 | ~12:1 | 1.4.3 pass |
| `--text-2` on `--surface` | ~5.0:1 | ~5.4:1 | 1.4.3 pass |
| `--surface` on `--text` (primary label) | ~17:1 | ~12:1 | 1.4.3 pass |
| `--bad` on `--surface` | ~5.5:1 | ~4.6:1 | 1.4.3 pass |
| `--ok` on `--surface` | ~4.6:1 | ~8:1 | 1.4.3 pass |
| `--accent` on `--surface` | ~3.9:1 | ~3.8:1 | 1.4.11 pass; **not** body text |
| `--accent` ring 2px on `--surface` | ~3.9:1 | ~3.8:1 | 1.4.11 pass |

`--bad-bg` is a wash behind `--bad` text, not a text colour.

---

## Layout tree

Host: one modal child OS window (`openDialog` → this plugin’s `editor.html`). List stays in the app. One editor at a time; a second New/Edit focuses this window. May sit outside the parent.

Width: enough that **Date, Time, and a hugging Repeat** sit on one row in the default size. Height hugs the simple form. Body scrolls; head and foot do not. The foot never covers a field (2.4.11).

```
layout: new-schedule
direction: vertical
sizing: hug (height) / fill (width of the window)
children:
  - region: head
    sizing: hug
    direction: horizontal
    children:
      - heading: New schedule | Edit schedule   # fill, 15/20/600
      - control: Cancel                         # hug, text button
  - region: body
    sizing: fill
    scroll: vertical
    direction: vertical
    gap: field
    children:
      - field: Name          # fill row; label above
      - region: when-row     # wrap; see hug rules
        direction: horizontal
        children:
          - field: Date      # hug; hidden on trigger / minutes
          - field: Time      # hug; same hide
          - field: Repeat    # hug; closed list
        - hint: Repeat       # fill; under the row
      - field: Project       # fill row; combobox + listbox in flow
      - field: Prompt        # fill row; grows
      - disclosure: More options   # hug width, fill row
        children: (see More options)
  - region: foot
    sizing: hug
    direction: vertical
    children:
      - control: Save        # hug, trailing, only primary
      - status: save-hint    # fill, --text-2 (or --ok when Enabled)

narrow (320):
  head stays one row (title truncates; Cancel hug)
  when-row stacks Date, Time, Repeat (each still hug, not stretch-to-full unless the control itself is a fill field)
  Name, Project, Prompt, command preview still fill
  More options stacks its pairs
  foot: Save trailing; hint wraps under it
  no two-axis scroll (1.4.10)
```

### First screen (create, More options closed)

```
+----------------------------------------------------------+
| New schedule                                  [Cancel]   |
+----------------------------------------------------------+
| Name                                                     |
| [ ________________________________________________ ]     |
|                                                          |
| Date            Time           Repeat                    |
| [ 21 Dec 2026 ] [ 07:30 ]      [ Does not repeat ▾ ]     |
| Runs once on 21 Dec 2026 at 07:30.                       |
|                                                          |
| Project                                                  |
| [ ________________________________________________ ]     |
|                                                          |
| Prompt  (?)                                              |
| [                                                  ]     |
| [                                                  ]     |
|                                                          |
| ▸ More options                                           |
+----------------------------------------------------------+
|                              [ Save ]                    |
| Saves turned off. It will not run yet.                   |
+----------------------------------------------------------+
```

No Agent, Login, Model, mode, timeout, Show command, or Enabled on this screen.

### Hug rules

| Control | Sizing | Why |
|---|---|---|
| Date, Time | hug content (+ native stepper) | Short values. Do not grow with the window |
| Repeat | hug the **closed** label + chevron | Closed list, not a Timing wall. Long Custom labels wrap the when-row instead of stretching Date/Time |
| N (every, After, timeout) | hug 2–3 digits + stepper | A 40-wide number in a 200-wide box is empty theatre |
| Unit (minutes/day/week/month/year) | hug longest option + chevron | |
| Name, Project, Prompt, command `<pre>` | fill the row | These are the content |

When-row: Date, Time, Repeat in that order, wrapping as a group. Gap between them is one field-gap. They share a row when the window is wide enough for three hugs; Repeat drops first; at 320 all three stack.

### Custom nested (same window, not a third BrowserWindow)

Replaces the body+foot of this window. First-screen fields are not interactive underneath. Title becomes **Custom recurrence**. Cancel/Done are this layer’s foot — New schedule Save is gone until Done or Cancel.

```
layout: custom-recurrence
direction: vertical
children:
  - region: head
    heading: Custom recurrence
  - region: body
    scroll: vertical
    children:
      - block: Repeat every     # never hidden
          [N hug] [unit hug]
          helper: “at least 15” when unit is minutes
      - block: Repeat on        # hidden unless unit is week
          seven chips S–S, Sunday first, ≥1 selected
      - block: Ends             # clock series only; never hidden in Custom
          radio Never
          radio On  + date hug (enabled only when On)
          radio After + N hug + “occurrences” (enabled only when After)
  - region: foot
    [Cancel] [Done]             # Done is primary; both hug, trailing
```

Open from Repeat **Custom…**: unit **week**, N **1**, Repeat on = first-screen Date’s weekday, Ends **Never**.

**Cancel** restores Repeat as it was (including a previous Custom). **Done** writes Repeat’s closed label and `when`.

Minutes: N ≥ 15. Parent Date/Time hide; the interval is the clock. Ends still apply.

Inspiration (Calendar screenshot): labelled blocks, hugging N+unit, circular weekday chips, Ends as three radios with companion fields disabled until chosen, Cancel text + Done primary. Not Calendar colour, type, or copy.

### More options

Native disclosure, closed on create. Open when **editing a trigger**. Label **More options**. Opening does not change context (3.2.2).

Order, always this:

1. Agent (fill; unsupported CLIs disabled with the SC2 reason)
2. Login (fill)
3. Model (optional, fill)
4. Permission mode (hug)
5. Timeout (minutes, hug, default 30, max 240)
6. Trigger source + event. Source **(none)** restores clock Repeat. Source set → Repeat disabled, closed label **On a trigger**, Date/Time hidden, stored `when.kind:"trigger"`
7. **Show command** + status + **Enabled** (SC1, one beat)
8. Command `<pre>` after Show command (fill row)

`bypassPermissions` is offered only with: this run can change any file and run any command without asking.

Agent | Login may share a wrapping row of two fill fields. Model is never a third cell on that row.

---

## Copy (from the spec — do not invent)

Sentence case. Product words: schedule, project, agent, login.

| Element | String |
|---|---|
| Window (new / edit) | New schedule / Edit schedule |
| Cancel | Cancel |
| Save | Save |
| Name, Date, Time, Repeat, Project, Prompt | as named |
| Repeat options | Does not repeat · Daily · Weekly on {weekday} · Every weekday · Custom… |
| Repeat load-only | On these dates (existing `dates` records only) |
| Repeat when trigger | On a trigger (not in the closed list; set from Source) |
| Repeat hint (clock) | First run in local time, e.g. Runs 21 Dec 2026 at 07:30 · then daily |
| Repeat hint (trigger) | Runs only when you start it |
| Custom title | Custom recurrence |
| Repeat every / Repeat on / Ends | as named |
| Unit | minutes · day · week · month · year |
| Ends | Never · On · After · occurrences |
| Minutes helper | at least 15 |
| Custom Done | Done |
| More options | More options |
| Show command | Show command |
| Enabled | Enabled |
| Foot, Enabled off | Saves turned off. It will not run yet. |
| Foot, Enabled on | Will run on schedule. |
| Empty projects | No matching project |
| Prompt help control | accessible name **About Prompt** (visible `?`) |
| Mode warn | this run can change any file and run any command without asking |

**Closed Repeat after Custom Done:** Every {N} minutes · Daily · Every {N} days · Weekly on {days} · Every {N} weeks · Monthly / Every {N} months · Yearly / Every {N} years · plus “until {date}” or “N times” when Ends is not Never.

**Not on screen:** Submit, OK, Advanced, Timing, “Show the command first.”

---

## Components and states

### Window
- **role:** container (dialog)
- **states:** create (More options closed, Enabled off); edit clock; edit trigger (More options open, Repeat disabled); Custom layer; error (invalid field, Save no-op until fixed); long name (60 chars, extra discarded or blocked); many projects; 200% text; 320 width
- **accessible_name:** window title

### Cancel (head)
- **role:** interactive
- **states:** default, hover, focused
- **interactions:** click / Enter / Space → discard and close. Escape: close project listbox first, then Custom (as Cancel), then the window
- **accessible_name:** Cancel

### Save (foot, only primary)
- **role:** interactive
- **states:** default, hover, focused, disabled (required missing or Custom still open)
- **result:** write schedule. More options closed → `enabled: false`
- **accessible_name:** Save
- **visual:** fill `--text`, label `--surface`, radius `--r-ctl`, min 24×24

### Name
- **role:** input · required · max 60
- **states:** empty, filled, focused, error (empty on Save)
- **accessible_name:** Name (visible label)

### Date / Time
- **role:** input · local calendar (DST: 07:30 stays 07:30)
- **defaults (create):** today local, 07:30
- **states:** default, focused, hidden (Repeat is On a trigger, or Custom unit is minutes), error (missing when required)
- **sizing:** hug
- **accessible_name:** Date / Time

Required together unless trigger (or minutes, where both hide).

### Repeat
- **role:** input (closed list)
- **states:** default, open, focused, disabled (Source ≠ none → On a trigger)
- **options (create):** Does not repeat (default) · Daily · Weekly on {weekday from Date} · Every weekday · Custom…
- **load only:** On these dates — existing `dates` records. Custom Done replaces them. New Custom never writes `dates`
- **not in the list:** On a trigger
- **sizing:** hug closed label
- **accessible_name:** Repeat
- **hint:** `aria-describedby` the hint under the when-row

Changing Date updates “Weekly on {weekday}” if that option is selected.

### Project
- **role:** input (combobox, SC15)
- **shows** name; **stores** `projects.list()` id
- **states:** empty, filtering, list open, committed, no-match (`No matching project`, `role="status"`), focused, error (empty on Save)
- **sizing:** fill
- **accessible_name:** Project (one visible label, `for` the input)
- **a11y:** `aria-expanded`, `aria-controls`, `aria-activedescendant`; listbox in **body flow** (not overlaying Prompt)

### Prompt
- **role:** input · required · every step of the run
- **states:** empty, filled, focused, error, long text (scroll inside)
- **sizing:** fill, min ~4 lines, then grow
- **accessible_name:** Prompt
- **help:** `?` control, accessible name **About Prompt**

### Weekday chips (Custom)
- **role:** interactive (toggle group, ≥1 on)
- **states:** unselected (`--text-2` on `--hover`), selected (`--surface` on `--text`), focused, hover
- **letters:** S M T W T F S, Sunday first
- **accessible_name:** Sunday … Saturday (visible letter is in the name — 2.5.3)
- **target:** ≥24×24
- **non-pointer:** arrow between chips, Space toggles; cannot toggle the last selected off

### Ends radios
- **role:** input
- **states:** Never (default) / On / After; companion date and N **disabled** until their radio is on (Calendar pattern)
- **accessible_name:** Ends, with option names Never / On / After

### Show command + Enabled (one beat)
- **role:** interactive + input
- **states:** preview stale (Enabled disabled); preview current (Enabled available); Enabled on; Enabled off
- Invalidation: name, when, project, prompt, agent, login, model, mode, timeout, or trigger change
- **accessible_name:** Show command · Enabled
- Status: announced (4.1.3) when preview appears or Enable becomes available

### Save hint
- **role:** display / status
- Off: Saves turned off. It will not run yet.
- On: Will run on schedule. (`--ok`)
- Announced on change (4.1.3)

---

## Interaction model

```
interaction: save-simple
trigger: Save with More options closed
feedback: window closes
result: schedule written, enabled: false
```

```
interaction: sc1-enable
trigger: Show command, then Enabled
feedback: command <pre> appears; Enabled becomes available
result: enabled may be true; foot hint switches
reduced_motion: no motion required
```

```
interaction: open-custom
trigger: Repeat → Custom…
feedback: Custom layer fills this window
result: first screen inert; focus to Repeat every N
```

```
interaction: custom-done
trigger: Done
feedback: layer closes
result: Repeat closed label + when written; focus back to Repeat
```

```
interaction: custom-cancel
trigger: Cancel or Escape (listbox already closed)
feedback: layer closes
result: Repeat restored as before Custom; focus to Repeat
```

```
interaction: trigger-source
trigger: Source ≠ none
feedback: Repeat disabled, label On a trigger; Date/Time hidden
result: when.kind trigger
non-pointer: Source is a select, not a drag
```

No drag, no path gesture, no single-key shortcut. Pointer actions fire on release (2.5.2).

**Reduced motion:** honour `prefers-reduced-motion` — no enter/leave animation on the window or Custom layer (already in `TOKENS_CSS`). Not an AA criterion; recommended.

**Focus order:** Cancel → Name → Date → Time → Repeat → Project → Prompt → About Prompt → More options → (well, in listed order) → Save. Custom: Repeat every N → unit → Repeat on chips → Ends → Cancel → Done. Opening More options or Custom does not throw focus to the foot.

---

## Accessibility (WCAG 2.2 AA)

| Criterion | Verdict | Note |
|---|---|---|
| 1.1.1 | pass | `?` has a name; chips use letters not icons-only; decorative none |
| 1.3.1 | pass | One heading; labels; Repeat / Ends groups; listbox structure |
| 1.3.4 | pass | No orientation lock |
| 1.3.5 | n/a | No personal name/email/login-as-user fields in the autocomplete sense; Login is an agent account pick |
| 1.4.1 | pass | Selected chip is fill + letter, not colour alone; error is text |
| 1.4.3 | pass | Pairs in the token table. Accent is not 13px text |
| 1.4.4 | pass | Hug + wrap; 200% reflow is the narrow form |
| 1.4.5 | pass | Text is text |
| 1.4.10 | pass | Narrow tree, 320, vertical scroll only |
| 1.4.11 | pass | Borders `--sep` may be <3:1 — **focus ring is `--accent` 2px solid**, not the 40% mix, so the indicator meets 3:1 |
| 1.4.12 | pass | Labels above controls; no fixed control height that clips |
| 1.4.13 | pass | No hover-only content; project list is in flow |
| 2.1.1 | pass | Every action has a key path |
| 2.1.2 | pass | Escape peels listbox → Custom → window |
| 2.1.4 | n/a | No character-key shortcuts |
| 2.2.1 | n/a | No UI timeout |
| 2.2.2 | n/a | Nothing auto-plays |
| 2.3.1 | pass | No flash |
| 2.4.3 | pass | Task order above |
| 2.4.4 | n/a | No standalone links |
| 2.4.5 | n/a | Single dialog, not a site |
| 2.4.6 | pass | Labels as named |
| 2.4.7 | pass | Accent ring, 2px, offset 2, 3:1 |
| 2.4.11 | pass | Head/foot hug; body scrolls; foot does not cover fields; Custom foot same |
| 2.5.1 | n/a | No multipoint gesture |
| 2.5.2 | pass | Activation on release |
| 2.5.3 | pass | Visible label is in the accessible name |
| 2.5.4 | n/a | |
| 2.5.7 | n/a | No drag |
| 2.5.8 | pass | Controls and chips ≥24×24 (or spacing equivalent) |
| 3.1.1 | pass | Page language from the app |
| 3.2.1 / 3.2.2 | pass | Changing Repeat may hide Date/Time (same task, not a new context). Do not auto-submit |
| 3.2.6 | n/a | No help widget to place |
| 3.3.1 | pass | Error names the field in text |
| 3.3.2 | pass | Minutes helper **at least 15** before failure; timeout max 240 known up front |
| 3.3.3 | pass | Minutes <15: suggest 15 |
| 3.3.4 | n/a | Save is not a destructive legal/financial act; Cancel discards |
| 3.3.7 | pass | Date’s weekday seeds Repeat on; not re-asked as text |
| 3.3.8 | n/a | No auth puzzle |
| 4.1.2 | pass | Roles and names in component specs |
| 4.1.3 | pass | Save hint, no-match projects, SC1 status announced without moving focus |

Rendered contrast, real tab order, and what a screen reader announces are **not** claimed from this spec.

---

## Repeat → `when` (storage, not layout)

| Repeat | `when` |
|---|---|
| Does not repeat | `{kind:"once", at}` from Date+Time local `YYYY-MM-DDTHH:MM` |
| Daily | `{kind:"daily", time}` — Date is not a series start |
| Weekly on {weekday} | `{kind:"weekly", days:[that weekday], time}` |
| Every weekday | `{kind:"weekly", days:["mon","tue","wed","thu","fri"], time}` |
| Custom… | nested; tables below |
| On these dates | load only |
| On a trigger | from More options Source ≠ none |

**Custom storage** (no `unit` field; unit picks `kind`):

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

**Ends** (clock kinds only; never on `once` / `dates` / `trigger`; never both): Never → neither; On → `until:"YYYY-MM-DD"` inclusive; After N → `count:N` ≥ 1 series total (`occurred` on the schedule, reset when `when` changes).

`nextRun` is `when.mjs`. Exhausted until/count disables like `once`.

**Not in Custom:** trigger, “on these dates”, nth-weekday monthly, a third window.

---

## Not this

- Layout copied from a previous editor or `scheduler-*.md` rec
- Timing `<select>` of six engine kinds on the first screen
- Custom as three radios (minutes / weekly / dates)
- `coverWindow` / pane-clipped sheet
- Monthly/Yearly as first-screen Repeat presets
- nth-weekday monthly
- New `dates` from Custom
- Enable on simple Save
- Usage-plan alerts in `notify.jsonl`
- A second colour palette or `--accent` filled 13px buttons
- Agent / Show command / Enabled on the first screen

---

## Handoff

**Build:** the form in the scheduler child window, from this file + `docs/specs/minion-schedule-maker.md`. Engine, list, SC1–SC16 stay in `docs/specs/minion-plugins.md`.

**Platform mapping (named, not performed):** logical px → CSS px; tokens → `minion.host/tokens.css`; child window → host `openDialog`; combobox → SC15; Custom → nested layer in the same `BrowserWindow`.

**Open questions (who decides):**
- Prompt `?` body copy — not in the maker spec. Product (`/pm` or operator), not invented here.
- Unsupported-CLI SC2 string — already in minion-plugins.md; do not rewrite.

**Deliberately unspecified:** exact window chrome (OS title bar vs in-page heading — host already titles **New schedule** / **Edit schedule**; in-page heading may match). Native vs styled date/time pickers, as long as they hug and stay local. Animation beyond reduced-motion: none.

**Check:** `/reviewer` against this spec (structure, tokens, states). Perceptual channel for contrast, tab order, 320 and default widths, keyboard. `/qa` owns `A#` — do not write them here.

**Next:** `/coder` implements the editor from this rec. Designer does not edit `tray/`.
