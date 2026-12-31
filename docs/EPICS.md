# Epics — minion

## E33 — Desktop from scratch: glance at agent usage, a settings pane to register agents

**Priority:** 1 · **Stream:** `desktop` · **Readiness:** drivable — no `A#` covers it; each part's checks are the stand-in until `/qa criteria`. Do not edit `docs/ACCEPTANCE.md`. · **Created** 2026-12-03 · **Re-scoped** 2026-12-04

**Intent (operator's words, 2026-12-04).** *"Take all of the previous work in the desktop, put it into an archive or a side folder, and then start this new vision from scratch and just add small features."* The first case: *"quick glances through a click of the taskbar to see the usage quotas for all agents that have been registered and logged in through the desktop app. Double clicking that taskbar should bring up the app itself. That app should do very little at this point, but will provide a settings pane to set up each of the agents and have them registered. The goal is for all of the frontier labs, all the agents, MiniMax as well, all be able to be logged in and authorized and be able to hit the API and check to see what the up-to-date usage is and refresh it intermittently."*

**The rule this epic runs under.** Build only what the operator said. The previous desktop work got mired in features pm inferred and the operator never drew out. A feature not in the intent above is **not built**: it goes on *Proposed, not built* at the bottom, and the operator promotes it or not. Framework defaults (the OS's own window close, Cmd-Q) are fine; nothing is designed on top of them.

**Why-chain.**
- *Why start from scratch?* The old shell grew inferred features until it was not what the operator wanted. Starting clean, and adding one small asked-for feature at a time, keeps every feature traceable to a request.
- *Why archive instead of delete?* The five usage fetchers, keychain storage and `snapshot()` already work. They are reused as functions; nothing visual is carried over.
- *Why a glance on click?* The job is "how much quota do I have left" in one click, without opening anything.

**Assumptions (pm filled these; veto any).**
- "All the frontier labs, all the agents, MiniMax as well" = Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Grok (xAI), MiniMax — the five the archived fetchers already cover.
- "Taskbar" = the menu-bar icon on macOS, the system-tray icon on Windows/Linux.
- "Refresh intermittently" = every 5 minutes while the app runs. One number, easy to change.
- How each agent is "logged in and authorized" (sign-in flow vs pasted key) is per provider and is `/architect`'s call in E33.4, chosen by what that provider's usage API accepts.

**Out (constraints, not features).** Credentials are never drawn on screen. Editing `docs/ACCEPTANCE.md`. Pushing.

**Order.** E33.3, then E33.4, then E33.5. One small feature per part.

### E33.3 — The glance: click the icon, see usage of registered agents
**Track:** start=2026-12-05T15:12:13Z sha=b2788841317994ff8b9d359af94e8f40f5c1ff22 end=2026-12-05T15:26:05Z fc=12 lc=276 tested=running-product

**Priority:** 1 · **Readiness:** drivable (E33.2 met) · **Done-means:** no `A#`.

**DONE MEANS**
1. One command starts the app, and an icon appears in the menu bar / tray.
2. A single click shows, for each **registered** agent, its current usage quota from that provider's API (reusing the archived fetchers). Agents that are not registered are not listed.
3. No credential appears on screen.

**PROVEN BY** a `shell-l0` picture of the glance beside one `snapshot()` from the same run. Stop the app after.

**Assumption (pm, 2026-12-05; veto any).** Until E33.4 adds registering from the app, "registered" = what the archived `snapshot()` does not mark `Not registered.`: a `~/.config/iahp-usage/plans.json` entry or a local CLI login on this machine. With neither, the glance says one plain line ("No agents registered.").

**E33.3 met 2026-12-05** — `b40e0ecb`, `aeedda14`. `node tray/start.mjs` puts an icon in the menu bar; a real click shows one row per registered agent from `snapshot()` (screenshot and same-run dump matched; empty `HOME` shows "No agents registered."). 193 lines, imports the archive's fetchers, no server, no 4247, no timer, no menu. pm read `main.mjs` and the screenshot. On this Mac only MiniMax returns usage; Claude was rate-limited (429), Grok 401, ChatGPT and Gemini logins expired — logging in is E33.4. Quitting is Cmd-Q with the glance focused (no dock icon); a Quit item stays *Proposed, not built*.

### E33.4 — The app: double-click opens it; a settings pane registers each agent
**Track:** start=2026-12-05T16:20:03Z sha=cdb26fa4ffbb87c0ed2a18137f2b58fff345d88b end=2026-12-05T23:28:34Z fc=255 lc=2933 tested=running-product

**Priority:** 1 · **Readiness:** drivable (E33.3 met; spec `docs/specs/desktop-agent-login.md`, `936f38e6`) · **Done-means:** no `A#`.

**Assumption (pm, 2026-12-05; veto any).** Spec § 7's Gemini fork: keep Gemini in the pane with the same reuse-the-CLI-login method as Claude, ChatGPT and Grok, and let its row show whatever comes back (expired, or the 403). Chosen because it builds nothing new and is undone by deleting one row; the alternatives (drop Gemini, or a new `agy` fetcher) are a product call left to the operator.

**DONE MEANS**
1. Double-clicking the icon opens the app window.
2. The window holds a settings pane with one entry per agent (Claude, ChatGPT, Gemini, Grok, MiniMax). From it the operator can log in / authorize that agent so it is registered.
3. A newly registered agent appears in the E33.3 glance.

**First dispatch is `/architect`**: per provider, what login/authorization its usage API accepts. Then build.

**E33.4 met 2026-12-05** — `865f0afd`, `83234678`, `b8d7b305`, `c6451f74`; spec `docs/specs/desktop-agent-login.md` § 6 built, nothing from § 8. Checked by an agent that did not build it: a real double-click on the menu-bar icon opens one "minion" window, a second double-click opens no second one; the pane lists all five with a status word and sign-in line; a throwaway key saved to the keychain and recorded in plans.json, then removed. `localStatus` now names an expired login: on this Mac Claude, Grok and ChatGPT went `ready` → `expired` (Gemini already was; MiniMax stays signed in). Fix rounds: a focus refresh no longer wipes a half-typed key; commands show as code; the key goes to `security -i` on stdin, not argv; a failed save says "Could not save the key." Not proven live: a newly registered agent in the glance (code path only — no real login was made); whether the glance flashes before the window opens. ChatGPT reads `expired` in the pane while the glance may still refresh it (`credential()` lets ChatGPT through to `refreshChatgpt`, unchanged). Track's fc/lc span the same-day archive move, not only this part.

### E33.5 — Refresh
**Track:** start=2026-12-05T23:31:34Z sha=279dd4dc7385b237f2e1018a4f162a8761a0a640 end=2026-12-05T23:49:08Z fc=8 lc=181 tested=running-product

**Priority:** 1 · **Readiness:** blocked on E33.4 (same files) · **Done-means:** no `A#`.

**DONE MEANS** while the app runs, each registered agent's usage is re-fetched every 5 minutes, and the glance shows the latest.

**Spec** `docs/specs/minion-refresh.md` (`70fbcd07`, `/architect`). **Assumption (pm, 2026-12-05; veto any):** a click shows the rows already held (at most ~5 minutes old) instead of asking every provider again — clicks were what spent Claude's few allowed usage requests. A just-signed-in agent or a newly saved MiniMax key is still asked on the next click. After a 429 the error line replaces the last good number, because with no "last updated" time an old number would read as current. Build puts the logic in `tray/refresh.mjs` (no Electron) so it can be proven under `node`.

**E33.5 met 2026-12-05** — `99b28808`, `1de57880`. The app fetches at start and every 5 minutes; a click shows the held rows at once and queues a round; rounds never overlap; `retry-after` holds an agent back; a sign-in or saved MiniMax key is asked on the next click. Stub proof (call counts, settable clock): two clicks 1 s apart went 2 → 1 call per agent; Claude calls within a 202 s `retry-after` went 4 → 1; click after an hour asleep runs a full round; R6/R7 green. Live, checked by an agent that did not build it, screen locked so read over the page's debug port: one real `AXPress` on the icon showed all five held rows within 0.5 s (MiniMax `5h 97% left · week 76% left`; the other four expired-login lines), no credential. Not proven live: `retry-after` parsing against a real 429; the 5-minute tick's wall-clock timing. One piece of state beyond the spec: a per-agent forget counter so a round in flight cannot re-hold an answer from the old MiniMax key. ChatGPT's token-refresh error carries no `retry-after` (it comes from `sources.mjs`).

**E33 closed 2026-12-05 (`pm drive next`).** All five parts met.

```
E33    E33.1–E33.5 met: icon click glances usage, double-click opens the settings pane, logins report expiry, refresh every 5 min — the operator's "glance at quota, register each agent" with nothing inferred   −2 rows +0 tasks   PROBLEMS (4 defects found and fixed in-goal: wiped key on refocus, literal backticks, key in argv, silent failed save)   time E33.4 7h08m (span includes the same-day archive move) · E33.5 0h18m
```

### Proposed, not built

Promote any of these only on the operator's say-so: forgetting/unregistering an agent · showing unregistered agents as `Not registered.` · one-instance-only launch · a manual refresh button · a "last updated" time.

Quit shipped. The glance footer (`tray/glance.html` `#fQuit`) and the menu (`tray/main.mjs`, `tray/settingsroute.mjs`) both quit. Measured 2026-12-22.

## E35 — minion keeps its own logins, and shows where they match this Mac's

**Priority:** 2 · **Stream:** `desktop` · **Readiness:** met through E35.19, as the sections below record · **Created** 2026-12-06 · **Done-means:** no `A#`.

**Intent (operator's words, 2026-12-06).** *"it seems like mw needs to track its logins seperate and not share, but instead recognize where it's own logins are in sync with global ones. That would be a ui feature."*

**Why now.** Measured 2026-12-06: this Mac holds 16 Claude logins, one per Claude config dir (keychain `Claude Code-credentials-<sha256(dir)[:8]>`), across Max, Pro and Team accounts; 4 valid. minion reads only the default `~/.claude` one, an expired Pro login, so the glance says Claude is expired while the operator is signed in on Max. Codex (`~/.codex`) and Grok (`~/.grok`) each hold one login.

**Assumptions (pm; veto any).**
- "Its own logins" = minion stores each agent's credential under its own keychain service, made by signing in from the settings pane, and never reads or writes a CLI's login to fetch usage.
- "In sync with global ones" = the pane marks a minion login whose account is the same as a login a CLI on this Mac holds (e.g. "same account as `work`, `beta`"). It is a label only; nothing is copied either way.
- How minion signs in to each provider is `/architect`'s call in the spec, per provider, chosen by what that provider's sign-in and usage API accept.

**Several accounts per provider (operator, 2026-12-06).** *"several, thats the point. in theory it can have claude 1, claude 2, etc etc. Giving the use the ability to name them, but showing the correct icon for each"* — each minion login is an account the operator names; the glance and the pane show one row per account, with that provider's icon.

**Spec** `docs/specs/minion-accounts.md` (`96895642`, `/architect`). **Operator decisions 2026-12-06:** minion renews its own Claude, ChatGPT and Grok logins (overrides `desktop-agent-login.md` § 8); removing one account is built; the first launch after the upgrade offers to import the working logins it finds on this Mac, and the operator ticks which (promoted from Proposed). pm reading of "import" under "not share": an import never copies a token that rotates (a refresh token works once, so a shared copy breaks whichever side renews second); it starts that account's own sign-in, pre-named. A static key (MiniMax) is copied.

**Proposed, not built.** Signing a CLI in or out from the pane · a button that opens a terminal for sign-in.

### E35.1 — Accounts core: named accounts, own homes, per-account refresh
**Track:** start=2026-12-06T21:02:10Z sha=45b506efaf81931ac15e0475bcfa488cd8ca7299 end=2026-12-06T21:09:48Z fc=9 lc=687 tested=unit-stubs

**Priority:** 2 · **Readiness:** drivable · **Done-means:** no `A#`; the spec's "test that fails today" (a)–(c) red before, green after.

**DONE MEANS** `accounts.json` holds named accounts (add, rename, remove per R3, R4 and R7); credentials come only from each account's own home (R1); `snapshot()` returns one row per account with its provider; `refresh.mjs` holds back per account (R5); `plans.json` keychain entries migrate. Spec `docs/specs/minion-accounts.md` (`e355a414`), its "What changes, by file" list: `sources.mjs`, `fetch-usage.mjs`, `refresh.mjs`, and `main.mjs`'s glance rows only.

### E35.2 — Renewal: minion keeps its own Claude, ChatGPT and Grok logins alive
**Track:** start=2026-12-06T21:09:48Z sha=2d84cc3f2f7e3f9a8e8208a77601b0b992bd0b96 end=2026-12-06T21:12:24Z fc=3 lc=382 tested=unit-stubs

**Priority:** 2 · **Readiness:** after E35.1 · **Done-means:** no `A#`.

**DONE MEANS** an expired access token in an account's home is renewed once, under R6 (one at a time, both tokens written before the round goes on); a failed renewal shows "Login expired. Run: …" for that account only.

### E35.3 — The pane and the glance: add, name, rename, remove, icons, the same-account label
**Track:** start=2026-12-06T21:12:24Z sha=0a3c85d7becb5d75621faa924533ca35e5987bad end=2026-12-06T21:19:20Z fc=11 lc=487 tested=live-cdp

**Priority:** 2 · **Readiness:** after E35.1 · **Done-means:** no `A#`.

**DONE MEANS** the app window lists one row per account (icon, editable name, status, sign-in command or key field, "same account as …", Remove) with Add below; the glance draws each account's provider icon. R8, R9.

### E35.4 — Import at first launch
**Track:** start=2026-12-06T21:19:20Z sha=82a993cedfb76117a128f0051531b1b29e81e7de end=2026-12-06T21:29:56Z fc=5 lc=412 tested=live-cdp

**Priority:** 2 · **Readiness:** after E35.3 · **Done-means:** no `A#`.

**DONE MEANS** with `accounts.json` absent, the window opens once with the Import list; ticked rows become accounts under R10 and R11; MiniMax's key is copied and shows usage on the next round.

**E35.1–E35.4 met 2026-12-06** — `7404d3a5` `41b9e52d` (core), `2de1b3c6` `0a3c85d7` (renewal), `d873235f` `82a993ce` (pane, glance, icons, label), `b97b0386` `ec9d2ea0` `0224b857` (import), `ce9fdd42` (fix round). 30 stub tests, each part's checks shown red before green. Independent check by an agent that built none of it: 6 PASS, 0 FAIL, 1 UNPROVEN.
- A scratch account reads "not signed in" while this Mac's Claude logins are live (R1).
- Add, rename, duplicate refused, inline remove; `accounts.json` and `homes/` match the page.
- Icons in the pane and in the glance (opened by a real `AXPress`).
- "same account as `beta`, `alpha`, `work`, `user`" computed from `oauthAccount` alone.
- No email, token or expiry in either page's DOM or IPC.
- First launch opens the Import list by itself; Skip ends the offer for good. Importing a live Claude row left that CLI dir's `.claude.json` and keychain item `mdat` unchanged.
- Fix round, from the check: dead CLI token readers deleted; duplicate proposed import names; a stale inline error; a sideways scroll.

**Not proven live:** renewal against the real Claude and Grok token endpoints (the endpoint and client id are labelled unverified in code); a signed-in row on a page; the double-click itself (unchanged since E33.4, where it was proven). **Known risk (recorded, not fixed):** if the keychain write-back fails after Claude has issued a new token, the spent refresh token is lost and that account needs signing in again.

**E35 closed 2026-12-06 (`pm drive E35`).**

```
E35    E35.1–E35.4 met: several operator-named accounts per provider, each in its own home with its provider icon, renewed by minion, labelled where they match this Mac's CLI logins, imported at first launch without sharing a token   +0 rows +0 tasks   PROBLEMS (5 found and fixed in-goal: rename lost on Enter, duplicate import ids, dead CLI token readers, duplicate import names, stale error and sideways scroll)   time E35.1 0h07m · E35.2 0h02m · E35.3 0h06m · E35.4 0h10m
```

### E35.5 — The Import list as a scrolling table
**Track:** start=2026-12-07T00:06:15Z sha=a8c35ffce3064e8d4c1be380693971213f3ecf85 end=2026-12-07T00:10:22Z fc=4 lc=70 tested=live-cdp

**Asked 2026-12-06:** *"better import windows, with scrolling list and columns showing name of import, location/source, state"*

**Priority:** 1 · **Readiness:** ready · **Done-means:** no `A#`. The Import list is a table with a header row (tick, Name, Source, State) inside its own vertical scroll box; Source is the CLI folder (`~/…`) or key source each row came from; long values truncate with the full text on hover; the window never scrolls sideways. Import and Skip behave as in E35.4.

### E35.6 — A designed Import screen, reachable from config, and a first-launch wizard that reuses it
**Track:** start=2026-12-07T03:48:18Z sha=73415a033a6175d71f2cf14e6ce6fd5287f7841c end=2026-12-07T04:06:54Z fc=9 lc=1137 tested=live-cdp

**Asked 2026-12-06:** *"leverage a modern ui deisgner for the import screen in config, as well as the first time opening wizard"* · *"I'd like the import config to be a sub-dialog screen of the general config.  I'd also like a wizard like experience that visits and re-uses that same import screen"*

**Priority:** 1 · **Readiness:** design first (`docs/specs/minion-onboarding.md`), then the operator approves the mockup, then build. **Decision:** import is reachable after the first launch from the config window, so "offering import again" leaves the Proposed, not built list (the operator asked for it).

**Design approved 2026-12-06** (`73415a03`, mockup reviewed): build it; all live duplicate rows start ticked; Accounts becomes resizable (min 440 × 420).

**Correction 2026-12-06:** *"We don't want to show all logins if we can determine that they are the same login. i.e. if 10 repos all use the same claude credentials, and 10 others use another set, it would be better to glob those together into 2 imports"* → one Import row per distinct account (grouped by the non-secret identity key `sameAs` uses); Source shows the first folder "+N more" with all folders on hover; a group imports as one account. Supersedes the spec's duplicate badges and E35.4's "two Claude dirs on the same account both appear".

**E35.5 and E35.6 met 2026-12-06** — `32f50746` `b56f4654` (table), `73415a03` (design), `406cd39b` `45d22b2f` `c6401762` (sheet, wizard, grouping), `8688c923` (fix round). 41 stub tests. On this Mac 19 login folders show as 7 Import rows (3 Claude accounts of 10, 4 and 1 folders). Independent check: 6 PASS, 0 FAIL, 1 UNPROVEN (the shortened "same account as" label live, which needs a real sign-in); its two readability findings fixed. Not proven live: a signed-in card on the Sign in step.

```
E35.5–6  Import is a designed sheet inside Accounts and step 2 of a first-launch wizard, one component; logins that are the same account are one row   +0 rows +0 tasks   PROBLEMS (2 found and fixed in-goal: grouped Source truncated the folder, same-account label listed every folder)   time E35.5 0h04m · E35.6 see Track
```

### E35.7 — Back on every wizard step after Welcome

**Asked 2026-12-06:** *"ovver a back button in the wizard"* · **Priority:** 1 · Back on Sign in (→ Choose logins, imported rows read `added`) and on Done (→ Sign in); Back never undoes an import.

### E35.8 — minion runs the sign-in itself

**Asked 2026-12-06:** *"also don't have user run claude auth login in gterminal, mw can run it"* · **Priority:** 1 · **Readiness:** after E35.7 (same file).
A "Sign in" button on each not-signed-in account (Sign in step and Accounts) runs that account's own sign-in command with its home in the environment, shows progress, and refreshes the row when it exits. Takes "signing a CLI in from the pane" off Proposed, not built for minion's OWN accounts only (never a CLI's login, R1). Found while scoping: `codex` on this Mac is broken (`spawn …/codex-darwin-x64/vendor/…/codex ENOENT`), so ChatGPT sign-in fails until it is reinstalled.

### E35.9 — A settings gear on the glance

**Asked 2026-12-07:** *"the taskbar popup should have a settings icon bottom right that when clicked opens setting sscreens"* · **Priority:** 1 · **Readiness:** after E35.8 (both touch `main.mjs`).
A gear at the glance's bottom right; clicking it hides the glance and opens the app window (Accounts, or the wizard while it is pending), as the double-click does. The double-click stays.

**E35.7–E35.9 met 2026-12-07** — `2e3f5cf2` (Back on Sign in and Done), `0e8239cf` (minion runs each account's sign-in: Sign in button, Cancel, Open sign-in page, code field, "Show command" fallback; rehearsed without a TTY for claude, grok and the broken codex), `135fcdd4` (settings gear on the glance opens the app window). 44 stub tests; each read back live on a scratch root. Not proven live: a completed real sign-in (needs the operator in the browser); the gear under account rows and in dark mode.

```
E35.7–9  Back on every wizard step; minion signs its own accounts in; a settings gear on the glance   +0 rows +0 tasks   PROBLEMS (0)   time E35.7 ~0h10m · E35.8 0h05m · E35.9 0h01m
```

## E36 — minion keeps a usage history: trends per account, and which repos the usage went to

**Priority:** 2 · **Stream:** `desktop` · **Readiness:** needs a spec (`/architect`), after E35's accounts spec settles what an account is · **Created** 2026-12-06 · **Done-means:** no `A#`.

**Intent (operator's words, 2026-12-06).** *"mw should also regularily check the usage on the accounts (if necessary) to visualize the trends of usage over time. Even tracking which repos were being used, thus being able to visualize where the usage went and when"*

**Why-chain.** The glance answers "how much is left now". This answers "how did I spend it, where, and when". It needs a history kept on disk, which E33.5 deliberately did not keep (`docs/specs/minion-refresh.md`).

**Assumptions (pm; veto any).**
- "Regularly check (if necessary)" = the existing 5-minute refresh (E33.5) also records each account's answer to a local history. There is no second poller, and it never spends extra calls against rate-limited endpoints.
- "Which repos" = attribution read from what is already on this Mac, chiefly each agent's local session logs: Claude's per-config-dir transcripts carry the working directory and token counts. It is per provider and may be partial; the spec marks which providers can attribute and which cannot.
- "Visualize" = a view in the minion app window (double-click), not the glance.

**Proposed, not built.** Money estimates · exporting the history · alerts or notifications on a trend.

### E35.10 — Trash icon for Remove; a re-auth icon that signs a profile in again from scratch
**Track:** start=2026-12-07T13:59:48Z sha=cbd2570703202a45d159b331fb95c37962c78822 end= fc= lc= tested=

**Asked 2026-12-07:** *"in settings, change remove to a trash icon.  Add a clear re-auth icon as well.  This allows re-authorizing from scratch for that profile"* · **Priority:** 1.
Each Accounts row ends in two icon buttons: re-auth, then a trash can (Remove, still confirmed). Re-auth asks once, then clears only what minion made for that account (R7 minus the record: its home goes to the Trash and is remade empty, its keychain items are deleted), keeps the id and name, and starts that account's sign-in at once (MiniMax: its key field). Never touches a CLI's own login (R1).

### E35.11 — The minion logo and menu-bar icon
**Track:** start=2026-12-07T14:02:55Z sha=d3d8b3f0c806743ed785e967a72c4e29a4de4e08 end= fc= lc= tested=

**Asked 2026-12-07:** *"pull in these assets as logo and task bar icon, expand and cut up for use"* (one attached image: a solid upright pill with one round hole, at three sizes) · **Priority:** 1.
Part A: redraw the mark as a vector master (`brand/logo.svg`), then cut it to the menu-bar template icon (22 px and @2x) and an app icon set with `.icns`. Part B, after E35.10 (same files): show the logo in the app window (wizard Welcome, Accounts header).

**E35.10–E35.11 met 2026-12-07** — `e6afe506` (re-auth and trash icons on each Accounts row; re-auth shares `clearAccount` with Remove, trashes and remakes the home, keeps id and name, starts sign-in; also writes ChatGPT's `config.toml` that the spec promised and nothing wrote), `cf12f2c2` (vector `brand/logo.svg` within 1 px of the operator's mark; menu-bar template 22 px and @2x; app icon PNGs and `.icns`), `6935aa52` (logo inlined in the Accounts header and on Welcome, replacing the placeholder tile). 45 stub tests; each read back live on a scratch root, Accounts in light and dark. Not proven live: re-auth on a real signed-in account (needs the operator in the browser). Re-auth uses Lucide `refresh-cw`, not `rotate-ccw-key`.

```
E35.10–11  trash and re-auth icons per account; the operator's logo as vector, menu-bar icon and app icons   +0 rows +0 tasks   PROBLEMS (1 found and fixed in-goal: ChatGPT config.toml never written)
```

### E35.12 — Rescan in Accounts; re-auth gets a key icon
**Track:** start=2026-12-07T14:41:50Z sha=323def566caccbfaafe0afbf0081cf1d40e93262 end= fc= lc= tested=

**Asked 2026-12-07:** *"in settings, add a rescan button. Also the clear button needs a new icon, it looks like refresh.  Would a refresh operation also be usefulm these sessions hae expiry don't they?"* · **Priority:** 1.
Re-auth's icon becomes Lucide `key-round`. A "Rescan" button in the Accounts header (refresh icon and label) checks every account now: it re-reads each account's status, renews any expiring login and fetches usage (the round already renews: Claude ~8 h, Grok 7 d, ChatGPT via `refreshChatgpt`), and re-scans this Mac's logins so Import is current. pm's answer to "would refresh be useful": automatic renewal already happens every round, so a per-row refresh is not added; Rescan is the manual "now".

### E37 — The glance draws each login's usage, hover shows its details, a click opens its dashboard
**Track:** start=2026-12-07T14:49:40Z sha=e34b0e682945c717d90900aea0e32eae8c0ad6bd end= fc= lc= tested=

**Asked 2026-12-07:** *"When hovering over each login, that's where the full details should show, including trend mini representation, when th elogin expires. Clicking on a particular login will bring up full dashboard for that account.  The taskbar popup should show graphic representation, with color coding to indicate when below thresholds. red below 10, yellow below 20, green otherwise."* · **Priority:** 1 · **Stream:** `desktop`.
- The glance shows each login's windows as bars of % left: red below 10%, yellow below 20%, green otherwise.
- Hovering a login shows every window with its reset, a mini trend line, and when its login expires.
- Clicking a login opens a dashboard for that one account: E36's plan-over-time chart, then tokens by repo.

**Readiness:** the trend and the dashboard need E36's history, so this request is taken as the go-ahead for E36. Order: E36 part 1 (plan history: `windows` in `parse.mjs`, `onAnswer`, `history/store.mjs`, `query`) and the E37 design in parallel. Then E37 build. Then E36 part 2 (tokens by repo from session logs) fills the dashboard's second chart.

**pm assumptions (veto any):**
- Thresholds are on % **left**, per window.
- Login expiry is the stored token's expiry time. It is not secret; accounts R9 is amended to allow it.

### E35.13 — Enter never imports (bug)

**Found 2026-12-07** in E35.12's live check, proven by an independent investigation: two Enter presses in the wizard (Continue, then any Enter once the offer loads and `focusFirst()` moves focus into the table) imported every live login, MiniMax's key included, with no press of Import. Present since `c6401762`. Fix: no Enter-to-import shortcut on the Import screen, and async loads never move focus.

**E35.12–E35.13 met 2026-12-07** — `e34b0e68` (Rescan in the Accounts header: a full round through the refresher, holds respected, then a fresh import offer; re-auth uses Lucide `key-round`), `2238c5a3` (Enter never imports; the async offer load never moves focus). Live: Rescan read "Checking…"/disabled then "Rescan"; two Enters and five Enters from Welcome wrote no `accounts.json`; a click on Import with one row ticked made exactly one account. 51 stub tests. Every scratch `iahp-plan` copy made during the E35.12 check and the investigation was deleted and confirmed gone.

### E35.14 — Grok shows no stats at 0% used (bug)
**Track:** start=2026-12-07T16:32:18Z sha=cfdac35e76f71748785cbee5d953a09c56f94770 end=2026-12-07T16:36:55Z fc=3 lc=31 tested=live

**Asked 2026-12-07:** *"grok is signed in but I'm not seeing stats"*. Every Grok round since 09:40 read "Grok answered, but no allowance fields were in the body." pm's one live call (status 200) showed `config.currentPeriod` (weekly, started 15:12 today) and no `creditUsagePercent`: protobuf JSON drops zero-valued fields, so 0% used arrives as no field. Fix: with a period present and no percent, `parseGrok` reads 0% used (100% left).

**E35.14 met 2026-12-07** — `76564c6a` (red test from the real body's shape), `bed0822b` (a period with no percent reads as 0 used; neither still fails). 67 stub tests.

### E35.15 — Grok's real logo, and Grok bot usage on the same login

**Asked 2026-12-07:** *"use the proper grok logo for grok. Also track grok bot usage as part of that same credential."* Readiness: researching a licensed Grok mark and whether the CLI's sign-in can read consumer Grok (bot) usage.

**Grok bot usage, 2026-12-07.** Operator: *"Grok bot seems to be usage tracked seperately based on my usage checks"*. pm's probe: `grok.com/rest/rate-limits` answers 403 (code 7) to the CLI's OIDC token; the CLI's `/v1/billing` carries only the credit pool. Operator chose: add a one-time grok.com web sign-in on the Grok account, in its own window, to read chat limits. Design first (new stored credential).

**Replaced 2026-12-07.** The design `a72f50f5` (grok.com web sign-in) is not built: a public client reports grok.com's rate-limits frozen since 2026-11-21. pm proved that the CLI's own token reads xAI's Grok Bot meter (`wss://computer-hub.grok.com/v1/tools?role=bot_client`, `bot.usage`): SuperGrok Plus, 4.3% used, weekly reset. That is "the same credential", as asked. Building a `bot` window on the Grok account.

**E35.19 met 2026-12-07** — `e0b9b443`/`1cd52fbc`: a `bot` window ("Grok Bot") from `bot.usage`, fetched in parallel with billing over one short-lived socket; either half fails alone. Live: `included` 100% left, Grok Bot 95.7% left (SuperGrok Plus). 87 stub tests.

### E35.16 — "Minion" on every user-facing surface

**Asked 2026-12-07:** *"any ui/user facing can use \"Minion\" as the name, minion remains the repo, internal name"*. Paths, package, process, log, IPC and config names stay `minion`.

**E35.15 (logo) and E35.16 met 2026-12-07** — `a5cb37ba` (Grok mark from `@lobehub/icons-static-svg@1.107.0`, MIT; simple-icons has none), `de5df52c` (Minion in window titles, tooltip, wizard and page text; `productName` set, `userData` pinned at `minion`). Live on a scratch root: wizard titled "Set up Minion", Grok mark in the provider row, no new Application Support folder. 67 stub tests. Grok bot usage: Grok reports `isUnifiedBillingUser: true`, so the weekly meter likely already covers chat; asked the operator to confirm.

**E35.17 met 2026-12-07** — asked: *"is there real mininax and codex and gemini logo?"* `293200cc`: MiniMax mark from `@lobehub/icons-static-svg@1.107.0` (MIT). Gemini already used its real mark (simple-icons `googlegemini`). Codex: lobe-icons has a Codex mark; the ChatGPT login (which Codex uses) shows OpenAI's mark; asked the operator which to show.

**E35.18 met 2026-12-07** — operator: *"i think codex better."* `4857ad0f`: the `chatgpt` provider shows as "Codex" with the lobe-icons Codex mark; the id, header and code stay `chatgpt`. 70 stub tests.

### E39 — Minion as a local hub: MCP for agents, a browser extension reports in
**Track:** start=2026-12-07T17:41:28Z sha=2f157357f1ad3890daedbba9407e7ef752fabd8d end= fc= lc= tested=

**Asked 2026-12-07:** *"can mw run an internal server with mcp that can be used to track information more broadly for agent use"*, then *"I want read and write, in particular I want a browser plugin to be able to report information to mw, and mw act as the intermediary"*. Behaviour-heavy: design first (`docs/specs/minion-hub.md`).

**Design `2f157357`.** Stdio MCP relaying to a 0600 Unix socket inside the app; browser through native messaging; no TCP port. **Operator decisions 2026-12-07:**
- browsers: Chrome, Arc, Brave, Edge and Firefox;
- the extension reports web plan usage, a page on click, and open AI tabs;
- asked *"the hub would be part of minion watch wouldn't it, or are you suggesting a seperate process?"* — yes, the hub is inside the app. `minion mcp` is only the small command each agent tool starts to reach it.

**Slice A met 2026-12-07** — `7d72ec4d`/`99552b3f`: read ops over disk and a hand-written stdio MCP server. 80 stub tests. Live against the operator's data: `usage` answered all five accounts; `whoami` from this session named "Claude alpha". Extra file `hub/fixture.mjs` (a shared test helper), accepted.

**Slice B met 2026-12-07** — `19b3902e`/`315de926`: the app listens on `hub.sock` (0600); live reads; `note` and `event` writes with H4–H7 checks; the MCP relay with disk fallback; `records-` trimmed at 3 months. 100 stub tests. Live in the operator's app: socket mode 600, `usage` answers `live:true` for all five accounts, Grok Bot included.

**Slice C built 2026-12-08** — design `14b062e0` (H4 amended, H13 one sites list, `page` on click, `tabs` snapshot), build `7239a513`…`b811dcd9`, review fixes `97948be8` (durable `tabs.json`/`links.json`, install refuses symlinks and linked worktrees, H7 on decoded text; H4 narrowed to the MCP door — a process opening the socket directly can claim any `src`, as H9 already said). Host round trip against a stub socket; install into a scratch HOME for all five browsers (extension id `pjmoceilmnjnbjilklmeliaadgnimjco`). grok.com usage parser **unverified**; claude.ai and chatgpt.com usage are stubs (no endpoint in any spec). Not proven: any real browser; the running app validating a frame. Open to the operator: agents reading `page`/`tabs` send them to their own provider (kept, by design).

### E40 — Minion keeps its history for good

**Asked 2026-12-07:** *"I wan mw to retain its own cached copy of records so that trend histories can be analyzed and visualized even if the originating projects dissapear. So mw must be able to upsert that local cache with updates, maintain continuity or even deal with gaps (a project is deleted but then returns and is worked on months later)"*. **Operator chose:** keep forever, compacted — full detail for 13 months, then one entry per day per repo and account. Design first (amend `docs/specs/minion-history.md`).

**E40 met 2026-12-08** — design `9b12648d` (R10 changed, R12–R18), build `9b5595a3`/`4dde3790`, upgrade re-planned as its own phase `88721869`/`9af258fa` and `b71e8f4d`/`bd7e7bef` after three reviews found double counts in upgrading a pre-E40 `scan.json`, follow-ups `fa8741f5`. Nothing in history is deleted; months past 13 compact to one line per UTC day; each record is counted once by its own id; a repo that returns continues as the same row with a gap; dashboard gains All. Real-data copy: 844 old cursors upgraded in 5 passes (max 1014 ms), totals unchanged; day compaction at a 2028 clock kept every counter. 63 stub tests. Not proven: the All range drawn in the window; the first upgrade on the operator's live app (happens at next restart).

### E38 — Which repos and projects use each login
**Track:** start=2026-12-07T16:55:14Z sha=293200ccc1526f5dbda81c7cb11d4396277e07f0 end=2026-12-07T17:04:31Z fc=9 lc=875 tested=live

**Asked 2026-12-07:** *"in the details accounts section, i'd like the repos and projects that are using that same agent auth to be identified"*. Lives in the account dashboard; shares its data source with E36 part 2 (tokens by repo from local session logs). Readiness: researching what local data links a session's working directory to a login, per provider.

**E38 and E36 part 2 met 2026-12-07** — `51decb09` (design in `docs/specs/minion-history.md`: one box "Repos using this login", identity before path, session-owner record wins, worktrees fold by root commit, † for guessed logins), `3c1baad2`/`1d6c8a8e` (`history/logs.mjs` reads Claude, MiniMax, Codex, Grok and Gemini logs within 1 s per round with cursors; `repos(range, ids)`; tokens trim and compaction; `app-repos`), `1eee38f1` (the box: stacked bars, table with last used, sessions, tokens and cache reads, shared note, "since" footer). 70 stub tests. Scratch scan of the real logs: 16–21 passes to backfill, then ~230 ms a round. Live: the operator's app wrote `tokens-2026-12.jsonl` on its first round and `repos()` returns rows for the right Claude logins; the backfill fills the rest over ~20 rounds. Found: Grok and Codex input counts include cached reads (spec R6 amended). Not proven: the box rendering real `app.repos` data in Electron (checked with a fixture only).

**(Promoted to E39 on the operator's go, 2026-12-07.) An MCP server in Minion.** Asked 2026-12-07: *"can mw run an internal server with mcp that can be used to track information more broadly for agent use"*. A question, answered with a recommendation; awaiting the operator's go.

```
E35.12–13  Rescan and key icon; Enter never imports   +0 rows +0 tasks   PROBLEMS (1 found and fixed: two Enters in the wizard imported every live login, present since c6401762)
```

**E36 part 1 and E37 met 2026-12-07** — `213c30aa`/`02ec2402` (plan history: `windows` from every parser, `onAnswer` on real fetches only, `history/store.mjs` record/query/trim, `app-history`), `1ba5de81` (design: `docs/specs/minion-glance.md`, accounts R9 amended for usage numbers and login expiry times), `870c4d3b`/`863c980a`/`de83e959` (glance bars by % left, red <10 and yellow <20 with glyphs; hover card window with 24 h sparklines, gaps, login expiry and Checked; click opens the dashboard; `loginOf` returns only state and time; lowest-left bucketing), `15be418a` (account dashboard in the app window: tiles, login line, Plan left over time 24 h–13 mo with gaps, resets and legend, tokens empty state, chevron on each Accounts row). 65 stub tests; live on scratch roots with seeded history and the inert `IAHP_FAKE_USAGE` hook. The operator's real app recorded its first 5 samples at restart. Not proven live: the card and dashboard against real Claude/MiniMax answers (the checks avoided the keychain); chart keyboard navigation. Next: E36 part 2, tokens by repo from session logs, fills the dashboard's empty box.

```
E36.1+E37  plan history on disk; glance bars with thresholds, hover card with trends and login expiry, per-account dashboard   +0 rows +0 tasks   PROBLEMS (0)
```

### E41 — Each login in the glance gets a gauge tile per window: ring, one number, a mini trend

**Asked 2026-12-09:** *"here's an example of what I'd like the usage to look like in the taskbar visual for each login. The headline number doesn't need to repeat."* The example (operator's image, described): two dark rounded tiles side by side. Each has a caps title (`WEEKLY TARGET`, `LAST 5 HOURS`), a thick circular ring gauge with the percentage and a small label in its centre, and beside the ring the same percentage large, a sub-line `(390 / 500 kWh)`, and a mini chart: a smooth filled line over the days Mon–Sun on the weekly tile, five bars over 1h–5h on the 5-hour tile. · **Priority:** next · **Stream:** glance.

**Intent.** Today a login's row in the glance is a thin bar per window. The operator wants each window drawn as a tile like the image, so the state of a plan reads at a glance as a shape, not a sliver. "The headline number doesn't need to repeat": the percentage appears once per tile, not in the ring and again beside it.

**Why-chain.** Why: the glance is the product's main surface (E33.3), and bars at 6 pt tall carry the number but not the shape of use. Why now: the history the trend needs exists (E36/E40), so the tile can carry the trend that today only the hover card shows.

**Done means:** A187–A209 (docs/ACCEPTANCE.md, `b6367e2`), drawn from the glance spec's E41 section.

**pm assumptions (veto any):**
- The tile shows **% left**, like every surface since E37 (glance spec R4, thresholds on % left); the ring fills with what is left and takes the level colour (R1, R2 unchanged).
- The sub-line shows absolute numbers only where a provider sends them; none of the five does today, so it shows the reset (`resets in 1 h 12 m`) instead. No invented units.
- One tile per window the glance shows today (R3: `5h` and `week`, plus any window below 20% left). The 5-hour tile's bars are the last five hours; the weekly tile's line is the last seven days, from history; a gap stays a gap (R6).
- The hover card and the dashboard are unchanged.
- A rate-limited or erroring login keeps its last good tiles, marked held with their age (glance spec, E37; never built: `refresh.mjs` overwrote them, measured 2026-12-09). E41's build fixes that.

**Proposed, not built:** absolute usage units · a per-tile click target · animation of the ring beyond R10's rules.

**E41 design 2026-12-09** — `a3997cb`: `docs/specs/minion-glance.md` § The glance, as tiles (E41). 400 pt glance, two tiles per row, the number once in the ring centre, reset line and mini chart beside it (5h: five hourly bars; week: 7-day line; other windows: 24 h line), flat level-colour arc, held answers keep their last good tiles (T9). Build must also restate refresh spec R4, which still describes the overwrite. Awaiting the operator's look at the mockup before the build. Mockup re-rendered from the spec 2026-12-09; criteria A187–A209 written.

### E42 — Accounts page shows a calendar of the next few weeks with each login's subscription renewal

**Asked 2026-12-09:** *"I want mw in its global usage page, to show a calendar view of next few weeks and show when each account subscription is renewing, or annual renew dates is applicable"* · **Priority:** next · **Stream:** accounts.

**Intent.** The operator pays for several agent plans across several logins. The Accounts page (the one page that lists every login) gains a calendar of the coming weeks. Each login whose subscription renews in that span appears on its renewal day, with its provider icon and name, and whether the plan renews monthly or yearly. A yearly plan appears only in the week it renews.

**Why-chain.** Why: renewals are money leaving on dates the operator does not see anywhere in one place, and with several logins per provider they are easy to lose track of. Why here: the Accounts page already lists every login; the calendar answers "what is about to bill" for all of them at once.

**Done means:** no `A#` yet; `/qa criteria` draws them from the spec this epic commissions (`docs/specs/minion-renewals.md`).

**pm assumptions (veto any):**
- "Global usage page" = the **Accounts** page in the app window; there is no other page that spans every login.
- **Renewal dates come from the operator, once per login**: a renewal date and a cycle (monthly or yearly), set on the login's row or dashboard. None of Claude, ChatGPT, Gemini or MiniMax reports a subscription renewal date to minion today. Grok's billing answer carries a period end (`parseGrok`, `currentPeriod.end` / `billingPeriodEnd`); where it is present it is shown as the date, and the operator's entry is not required for that login. No date is guessed.
- **Span: the next 6 weeks**, starting from this week, as a week-per-row grid. A login with no renewal date set is listed under the calendar as "No renewal date set", with the control to set one.
- A monthly renewal on a day the month lacks (the 31st) falls on the month's last day.

**Proposed, not built:** prices or a total spend per renewal · reminders or notifications · reading renewal dates from a provider's web billing page · a renewal on the glance or the hover card.

**E42 met 2026-12-09** — spec `63c39a6` (`docs/specs/minion-renewals.md`, R1–R8; renewal `{date, cycle}` on the account record, Monday-start six weeks, operator entry beats Grok's period end, Grok's end shown once "from Grok"), build `8f1081a`…`871c13c`, fix round `8093ac7` (a malformed stored entry is no entry, so one bad record cannot hide the section; Set… overwrites it). Independent check by an agent that built none of it: R1–R8 PASS on the module and the write gate across four time zones and both DST changes; one defect found (malformed on-disk entry threw and hid the section) and fixed, original repro re-run by pm and now returns it as unset. 18 renewals tests. Live on a scratch copy (builder only): calendar, list, editor, rename keeps, remove drops. Not proven: the page drawn by an agent that did not build it, dark mode, `app-changed` when Grok's end moves, the operator's own app (not restarted). **Amended 2026-12-10 (`7a9349b`):** Grok's "period end" is its weekly usage-pool reset, not the billing renewal, so the "from Grok" date is withdrawn (R4/R5); every login's renewal is the operator's entry. Seen, not fixed (outside the file list): ChatGPT's icon is a blank tile on Accounts rows and chips (`tray/icons/` has no `chatgpt.svg`); with five accounts the Renewals section sits below the list and needs a scroll; chip names truncate at the minimum width.

### E43 — The app window becomes a Mac-style Settings window: topics on the left, the chosen topic on the right

**Asked 2026-12-09:** *"settings screen should be like mac settings. topics on left, section contents on right. Currently there should be one section called accounts"* · **Priority:** now · **Stream:** accounts.

**Intent.** The app window (opened by double-click, the icon menu's Open and Settings, and the glance gear) is laid out like macOS System Settings: a sidebar listing topics, and the selected topic's contents on the right. Today there is one topic, Accounts, holding everything the Accounts page holds now (the account rows, Add, Renewals).

**Why-chain.** Why: the operator knows the Mac Settings layout, and a sidebar gives later topics a place to go without redesigning the window. Why now: the icon menu just gained a Settings item (`1d3ae4e`), and it should land somewhere that looks like settings.

**Done means:** no `A#` yet. The build brief's checks, judged on a scratch launch by an agent that did not build it.

**pm assumptions (veto any):**
- One window, not two: Open and Settings both open it; the first-run wizard keeps its own layout with no sidebar.
- A login's dashboard (a glance row click) opens in the right-hand pane with a `‹ Accounts` back button, the sidebar staying, as macOS does for drill-in pages.
- Sidebar topics carry a small coloured rounded-square icon, like macOS. The window title is the selected topic's name.

**Proposed, not built:** a search field in the sidebar · more topics (General, Notifications, …) · translucent (vibrancy) sidebar.

**E43 built 2026-12-09** — `542690a` (sidebar + pane, 720x480, title follows topic), fix `79524d2` (panes open at the top; wizard's last line and the tray tooltip reworded). Seen: a stubbed headless render of the Accounts pane from its top and of a login's dashboard in the pane (scratchpad captures). Not proven: the scrolled-to-Renewals open seen once in the builder's live capture was never reproduced, so its fix is a blanket reset; the wizard-to-Settings handover in the live app; dark mode.

### E44 — Low-usage alerts

**Asked 2026-12-10:** *"can minion add system alert functionality. Alert when under x%"* and *"Alert when reset"* · **Status:** built · **Stream:** accounts.

**Intent.** A macOS notification when a window's % left drops below two thresholds (default 20 and 10), once each per period, and optionally when a window resets after a low alert. A Notifications topic in Settings holds the master switch, thresholds, reset mode, per-account mute and a test button. Spec: `docs/specs/minion-alerts.md`.

**Done means:** `cd tray && node --test alerts.test.mjs` passes: first crossing, second threshold, no repeat, re-arm after reset, restart persistence, muted account, master off, held/error rows, Grok's two meters, reset alerts (modes, week over 5h supersede). Not proven: the real notification and its click in Electron, the macOS permission prompt, dark mode of the pane.

### E45 — Appearance settings

**Asked 2026-12-10:** *"have an appearance config section. Allows selection of colors for week or subweek usage lines. Allows what levels switch to red or yellow bar indicators. Customize project colors, i.e preset certain repo names to be a specific color in graphs, like static ips (if its found it uses it, but otherwise reserves the color)"* · **Status:** built · **Stream:** accounts.

**Intent.** An Appearance topic in Settings: colours for the Week and short-window usage lines, the yellow and red levels (default 20 and 10, separate from alert thresholds), and pinned repo colours that are reserved from the palette and never folded into Other. Spec: `docs/specs/minion-appearance.md`.

**Done means:** `cd tray && node --test` passes, including `appearance.test.mjs` (levels, cleaning, dark variant, colour assignment, page copies in sync). Not proven: the native colour picker and live redraw in real Electron.

### E46 — Projects: inspect one project at a time

**Asked 2026-12-11:** *"can you add a 'projects' page that allows inspection on a project by project basis, showing location, accounts that is uses, total token usage and graphs and visualization, file count, line count, major language and framwork used."* Then: *"(for projects that have been discovered)... Also allow the manual registration of projects, or scanning of directories."* · **Priority:** now · **Stream:** accounts.

**Status:** built. `docs/specs/minion-projects.md` names `tray/projects/` and the Projects topic. Measured 2026-12-22: the sidebar lists Projects (`tray/app.html`).

**Intent.** A Projects topic in Settings lists every project minion knows: the ones seen in AI session logs (discovered) and the ones the operator adds by hand or by scanning a folder. A project's page shows where it lives, which accounts it spent tokens on, its token use over time, and what the code is (files, lines, major language, frameworks, git state). Spec: `docs/specs/minion-projects.md`.

**Why-chain.** Why: the Accounts page answers "which repos used this login"; the operator also needs the other direction, "for this project, which logins, how much, and what is it". Why registration: a project with no AI sessions yet, or whose sessions are not in the logs, still deserves a page.

**Done means:** `cd tray && node --test projects/*.test.mjs history/store.test.mjs` passes (framework detector, language table, line counting and binary skip, cache key, registry merge/hide, scan candidates, list and usage aggregation); the real code-stats worker run against this repo prints plausible numbers; stubbed-page captures of the list, a project page and the scan sheet. Not proven: the native folder picker, Reveal in Finder and the worker thread inside real Electron, dark mode on a live window.

**Amended 2026-12-11 (E46b):** *"don't scan everywhere, allow for scan folders to be added and managed in a seperate window... entire recursive tree of a registered folder will be searched... Projects that look like a clone of one another should be combined and not reported twice."* Projects are now only what is under approved folders (suggestions come from the session logs; a Project folders window; recursive search in a worker), clones are one entry with a Copies screen, and tokens count once. Spec R17-R27.

**pm decisions:** `global` and the home folder itself are not projects. Code stats never read more than line counts. Model split is not offered (the token lines carry no model, history R5).

### E48 — Usage: one page for overall usage

**Asked 2026-12-11:** *"a usage top level page should be made for viewing overall usage, allows an alternative way to navigate down to accounts or projects, but focuses on global trends."* · **Priority:** now · **Status:** built · **Stream:** accounts.

**Status measured 2026-12-22.** `docs/specs/minion-usage.md` names `usageOverview`, `app-usage`, and the Usage topic, and the window opens on Usage (`tray/app.html`). The "not proven in Electron" line below still stands.

**Intent.** A Usage topic, first in Settings and the window's opening topic: headline tiles for the range (total tokens, change against the previous equal period, active accounts and projects, busiest day), a stacked trend chart by provider, account or project, top accounts and top projects side by side, a plan-headroom strip across every subscription, and a day heatmap. Every series, row and strip entry opens the account or project it names. Spec: `docs/specs/minion-usage.md`.

**Why-chain.** Why: today usage is seen one account or one project at a time; the operator needs one place to see whether AI use is rising or falling and where it goes, then to click down to what drives it. Why no new data: the numbers are the token and plan history already recorded (E36, E40); the page only adds up what is there.

**Done means:** rules U1 to U13 of `docs/specs/minion-usage.md`: `cd tray && node --test` passes (including the aggregate's tests in `history/store.test.mjs`); the aggregate run against the real history agrees with the account pages; stubbed-page captures of Usage by provider, by project, 13 mo with the heatmap, and at 700 px. Not proven: Electron itself (the window, IPC, live redraw).

**Proposed, not built:** per-model split (the token lines carry no model, history R5) · comparing two custom ranges · export.

### E49 — Skills: which skills each model can use, shared or its own

**Asked 2026-12-11:** *"Add a new section to Minion called Skills. It should locate the skills for each model (Claude, ChatGPT, Gemini, Grok, MiniMax): find where each one's skills are stored on this machine and surface them in the Skills section, similar in spirit to how the Projects and Usage pages work."* Surface *"shared skills (show which models use each) and model-specific skills - without double-counting"*. Added the same day: shared-versus-unique at a glance, automatic discovery plus manual add and ignore of skills folders, skill use from the work tally (per skill and per project), and "Inject the tally skill" (one portable line per instructions file). · **Priority:** now · **Status:** built, awaiting the operator's look in the real app · **Stream:** accounts.

**Intent.** A Skills topic after Projects: tiles, a shared-versus-only overview with model overlaps, a model filter and a list with five fixed model slots per skill; a skill page with Also on, Locations, Details and Used in; a Skills folders sheet; the project page's Skills used; an inject sheet that writes one line to the instructions files and installs Minion's own sh and PowerShell counters. Spec: `docs/specs/minion-skills.md` (S1-S31, with the table of where each model keeps skills on this Mac).

**Why-chain.** Why: the operator runs several AI CLIs on one Mac and cannot see which skills each can use, which are shared, which are unique. Why the identity is the realpath: one folder reached by symlink or shared config must count once. Why own scripts: the existing tally is bash and lives in one repo; the injected line must work on Mac, Windows and Linux and never fail an agent.

**Done means:** S1-S31: `cd tray && node --test` passes (318 at build); a node run of the scanner on this Mac (144 skills, 107 shared, 0.4 s); stubbed-page captures of the list, one model, a shared skill's page, a variant, both sheets and the project page. Not proven: Electron itself, the PowerShell script (not run), any write to a real instructions file (pm does the first with the operator's go-ahead).

**pm decisions:** MiniMax shares Claude's config folders (claudex), so it is listed as sharing Claude's skills; marketplace catalogues are not libraries; Gemini is not credited with `~/.agents/skills` until verified; models are ticked per added folder (several = shared) instead of a select.

**Proposed, not built:** skill use read from session logs · editing, installing or deleting skills · a glance or card · a Windows run of the PowerShell script.

---

## pm backlog seeded 2026-12-23 (ids `M#`)

pm-owned. Seeded 2026-12-23 from `docs/specs/*.md`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`.
The pre-extraction E-numbered epics (E33–E41) are kept above; new ids are `M#`.

**Done-means is a pointer to `A#` criteria in `docs/ACCEPTANCE.md`. None exist yet** (`/qa criteria` has not run), so every epic below is **not drivable** until its criteria land. Status "built" = code exists at the cited place; not run or verified live.

## Freshman statement
Minion shows how much of each AI plan you have left, from the menu bar, so you stop running out mid-task.

## Epics

### M1 — Close the docs/code gap (priority 1, stream: docs)
**Intent:** the specs say things the code contradicts, and agents read the specs. Reconcile them.
**Why:** a wrong spec sends the next agent to rebuild what exists or trust what doesn't.
**Known divergences (researcher-found, 2 re-measured by pm):**
- `tray/usage/providers.json` is promised by REQUIREMENTS, ARCHITECTURE and `minion-plans.md` as a boot-critical catalog. **Not found anywhere; `sources.mjs:18` still holds a JS `PROVIDERS` array** (pm-measured). Either build it (M2) or retract the "Decided" text.
- Quit item is built (`tray/main.mjs:1584`) but listed "Proposed, not built" in 6 docs.
- T-MCP-SURFACE `activity`/`events` built (`tray/hub/mcp.mjs:36,38`) but marked not built in `minion-hub.md:174`, `ARCHITECTURE.md`.
- `toolbar-glance.md` says no `default_popup`; both extension manifests set it.
- Manual refresh / "last updated" listed unbuilt in 4 specs; `Checked` time is built (`tray/main.mjs:341`); manual refresh button unverified.
- ARCHITECTURE/README say macOS-only; `minion-platform.md` and `tray/dist/win-unpacked` say Windows exists.
**Readiness:** drivable once criteria exist; docs-only, low risk. **Tier:** standard.

### M2 — Plan catalog as data (priority 2, stream: usage)
**Intent:** provider/plan characteristics live in a JSON card, not in parsers (operator decision T-PLAN-CATALOG, 2026-12-16).
**Status:** decided, **not built**. Spec `docs/specs/minion-plans.md`.
**Fork for user:** build it, or retract the decision. pm recommends build (it was an explicit operator decision). `ONTOLOGY.md` already lists Antigravity as a provider, so the catalog and ontology also disagree on provider count.
**Readiness:** blocked on the above and on criteria.

### M3 — Verify live what is only claimed (priority 3, stream: quality)
**Intent:** several shipped features were never seen against a real provider or device.
**Items:** renewals calendar (`minion-renewals.md:32`, UNVERIFIED LIVE); phone companion QR scan, firewall prompt, Tailscale (`minion-companion.md:167`); Grok Bot meter (`minion-accounts.md:197`).
**Done-means:** per-item `A#` via `/qa criteria`, proven by `/qa accept` against the running app.
**Readiness:** needs real accounts/hardware — user-supplied; flag when reached.

### M4 — Small proposed features (priority 4, stream: tray)
Promote only on the operator's say-so (REQUIREMENTS): "Not registered." for unregistered agents, one-instance-only launch (no `requestSingleInstanceLock` found), registering an agent from the glance, manual refresh button (if unbuilt). **Not ready:** none are chosen.

### M5 — Hub/MCP currency (priority 4, stream: hub)
MCP is spoken at `2025-06-18`; current revision `2026-07-28`; extension wire carries no version (`minion-hub.md:176-177`). **Readiness:** needs an `/architect` look at the version-negotiation approach first.

### M6 — Backlog parked in specs (priority 5, unscheduled)
Each spec's "Proposed, not built" list: glance (`:534`), history (`:184`), plugins (`:302`), skills (`:93`), platform incl. Linux installer (`:141`), companion non-goals and open questions (`:134-150`), onboarding questions (`:293`). Not epics until the user picks one.

## Assumptions pm filled (veto on review)
- M1 ranked first because it is cheap and de-risks every later dispatch.
- Priorities 2–5 are pm's ordering, not the operator's.
