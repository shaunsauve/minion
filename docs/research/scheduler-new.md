> **Historical. Not requirements.** Canonical form: `docs/specs/minion-schedule-maker.md`. Do not copy layout from this file.

# Scheduler New / Edit sheet (T-SCHED-NEW)

**Asked (operator, 2026-12-19).** *"schedule project selection needs a filter fuzzy search. Also the whole new schedule option should be a seperate dialog that pops up, not embedded in the panel. It should use ui designer to come up with well laid out solution."*

**One task.** From Scheduler, create or edit a schedule: pick a registered project by typing, fill When / Agent / Prompt, show the command, then Save. Done is the list, not a form parked under the table.

**Not this rec.** Do not implement HTML/CSS/JS. Do not edit tray/plugin pages. Do not replace `docs/DESIGN.md` (iceboxed console). T-SCHED-HEAD/LAYOUT double title is the 17 Dec tray (`just run`); not this. T-SCHED-AGENT (hub API), engine features, Run now cap, window title **Accounts** stay out. Never `pkill`.

**Evidence.** `tray/plugins/scheduler/page.html` `#editor` / `#project` / `#history`; `page.js` `edit()` / `fill(#project)` (name only); `list()` already returns `{id, name, path}`. Host sheets: Accounts Import (`app.html` ~1567–1613), Add account `.addsheet` (~1616), plugin settings `plsheet` (~2171, parks the plugin view). Plugin page is a `WebContentsView` over `#plpSlot` (P10). Tokens: `tokens.css` / `app.html` `:root`. No fuzzy library in the repo (`rg` fuse/fuzzysort/matchSorter → only this task). Channel for the critique is **spec** (markup and host sheet code), not a restarted live tray.

---

## 1. Critique of the embedded editor + `<select>` project

Channel: spec. Ranked 3 HIGH / 3 MEDIUM / 2 LOW. Population: Scheduler list + editor + history cards, one layout; keyboard and rendered contrast not measured on a live window.

### 1 — [Task clarity] Editor is a second dashboard, not a create step

Where:    `tray/plugins/scheduler/page.html` `#editor` (second `.mp-box` under the table)  
Channel:  spec  
Severity: **HIGH**  
What I see:    **New schedule** reveals a long form on the same page as the table and, if open, Runs. Title of that card is `New schedule` / `Edit {name}`. The list does not go away.  
Why it matters: The one task (define a run) competes with the list task (scan schedules). The empty line "No schedules yet." can sit above a full editor. The operator asked for a dialog that pops up, not a panel embed.  
Case for keeping it: fewer clicks, and the list stays visible as context. That is the defect: context becomes a second job. Import already solved "create over a list" with a sheet.  
Fix:      One sheet over the list for New and Edit. List page stays heading, **New schedule**, table, empty line. History stays on the list, not in the sheet.

### 2 — [State coverage] Project picker cannot be searched and hides the path

Where:    `page.html` `<select id="project">`; `page.js` `fill($("project"), data.projects.map((p) => [p.id, p.name]))`  
Channel:  spec  
Severity: **HIGH**  
What I see:    Native select of names only. `list()` already ships `path`. No filter, no empty-projects copy, no no-match copy. Duplicate names (two folders called `api`) are indistinguishable.  
Why it matters: Registered projects are folders the operator already named; the path is how they tell them apart. A long list with no type-to-filter is the wrong control for "pick one of N repos."  
Case for keeping `<select>`: it is keyboardable and needs no custom listbox. Native select search is first-letter jump, not subsequence on name+path, and it still hides path.  
Fix:      Combobox: type to filter name and path (case-insensitive subsequence, no new library). Show name + muted path. Empty catalog and no-match are different strings.

### 3 — [Accessibility] Custom dialog and combobox are unspecified today, so they will ship unlabeled

Where:    `#editor` is a section, not a dialog; `#project` is a select  
Channel:  spec  
Severity: **HIGH**  
What I see:    No `role="dialog"`, no `aria-modal`, no focus trap, no restore to **New schedule** / **Edit**. Host Import and settings sheets already do those. A combobox that is only an `<input>` with a `<div>` list will fail 4.1.2 unless the spec names role, name, and value.  
Why it matters: Keyboard users cannot treat the form as a modal (2.1.2 trap, 2.4.3 order). Voice control cannot say the visible label if the name is missing (2.5.3).  
Case for keeping a plain section: it avoids a trap. The operator asked for a pop-up; a pop-up without dialog semantics is a overlay that still tabs into the table underneath.  
Fix:      Same dialog chrome as Import: `role="dialog"` `aria-modal="true"` labelled by the title, Tab cycles inside, Escape dismisses (list first, then sheet). Combobox: see component spec.

### 4 — [Hierarchy] Numbered groups + lede + command block flatten the form

Where:    `#editor` h2s `1. When` / `2. Project` / `3. Harness` / `4. Prompt`; prompt helper paragraph; `#show` then `#cmd` then Enabled then Save  
Channel:  spec  
Severity: **MEDIUM**  
What I see:    Four numbered card-headings inside a card that already has `Schedule`. Prompt helper is a full muted paragraph (ui.md prefers **?**). Save and Close sit after a greyed checkbox with no sticky footer, so they scroll off a tall form.  
Why it matters: In a sheet, numbered tutorial chrome fights the title. The primary action (Save) must stay reachable (2.4.11).  
Case for keeping numbers: first-run teaching. The empty-list lede already teaches "one prompt, one project, one harness."  
Fix:      Unnumbered group labels. Sticky sheet header (title + Cancel) and sticky footer (Show command status, Enabled, Save). Prompt helper behind **?** on the Prompt label.

### 5 — [System consistency] Editor chrome is a third sheet language

Where:    `#editor.mp-box` vs host `.sheet` / `.backdrop` / `.addsheet` / `.plsheet`  
Channel:  spec  
Severity: **MEDIUM**  
What I see:    Host already has one drop-in sheet (Import, Add, settings, skills, project scan). Plugin `tokens.css` has no `.sheet`. Scheduler `page.css` uses raw `#c0392b` for warn; host uses `--bad`. Settings parks the plugin view because the host sheet would paint *under* the `WebContentsView`.  
Why it matters: A plugin-only card that looks like another dashboard section is what the operator rejected. A second BrowserWindow or `window.confirm` would be a fourth chrome.  
Case for keeping the card: the plugin cannot paint over the sidebar. Import cannot either — Import is over `#pane`, not the sidebar. Coverage is the same.  
Fix:      Plugin-owned sheet inside `#plpSlot`, visually the host sheet (tokens, drop, backdrop). Lift `.mp-backdrop` / `.mp-sheet` into `tokens.css` so this is not a one-off in `page.css`. Do not add a host form API unless covering the sidebar is required (it is not).

### 6 — [Copy] "Repo / folder" and "Harness" are system words; Close is not the inverse of Save

Where:    `label for="project"` "Repo / folder"; h2 "3. Harness"; `#cancelEdit` **Close**  
Channel:  spec  
Severity: **MEDIUM**  
What I see:    Table column is **Project**. ui.md: harness = the CLI program; agent = the running assistant. The picker is of registered **projects**. Secondary on Import is **Cancel**.  
Why it matters: Two names for the same pick. Close sounds like dismissing a viewer; the form has unsaved fields.  
Case for keeping Harness: SC2 is about the CLI. The group is Agent + login + model + mode + timeout — the table already says **Agent**.  
Fix:      Label **Project**. Group **Agent**. Secondary **Cancel**. Title **New schedule** / **Edit schedule**.

### 7 — [Elevation] Enabled-until-shown is the product-specific beat and it is buried

Where:    `#enabled` disabled until preview; `#cmdState` "show the command to enable"  
Channel:  spec  
Severity: **LOW**  
What I see:    SC1 lives as a grey checkbox under a pre. The loud controls are Save/Close.  
Why it matters: The one Minion-specific rule (do not enable a headless command you have not seen) should sit next to Show command, in the sticky footer, not as a stray line.  
Case for keeping it in the body: it is next to the command text. The command `<pre>` can stay in the scrolling body; the checkbox belongs with Save.  
Fix:      Footer: **Show command** · status · **Enabled** · **Save**. Command text expands in the body when shown.

### 8 — [Copy] Empty list vs empty picker are the same shrug family

Where:    `#empty` "No schedules yet."; project select with no empty option copy  
Channel:  spec  
Severity: **LOW**  
What I see:    List empty is specified. Zero registered projects and a filter that matches nothing have no strings.  
Why it matters: A blank listbox looks like a broken control (ux-copy: empty is an invitation; filtered-to-nothing is a different screen).  
Case for keeping silence: native select shows nothing to pick. That is why it is being replaced.  
Fix:      Copy table below.

**Not judged:** live 17 Dec double heading, dark pixels, 320px render, screen-reader announcement of "Saved."

---

## 2. Pattern pick

**Follow Accounts Import + settings `plsheet`, not a second window, not `.addsheet` compact, not the embedded card.**

| Pattern | Coverage | Why / why not |
|---|---|---|
| Import `.sheet` + `.backdrop` over `#pane` | Content pane, not sidebar | Visual target. Drop-in, Escape, Tab trap, `aria-modal`. |
| Settings `plsheet` | Same, **parks** plugin view | Host-drawn; must park or the `WebContentsView` paints on top. Use this *chrome*, not this parking, unless the host draws the form. |
| `.addsheet` (Add account) | Compact, `bottom: auto` | Too few fields. Schedule form is a long `plsheet` body. |
| Plugin overlay in `#plpSlot` | Title row + list + history, **not sidebar** | **Pick.** Form and `preview`/`save` already live in the plugin page. Same coverage as Import relative to the dashboard. |
| Host `minion.ui.openSheet` | Would match settings parking | Only if the sheet must sit in host HTML. That forces a schema-to-form host API or a nested view. Do not invent it for this task. |
| `window.confirm` / extra BrowserWindow | Whole display | Last resort. Rejected. |

**Sidebar.** Neither Import nor a plugin overlay covers it. Do not silently assume the plugin can. Do not add a host API just to dim the sidebar.

**Settings vs editor.** One overlay at a time (host already `if (document.querySelector(".sheet")) return`). Opening Scheduler settings while the editor is open: dismiss the editor (same as Cancel — no extra confirm; today's Close discards) then open settings. Opening **New schedule** while settings is open: settings already refuses a second sheet.

**New and Edit are the same sheet.** No split unless the operator later wants a read-only view; they did not.

**History stays on the list.** **Runs** paints `#history` under the table. The sheet covers it while open and leaves it as it was on Cancel/Save. Do not put run logs in the editor. Do not open the editor from Runs.

---

## 3. Layout

Unit system: tray tokens (`--s1` 4 … `--s6` 24). Plugin pages see the same colours in `tokens.css` (`--text`, `--text-2`, `--bg`, `--surface`, `--sep`, `--hover`, `--accent`, `--ok`, `--r-ctl`, `--r-box`, `--font`). Host `--s*` and `--bad` are not in `tokens.css` today — map 12/16/20 to those steps, and add `--bad` / `--bad-bg` to tokens if the warn line is restyled (do not keep `#c0392b` as a third red).

### (a) List page (editor gone)

```
layout: scheduler-list
direction: vertical
sizing: fill
scroll: vertical (body.mp-page)
children:
  - region: title-row          # .mp-head — unchanged from T-SCHED-LAYOUT
    sizing: hug
    direction: horizontal
    children:
      - heading                # icon 28 + "Scheduler"
      - tools                  # New schedule, then cog 28
  - region: lede               # .mp-sub hug
    sizing: hug
  - region: list-card          # .mp-box fill
    sizing: fill
    scroll: vertical when rows exceed the slot
    children:
      - table-head             # Name When Project Agent Next Last [actions]
      - empty | rows           # empty: "No schedules yet."
  - region: history-card       # #history .mp-box; hidden until Runs
    sizing: hug
    scroll: vertical
    hidden: when no schedule is being inspected
```

**Narrow form (320 CSS px).** Same as `docs/research/scheduler-head.md`: title wraps, tools under h1, table clips with `title` on cells, no horizontal page scroll. No editor card to stack.

### ASCII — list (empty)

```
+-- pluginView .content (host pad --s5; #plpTitle HIDDEN) ---------------+
|  #plpSlot = body.mp-page                                                |
|  [clock 28] Scheduler                    [ New schedule ] [cog 28]      |
|  One prompt, one project, one harness. …                                |
|  +-- .mp-box ---------------------------------------------------------+  |
|  | Name   When   Project   Agent   Next   Last                       |  |
|  | No schedules yet.                                                 |  |
|  +-------------------------------------------------------------------+  |
+-------------------------------------------------------------------------+
  sidebar stays; sheet is not open
```

### (b) New schedule sheet, project listbox open

```
layout: schedule-sheet
direction: vertical
sizing: fill                    # over #plpSlot; not over sidebar
children:
  - region: backdrop            # rgba(0,0,0,.18); click dismisses = Cancel
    sizing: fill
  - region: sheet               # --surface, --r-box bottom corners, shadow as Import
    sizing: fill                # top 0, inset 12 on sides/bottom inside the slot
    direction: vertical
    children:
      - region: sheet-head      # hug; sticky; title + Cancel
        sizing: hug
        direction: horizontal
      - region: sheet-body      # fill; overflow vertical; groups; NOT the table
        sizing: fill
        scroll: vertical
        children:
          - name                # label + input maxlength 60
          - when                # Timing select + conditional fields (existing)
          - project             # combobox; listbox opens below the field
          - agent               # CLI, Login, Model; Mode, Timeout; mode warn
          - prompt              # textarea; ? on the label
          - command             # pre, hidden until Show command
      - region: sheet-foot      # hug; sticky; not obscured (2.4.11)
        sizing: hug
        direction: horizontal
        children:
          - show-command
          - cmd-state           # muted
          - enabled             # checkbox, greyed until shown
          - save                # primary
```

**Narrow form (320).** Sheet still fills the slot (Import does not shrink to a center card). Body stacks: `.row` pairs become one column. Project listbox opens *down* inside the body; if it would clip, the body scrolls so the field and list stay in view (2.4.11). Footer wraps: Show command + status on first line, Enabled + Save on the second. Cancel stays in the header (always visible). Combobox list max-height ~8 rows (`--s6` × 8), then list scrolls.

### ASCII — sheet open, project filter active

```
+-- sidebar --+-- #plpSlot (plugin view) --------------------------------+
| Scheduler   |  #### backdrop ####                                       |
| Usage       |  +-- .mp-sheet (role=dialog) ---------------------------+|
| …           |  | New schedule                              [ Cancel ] ||
|             |  |------------------------------------------------------||
|             |  | Name                                                 ||
|             |  | [ nightly-review                                   ] ||
|             |  |                                                      ||
|             |  | When                                                 ||
|             |  | Timing [ Every day v ]   Time [ 07:30 ]              ||
|             |  |                                                      ||
|             |  | Project                                              ||
|             |  | [ iahp_|                                           ] ||  ← combobox
|             |  | +-- listbox ----------------------------------------+|
|             |  | | iahp                 ~/src/iahp                 | ||  ← selected
|             |  | | minion               ~/src/minion               | ||
|             |  | +---------------------------------------------------+||
|             |  | Agent                                                ||
|             |  | Agent [ claude v ]  Login [ default login v ]        ||
|             |  | Model (optional) [                                 ] ||
|             |  | Mode  [ default v ]  Timeout (min) [ 30 ]            ||
|             |  |                                                      ||
|             |  | Prompt  (?)                                          ||
|             |  | [ Review yesterday's commits…                      ] ||
|             |  |------------------------------------------------------||
|             |  | [ Show command ]  show the command to enable         ||
|             |  | [ ] Enabled                     [ Save ]             ||
|             |  +------------------------------------------------------+|
+-------------+----------------------------------------------------------+
```

No-match (filter `zzz`, catalog non-empty): listbox stays open with one status row, not options:

```
| Project                                              |
| [ zzz                                               ]|
| +---------------------------------------------------+|
| | No project matches.                               ||
| +---------------------------------------------------+|
```

Empty catalog (no filter that can help):

```
| Project                                              |
| [ Filter by name or path          ]  (disabled input)|
| No projects registered. Add one in Projects, then    |
| come back.                                           |
```

---

## 4. Components

```
component: schedule-sheet
role: container
states: [closed, open-new, open-edit, saving, error]
slots: title, body, footer
interactions:
  - trigger: click New schedule | key on that button
    effect: open-new; focus Name
  - trigger: click Edit on a row
    effect: open-edit; focus Name (value filled)
  - trigger: click Cancel | backdrop | key(Escape) when listbox closed
    effect: close, discard draft, restore focus to the opener
  - trigger: key(Escape) when listbox open
    effect: close listbox only
  - trigger: click Save
    effect: existing save call; on success close and restore; on error keep open, announce #msg
animation:
  property: enter drop 180ms ease-out; leave fade 140ms (host sheet)
  reduced_motion: no transform; instant show/hide (host already does this)
accessible_name: title text ("New schedule" | "Edit schedule")
```

```
component: project-combobox
role: input
states: [collapsed, expanded, filtered, no-match, empty-catalog, disabled, focused, selected]
slots: label, field, listbox, status
interactions:
  - trigger: focus or type
    effect: expand; filter name+path
  - trigger: key(ArrowDown/ArrowUp)
    effect: move active option; does not change the committed project until Enter
  - trigger: key(Enter) on an option | click option
    effect: commit that project; collapse; field shows name (path remains in the option, not as the value text)
  - trigger: key(Escape)
    effect: collapse if expanded
  - trigger: key(Tab)
    effect: collapse; move to next field (Agent)
accessible_name: visible label "Project" (for= / aria-labelledby). Combobox aria-expanded, aria-controls, aria-activedescendant. Listbox role=listbox; options role=option. Empty/no-match are status (role=status), not options.
```

**Fuzzy (no new library).** Case-insensitive subsequence: every typed character appears in order in `name` or in `path` (either field may match). Rank: (1) subsequence in name over path, (2) earlier first match, (3) tighter span, (4) name localeCompare. Highlight is optional; if drawn, highlight is weight/underline, not colour alone (1.4.1). Do not require contiguous prefix. Empty query shows all registered projects, name A–Z.

**Committed value.** The schedule still stores project **id**. Clearing the field unsets the pick; Save then fails with "Pick a project." (existing save error channel `#msg`).

```
component: sheet-footer
role: container
states: [command-hidden, command-shown, enabled-on, saving, error]
accessible_name: none; controls keep their own names
```

Enabled: greyed until the current draft's command has been shown (SC1). Changing Project / Agent / Prompt / When invalidates, same as today.

---

## 5. Copy

Sentence case. Product words: **project**, **agent**, **login**, **schedule**. Not repo/folder in the picker label; not harness as a heading; not Submit/OK/Close.

| Element | String |
|---|---|
| Dialog title (new) | New schedule |
| Dialog title (edit) | Edit schedule |
| Primary | Save |
| Secondary (header) | Cancel |
| Name label | Name |
| When group | When |
| Timing label | Timing |
| Project label | Project |
| Project placeholder | Filter by name or path |
| Project no-match | No project matches. |
| Project empty catalog | No projects registered. Add one in Projects, then come back. |
| Save with no project | Pick a project. |
| Agent group | Agent |
| Agent (CLI) label | Agent |
| Login label | Login |
| Model label | Model (optional) |
| Mode label | Permission mode |
| Timeout label | Timeout (minutes, up to 240) |
| Mode warn | This run can change any file and run any command without asking. |
| Prompt label | Prompt |
| Prompt ? | Name the skill to run. Minion appends a short instruction to write a JSON result file it can pick up. |
| Show command | Show command |
| Command not shown | show the command to enable |
| Command shown | shown |
| Enabled | Enabled |
| Saved | Saved. |
| List empty | No schedules yet. |
| List heading / primary | Scheduler / New schedule |

Timing option labels stay: Every N minutes, Every day, On weekdays, Once, On dates, On a trigger.

Rejected: "Repo / folder"; "Harness"; "Close"; "Create"; "No results found."; "Submit"; a second **New schedule** inside the empty card; putting "Runs of …" in the sheet.

**Long cases.** Name 60 chars (already). Path truncated with `title` = full path. Project name wraps to two lines in the option; path one line ellipsis. Mode warn wraps. Save error `#msg` stays next to Save in the footer (`role="alert"`).

---

## 6. Accessibility (WCAG 2.2 AA at design time)

| Criterion | Verdict |
|---|---|
| 1.1.1 | Topic icon decorative (`alt=""`). No new images. |
| 1.3.1 | Sheet title is a heading. Groups are labelled. Table on the list stays a table. |
| 1.3.4 | No orientation lock. |
| 1.3.5 | No personal-data autocomplete fields. |
| 1.4.1 | Combobox active row uses `--hover` plus a leading mark or `aria-selected`, not colour alone. |
| 1.4.3 | `--text` / `--surface` both themes pass. `--text-2` on `--surface`: light ~7:1, dark ~5.2:1 (computed from token hex). Do not use `.muted { opacity: .65 }` on `--text-2` in the sheet (that pair would drop below 4.5:1). |
| 1.4.4 / 1.4.10 / 1.4.12 | Narrow form stacks; sheet body scrolls; no two-axis page scroll at 320. |
| 1.4.11 | Focus ring: existing 3px `color-mix(accent 40%)` on controls. Listbox option 3:1 against `--surface`. |
| 1.4.13 | Listbox is not hover-only; it stays until Escape/commit/Tab. |
| 2.1.1 / 2.1.2 | Full keyboard path. Tab cycles in the sheet; Escape leaves listbox then sheet. |
| 2.4.3 | Name → When → Project → Agent fields → Prompt → Show command → Enabled → Save. Cancel is first in the header (Shift+Tab from Name). |
| 2.4.6 / 2.4.7 / 2.4.11 | Labels as table. Focus visible. Sticky footer/header must not cover the focused field — body scroll-padding. |
| 2.5.3 | Visible labels contained in names. |
| 2.5.8 | Controls ≥ 24 CSS px (host field 28, buttons 24). Listbox rows ≥ 24 tall. |
| 3.2.1 / 3.2.2 | Expanding the listbox is not a context change. Committing a project does not submit. |
| 3.3.1 / 3.3.2 / 3.3.3 | Errors in footer alert: which field, what to do. Format hints stay on When fields as today's labels. |
| 4.1.2 | Dialog and combobox roles named above. |
| 4.1.3 | "Saved.", no-match, empty catalog, `#msg` announced (`role="status"` or `alert`). |
| 2.5.7 | No drag. |
| 2.4.5 / 3.2.6 | Not evaluated (app-level). |
| 1.2.* | N/A (no media). |

Not evaluated on the running product: real contrast, real tab order, VoiceOver names. Perceptual channel after build.

---

## 7. Handoff

Implementer: build the list ASCII and the sheet ASCII. Do not invent tokens. Do not edit `docs/DESIGN.md`. Do not complete this as code in the designer pass.

### Sheet vs plugin overlay

**Draw the editor in the plugin page as a host-look sheet over `#plpSlot`.** Backdrop + drop-in panel, `role="dialog"`. Covers Scheduler heading, table, and history. **Does not cover the sidebar** — same as Import.

**Host API:** not required for this dialog. `minion.ui.openSettings()` already parks the plugin view because *that* sheet is host DOM under the `WebContentsView`. Parking would hide the form if the form stayed in the plugin. Keep the form in the plugin; do not park.

**Add a host API only if** a later task insists the sheet live in `#pane` (then: park, host chrome, and a field schema — out of scope). Name that constraint in the spec amendment; do not silently put a plugin `.sheet` in host HTML.

**tokens.css:** add `.mp-backdrop` and `.mp-sheet` (and sticky head/body/foot) matching `app.html` `.backdrop` / `.sheet` / `.plsheet` so Scheduler does not fork colours. Optional `--bad`. Coder may duplicate in `page.css` only if tokens cannot move in the same change — worse, flagged.

### Edit path

1. **New schedule** → same sheet, empty draft (`edit(null)` today).
2. Row **Edit** → same sheet, filled draft.
3. Save success → close sheet, refresh table, focus the row (or **New schedule** if new and not yet in the table — then the new row).
4. Cancel / backdrop / Escape → close, no save, focus opener.
5. **Runs** → history card on the list; never opens the sheet.
6. **Delete** while the sheet is open for that id → close the sheet (today already hides `#editor`).

### History

Stays on the list (`#history` under the table). Sheet does not include logs. After close, a previously open Runs card is still there.

### Fields to keep (regrouped, not extended)

Name; When (all kinds and their extra fields); Project combobox; Agent (CLI, login, model, permission mode, timeout, bypass warning); Prompt; Show command + pre; Enabled greyed until shown; Save. No new engine fields.

### What is unspecified

Row-action glyphs, glance, settings sheet fields, trigger registry UI beyond today's source/event selects, dark-theme pixel proof, 17 Dec live double heading.

### Who decides leftover forks

| Fork | Default in this rec | Owner if challenged |
|---|---|---|
| Plugin overlay vs host `openSheet` | Plugin overlay | architect (P10) |
| History in sheet vs on list | On list | operator |
| New vs Edit split | Same sheet | operator |
| tokens.css sheet primitives | Add `.mp-sheet` | architect / coder |

### Next check

`/architect` amends `docs/specs/minion-plugins.md` Plugin: scheduler (editor is a sheet; project combobox). `/coder` implements. `/qa` writes A# for: list has no `#editor` card; New/Edit open one dialog; project type-to-filter name+path; empty and no-match copy; keyboard. Perceptual pass after `just run`.
