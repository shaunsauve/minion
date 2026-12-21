> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# New schedule sheet — agreed layout (T-SCHED-SHEET)

Chair of A (IA), B (spacing / hierarchy), C (chrome / a11y). Isolation: none. Did not edit `tray/` or `docs/DESIGN.md`. Did not complete the claim.

**One task.** Name a daily run, pick a project, write the prompt, Save. Cadence exceptions, harness overrides, and SC1 (see the command before enable) are the same object, not the same step.

**Product (pm) settles ties.** Majority where the three already agreed; product where they did not.

---

## Settlement (majority + product)

| Question | A | B | C | Chair |
|---|---|---|---|---|
| First screen | Name, Every day at *time*, Project, Prompt, Save | Same spine, but six-kind Timing on create (dropped in vote) | Same as A | **A/C + product:** no six-kind Timing on first screen |
| When morph | Densifies in place | Same in vote | Same | Unanimous |
| Advanced control | Custom button | `details`/`summary` | `details`/`summary` | **B/C:** native disclosure |
| SC1 placement | Show command + status + Enabled in well | Show command in well; Enabled in foot | Round 1 in foot; vote moved both to well | **A + C vote + product:** together in Advanced, never first-screen footer |
| Footer | Save only | Enabled + Save | Vote: Save only | **Save only** (filled `--accent`). Cancel in the head |
| Simple Save | Disabled schedule | Same | Same | Unanimous |
| Sheet height | Hug four fields, grow when Advanced opens | Import fill (dropped cavern in vote) | Fill then vote hug-then-grow | **A/C + product:** hug-then-grow. Import *chrome*, not fill-cavern |
| Import chrome | Overlay `#plpSlot`, inset 12, radius `0 0 --r-box`, backdrop | Same | Same | Unanimous |
| Columns | 2-col max | 2-col max | 2-col max | Never 3-col (that was Agent-as-dots) |
| Listbox | In body (vote from C) | Absolute (rejected) | In-flow | **C:** body flow |
| Project labels | One | One | One | One. No `mp-bh` restating the field |
| Status copy | show the command to enable / shown | Invented “Show the command first.” / Command shown. | Vote: product pair | **Product:** do not invent “Show the command first.” |
| Prompt `?` name | Long instruction (fails 2.5.3) | Adopted C | **About Prompt** | **C:** visible word Prompt is in the name |
| Kickers Run/Command | No | Yes | Rejected | **A/C:** no extra section chrome |
| Closed-Advanced helper | None | None | Dropped own helper | None |

Rejected by all: second window; Close / Create / Submit; Repo / Harness; second **Project** heading; overlay foot; orange UA focus; a new palette.

---

## Layout tree

Tokens only: `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. 13px/18px system. Accent `#007aff` / `#0a84ff` dark. Spacing **4 / 8 / 12 / 16**. Controls **28px**. Sheet pad **16**. Label→control **4**. Field gap **16**. Pair gap **12**. Chip gap **8**. Focus: 3px `color-mix(--accent 40%)`. `appearance: none` on sheet buttons and fields (no Electron/macOS orange).

```
layout: schedule-sheet
direction: vertical
sizing: hug (simple); grow to max(pane − 12) when Advanced is open
narrow: 320 — Timing|Time and Agent|Login stack; sheet still drop-in; body scrolls; foot never covers focus (2.4.11)
children:
  - region: backdrop          # rgba(0,0,0,.18) over #plpSlot only; click = Cancel
  - region: sheet             # --surface, top 0, left/right/bottom inset 12, radius 0 0 --r-box, shadow
    children:
      - region: sheet-head    # hug, flex: none
          title New schedule | Edit schedule
          Cancel              # ghost
      - region: sheet-body    # hug then flex 1 min-height 0 overflow-y auto; scroll-padding 12
          name
          when                # simple: “Every day at” + time 07:30
                              # advanced: Timing + extras in this slot (never a second When in the well)
          project             # one label; combobox; listbox in-flow; path hint or status
          prompt              # ? on the label, name About Prompt
          advanced            # details/summary, closed first
            agent | login     # 2-col, never 3
            model
            permission mode | timeout
            show-command + status + enabled   # SC1, one beat
            command pre       # after Show command
      - region: sheet-foot    # hug, flex: none, border-top --sep
          Save                # only control; filled --accent
          #msg                # role=alert on error (e.g. Pick a project.)
```

**Height.** Simple hugs Name, When, Project, Prompt, and the Advanced summary (`bottom: auto`, `max-height: pane − 12`). `.mp-sheet:not(.grow) .mp-sheet-body` is `flex: none` so Prompt is not collapsed under a `flex: 1` basis of 0. Advanced grows; the **body** scrolls before the footer. Do not fill the pane for four fields — that parked the live footer on Agent.

**When.** Opening Advanced upgrades the When group in place. If the committed kind is not daily, the collapsed line stays true (“Every 60 minutes”, “On weekdays”) — never a time picker that would lie. `edit()` / `placeWhen()` hide `#whenAdvanced` and `#wDays` while Advanced is closed; `#whenSimple` (“Every day at” + time) stays. `[hidden]{display:none!important}` on those blocks so `.days{display:flex}` cannot paint weekday chips on create. Day chips are `.days` labels (Mon…Sun), not inline-block checkboxes.

**Simple Save** writes a **disabled** schedule. Enable only after Show command (SC1), inside Advanced.

---

## ASCII

### Simple (default)

```
+-- sidebar --+-- #plpSlot ------------------------------------------------+
| Scheduler   |  #### backdrop rgba(0,0,0,.18)  click = Cancel          ####|
| Usage       |  +-- sheet (hug) ----------------------------------------+|
|             |  | New schedule                               [ Cancel ] ||
|             |  |-------------------------------------------------------||
|             |  | Name                                                  ||
|             |  | [ Morning movers                                    ] ||
|             |  |                                                       ||
|             |  | When                                                  ||
|             |  | Every day at  [ 07:30 ]                               ||
|             |  |                                                       ||
|             |  | Project                                               ||
|             |  | [ wikinaut                                          ] ||
|             |  | ~/src/wikinaut                                        ||
|             |  |                                                       ||
|             |  | Prompt  (?)                                           ||
|             |  | [ movers                                            ] ||
|             |  |                                                       ||
|             |  | ▸ Advanced                                            ||
|             |  |-------------------------------------------------------||
|             |  |                                          [ Save ]     ||
|             |  +-------------------------------------------------------+|
+-------------+----------------------------------------------------------+
```

### Advanced expanded

```
| New schedule                               [ Cancel ] |
| Name  [ Morning movers                              ] |
| When                                                  |
| Timing [ Every day v ]     Time [ 07:30 ]             |
|   ↳ kind extras here (minutes / chips / dates / trigger)
| Project [ wikinaut ]  ~/src/wikinaut                  |
| Prompt (?)  [ movers                                ] |
| ▾ Advanced                                            |
| Agent [ claude v ]     Login [ default login v ]      |
| Model (optional) [                                  ] |
| Permission mode [ default v ]  Timeout [ 30 ]         |
| [ Show command ]  show the command to enable          |
| [ ] Enabled                                           |
| <pre> command   (after Show command)                  |
|                                          [ Save ]     |
```

Narrow (320 / inner ~420): Timing|Time and Agent|Login stack. Listbox opens down in the body, never over the foot. Save stays in the foot. Cancel stays in the head.

---

## Copy

Sentence case. Product words: schedule, project, agent, login. Do not invent.

| Element | String |
|---|---|
| Dialog title (new / edit) | New schedule / Edit schedule |
| Header secondary | Cancel |
| Primary | Save |
| Name | Name |
| When (simple visible) | Every day at |
| Time (accessible name) | Time |
| When (advanced group) | When |
| Timing | Timing |
| Timing options | Every N minutes; Every day; On weekdays; Once; On dates; On a trigger |
| Project | Project |
| Project list | Projects |
| Project placeholder | Filter by name or path |
| Project no-match | No project matches. |
| Project empty catalog | No projects registered. Add one in Projects, then come back. |
| Save with no project | Pick a project. |
| Prompt | Prompt |
| Prompt `?` visible | ? |
| Prompt `?` accessible name | About Prompt |
| Prompt `?` title | Name the skill to run. Minion appends a short instruction to write a JSON result file it can pick up. |
| Disclosure | Advanced |
| Agent | Agent |
| Login | Login |
| Model | Model (optional) |
| Mode | Permission mode |
| Timeout | Timeout (minutes, up to 240) |
| Mode warn | This run can change any file and run any command without asking. |
| Show command | Show command |
| Command not shown | show the command to enable |
| Command shown | shown |
| Enabled | Enabled |
| Saved | Saved. |
| List empty | No schedules yet. |

Rejected: “Show the command first.”; “Command shown.” as a rewrite of **shown**; “Save, then show the command to enable.”; “Hidden until shown.”; “Timing other than every day…” under closed Advanced; More options; Close; Create; Submit; Repo / folder; Harness; a second **Project** or **Agent** heading.

**Long cases.** Name 60. Path ellipsis, `title` = full path. Prompt grows in the body, does not push Save off-screen. Mode warn wraps in the well. Save error is a footer `role=alert`, not a second button.

---

## Accessible names

| Control | Role | Name |
|---|---|---|
| Sheet | dialog, modal | New schedule / Edit schedule |
| Cancel | button | Cancel |
| Name | textbox | Name |
| When (simple time) | textbox (time) | When Every day at |
| Timing | combobox (select) | Timing |
| Time | textbox (time) | Time |
| Project | combobox | Project |
| Project list | listbox | Projects |
| No matches | status | No project matches. |
| Empty catalog | status | No projects registered. Add one in Projects, then come back. |
| Prompt | textbox | Prompt |
| Prompt `?` | button | About Prompt |
| Advanced | disclosure | Advanced |
| Agent | combobox | Agent |
| Login | combobox | Login |
| Model | textbox | Model (optional) |
| Permission mode | combobox | Permission mode |
| Timeout | spinbutton | Timeout (minutes, up to 240) |
| Show command | button | Show command |
| Enabled | checkbox | Enabled |
| Save | button | Save |
| Save error | alert | (field + what to do) |

Keyboard: Cancel → Name → When → Project → (list) → Prompt → Advanced → (well) → Show command → Enabled → Save. Escape: list then sheet. Tab trapped in the sheet. Backdrop click = Cancel. Content behind is inert.

Enabled, while disabled, `aria-describedby` the status. Show command may set `aria-expanded` on the `<pre>`. Selected project option = `--hover` + leading mark (not colour alone, 1.4.1). Visible wrapping `<label>` so the visible word is in the name (2.5.3). Chevron on Advanced is decoration (`aria-hidden`).

---

## What came from A / B / C

**A (kept).** Simple When as a sentence; When densifies in place; collapsed When stays true; SC1 as one beat in the well; Save-only foot; simple Save = disabled; one Project label; hug-then-grow; Prompt on the first screen.

**B (kept).** Spacing 4/8/12/16; 2-col max, stack ~420 inner; controls 28px; body `flex:1; min-height:0; overflow-y; scroll-padding`; head/foot `flex:none`; weekday chips wrap 8px, 28×≥36; token focus ring; type: title 15/20/600, labels 13/18/600, hints 12/16 `--text-2`; Save the only filled `--accent` control.

**C (kept).** Import chrome (backdrop, inset 12, radius `0 0 --r-box`); native `details`/`summary`; listbox in body flow; `appearance: none`; Prompt `?` name **About Prompt**; dialog `role`/`aria-modal`/`aria-labelledby`; listbox name **Projects**; Show command ghost weight when it is visible.

**Dropped.** A’s custom Advanced button and inner `h3 Agent`. B’s first-screen Timing select, fill-cavern, absolute listbox, Enabled in the foot, Run/Command kickers, invented enable copy. C’s first-screen Show command + Enabled, fill-cavern, muted 12px labels, invented “Show the command first.”

---

## Handoff

Visual: `/tmp/minion-sched-final/mockup.html` (SIMPLE + ADVANCED). Spec is this file. Tokens already in `TOKENS_CSS` — do not add `--bad-bg` or a second palette.

**Platform mapping (named, not performed).** Logical 4/8/12/16 → CSS px on the plugin page. Semantic colours → existing `--*` custom properties. Sheet → plugin `.mp-backdrop` + `.mp-sheet` over `#plpSlot` (`docs/plugins/ui.md`). Combobox → SC15. SC1 remains: Enabled grey until the current draft’s command has been shown; changing Project / Agent / Prompt / When invalidates.

**Next.** `/coder` implements against this rec + SC14/SC15. `/qa` owns `A#`. Do not treat this rec as a replacement for `docs/DESIGN.md` (iceboxed console). Do not add scheduler engine features.

**Open (product already decided).** None of the three remaining disagreements — Enabled in the foot, fill-cavern, invented SC1 copy — survive this settlement.

**Deliberately unspecified.** Exact weekday chip glyphs beyond Mon–Sun; permission-mode option set (keep live values); animation timings (host sheet already 180/140, reduced motion: no transform).

**Checks.** Structure: `/reviewer` against this file. Rendered look: perceptual channel after build, two widths (plugin pane and 320). Requirement: `/qa`.
