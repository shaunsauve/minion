# minion alerts: a macOS notification when usage runs low, and when a window resets (E44)

**Asked (operator, 2026-12-10).** *"can minion add system alert functionality. Alert when under x%"*, then *"Alert when reset"*, then *"add alert when usage is reset (with week usage, sub-week usage) as options"*.

**Built in** `tray/alerts.mjs` (pure decisions, no Electron), wired by `tray/main.mjs` after each refresh round, settings in the Notifications topic of the app window (`tray/app.html`). Tests: `tray/alerts.test.mjs`.

## Rules
- **R1 What fires.** A macOS notification when a window's % left drops below a threshold. Two thresholds, default 20 and 10 (the warn and bad levels). Strict, on the unrounded number: exactly 20 does not fire.
- **R2 Once per threshold per period.** A window's period is its `resetsAt`. Crossing 20 fires once, crossing 10 once more. Nothing repeats until the period turns over. A reading past both lines at once sends one note, for the deeper line. A window with no `resetsAt` re-arms a line only after it recovers above it.
- **R3 Restart.** What has been said is kept in `alert-state.json` in the user-data folder, per account, window and period end, so a relaunch repeats nothing. A window already low and never alerted alerts once. A period end that wobbles by under 10 minutes is the same period.
- **R4 Which readings count.** Only a fresh, signed-in answer. Held, erroring, checking and not-signed-in rows, and browser-reported (web) windows, never alert. Grok's two meters (`included`, shown "Grok", and `bot`, "Grok Bot") are separate windows throughout.
- **R5 Text.** Title `Claude evo: 5h at 9% left` (account name, the window's display name, % left shown below the line crossed). Body `Resets 15:10 (in 1 h 20 m)`, the card's wording: clock alone for today, weekday first otherwise. No custom sound; the macOS default applies. Clicking opens the app on that account's dashboard (`showApp({view:"account", id})`).
- **R6 Reset alerts.** Once per period, when the old period end has passed and a reading confirms it by carrying a later end (or none, with usage back). Title `Claude evo: 5h reset — 100% left`, body `Next reset Fri 15:10`. Two settings, each **off**, **only after a low alert** (the window was alerted low this period) or **always**: `resetWeek` for week-class windows (default always) and `resetShort` for sub-week windows such as 5h (default only after a low alert). The class is `windowClass` (`tray/sparkspan.mjs`), so Grok's meters follow `resetWeek`. A week reset supersedes a 5h reset for the same account in the same round: one note, the week one; with the week setting off for it, the short one speaks. Grok's two meters announce independently.
- **R7 Settings** (`alert-settings.json`): master "Alert when usage runs low" (default on); first and second threshold, whole numbers 1 to 99, the second may be cleared (off); `resetWeek` and `resetShort` (a saved single `reset` of always or off seeds both; a saved low was the old default, so the new defaults apply); per-account mute (default all on). Master off or a muted account sends nothing, low or reset. **Send test alert** fires a sample at once.
- **R8 What crosses to the page (glance R9).** Ids, names, booleans and numbers. The page's answer is cleaned in main (`cleanSettings`) before it is kept.

## Not verified here
The permission prompt (macOS asks the first time) and the click-through from a real notification were not run: Electron was not launched.
