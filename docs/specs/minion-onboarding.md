# minion onboarding: one Import screen, two hosts (E35.6)

**What this is.** The design for the Import screen and the first-launch wizard in minion's app window (`tray/app.html`, opened by double-clicking the menu-bar icon). It is design only. Read it beside `docs/specs/minion-accounts.md`, whose rules R1–R11 bind it. Where this spec changes one of them, it says so under **Rules this amends**. The mockup used to review it is a static HTML file, kept out of the repo.

**Asked (operator, 2026-12-06).**
- *"better import windows, with scrolling list and columns showing name of import, location/source, state"*
- *"leverage a modern ui deisgner for the import screen in config, as well as the first time opening wizard"*
- *"I'd like the import config to be a sub-dialog screen of the general config. I'd also like a wizard like experience that visits and re-uses that same import screen"*

**Today (E35.5).** On a launch that finds `accounts.json` absent, the app window opens with a plain Import table (tick, Name, Source, State) above the account rows. Import and Skip both end the offer for good. The sign-in commands then appear one per account row, in the same list as everything else. On this Mac the table holds about 17 rows: 16 Claude config dirs, several of them the same account, plus ChatGPT, Grok, Gemini and MiniMax.

> **Correction (operator, 2026-12-06):** logins that are the same account are grouped into ONE Import row (by the non-secret identity key `sameAs` uses); Source reads the first folder "+N more", the hover lists all; a group imports as one account. The duplicate letter badges and coloured edges below are superseded.

## The shape
One window. It has two pages and one sheet:
- **Accounts**, the general config. It is the page the window opens on, except at first launch.
- **The Import screen**, one component. It has two hosts:
  - the **Import sheet** over Accounts, opened by `Import…`;
  - **step 2 of the wizard**.
- **The wizard**, shown on the launch that finds `accounts.json` absent. It has four steps: Welcome → Choose logins (the Import screen) → Sign in → Done. Done hands over to Accounts in the same window.

No step opens a second OS window. The window stays 440 pt wide (commit `b56f4654`).

## The Import screen (one component)
It is built once, as `importScreen(host)`, and takes a host object: `{ title, primary, secondary, onDone }`. Neither host copies its markup.

**Header.** A title (set by the host) and one line: "Logins found on this Mac. Each one you import gets its own sign-in; your CLIs are not touched."

**The table.** It has four columns at 440 pt:

| Column | Width | Content |
|---|---|---|
| tick | 28 pt | checkbox; the header holds select-all |
| Name | flex 1.5 | provider icon (16 pt) + proposed name, then a duplicate badge if the row has one |
| Source | flex 1 | the `~`-shortened folder, monospaced. It is truncated at the **start**, so the distinctive tail (`…/atlas-3f2a91c0`) stays visible |
| State | 72 pt | one status pill |

- **Scroll and header.** The rows scroll in their own box, which fills the height the host leaves. The header row is sticky at the top of that box, on an opaque background. The window itself never scrolls sideways or vertically.
- **Truncation.** Every cell is one line with an ellipsis. Hovering a cell shows its full text as a tooltip (`title`). The State cell's tooltip carries the note when there is one ("No gemini command on this Mac, so it cannot sign in.") and the duplicate label.
- **Ticking.**
  - Clicking anywhere on a row toggles its tick. Space toggles the focused row, and ↑/↓ move the focus.
  - A row that cannot be ticked looks dimmed (55% opacity) and its checkbox is disabled.
  - Select-all ticks every row that can be ticked, and unticks them all when every such row is already ticked. It shows a dash (indeterminate) when only some are ticked.
- **Default ticks.** These are unchanged from E35.4: live rows start ticked, expired rows start unticked, and a row that cannot be ticked never is.
- **Footer.** A count line, "5 of 17 selected", on the left; the host's buttons on the right. Below the count, a legend line appears only when the table has a duplicate badge: "Same letter = same account." Its tooltip gives the full sentence: "Rows marked with the same letter are one account. Importing both makes two separate logins."

**Duplicate Claude logins.** Rows whose CLI identities match (`accountUuid` + `organizationUuid`, as `sameAs` computes them) are shown as duplicates but never merged.
- Each group gets a letter, A, B, …, in order of first appearance.
- Every row in a group shows a small badge with that letter after its name, and a 3 pt rail in the group's tint on its left edge. The letter carries the meaning; the tint only helps.
- The tooltip reads "same account as `atlas-team`" and names the other rows by their folder label.
- Both rows stay tickable and keep their default ticks. Choosing between them is the operator's call (accounts spec, "A duplicate account is kept and labelled").

**Rows already added (sheet host only, in practice).** When an account was made from a row (its `importedFrom` equals the row id), that row is dimmed and cannot be ticked. Its pill reads `added` and its tooltip reads "added as Claude atlas". If that account is removed, the row comes back.

**Status pills.** One per row, in this order of precedence:

| Pill | When | Tone |
|---|---|---|
| `added` | an account was imported from this row | neutral, dimmed row |
| `no CLI` | `enabled` is false (Gemini without `gemini`) | neutral, dimmed row |
| `live` | `live` is true | green |
| `expired` | `live` is false | amber |
| `checking` | the offer has not answered yet | neutral, pulsing dot (static under `prefers-reduced-motion`) |

**States of the whole screen.**
- **Loading.** The offer runs `claude auth status` once per dir (4 at a time, 10 s timeout each), so on this Mac it takes several seconds. The table shows six placeholder rows with `checking` pills. The primary button is disabled, labelled "Import" with no count.
- **Empty.** "No logins found on this Mac." and a second line, "Add an account by hand in Accounts." The primary button becomes the host's empty action (below).
- **Error.** If the import throws, a red banner sits above the footer: "Could not import every login." (the fixed sentence `app-import` answers). The table reloads, so the rows that did import now read `added`, and the operator can retry the rest. If the offer itself fails to load, the empty state is shown, because `app-import-offer` answers `[]`.

### What differs between the two hosts
| | Import sheet (in Accounts) | Wizard step 2 |
|---|---|---|
| Chrome | A sheet slides down from under the title bar and covers the full width, leaving 12 pt above. Accounts is dimmed behind it and inert. Title: "Import logins". | It fills the step's content area. A step indicator ("Step 2 of 4", plus four dots) sits above the title. Title: "Choose logins". |
| Buttons | `Cancel` (Esc) · `Import 5` (default, Return). The Import button is disabled at 0 ticked. | `Back` · `Import 5 and continue` (default). At 0 ticked it reads `Continue without importing`. |
| Completion | The sheet closes. The new accounts appear in Accounts, each showing its own sign-in command, exactly as Add does. Focus moves to the first new row. | The wizard goes to Sign in, which shows only the accounts this import made. |
| Empty action | `Close` | `Continue` (goes to Done) |
| Rows already added | Common: dimmed, `added` | Only rows that the `plans.json` migration already covered |
| Error | The banner shows; the sheet stays open | The banner shows; the step stays put |

## The wizard
The wizard is shown on the launch that finds `accounts.json` absent, in place of today's Import list on top of Accounts. Its window is fixed at 440 × 560 pt for every step, so the window never jumps between steps; the table needs the height. A window title of "Set up Minion" replaces "Minion".

**Leaving the wizard.**
- Closing the window mid-wizard counts as Set up later. The next double-click opens Accounts, and Import… is still there.
- **Set up later** is on step 1; step 2's Back returns there. It calls `skipImport`, which writes the empty `accounts.json`, so the wizard never auto-opens again. Accounts then replaces the wizard in the same window.

### 1. Welcome
**T-WELCOME (operator 2026-12-16).** First open should say Minion wants to fit how the operator works, and where to write when it does not. That job belongs to this existing wizard step, not a second window.

**Trigger (unchanged).** The launch that finds `accounts.json` absent. No `welcomeSeen` flag, no extra OS window, no Settings toggle. Set up later / a finished import still write `accounts.json` and the wizard never auto-opens again.

**The promises**
1. Isolated first launch shows this step, with the two body paragraphs in the order below and the address visible.
2. The address is selectable (copy works) and clickable. A click opens the default mail client to that address only.
3. Continue, Set up later, the provider icons, and the login-search status keep today's behaviour.
4. Nothing else grows: no feedback form, no survey, no "don't show again", no copy of this address on later screens.

**Words on screen (exact)**
- App icon at 48 pt, then title (window and h2, 20 pt semibold): `Set up Minion`
- Paragraph 1: `Minion aspires to be adaptable to many workflows, tooling, and approaches. If you're doing things differently, please provide feedback and we'll do our best to integrate it.`
- Paragraph 2 (today's setup sentence, kept, now second): `Minion shows how much of each AI plan you have left. It keeps its own logins, separate from your CLIs. Pick the logins to watch, then sign each one in once.`
- Address, its own line under the body, visible: `feedback@snowcreeksoftware.com`
- Provider icons (claude, chatgpt, grok, gemini, minimax), unchanged
- Status line: `Looking for logins on this Mac…` with a spinner, then `Found 17 logins.` (or the real count; singular `Found 1 login.`) when the offer answers

**Buttons (unchanged).** `Set up later` (secondary, left) · `Continue` (default). Continue is enabled at once; step 2 shows its loading state if the offer is still running. Empty offer: status `No logins found on this Mac.` and the primary reads `Continue to Accounts`, which goes straight to Done with nothing imported. An offer that fails reads as empty.

**The mail click**
`tray/app.html` CSP is `default-src 'none'`. A raw `<a href="mailto:…">` does not navigate. `app-open-https` only allows `https://` (`tray/main.mjs`). Do not widen that handler.

Click is a control whose visible text is the address (`user-select: text` so copy still works), not an `<a href>`. The control invokes a new IPC. Keyboard: Return or Space on the focused control is the same click.

| Piece | Contract |
|---|---|
| Channel | `app-open-mailto` |
| Preload (`tray/app-preload.cjs`) | `openMailto: () => ipcRenderer.invoke("app-open-mailto")` — **no URL argument from the page** |
| Main (`tray/main.mjs`) | `shell.openExternal("mailto:feedback@snowcreeksoftware.com")`. Catch and ignore a rejection. If the handler is written to take a string, it opens only when that string is exactly `mailto:feedback@snowcreeksoftware.com`; `https:`, `file:`, another `mailto:`, empty, and anything else do nothing. |
| Subject / body | none. Address only. |

Unknown URLs do nothing. The page never learns a mail API beyond this one invoke.

**Good scenarios**
- First launch, `accounts.json` absent: Welcome shows both paragraphs in that order, then the address, then icons and status. Continue still goes to Choose logins.
- Click the address: the default mail client opens a new message To `feedback@snowcreeksoftware.com` with no subject or body filled by Minion.
- Select the address and copy: the clipboard holds `feedback@snowcreeksoftware.com`.
- No logins found: primary becomes `Continue to Accounts`; the two paragraphs and the address stay.
- Set up later, or close the window: empty `accounts.json` is written; the next open is Accounts, not Welcome. Import… still exists.

**Bad scenarios**
- A second first-run flag, a second OS window, or a Settings "show Welcome" toggle. Forbidden.
- `<a href="mailto:…">` as the click path. CSP blocks it; the operator sees a dead link.
- Extending `app-open-https` to allow `mailto:` (or any non-https). That channel is https-only on purpose.
- Passing the address (or any URL) from the page into IPC. The allowed target lives in main.
- Opening `mailto:` with a subject, cc, or body Minion chose. Address only.
- A form, a survey, "don't show again", or the address on Accounts / Done / Help.
- Replacing paragraph 2. The setup sentence stays; it moves under paragraph 1.

**The test that fails today**
Isolated first launch (`IAHP_USAGE_ROOT` and `MINION_USER_DATA` under a short `/tmp` dir, no `accounts.json`; recipe in `.agents.json` `harness.isolatedLaunch`) still shows the single body `Minion shows how much of each AI plan you have left. It keeps its own logins, separate from your CLIs. Pick the logins to watch, then sign each one in once.` and has no `feedback@snowcreeksoftware.com`. After: paragraph 1 is the adaptable/feedback sentence, paragraph 2 is that setup sentence, the address is on its own line and a click opens mail for it only.

IPC red-proof (no such test today): invoke `app-open-mailto` with `https://example.com`, `mailto:other@example.com`, `file:///`, and empty — none call `openExternal`. The no-arg call (or the exact allowed mailto) does, once.

**Where the code differs (today)**
`tray/app.html` `stepWelcome` (~2267) builds one `<p>` with the setup sentence, then the icon row and status. No address line. No mail IPC. `tray/app-preload.cjs` has `openHttps` only. `tray/main.mjs` `app-open-https` is `if (/^https:\/\//i.test(url)) shell.openExternal(url)`.

**Coder handoff (no code in this task).** Edit `stepWelcome` in `tray/app.html`: two `<p>`s in the order above, then the address control, then the existing icon row and status. New IPC as the table. Do not start while T-CHART-PACE still holds `tray/app.html`. Do not touch CSP. Do not sequence this ahead of that chart work.

**Not this step.** `docs/USER-JOURNEY.md` still describes the old "own logins" Welcome; `/journey` owns that file after the build.

### 2. Choose logins
This step is the Import screen, in its wizard host (see the table above).

### 3. Sign in
- **Purpose.** Get each new account its own login. It covers Claude, ChatGPT and Grok, and Gemini where it is possible (R10).
- **On screen.**
  - Title: "Sign in". Subtitle: "Run each command in Terminal. This list updates when you come back to this window."
  - A progress line: "2 of 5 signed in".
  - One card per account this import made, in import order. Each card has:
    - the icon, the name and the status pill: `waiting`, `signed in`, `key saved` or `expired`;
    - for an account that needs a command, the command in a monospaced box, selected in full by one click (`user-select: all`, as today);
    - once signed in, the label line: "same account as `atlas`", or "signed in as a different account than `atlas`" (accounts spec, Import at first launch).
  - The cards scroll in their own box. A signed-in card collapses its command box and keeps its label line.
  - MiniMax shows `key saved` at once, with no command (its key was copied, R10).
- **Updating.** Statuses are refreshed on window focus, through the existing `onFocus` → `app-accounts` path. Polling is not added.
- **Buttons.**
  - `Finish later` (secondary) · `Done` (default).
  - Both go to step 4. The secondary button is hidden once every card is signed in.
  - There is no Back, because the import cannot be undone from here. Remove is in Accounts.
- **Empty.** This happens if the operator chose `Continue without importing`. The step is skipped and the wizard goes to Done.
- **Error.** A card whose sign-in lands on an expired token shows `expired` and the same command again. No other error is possible here, since the step only reads.

### 4. Done
- **Purpose.** Confirm the outcome and hand over to Accounts.
- **On screen.**
  - A check glyph and the title: "You're set" if every new account is signed in, or "Almost set" if not.
  - One summary sentence: "5 accounts added. 3 signed in; 2 still need their command, which stays in Accounts." With nothing imported: "No logins imported. Add accounts any time in Accounts, or use Import…".
  - A hint: "Click the menu-bar icon for usage. Double-click it to come back here."
- **Buttons.** `Open Accounts` (default). It swaps the window to Accounts (440 × 420, resizable) and ends the wizard.

## Accounts (the general config) gains `Import…`
- The page header is "Accounts", and a button sits at its right: `Import…`.
  - The ellipsis says that a sheet follows.
  - It is always available, and opens the Import sheet.
- The account rows and the Add form keep their behaviour, restyled to the visual system as an inset grouped list (one rounded box, hairline separators).
- The sheet does not resize the window. Its table box takes the height that is left: at the 420 pt default, about 6 rows show.
- The window becomes resizable, with a minimum of 440 × 420, so a tall window shows more rows.

## Visual system
Native macOS feel; no external font, script or image (the page CSP is `default-src 'none'`). The CSS is inline, and the icons are the inline SVGs from `tray/icons/`, drawn with `fill: currentColor`.

**Type.** The font is `-apple-system, system-ui, sans-serif`, and code uses `ui-monospace, SFMono-Regular, Menlo, monospace`.

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `--t-title` | 20 / 26 | 600 | wizard step title |
| `--t-head` | 15 / 20 | 600 | page and sheet titles |
| `--t-body` | 13 / 18 | 400 | everything else |
| `--t-small` | 11 / 14 | 500 | table header (uppercase, +0.04em), pills, counts, legend |
| `--t-mono` | 12 / 16 | 400 | Source cells, commands |

**Spacing.** It is a 4-pt scale: `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 20 · `--s6` 24. Page padding is 20; the gap between sections is 16; table cells have 8 horizontal padding. The radius is 6 for controls and 10 for grouped boxes and the sheet.

**Colour tokens.** Each token takes one value per scheme, switched by `@media (prefers-color-scheme: dark)`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#ececec` | `#1e1e1e` | window |
| `--surface` | `#ffffff` | `#2a2a2a` | grouped box, table, sheet |
| `--text` | `#1d1d1f` | `#f2f2f2` | primary text |
| `--text-2` | `#6e6e73` | `#a1a1a6` | secondary text, header labels |
| `--sep` | `rgba(0,0,0,.10)` | `rgba(255,255,255,.10)` | hairlines |
| `--hover` | `rgba(0,0,0,.04)` | `rgba(255,255,255,.05)` | row hover |
| `--accent` | `#007aff` | `#0a84ff` | default button, ticks, focus ring |
| `--ok` | `#1f8a3b` on `#e3f5e8` | `#5fd47f` on `#1f3a27` | `live`, `signed in`, `key saved` pills |
| `--warn` | `#9a5b00` on `#fdf0d9` | `#ffc35a` on `#3d3020` | `expired`, `waiting` pills |
| `--bad` | `#c62828` on `#fde7e7` | `#ff7b72` on `#3d2222` | error banner |
| `--neutral` | `#6e6e73` on `#efeff1` | `#a1a1a6` on `#333336` | `added`, `no CLI`, `checking` |
| `--dup-a…d` | `#7a5af5`, `#d9480f`, `#0b7285`, `#c2255c` | lighter by about 15% | duplicate rails and badges |

Every text-on-background pair above is at least 4.5:1. `accent-color: var(--accent)` styles the native checkboxes.

**Components.**
- **Button.** Height 24, padding 0 12, radius 6, 13 regular.
  - The default button is filled with `--accent` and has white text.
  - The secondary button is filled with `--surface`, with a 0.5 pt border and a shadow.
  - A disabled button is at 40% opacity.
  - `:focus-visible` shows a 3 pt `--accent` ring at 40% alpha.
- **Table.**
  - It sits in a `--surface` box with radius 10 and a hairline border.
  - The header row is 26 tall, `--t-small`, `--text-2`, sticky, with a hairline under it.
  - Rows are 30 tall, hairline-separated, and use `--hover` on hover.
  - A ticked row gets an accent tint of 8% alpha.
- **Pill.** Height 18, padding 0 7, radius 9, `--t-small`, with its tone's text and background colours.
- **Duplicate badge.** 16 × 16, radius 4, holding the group letter in 10 pt bold white on the group tint.
- **Sheet.** `--surface`, radius 10 on the bottom corners, `0 10px 30px rgba(0,0,0,.25)`, inset 12 pt from the window edges. The backdrop is `rgba(0,0,0,.18)`. It enters with a 180 ms slide down and leaves with a 140 ms fade. There is no motion under `prefers-reduced-motion`.
- **Step indicator.** Four 6 pt dots: the current one is `--accent`, past ones are `--text-2`, and future ones are `--sep`. The `Step 2 of 4` text sits beside them for screen readers and for sighted users.

**Window sizes.**

| View | Size | Resizable |
|---|---|---|
| Wizard, every step | 440 × 560 | no |
| Accounts | 440 × 420 | yes, minimum 440 × 420 |
| Accounts with the Import sheet | unchanged | yes |

**Accessibility.**
- The table is `role="grid"`, with `aria-rowcount` and `aria-checked` on each row.
- The select-all checkbox is labelled "Select all importable logins".
- The sheet is `role="dialog"` `aria-modal="true"`. Focus is trapped inside it, and returns to `Import…` when it closes.
- The error banner is `role="alert"`.
- Pills carry text, so colour is never the only signal.

## New behaviour vs restyling
**New behaviour.** Each item is checked against the operator's asks above.
1. **The `Import…` button in Accounts opens the Import sheet**, any time. This applies ask 3, "a sub-dialog screen of the general config". (Previously "offering import again after the first launch" was on Proposed, not built. The operator's direction moves it here.)
2. **Rows already imported are shown as `added`**, dimmed and untickable, and become tickable again when the account is removed. This needs a new non-secret field on the account record, `importedFrom` (the offer row id, for example `claude:atlas-3f2a91c0`), written by `importLogins`. It applies ask 3: a reachable Import must not offer the same login twice without saying so.
3. **The first-launch wizard**, which replaces today's Import list on top of Accounts. It has four steps, a step indicator, Set up later, and a hand-over to Accounts. This is ask 2.
4. **The wizard's Sign in step** lists only the accounts the import just made, with a progress count. It applies ask 2 ("walks them through it"). The data is unchanged: `paneRows`, filtered by the ids `app-import` now returns as `made`.
5. **The duplicate badge**: offer rows that are the same account share a letter. `importOffer` gains a `dup` field (a letter, or empty) and a `sameAs` label, computed per R8 and carrying only CLI folder labels (R9). This applies ask 1, the "state" column, as pm read the operator's ask to make duplicates visible.
6. **The table's loading state** (`checking` placeholder rows) while the offer runs. Today the list simply appears late.
7. **Wizard step 2's primary button with 0 ticked** reads `Continue without importing`. In the sheet, Import is disabled at 0. Today an Import with nothing ticked silently ends the offer.
8. **Keyboard on the table**: clicking a row, Space and ↑/↓ toggle and move, and select-all has an indeterminate state.

**Restyling only** (no change in what happens):
- the table's sticky header, scroll box, truncation and tooltips (E35.5 built these; this spec only restyles them);
- Source truncated at the start;
- the pills;
- the visual tokens;
- the account rows as an inset grouped list;
- the Add form;
- the window title in the wizard.

## Rules this amends
- **R11, last sentence.** "The offer is made once, on the launch that finds `accounts.json` absent" becomes: "The wizard opens on its own once, on the launch that finds `accounts.json` absent. The Import screen is reachable any time from `Import…` in Accounts (operator, 2026-12-06). A row already imported reads `added` and cannot be ticked." `importPending()` now governs only the wizard's auto-open; `importOffer` and `importLogins` stop returning `[]` once it is false.
- **The account record** gains `importedFrom` (optional; the offer row id; no secret). R9 is unaffected: the page sees the `added` pill and the account's name, not the field.
- R9 and R10 hold as written. The page receives only the row id, provider, proposed name, `~`-shortened source, live, ticked, enabled, note, `dup` letter and `sameAs` label. Every import still makes a new home and copies no rotating token.

## Decisions
| Decision | Why | The alternative |
|---|---|---|
| One window; the wizard, the sheet and Accounts are views in it | The operator asked for a sub-dialog, not a window. A Mac setup assistant is one window. | A separate wizard window, which leaves two windows for one task |
| The Import sheet slides down from the title bar | A sheet is the macOS idiom for a modal sub-task in a settings window. It keeps Accounts visible behind it, so the operator sees where the rows will land. | A pushed panel with a back chevron: it reads like iOS and hides the destination |
| The wizard is fixed at 440 × 560 | Width stays 440 (operator, `b56f4654`). Ten rows show without the window jumping between steps. | A height per step, which makes the window jump |
| Four wizard steps; Sign in is its own step | Signing in is the part the operator has to do by hand, 5 to 15 times. A step for it, with a progress count, is the "walk them through it". | Three steps, with commands on Done: a long list that never says when it is finished |
| Source is truncated at the start | The folder name at the end is what tells two Claude dirs apart; `~/.claude-domains/` is the same for all 16 | Truncate at the end, which shows 16 identical prefixes |
| Duplicates get a letter badge and a rail, never a merge or an auto-untick | The accounts spec keeps duplicates as separate logins. A letter does not rely on colour. Changing default ticks is beyond the ask. | Group rows under a header, which reorders the list and hides that they are separate imports |
| Closing the wizard window counts as Set up later | Import is reachable later from `Import…`, so nothing is lost, and the wizard does not nag | Reopen the wizard on every double-click until the operator finishes |
| There is no Back from Sign in | The accounts already exist, and undoing them is Remove, which belongs in Accounts | Back that silently deletes accounts |
| `importedFrom` is recorded, rather than matching by identity | An imported account has no identity until it signs in, so identity cannot mark a row `added` on the same run | Match by identity only, which leaves a just-imported row tickable again |
| Welcome copy is two paragraphs plus a mailto on wizard step 1 | First open is already this step (`accounts.json` absent). A second flag or window would nag after Set up later. | A `welcomeSeen` file, a second OS window, or a Settings toggle |
| Mail click is `app-open-mailto` with the address fixed in main | `app.html` CSP is `default-src 'none'`; `app-open-https` is https-only. A page-supplied URL would let the renderer open anything. | `<a href="mailto:…">`, or widening `app-open-https` |

## Open questions for the operator
1. **Should the sheet also tick or untick by duplicate group?** The design marks duplicates but leaves both ticked when both are live. Starting only the first row of each group ticked would cut the sign-ins to run. That changes default behaviour, so it waits for you.
2. **Should Accounts be resizable?** The design makes it resizable (minimum 440 × 420), so the sheet can show more than 6 rows. Say if you would rather keep it fixed.

## Proposed, not built
Carried over from `docs/specs/minion-accounts.md`, with "offering import again after the first launch" removed, because the operator's direction of 2026-12-06 now builds it as `Import…`. Promote any of these only on the operator's say-so.
- E35: signing a CLI in or out from the pane · a button that opens a terminal for sign-in.
- E33: showing unregistered agents as `Not registered.` · one-instance-only launch (no `requestSingleInstanceLock` or `second-instance` in `tray/`). Built since, on later asks: a Quit item (`tray/main.mjs:1584`), forgetting an account (the trash icon, `app-remove`, `tray/main.mjs:1072`), a manual refresh button (Rescan, `tray/app.html:757`, `app-rescan` at `tray/main.mjs:1066`), and a "last updated" time (`Last checked`, `tray/app.html:3802`, `tray/card.html:415`).
- Accounts spec: showing an account's email or plan · reordering accounts.
- Added by this spec:
  - a Copy button beside each sign-in command;
  - a search or filter field over the Import table;
  - sorting by column;
  - unticking all but one row of each duplicate group by default (open question 1);
  - polling sign-in status while the window is unfocused;
  - an `Import…` item on the menu-bar icon's menu.
