> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# Custom recurrence — Calendar Custom nested in New schedule (T-SCHED-CUSTOM)

Designer. Isolation: none. Did not edit `tray/` or `docs/DESIGN.md`. Did not complete the claim.

**One task.** Finish Custom: set interval, weekdays if weekly, and when the series stops, then Done. Trigger, Save, and More options stay on the parent form.

**Supersedes T-SCHED-CAL Custom contents only.** First-screen Repeat presets, child window, More options, tokens, and Save stay as `docs/research/scheduler-calendar.md`. That rec’s Custom was three radios (Every N minutes / Weekly chips / On these dates) and named Ends as an engine gap. The operator lifted that fork.

**Reference (read 2026-12-20).** Operator screenshot of Google Calendar **Custom recurrence**:

`/Users/user/.grok/sessions/%2FUsers%2Fuser%2Fsrc%2Fminion/01a2876b-c691-7890-8517-e4e686753323/assets/image-ae55ebb0-2447-49ad-8572-02d5aa7db130.png`

Three blocks, top to bottom, then Cancel | Done:

1. **Repeat every** — number `1` + unit `week`
2. **Repeat on** — seven weekday chips (S–S), one selected
3. **Ends** — radios Never / On {date} / After {N} occurrences

This rec matches that *structure*. It does not copy Calendar branding, Material circles, or a second palette. Chrome is Minion tokens from T-SCHED-CAL / `TOKENS_CSS`. Architect (parallel) owns `when` fields.

---

## Question and method

**Question.** What does Custom look like when the operator’s Calendar screenshot is the reference, not the three-kind radio list?

**One task.** Commit Custom without leaving the New schedule window.

**Method.** Screenshot (above) + T-SCHED-CAL first screen + Minion tokens. Not a new six-kind Timing select. Not a third `BrowserWindow`.

---

## Settlement

| Question | Decision | Why |
|---|---|---|
| Chrome | Nested dialog over the existing New schedule child window | Screenshot + T-SCHED-CAL. Not a third BrowserWindow. |
| Title | **Custom recurrence** | Screenshot. Replaces “Custom repeat”. |
| Block 1 | Repeat every [N] [minutes \| day \| week \| month \| year] | Screenshot units + **minutes** (Minion-only, ≥15). |
| Block 2 | Repeat on chips — **only when unit is week** | Screenshot. Hide for minutes / day / month / year. |
| Block 3 | Ends: Never / On {date} / After {N} occurrences | Screenshot. Rec owns chrome; architect owns storage. |
| Footer | Cancel (ghost) \| Done (filled `--accent`) | Screenshot. Not Close / OK / Submit. |
| Minutes | Unit in the same dropdown; N ≥ 15; helper “at least 15” | Agents cannot run tighter. Only Minion extra vs Calendar. |
| Trigger | Not here | More options on the parent. |
| On these dates | Not in this dialog | Not in the screenshot. Architect: existing `dates` round-trip. |
| nth-weekday / “monthly on the 21st” | Not drawn | Beyond the screenshot. Month/year are interval + Ends only. |
| First-screen presets | Unchanged | Does not repeat / Daily / Weekly on {day} / Every weekday / Custom… |
| Tokens | Same as T-SCHED-CAL | No second palette. |

Rejected: three exclusive radios as the Custom spine; “On these dates” as a Custom kind; trigger in Custom; Monthly-on-the-nth-weekday extras; a third window; Close / Create / Submit; Calendar blue Material chips as a new look; rewriting `docs/DESIGN.md`.

---

## Layout tree

Unit: CSS px. Tokens only: `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. 13px/18px system. Accent `#007aff` / `#0a84ff` dark. Spacing **4 / 8 / 12 / 16 / 24**. Controls **28px**. Dialog pad **24**. Label→control **4**. Block gap **24**. Chip gap **8**. Focus: 3px `color-mix(--accent 40%)`. `appearance: none`.

The parent child window is unchanged (720, T-SCHED-CAL). Custom is a nested card over a dim of that window’s form. Click the dim = Cancel Custom, not Cancel window.

```
layout: custom-recurrence
direction: vertical
sizing: hug; max roughly parent body − 48
narrow: 320 — Repeat-every N and unit stack; Ends On date and After N wrap under their radio; body scrolls; Cancel|Done stay in the nested foot (2.4.11)
children:
  - region: dim                 # rgba(0,0,0,.18) over the form; click = Cancel Custom
  - region: dialog              # --surface, pad 24, radius --r-box, role=dialog
    children:
      - region: title           # hug
          Custom recurrence
      - region: body            # hug then overflow-y auto; scroll-padding 12
          block: repeat-every   # label Repeat every; N spinbutton; unit select
          block: repeat-on      # label Repeat on; seven chips; hidden unless unit=week
          block: ends           # label Ends; three radios
            never
            on + date           # date enabled only when On is selected
            after + N + occurrences  # spinbutton enabled only when After is selected
      - region: foot            # hug, flex: none; no border required (screenshot has none)
          Cancel                # ghost / text --accent
          Done                  # filled --accent
```

**Repeat every.** N is an integer spinbutton. Unit is a closed select, not a second radio list.

| Unit | N default | N min | Repeat on |
|---|---|---|---|
| minutes | 60 | 15 | hidden |
| day | 1 | 1 | hidden |
| week | 1 | 1 | shown |
| month | 1 | 1 | hidden |
| year | 1 | 1 | hidden |

Open from first-screen **Custom…** with unit **week**, N **1**, Repeat on = the parent Date’s weekday, Ends **Never** — the screenshot’s rest state.

**Repeat on.** Seven chips, Sunday first, visible letters **S M T W T F S**, accessible names Sunday…Saturday. Selected = filled `--accent`, white letter, `aria-pressed=true`. Unselected = `--sep` ring, `--text-2` letter. At least one day required while the block is shown. Changing unit away from week hides the chips but keeps their last selection in memory for if the operator returns to week before Done.

**Ends.** One radio group. Unselected companion fields are visible and disabled (screenshot: On date and After N are gray while Never is on). Selecting On enables the date; selecting After enables the count. Default Never. On date default = parent Date, or today if Date is empty. After N default **13**, min **1**.

**Done** commits to the parent Repeat closed label and closes Custom. **Cancel** restores the Repeat value from before Custom opened.

---

## ASCII

Nested over the same 720 child window. Form behind is dimmed.

```
+-- Custom recurrence ----------------------------------------+
| Custom recurrence                                           |
|                                                             |
| Repeat every                                                |
|               [ 1  ^]  [ week            v ]                |
|                                                             |
| Repeat on                          # only when unit = week  |
| [S] [M] [T] [W] [T] [F] [S]                                 |
|                                                             |
| Ends                                                        |
| (•) Never                                                   |
| ( ) On      [ 2026-12-21          ]                         |
| ( ) After   [ 13  ^]  occurrences                           |
|                                                             |
|                              [ Cancel ]  [ Done ]           |
+-------------------------------------------------------------+
```

Unit = minutes (Repeat on gone; helper under N):

```
| Repeat every                                                |
|               [ 60 ^]  [ minutes         v ]                |
| at least 15                                                 |
| Ends                                                        |
| (•) Never                                                   |
```

Unit = day / month / year: same as minutes (no Repeat on, no “at least 15”).

Narrow (~320): N stacks over unit; On date and After N wrap under their radio; Cancel | Done stay in the nested foot, still one row if they fit, else Done under Cancel.

After Done, parent Repeat closed label is the summary (see Copy). Parent Time stays for day / week / month / year; hides for minutes (clock is the interval, not a time of day).

---

## Copy

Sentence case. Product words: schedule, project. **Custom recurrence**, Repeat every, Repeat on, Ends, Never, On, After, Cancel, Done are Calendar words from the screenshot.

| Element | String |
|---|---|
| Nested title | Custom recurrence |
| Repeat every | Repeat every |
| Unit minutes | minutes |
| Unit day | day |
| Unit week | week |
| Unit month | month |
| Unit year | year |
| Minutes helper | at least 15 |
| Repeat on | Repeat on |
| Chip letters | S, M, T, W, T, F, S |
| Chip names | Sunday, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday |
| Ends | Ends |
| Ends never | Never |
| Ends on | On |
| Ends after | After |
| After unit | occurrences |
| Nested secondary | Cancel |
| Nested primary | Done |
| Minutes too small | Use at least 15 minutes. |
| No weekday | Pick at least one day. |
| Ends on, no date | Pick an end date. |
| Ends after, N < 1 | Use at least 1 occurrence. |

**Closed Repeat summaries** (parent combobox, after Done):

| Case | Label |
|---|---|
| N minutes | Every {N} minutes |
| 1 day | Daily |
| N days, N≠1 | Every {N} days |
| 1 week, one day | Weekly on {weekday} |
| 1 week, several days | Weekly on {days} |
| N weeks, N≠1 | Every {N} weeks on {days} |
| 1 month | Monthly |
| N months | Every {N} months |
| 1 year | Yearly |
| N years | Every {N} years |
| + Ends On | … until {date} |
| + Ends After | …, {N} times |
| Ends Never | (no suffix) |

If a Done Custom equals a first-screen preset (Daily; Weekly on {one day}; Every weekday = Mon–Fri, N=1 week), Repeat may snap to that preset label. Custom… stays selected when N≠1, when weekdays are a non-preset set, when unit is minutes/month/year, or when Ends is not Never.

Rejected: Custom repeat; Timing; Close; OK; Submit; “On these dates”; Repeat every N minutes as a radio beside Weekly.

**Long cases.** Unit select is the longest word **minutes**. Chip row wraps. Ends On date does not overflow the radio row — wrap under at 320. After “occurrences” stays beside N; wrap the whole After row if needed. Summary ellipsis on the parent Repeat closed control; `title` = full summary.

---

## States

| Region | States |
|---|---|
| Dialog | closed, open, error (Done blocked, focus first invalid) |
| Repeat every N | default, hover, focus, disabled (never — always live while open) |
| Unit | default, open, focus |
| Repeat on | hidden (unit ≠ week); shown; one-or-more pressed; error none pressed |
| Chip | unselected, selected, hover, focus |
| Ends radios | Never selected (companions disabled); On selected (date live, After disabled); After selected (N live, date disabled) |
| Date / After N | enabled, disabled, focus, error |
| Cancel | default, hover, focus |
| Done | default, hover, focus, blocked (error on Done) |

Empty: not applicable — Custom always opens with week / Date’s weekday / Never. Loading: none. Edit: open Custom with the stored unit, N, chips, Ends.

---

## Accessible names

| Control | Role | Name |
|---|---|---|
| Nested dialog | dialog | Custom recurrence |
| Repeat every N | spinbutton | Repeat every |
| Unit | combobox | Repeat every unit |
| Repeat on | group | Repeat on |
| Chip Sunday…Saturday | button, aria-pressed | Sunday … Saturday |
| Ends | radiogroup | Ends |
| Never | radio | Never |
| On | radio | On |
| End date | textbox (date) | On |
| After | radio | After |
| After N | spinbutton | After |
| Cancel | button | Cancel |
| Done | button | Done |
| Minutes helper | (not a name; describedby on N when unit=minutes) | |
| Done error | alert | (field + what to do) |

Visible label sits in each name (2.5.3). After N’s visible “occurrences” is the value’s unit, not a second name — name is **After**. Chips are buttons `aria-pressed`, not a drag. No pointer-only path.

---

## Contrast (tokens, both themes)

Same pairs as T-SCHED-CAL. No new colours.

| Pair | Light | Dark | 1.4.3 / 1.4.11 |
|---|---|---|---|
| `--text` on `--surface` | ≈ 16.6:1 | ≈ 13.4:1 | pass body |
| `--text-2` on `--surface` | ≈ 5.0:1 | ≈ 6.3:1 | pass body |
| Done `#fff` on `--accent` | ≈ 4.6:1 / dark ≈ 3.9:1 | same as host primary | keep 13px/600; do not invent a new accent |
| Selected chip white on `--accent` | same as Done | same | pass as host chips |
| Disabled On/After fields | `--text-2` on `--hover` or disabled wash | — | not the only Ends signal: radio + label stay live |

---

## Interactions

```
interaction: open-custom
trigger: Repeat = Custom…, or edit of a Custom-backed when
feedback: dim + nested dialog; focus Repeat every N
result: defaults as Settlement (week / Date’s weekday / Never) or stored values
reduced_motion: appear, no fade

interaction: change-unit
trigger: unit select
feedback: Repeat on shows iff week; minutes helper shows iff minutes
result: N clamped to that unit’s min (minutes → max(N, 15))
non-pointer: select

interaction: toggle-day
trigger: chip click / Space
feedback: aria-pressed flips; selected fill `--accent`
result: at least one day; last chip off is ignored (stay pressed) or error on Done
non-pointer: tab + Space; no drag

interaction: pick-ends
trigger: Never / On / After
feedback: companion fields enable/disable; values kept
result: one Ends value
non-pointer: arrow keys in the radiogroup

interaction: custom-done
trigger: Done
feedback: close nested; Repeat shows summary; or #msg on the nested dialog
result: parent Time hidden iff unit = minutes
non-pointer: Enter on Done

interaction: custom-cancel
trigger: Cancel, Escape, or click dim
feedback: nested closes; Repeat restored
result: no when change
```

Tab cycles inside Custom while it is open (2.1.2). Escape: Custom first, then parent listboxes, then the window. Dim click cancels Custom only.

---

## WCAG 2.2 AA (design-time)

| Criterion | Verdict |
|---|---|
| 1.1.1 | pass — no informative images |
| 1.3.1 | pass — Repeat every / Repeat on group / Ends radiogroup |
| 1.3.4 | pass |
| 1.3.5 | n/a |
| 1.4.1 | pass — selected chip is letter + pressed, not colour alone |
| 1.4.3 | pass on text pairs; accent-on-white dark is host-identical |
| 1.4.4 | pass — hug + scroll |
| 1.4.5 | pass |
| 1.4.10 | pass — narrow tree at 320 |
| 1.4.11 | asserted for `--sep` + focus token; **measure live** |
| 1.4.12 | pass |
| 1.4.13 | n/a — no hover content |
| 2.1.1 | pass |
| 2.1.2 | pass — Escape leaves Custom then window |
| 2.1.4 | n/a |
| 2.2.1 / 2.2.2 | n/a |
| 2.3.1 | pass |
| 2.4.3 | pass — Repeat every → unit → chips (if shown) → Ends → Cancel → Done |
| 2.4.4 / 2.4.5 | n/a |
| 2.4.6 | pass — labels in copy table |
| 2.4.7 | pass — 3px accent mix |
| 2.4.11 | pass — nested foot flex none; body scrolls |
| 2.5.1–2.5.2 | pass |
| 2.5.3 | pass — visible labels sit in names |
| 2.5.4 | n/a |
| 2.5.7 | n/a — no drag |
| 2.5.8 | pass — 28px controls; chips 28 |
| 3.1.1 | pass — host language |
| 3.2.1 / 3.2.2 | pass — unit change does not close the window |
| 3.2.3 / 3.2.4 | pass — Cancel/Done match Calendar words the operator asked for |
| 3.2.6 | n/a |
| 3.3.1 / 3.3.3 | pass — nested alert names the field |
| 3.3.2 | pass — minutes helper and Ends companions before fail |
| 3.3.4 | n/a |
| 3.3.7 | pass — edit prefills Custom |
| 3.3.8 | n/a |
| 4.1.2 | pass — roles in accessible-name table |
| 4.1.3 | pass — Done error alert |
| 1.2.x | n/a |
| not evaluated | live contrast, real tab order, SR announcement |

---

## Handoff

**Build from** this file. Parent chrome from `docs/research/scheduler-calendar.md`. Do not replace `docs/DESIGN.md`. Do not copy Calendar branding.

**Coder (chrome).** Nested dialog in the existing child window; title Custom recurrence; three blocks; minutes in the unit list; hide Repeat on unless week; Ends radios with disabled companions; Cancel | Done; summaries on the parent Repeat; first-screen presets unchanged; trigger stays in More options.

**Architect (`when` fields).** Rec does not invent storage. Needed to match Done: every N of {minutes≥15, day, week, month, year}; weekly `days` when unit is week; Ends never / until date / count. No RRULE required if those fields exist. `dates` kind is not in this dialog — say whether edit of existing `dates` still opens a different Custom, or that kind leaves the UI.

**QA.** Criteria for: Custom is not a third window; three blocks present; Repeat on hidden unless week; minutes ≥15; Ends Never / On / After; Cancel restores; Done writes the summary; presets still on the first screen.

Open questions (architect, not designer): how `until` / `count` / every-N-days / month / year land in `when.mjs`; what happens to existing `dates` schedules.

Deliberately unspecified: animation ms; whether Repeat every uses a native number+select or a custom stepper (both 28px, both named); nth-weekday monthly; time zone.

**Check.** Structure / tokens / states: `/reviewer` against this rec. Look and behave: perceptual channel after paint. Requirement: `/qa` writes `A#` — designer does not.
