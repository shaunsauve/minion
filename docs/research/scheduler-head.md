> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# Scheduler title row (T-SCHED-LAYOUT)

**Asked (operator, 2026-12-18).** *"There should not be two identical headers in the Scheduler section, use ui designer to suggest how to lay it out, trying to keep with the guidelines of other sections."*

**One task.** Open Scheduler and see one heading, create a schedule from that row, open settings from that row.

**Not this rec.** Do not reopen T-SCHED-HEAD as if the hide never landed. Git already hides host `#plpTitle` when `"header": "own"` even if `prefs: true` (A256–A257). Live tray in the screenshot is still 17 Dec 23:18, so both rows still paint. This rec is the layout of the *remaining* row so it matches Usage / Activity / Agents. Do not implement HTML/CSS here. Do not replace `docs/DESIGN.md` (iceboxed console). Sheet contents, editor, history, T-SCHED-AGENT, and empty-table copy stay.

**Evidence.** Operator screenshot 2026-12-18 (live Scheduler, window chrome still titled Accounts). Compared to Usage (`tray/app.html` `.pagehead`), Activity (`tray/plugins/agents/activity.html` `"header": "own"` + `.mp-head`), Agents list (host `#plpTitle` only). Tokens: `tray/plugins/protocol.mjs` `TOKENS_CSS` / `docs/plugins/ui.md` / `docs/specs/minion-plugins.md` P10. No second token system.

---

## 1. Critique of the live screenshot

Channel: rendered, one width (operator crop of the dashboard window). Not a two-width review; keyboard and contrast not measured.

### 1 — [Hierarchy] Two identical Scheduler headings and two cogs

Where:    host `#plpTitle` stacked over plugin `.mp-head`  
Channel:  rendered @ dashboard (~900 CSS px crop)  
Severity: **HIGH**  
What I see:    Two rows, each clock-icon + **Scheduler**. Upper row ends in a cog. Lower row has **New schedule** then a second cog. Then the lede, then the empty table card.  
Why it matters: The one task (create a schedule / open this topic's settings) is not obvious in a second. Two h1s and two cogs look like two products stacked. VoiceOver would hear "Scheduler" twice. Clicking the upper cog vs the lower cog is a guess.  
Case for keeping it: none reasonable — T-SCHED-HEAD already named this defect. The live paint is the 17 Dec tray, not a new product choice.  
Fix:      One title row. Host `#plpTitle` hidden (`ownHeader`). Page `.mp-head` is the only heading. One cog. **New schedule** stays on that row.

### 2 — [Task clarity] Primary action is buried between a duplicate heading and a duplicate cog

Where:    lower title row, **New schedule**  
Channel:  rendered  
Severity: **MEDIUM**  
What I see:    **New schedule** sits on the second of two identical heads, not on a unique title row like Usage's range or Activity's range.  
Why it matters: The empty table does not invite action; the only create control competes with a second heading. Once the duplicate head is gone this drops: the button is the loudest control on the remaining row.  
Case for keeping the button where it is: that is already the right *slot* (tools on the title row). The defect is the extra row, not the button.  
Fix:      Keep **New schedule** as the primary control on the one title row, left of the cog. Do not move it into the empty card. Do not put it on a host heading.

### 3 — [System consistency] Scheduler page inset and cog size are a second chrome

Where:    `tray/plugins/scheduler/page.css` `.mp-page { padding: 16px 16px 20px }` and `.mp-cog` 26×26  
Channel:  spec (read; not pixel-measured on a restarted tray)  
Severity: **MEDIUM**  
What I see:    Host plugin pane already sits in `.content { padding: var(--s5) }` (20). Activity uses `body.mp-page` tokens (`padding: 0 0 20px`, `gap: 16`). Scheduler adds another 16 inset. Host `.plcog` is 28×28, svg 17 (Skills/Projects cluster, A227–A228). Scheduler's page cog is 26×26.  
Why it matters: After the host heading is hidden, extra page padding sits the Scheduler h1 lower and inward than Usage/Activity. A smaller cog is a one-off.  
Case for keeping extra padding: it was compensating for sitting *under* a host heading. That compensation is wrong once the host row is gone.  
Fix:      Use `body.mp-page` from `tokens.css` only. Match cog to host `.plcog` (28×28, svg 17). Do not invent spacing.

### 4 — [Copy / platform] Window title still says Accounts

Where:    macOS title bar in the screenshot  
Channel:  rendered  
Severity: **LOW**  
What I see:    Window title **Accounts** while the sidebar topic is Scheduler. Crop also shows another app's title fragment (`fox )`) overlapping the right of the bar — that is not Minion.  
Why it matters: The window name disagrees with the selected topic. Usage/Activity/Agents are not this rec.  
Case for keeping it: Electron may pin the window name to the first pane; out of T-SCHED-LAYOUT.  
Fix:      Out of this task. Flag for a later window-title pass if the operator wants the title to follow the topic.

### 5 — [Copy] Lede is a second heading in weight, not in type

Where:    `.mp-sub` under the stacked h1s  
Channel:  rendered  
Severity: **LOW**  
What I see:    "One prompt, one project, one harness. Extra steps belong in the skill the prompt names." sits as a full-width muted paragraph. `docs/plugins/ui.md` prefers notes behind **?**.  
Why it matters: After one h1, this lede is useful constraint copy for an empty first-run. Folding it into **?** would hide the rule that belongs on an empty list.  
Case for keeping it: operator constraint — keep the blurb. Empty "No schedules yet." stays.  
Fix:      Keep the lede as `.mp-sub` (token type 12 / `--text-2`). Do not promote it to a second h1. Do not move it into **?** in this pass.

**Population.** One empty Scheduler state, one width, light appearance. Not judged: populated table, editor open, settings sheet, dark, 320px reflow, keyboard, contrast math on the live pixels. Ranked 1 HIGH / 2 MEDIUM / 2 LOW.

---

## 2. Pattern pick and layout

**Follow Activity own-header, not Agents host-header.**

| Screen | Who draws the title | Tools on that row | Why |
|---|---|---|---|
| Usage | Host `.pagehead` | Range switch | Built-in pane; no plugin view |
| Activity | Page `.mp-head` (`"header": "own"`) | Range + cog | Page-owned tools must sit beside the h1 |
| Agents list | Host `#plpTitle` only | Cog (host) | List has no page-owned title-row action; plugin has no second h1 |
| Scheduler | **Page `.mp-head` (`"header": "own"`)** | **New schedule** + cog | Same reason as Activity: the primary action is a page control. Host heading cannot host **New schedule** without splitting a page action onto the host (T-SCHED-HEAD rejected that). |

Agents host-header is the wrong match: that list has no **New …** on the title. Lifting **New schedule** onto `#plpTitle` would be a second API for one button.

### Layout tree (empty list)

Unit system: tray tokens (`--s1` 4 … `--s6` 24; plugin `tokens.css` uses the same 16/20 gaps as `--s4`/`--s5`). Colours from `tokens.css`: `--text`, `--text-2`, `--bg`, `--surface`, `--sep`, `--accent`, `--r-box`, `--r-ctl`, `--font`.

```
layout: scheduler-dashboard
direction: vertical
sizing: fill
scroll: vertical (body.mp-page; list card may scroll inside the slot — P10)
children:
  - region: title-row          # .mp-head — the only heading
    sizing: hug
    direction: horizontal
    children:
      - region: heading        # hug; h1 20/26/600 --text
        children:
          - icon               # .mp-ico 28×28, radius 7, topic colour, decorative (alt="")
          - text               # "Scheduler"
      - region: tools          # .mp-tools hug; gap --s2 (8)
        children:
          - new-schedule       # primary action; .btn height 24, padding 0 12, --r-ctl
          - settings-cog       # last; 28×28, svg 17; hidden until prefs exist
  - region: lede               # .mp-sub hug; 12/--text-2; tokens margin-top -10
    sizing: hug
  - region: list-card          # .mp-box fill; --surface, hairline --sep, --r-box, pad 10 12
    sizing: fill
    scroll: vertical when rows exceed the slot
    children:
      - table-head             # Name When Project Agent Next Last [row actions]
      - empty                  # "No schedules yet." --text-2
```

**Narrow form (320 CSS px equivalent).** Title row wraps: heading stays left; tools wrap under the h1, still right-aligned, **New schedule** then cog. Do not drop the button or the cog. Lede wraps. Table card stays one column; columns may clip with `title` on truncated cells (`ui.md`). Horizontal page scroll is not allowed (1.4.10). Editor/history cards (not this empty state) stack full width.

### ASCII — one title row, empty table

```
+-- pluginView .content (host padding --s5; #plpTitle HIDDEN) -----------+
|  #plpSlot = page body.mp-page (bg --bg, gap 16, pad 0 0 20)            |
|                                                                        |
|  +-- .mp-head -------------------------------------------------------+ |
|  | [clock 28] Scheduler          [ New schedule ]  [cog 28]          | |
|  +-------------------------------------------------------------------+ |
|  One prompt, one project, one harness. Extra steps belong in the       |
|  skill the prompt names.                          ← .mp-sub            |
|                                                                        |
|  +-- .mp-box --------------------------------------------------------+ |
|  | Name     When     Project     Agent     Next     Last             | |
|  |---------------------------------------------------------------    | |
|  | No schedules yet.                                                 | |
|  +-------------------------------------------------------------------+ |
+------------------------------------------------------------------------+
```

Host draws: sidebar, `.content` inset, hidden `.pagehead`, `#plpSlot` size, settings *sheet* (unchanged). Host does **not** draw an h1, a cog, or **New schedule**.

Page draws: `.mp-head` (icon + **Scheduler** | **New schedule** + cog), `.mp-sub`, `.mp-box` table + empty.

### Hierarchy (match Usage / Activity)

- One h1, 20/26/600, icon 28 — same as `.pagehead h1` / `.mp-head h1`.
- Tools on the title row, right, vertically centered (`align-items: center`, `space-between`). Cluster is **New schedule** then cog (Activity: range then cog; Skills: rescan then cog).
- Lede is supporting, not a heading.
- List is one card on `--bg`, not a parent card around the whole page (Activity 2026-12-14: controls outside the card).
- Empty line stays inside the card, left-aligned with the columns — same family as Agents "No agent is running on this Mac." inside `.mp-box`. Do not center a hero empty.

### Component notes (framework-neutral)

```
component: title-row
role: container
states: [default, narrow-wrap]
slots: heading, tools
accessible_name: heading is the page h1 "Scheduler" (1.3.1 / 2.4.6). One h1 only.

component: new-schedule
role: interactive
states: [default, hover, focused, active, disabled]
interactions:
  - trigger: click | key(Enter/Space)
    effect: open the existing editor card (unchanged)
accessible_name: "New schedule" (visible label = name, 2.5.3)
target: .btn height 24 — AA 2.5.8 (24 CSS px). Do not restyle to a new accent pill.

component: settings-cog
role: interactive
states: [default, hover, focused, hidden]
interactions:
  - trigger: click | key(Enter/Space)
    effect: window.minion.ui.openSettings() — same sheet as today
accessible_name: "Settings for Scheduler"
hidden: when prefs.get() lists no preferences (page already does this)
size: 28×28, svg 17 — host .plcog, not 26

component: empty-list
role: display
states: [empty (this rec), populated (out of rec), loading (not specified — keep current)]
accessible_name: none; the table remains a table; empty is a status line in the card (4.1.3: announce if the page injects it after load)
```

**Not specified here:** editor card, history card, row-action glyphs, sheet fields. Unchanged.

---

## 3. Copy

Keep the product's words. Sentence case. No new marketing.

| Element | String | Notes |
|---|---|---|
| Heading | Scheduler | Same as sidebar and manifest title. One h1. |
| Primary action | New schedule | Verb + object. Not "Create", "Add", "Submit". |
| Lede | One prompt, one project, one harness. Extra steps belong in the skill the prompt names. | Keep. Constraint copy for first-run. |
| Empty | No schedules yet. | Keep. Primary action is already on the title row — do not duplicate **New schedule** inside the card in this pass. |
| Cog accessible name | Settings for Scheduler | Matches `ui.md` / `page-api.md` "Settings for \<plugin\>". `title` the same. Sheet title stays "\<Topic\> settings" (host). |
| Topic icon | decorative | `alt=""` on `.mp-ico`; the h1 text names the page (1.1.1). |

Rejected: a second "Scheduler"; "Create schedule"; "No data"; folding the lede into **?** this pass.

---

## 4. Handoff

Implementer who was not in the room: build the ASCII above. Do not invent tokens. Do not edit `docs/DESIGN.md`.

### Host draws vs page draws

| Piece | Who | Rule |
|---|---|---|
| Sidebar "Scheduler" | Host | Unchanged |
| `#plpTitle` icon + Scheduler + host cog | Host, **hidden** | `showPluginTopic`: `.pagehead` `hidden` when `pt.ownHeader`. `paintPluginCog` skips when `ownHeader`. Already in git (T-SCHED-HEAD). Restart tray (`just run`); never `pkill`. |
| Page `.mp-head` | Page | The only visible title row. Icon from `minion-plugin://scheduler/_topic/….svg` (same as sidebar). h1 **Scheduler**. |
| **New schedule** | Page | On `.mp-tools`, before the cog. Opens the existing editor. |
| Cog | Page, one | `#cog.mp-cog`, `aria-label="Settings for Scheduler"`, click → `minion.ui.openSettings()`. Host must not also paint `.plcog`. |
| Settings sheet | Host | Unchanged. Plugin view parked while open. |
| Lede + table + empty | Page | `.mp-sub` then one `.mp-box`. `#empty` **No schedules yet.** |
| Second Scheduler h1 | Nobody | Forbidden. |

### Tokens (existing only)

- Type: `.mp-head h1` 20/26/600; `.mp-sub` 12/`--text-2`; table th `--text-2` 600; body 13/18 `--font`.
- Colour: `--bg` page, `--surface` card, `--sep` hairline, `--text` / `--text-2`.
- Space: host `.content` `--s5`; page `body.mp-page` gap 16, pad `0 0 20px`. Drop Scheduler's extra `16px 16px 20px` once it is the only heading.
- Radius: icon 7, card `--r-box`, button/cog `--r-ctl`.
- Cog: 28×28, svg 17, `--text-2`, hover/focus `--text` + `--hover` wash. Focus ring: existing `tokens.css` / host pattern (`outline` accent mix). Never `--accent` fill on the cog.

### Spec amendment (for `/coder` or spec owner — not applied in this rec)

`docs/specs/minion-plugins.md` P10 already says one title row and `ownHeader === header own`. Add the layout contract this rec names, so the hide is not the whole design:

- Scheduler (and any dashboard topic with a page-owned primary action) uses Activity's own-header: page `.mp-head` = icon + topic name | page tools + one cog. Host `#plpTitle` is not shown.
- Tools order: page primary action, then cog (never cog then action; never two cogs).
- Inset is `body.mp-page` + host `.content` padding, not a third pad.
- Empty list stays a line in the card; **New schedule** stays on the title row.

`docs/plugins/ui.md`: one sentence under "Lay a page out like Usage" — if the page owns a primary action, declare `"header": "own"` and put that action on `.mp-head` with the cog; do not also take the host heading.

### Acceptance (named for `/qa`, not written as A#)

- Rendered Scheduler: one clock icon, one **Scheduler** h1, **New schedule**, one cog, lede, empty **No schedules yet.**
- Host `#plpTitle` not visible; host `.plcog` absent.
- Cog opens the same sheet as today.
- Empty string unchanged.
- After `just run` (not `pkill`).

### Open questions

| Q | Who |
|---|---|
| Window title still **Accounts** on Scheduler? | operator / later task — not T-SCHED-LAYOUT |
| Fold lede into heading **?** later? | operator — keep lede this pass |
| Empty line should also repeat **New schedule**? | no unless operator asks; title-row button is the action |

### Deliberately unspecified

Populated-row layout, editor, history, sheet fields, dark-theme pixel pass, 320px screenshot. Contrast of existing token pairs is already the app's; this rec defines no new pair.

### Next check

`/coder` implements against this rec (page padding/cog size + confirm host hide). `/designer` rendered critique after `just run`. `/qa` owns A# if the layout contract is added to P10.
