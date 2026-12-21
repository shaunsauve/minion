> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# New schedule as a centered window modal (T-SCHED-MODAL)

Designer. Isolation: none. Did not edit `tray/` or `docs/DESIGN.md`. Did not complete the claim.

**One task.** Name a daily run, pick a project, write the prompt, Save. Cadence exceptions, harness overrides, and SC1 stay the same object, not the same step.

**Supersedes chrome only.** First-screen content, copy, tokens, SC1, hug-then-grow, and Advanced-collapsed-first stay as `docs/research/scheduler-sheet.md` (`ef52768`) / SC16. This rec moves that form out of `#plpSlot` into a **centered card over the whole dashboard window** (sidebar dimmed), and spends the extra width on two columns, not on stretching the cramped stack.

**Why.** Today the sheet lives in the plugin `WebContentsView` sized to `#plpSlot`. It cannot be larger than Scheduler’s content pane. Operator (2026-12-20): the dialog is a modal and can be larger, laid out with more space.

---

## Settlement

| Question | Decision | Why |
|---|---|---|
| Chrome | Centered **card** over the **window**; backdrop covers sidebar + pane | The pane clip is the defect. Import drop-in (`radius 0 0 --r-box`, inset 12 in `#plpSlot`) stays for host Import/settings, not this form |
| Card size | Width **640**, max `window − 48`; height **hug** simple, grow when Advanced, max `window − 48` | Sized for the form. Not hug-to-pane (postage stamp). Not fill-to-window (cavern) |
| First screen | Name, Every day at + time, Project, Prompt, ▸ Advanced, Save | Unchanged from SC16 |
| Extra width | **When \| Project** on the first screen; **Agent \| Login** (and Permission \| Timeout) in the well | 2-col where it helps. Never 3-col |
| Extra height | Card pad **24**; Prompt min-height **96**; field gap **16** | Comfortable, not a stretched copy of the 16-pad column |
| Advanced | Native `details`/`summary`, closed first; When densifies in place | Unchanged |
| Footer | Save only (filled `--accent`). Cancel in the head | Unchanged |
| Simple Save | Disabled schedule | Unchanged |
| Copy / tokens | Unchanged | Do not invent strings or a second palette |
| Second window | Rejected | One dashboard window. Not `BrowserWindow`, not `window.confirm` |

Rejected: plugin-clipped sheet; stretched hug of the same column; fill-cavern; 3-col; first-screen Timing / Agent / SC1; Close / Create / Submit; overlay foot; a new palette; `--bad-bg`.

---

## Layout tree

Unit: CSS px on the dashboard. Tokens only: `--text --text-2 --surface --bg --sep --hover --accent --ok --bad --r-ctl --r-box --font`. 13px/18px system. Accent `#007aff` / `#0a84ff` dark. Spacing **4 / 8 / 12 / 16 / 24** (24 is host `--s6`, six steps of 4 — not a new token). Controls **28px**. Card pad **24**. Label→control **4**. Field gap **16**. Pair gap **16**. Chip gap **8**. Focus: 3px `color-mix(--accent 40%)`. `appearance: none` on card buttons and fields.

Window chrome in the mockup: **840** wide (range **720–900**). Live sidebar is **200**. Card **640** at both 720 and 900 (`720 − 48 = 672`, so 640 still fits). Below 688, width becomes `window − 48`.

```
layout: schedule-modal
direction: vertical
sizing: fill (the dashboard window)
narrow: 320 — When|Project and Agent|Login stack; card inset 12, width fill; body scrolls; foot never covers focus (2.4.11)
children:
  - region: window            # dashboard: sidebar 200 + pane fill
    children:
      - region: backdrop      # rgba(0,0,0,.18) over the whole window (sidebar + pane); click = Cancel
      - region: card          # --surface, centered, width 640 max(window − 48), radius --r-box all corners, shadow
        sizing: hug height (simple); grow when Advanced, max-height window − 48
        children:
          - region: card-head     # hug, flex: none
              title New schedule | Edit schedule
              Cancel              # ghost
          - region: card-body     # hug then flex 1 min-height 0 overflow-y auto; scroll-padding 12
              name                # full width
              pair                # 2-col When | Project (stack at 320)
                when              # simple: “Every day at” + time 07:30
                                  # advanced: Timing + Time in this cell; kind extras full width under the pair
                project           # one label; combobox; listbox in-flow; path hint or status
              prompt              # full width; min-height 96; ? on the label, name About Prompt
              advanced            # details/summary, closed first
                agent | login     # 2-col, never 3
                model
                permission mode | timeout
                show-command + status + enabled   # SC1, one beat
                command pre       # after Show command
          - region: card-foot     # hug, flex: none, border-top --sep
              Save                # only control; filled --accent
              #msg                # role=alert on error (e.g. Pick a project.)
```

**Height.** Simple hugs Name, the When|Project pair, Prompt, and the Advanced summary (`max-height: window − 48`). Body is `flex: none` while Advanced is closed so Prompt is not collapsed under a `flex: 1` basis of 0. Advanced grows; the **body** scrolls before the footer. Do not fill the window for four fields.

**When.** Opening Advanced upgrades the When cell in place (Timing + Time). Kind extras (weekday chips, dates, trigger) sit **full width under the pair**, still the When group — never a second When in the well. If the committed kind is not daily, the collapsed line stays true (“Every 60 minutes”, “On weekdays”) — never a time picker that would lie. Day chips are `.days` labels (Mon…Sun). `[hidden]{display:none!important}` on those blocks.

**Simple Save** writes a **disabled** schedule. Enable only after Show command (SC1), inside Advanced.

**Not a drop-in sheet.** Radius is `--r-box` on all four corners. The card is centered in the window, not pinned `top: 0; left/right/bottom: 12` inside `#plpSlot`.

---

## ASCII

### Simple (default) — window 840, card 640 hug

```
+-- window 840 -----------------------------------------------------------+
| #### backdrop rgba(0,0,0,.18) over sidebar + pane; click = Cancel  #### |
| +--sidebar 200--+-- pane ----------------------------------------------+|
| | Scheduler     |  Scheduler                    [ New schedule ]       ||
| | Usage         |  One prompt, one project, one harness. …             ||
| | (dimmed)      |  No schedules yet.                                   ||
| |               |                                                      ||
| |      +-- card 640, hug, radius --r-box, pad 24 ------------------+   ||
| |      | New schedule                                   [ Cancel ] |   ||
| |      |-----------------------------------------------------------|   ||
| |      | Name                                                      |   ||
| |      | [ Morning movers                                        ] |   ||
| |      |                                                           |   ||
| |      | When                         Project                      |   ||
| |      | Every day at  [ 07:30 ]      [ wikinaut                 ] |   ||
| |      |                              ~/src/wikinaut               |   ||
| |      |                                                           |   ||
| |      | Prompt  (?)                                               |   ||
| |      | [ movers                                                ] |   ||
| |      |                                                           |   ||
| |      | ▸ Advanced                                                |   ||
| |      |-----------------------------------------------------------|   ||
| |      |                                              [ Save ]     |   ||
| |      +-----------------------------------------------------------+   ||
+---------+--------------------------------------------------------------+
```

### Advanced expanded — same card, taller, body scrolls before foot

```
| New schedule                                   [ Cancel ] |
| Name  [ Morning movers                                  ] |
| When                         Project                      |
| Timing [ On weekdays v ]     [ wikinaut                 ] |
| Time   [ 07:30 ]             ~/src/wikinaut               |
| Mon Tue Wed Thu Fri Sat Sun                               |
| Prompt (?)  [ movers                                    ] |
| ▾ Advanced                                                |
| Agent [ claude v ]           Login [ default login v ]    |
| Model (optional) [                                      ] |
| Permission mode [ default v ]  Timeout [ 30 ]             |
| [ Show command ]  show the command to enable              |
| [ ] Enabled                                               |
| <pre> command   (after Show command)                      |
|                                              [ Save ]     |
```

Narrow (320 / inner ~296): Timing|Time and Agent|Login stack; When|Project stack. Listbox opens down in the body, never over the foot. Save stays in the foot. Cancel stays in the head.

720 window: card still 640 (24 gutter each side). 900 window: card still 640 (130 gutter). Do not grow the card to 900.

---

## Copy

Unchanged from `docs/research/scheduler-sheet.md`. Sentence case. Product words: schedule, project, agent, login. Do not invent.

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

Rejected: “Show the command first.”; “Command shown.” as a rewrite of **shown**; Close; Create; Submit; Repo / folder; Harness; a second **Project** or **Agent** heading.

**Long cases.** Name 60. Path ellipsis, `title` = full path. Prompt grows in the body, does not push Save off-screen. Mode warn wraps in the well. Save error is a footer `role=alert`, not a second button.

---

## Accessible names

Same names as the sheet rec. The dialog is the **card**, not the pane sheet.

| Control | Role | Name |
|---|---|---|
| Card | dialog, modal | New schedule / Edit schedule |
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

Keyboard: Cancel → Name → When → Project → (list) → Prompt → Advanced → (well) → Show command → Enabled → Save. Escape: list then card. Tab trapped in the card. Backdrop click = Cancel. Content behind (sidebar + list) is inert.

Enabled, while disabled, `aria-describedby` the status. Show command may set `aria-expanded` on the `<pre>`. Selected project option = `--hover` + leading mark (not colour alone, 1.4.1). Visible wrapping `<label>` so the visible word is in the name (2.5.3). Chevron on Advanced is decoration (`aria-hidden`).

---

## What this keeps / drops

**Kept from the sheet rec.** Simple When as a sentence; When densifies in place; collapsed When stays true; SC1 as one beat in the well; Save-only foot; simple Save = disabled; one Project label; Prompt on the first screen; native `details`/`summary`; listbox in body flow; `appearance: none`; Prompt `?` name **About Prompt**; dialog `role`/`aria-modal`/`aria-labelledby`; spacing 4/8/12/16; controls 28px; token focus ring; type: title 15/20/600, labels 13/18/600, hints 12/16 `--text-2`.

**Changed.** Overlay is the **window**, not `#plpSlot`. Card is **centered**, full `--r-box`, pad 24, width 640. First-screen **When | Project** 2-col. Prompt min-height 96. Pair gap 16.

**Dropped.** Import drop-in chrome for this form (inset 12, radius `0 0 --r-box`, hug-to-pane). Plugin-only paint that cannot cover the sidebar.

---

## Handoff

Visual: `/tmp/minion-sched-modal/mockup.html` (SIMPLE + ADVANCED). Spec is this file. Tokens already in `TOKENS_CSS` / host `:root` — do not add `--bad-bg` or a second palette. Do not replace `docs/DESIGN.md` (iceboxed console).

**Platform mapping (named, not performed).** Logical 4/8/12/16/24 → CSS px. Semantic colours → existing `--*` custom properties. **The plugin page cannot paint this:** `#plpSlot` is a `WebContentsView` over the pane only. Covering the sidebar requires **host-owned** backdrop + card (or a host portal the plugin fills). Architect amends page-api + SC14/SC16. Designer does not implement. Combobox stays SC15. SC1 remains: Enabled grey until the current draft’s command has been shown; changing Project / Agent / Prompt / When invalidates.

**Next.** Architect: overlay ownership (host vs plugin). `/coder` implements against this rec + amended SC14/SC16. `/qa` owns `A#`. Do not add scheduler engine features.

**Open (architect).** How the plugin form DOM reaches a host overlay (host paints chrome and asks the page for fields, vs a host-owned empty card the page fills). Visual result is this rec either way.

**Deliberately unspecified.** Exact weekday chip glyphs beyond Mon–Sun; permission-mode option set (keep live values); animation timings (host sheet already 180/140, reduced motion: no transform). Card enter may fade/scale instead of drop-from-top; reduced motion: no transform.

**Checks.** Structure: `/reviewer` against this file. Rendered look: perceptual channel after build, two widths (720 and 900, plus 320). Requirement: `/qa`.
