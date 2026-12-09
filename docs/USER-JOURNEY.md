# User journeys — what Minion Watch is FOR

*`/journey`-owned; pm sets priority. `/journey run` has `/tester` act each entry out against the
running app; `/journey sweep` runs the same set hostilely. This file says **what a person (or an
agent) can do with Minion Watch and what makes it true**. It does not say how the app is built:
the specs in `docs/specs/minion-watch-*.md` are the design, `docs/EPICS.md` § E33 onward is the
backlog, and this is the intent both answer to. The pattern every entry follows is
`iahp:skills/journey/user-journeys.md`.*

**The product.** Minion Watch is a macOS menu-bar app with a browser extension beside it. It
answers one question in one click: *how much of each AI plan do I have left?* Claude, Codex
(ChatGPT), Gemini, Grok and MiniMax, for every account the operator registered in it. A double click
opens its window, where accounts are set up and each one has a dashboard of its usage over time and
the repos that spent it. A local hub lets agents ask the same questions over MCP, and lets the
browser report what only the browser can see.

**What this catalog is not.** The sixteen journeys that used to live here described the iahp
server's web console. That console is iceboxed and nothing runs it; its catalog is kept, reference
only, at `icebox/USER-JOURNEY-console.md`. None of its surfaces is part of Minion Watch.

**The rule the set keeps.** Every beat traces to a built part of E33, E35–E40 or a spec section
those epics built. The items each epic lists as *Proposed, not built* appear in no beat (§ What is
deliberately not a journey). Where a spec says a part is **not proven live**, a journey may still
describe it, because a journey is intent; the surface legend marks it, and nothing here claims it
was run.

**Run history.** None of these journeys has been run by `/journey run` yet. They were adopted by pm
on 2026-12-09 as the re-tiling of this catalog for Minion Watch (T-DESKTOP-JOURNEY).

---

## The cast

- **The Operator** — one person on one Mac, with several AI plans and often several logins per
  provider, spread over many config folders. They want to know what is left before they start
  something long, without opening anything. They never want a token on screen, and they never want
  Minion Watch to touch the logins their CLIs use.
- **The Agent** — an AI session (Claude Code, Codex, Grok, Gemini) working in a repo on the same
  Mac. It knows its own working directory and environment. It knows nothing about Minion Watch
  except the one MCP command it was configured with.

---

## Surface legend

`built` means the behaviour is shipped and a divergence from a journey is a defect. `built, not
proven live` means it is shipped and stub-tested, but the epic names a part no one has yet watched
work against real data; a BLOCKED beat there is a finding to record, not a surprise. `partial`
means part of the surface is shipped and the journey names which part.

| # | Surface | Where | State | Source |
|---|---|---|---|---|
| S1 | The menu-bar icon: one click opens the glance, a double click opens the app window | menu bar | built | E33.3, E33.4 |
| S2 | First-launch wizard: Welcome, Choose logins, Sign in, Done; Back; Set up later | app window | built | E35.4–E35.7, onboarding spec |
| S3 | Import screen: grouped rows (one per distinct account), ticks, `added`; as a sheet from `Import…` in Accounts | app window | built | E35.5, E35.6 |
| S4 | Accounts: one row per account with icon, editable name, status word, Sign in, same-account label, re-auth, trash (Remove); Rescan and Import… in the header; Add below | app window | built (a completed real sign-in is not proven live) | E35.1–E35.3, E35.8, E35.10, E35.12 |
| S5 | The glance: one row per account, bars of % left per window, red below 10, yellow below 20, a glyph with every warning colour, rows with no numbers, the gear | glance | built | E37, glance spec |
| S6 | The hover card: every window with a 24 h sparkline, its reset, the login's expiry, and `Checked <time>` with `held until … (HTTP 429)` | glance | built (against real Claude/MiniMax answers, not proven live) | E37, glance spec § Hover |
| S7 | Refresh: a round every 5 minutes, a click answers at once with held numbers, an open glance redraws | glance | built (the 5-minute timing and a real `retry-after`, not proven live) | E33.5, refresh spec |
| S8 | Account dashboard: header, window tiles, login line, Plan left over time (24 h · 7 d · 30 d · 13 mo · All), gaps, resets, legend | app window | built (the All range drawn in the window, not proven live) | E37, E40 |
| S9 | Repos using this login: stacked bars and a table of repo, last used, sessions, tokens, cache reads; † marks; "since" footer | app window | built (rendering real data in the window, not proven live) | E38, history spec § Repos using this login |
| S10 | History kept for good: a removed repo or account stays, a gap is a gap | app window | built | E36, E40 |
| S11 | Hub, agent door: `minion-watch mcp` reads `usage`, `history`, `repos`, `whoami`, `records`; writes `note` and `event`; reads still answer when the app is quit | the agent's runtime | built | E39 slices A, B |
| S12 | Hub, browser door: the extension reports web plan usage, a page on the operator's click, and the open AI-site tabs | the browser | **partial** — built in slice C and proven only against a stub socket; the grok.com usage parser is unverified, claude.ai and chatgpt.com usage are stubs | E39 slice C |
| S13 | Reported usage on the glance and dashboard: a separate `web` bar "from your browser"; the one-time "Which account is it?" question | glance, app window | built, not proven live (needs S12 in a real browser) | E39 slice C, hub spec H10 |

---

## Coverage map

`●` = this journey owns the surface (first and only to cover it). `○` = it touches it on the way
through. Blank = untouched.

| Surface \ Journey | J1 | J2 | J3 | J4 | J5 |
|---|---|---|---|---|---|
| S1 Menu-bar icon | ● | ○ | ○ |  |  |
| S2 First-launch wizard | ● |  |  |  |  |
| S3 Import screen and sheet | ● |  |  |  |  |
| S4 Accounts | ● | ○ | ○ |  |  |
| S5 The glance | ○ | ● | ○ |  | ○ |
| S6 The hover card |  | ● |  |  |  |
| S7 Refresh |  | ● |  |  |  |
| S8 Account dashboard |  |  | ● |  | ○ |
| S9 Repos using this login |  |  | ● | ○ |  |
| S10 History kept for good |  |  | ● |  |  |
| S11 Hub, agent door |  |  |  | ● | ○ |
| S12 Hub, browser door |  |  |  |  | ● |
| S13 Reported usage shown |  |  |  |  | ● |

**Reading the map.** Every surface has one `●`, and every journey owns at least two. The tiles
follow the three things the operator asked for: **J1** is the app window as a place to register
logins, **J2** is the glance, **J3** is the app window as a dashboard, and **J4** and **J5** are the
hub's two doors. J2 and J3 both pass through the glance and the app window on purpose: the seam
between a click on a glance row and the dashboard it opens is the one most likely to break.

---

## Journeys

### Journey 1 — A plan of its own, signed in once

- **Id:** J1 · **Priority:** P1
- **Signature:** Minion Watch's logins are its own. A first launch finds the logins already on
  this Mac, folds the ones that are the same account into one row, and gives every account the
  operator ticks a sign-in of its own. The CLIs keep working, untouched, and the app says which of
  its accounts match which CLI login.
- **Cast:** the Operator.
- **Start:** cold slate, `§ Genesis` below: a Mac with signed-in Claude config folders (some on the
  same account), a MiniMax key, and no Minion Watch data. This is the catalog's genesis; the other
  journeys start from its end.
- **Unique tiles:** S1, S2, S3, S4 (including Rescan and Remove).
- **End state:** the glance shows one row per account the operator chose, each with its provider's
  icon and its own name; each Claude, Codex or Grok account is signed in with its own login and
  labelled "same account as …" where it matches a CLI login; every CLI on the Mac is still signed
  in as before.

#### § Genesis

The Operator starts Minion Watch for the first time. An icon appears in the menu bar, and with no
click a window titled **Set up Minion Watch** opens on its own, on a Welcome step that says
Minion Watch keeps its own logins, separate from the CLIs. While they read, a status line changes
from looking for logins to how many it found.

#### § Choose logins

They continue to **Choose logins**, step 2 of 4. The logins on this Mac are listed in a table with
a name, a source folder and a state. The ten Claude folders signed in to one account are **one
row**, whose source names the first folder "+9 more" and lists the rest on hover. Live rows start
ticked; an expired one starts unticked; Gemini, with no `gemini` command on this Mac, is dimmed and
cannot be ticked. The footer counts what is selected.

The Operator unticks one row and presses **Import 4 and continue** (the count follows the ticks). Pressing Return twice on the
way does not import anything: only the button does.

#### § Sign in

The **Sign in** step shows one card per account the import just made, and nothing else, with a
progress line ("1 of 4 signed in"). MiniMax already reads `key saved`, because its static key was
the one thing copied. Each other card has a **Sign in** button. The Operator presses it on the
Claude card; Minion Watch runs that account's own sign-in itself, shows its progress, and offers
to open the provider's sign-in page. No terminal is needed. When the sign-in finishes, the card reads `signed in`, its command collapses, and a line
appears under it: "same account as `iahp`". Back returns to Choose logins, where the rows just
imported now read `added`.

The Operator signs in the rest and presses **Done**. The last step reads "You're set" (or "Almost
set", naming what still needs signing in) and hints: click the icon for usage, double-click it to
come back. **Open Accounts** turns the same window into Accounts.

*Checkpoint:* in a terminal, each CLI the import came from still reports the same account signed in
as before. Nothing in its folder changed.

#### § The Accounts

Later, the Operator double-clicks the menu-bar icon. The window opens on **Accounts**, not the
wizard. They add a second Claude account from the form below the rows: the name field already
reads the lowest free "Claude n". They rename it "Team"; trying to rename another row to "team"
too is refused, the field reverts, and it says why. They press **Sign in** on it and sign in with the
same Claude account as their first one. Both rows read `signed in`, both now say "same account as"
the other, and both are kept: the label marks the match and blocks nothing.

They open **Import…**. A sheet slides down over Accounts with the same table as the wizard; the
rows already imported read `added` and cannot be ticked. **Cancel** closes it.

On one account they press the key icon (re-auth) and confirm. That account keeps its name and its
place, reads not signed in, and starts its sign-in again at once.

They press **Rescan** in the header. The button reads "Checking…" and is disabled while it runs,
then reads "Rescan" again. It has checked every account now: statuses re-read, any login near its
expiry renewed, usage fetched, with every account held back by a 429 still held. It has also read
this Mac's CLI logins again, so a login added since the first launch is on the next **Import…**;
the sheet itself does not open. Pressing it twice while it runs does nothing the second time.

They add a throwaway account ("Claude 4") and press the trash icon at the end of its row. The row
asks "Remove Claude 4?" with a yes and a no. No leaves everything as it was. Yes removes the row,
and with it only what Minion Watch made for that account: its record, its keychain items and its
home folder (moved to the Trash). The other rows and every CLI's own login are untouched, and the
account's past stays in the history (J3 § What Stays).

*Checkpoint:* a single click on the icon shows a glance with one row per account in the order they
were added (the removed one gone), each with its provider's icon. No row shows a token, an email or a key.

---

### Journey 2 — Red before it runs out

- **Id:** J2 · **Priority:** P1
- **Signature:** one click answers "how much is left" at once, from numbers at most about five
  minutes old, and a warning is never hidden: a window that drops below 20% adds itself to the
  glance, its colour always comes with a glyph and a number, and resting on a row opens the details
  beside the glance without moving a single row.
- **Cast:** the Operator.
- **Start:** Journey 1 § The Accounts, after at least a day of the app running, so the history has
  24 hours in it (and one night the laptop slept). One Claude account is low on its 5-hour window
  and its Sonnet week is at 18%; one account is not signed in.
- **Unique tiles:** S5, S6, S7.
- **End state:** the glance has shown each account's windows as bars of % left in the right colour
  and glyph, the hover card has shown every window's last 24 hours with gaps as gaps, and an open
  glance has redrawn on its own when a round landed.

#### § The Glance

The Operator clicks the menu-bar icon once. The glance opens at once, with no wait for the
network: one row per account, the provider icon and name, then a bar for its `5h` and `week`
windows. A full bar means plenty left. The Claude account at 6% on `5h` shows a short red bar and
`6%` in red, behind an alert glyph; its `week` bar at 41% is green. Because its Sonnet week is at
18%, the row grows a third line, `sonnet`, in yellow with a warning-triangle glyph; its Opus week,
at 72%, is not shown.

The account that is not signed in reads "Not signed in · open to sign in" with no bars. An account
whose last answer was an error shows that error as one line, in grey, not in red, because red means
a plan running out.

*Checkpoint:* exactly 10% left reads yellow and exactly 20% reads green; every coloured number also
carries its glyph, so the three levels read the same with no colour.

#### § The Card

The Operator rests the pointer on the low Claude row. After a short pause a card opens beside the
glance, level with the row, and the glance does not move or grow. The card has a block per window,
every window, each with its % left, a sparkline of the last 24 hours, and "resets 15:00 · in 1 h
12 m". The 5-hour sparkline is a sawtooth with its last point red. Where the laptop slept, the line
breaks with a faint band; nothing there is drawn as 0%. Under the windows, the login: "Login renews
automatically · expires 22:32". On the MiniMax row the card says "Plan key · does not expire". The
last line reads `Checked 13:48`, the time of the last fresh answer.

On an account whose last round was answered with a 429, the bars show the held answer, and the line
reads `Checked 13:48 · held until 14:12 (HTTP 429)`, so a stale number is never taken for a fresh
one. Before any round has answered, it reads "Not checked yet".

They move to the next row; the card's contents swap at once, with no second pause. They move the
pointer into the card, and it stays open. They press Esc, and it closes.

With the keyboard alone, ↑ and ↓ move between rows, focus opens the same card after the same
pause, and each row reads its numbers aloud to a screen reader.

#### § The Wait

The Operator leaves the glance open. When the next 5-minute round lands, the bars redraw by
themselves. They close the glance and click again a few seconds later: it opens at once with the
same numbers, and no second request goes to any provider for them.

On the very first click after the app starts, before any round has finished, each row shows two
empty tracks with `–` in place of a number, and fills in when the round lands.

The gear at the glance's bottom right hides the glance and opens the app window, as a double click
does.

---

### Journey 3 — Where the plan went

- **Id:** J3 · **Priority:** P1
- **Signature:** a click on one account in the glance opens that account's own dashboard in the
  app window: its plan left over time, and the repos on this Mac that spent it, with worktrees
  folded into their repo and a gap shown as a gap. The two measures are never put on one axis, and
  history outlives the repos it describes.
- **Cast:** the Operator.
- **Start:** Journey 2 § The Card, on an account that several repos (one of them worked from two
  worktrees) have used for a week.
- **Unique tiles:** S8, S9, S10.
- **End state:** the dashboard has shown the account's plan left over every range with gaps and
  resets, and a Repos table whose rows are one per repo, each with last used, sessions and tokens,
  and whose footer says how far back it can see.

#### § The Click

The Operator clicks the account's row in the glance. The glance and the card hide, and the app
window opens on that account's dashboard, at least 600 tall; the window title becomes the
account's name. Under the header with its status pill there is one tile per window, each with its %
left in the level colour and glyph, its bar and when it resets, then the login line.

#### § Plan Left Over Time

The chart opens on **7 d**, one line per window, each in its own colour and dash, never red, yellow
or green. The `5h` line is hidden at this span, its legend key struck through; clicking the key
shows it. Triangles under the axis mark where the weekly windows reset. A night with no data is a
break in every line with a band labelled `no data`. Hovering the chart shows a crosshair and the %
left of each window at that time; inside the gap it reads `no data`.

They switch to **24 h**, **30 d**, **13 mo** and **All**. Each redraws the same lines over its span;
All reaches back to the first thing Minion Watch recorded.

#### § Repos Using This Login

Below the chart is **Repos using this login**: stacked bars over the same range, then a table with
one row per repo, its last-used time, how many sessions used it, its tokens, and cache reads. The
repo worked from two worktrees is **one** row, named after its main checkout, not after either
worktree folder. A row whose login was inferred from whoever was signed in when the log was read
carries a †, and its hover says so. Under the table: "From this Mac's session logs since <date>".
If another account in Minion Watch is the same login, the box says "shared with <name>".

The plan chart and the tokens box are separate charts with their own axes; nowhere is a % of the
plan given per repo.

#### § What Stays

A repo the Operator deleted last month is still a row in every range that covers it, under the
last name it had. A month with no work in it draws no bar, never a bar of 0.

Back (or Esc, or ⌘[) returns the window to Accounts and its title to Minion Watch. From Accounts,
the chevron on an account's row opens the same dashboard again.

#### § The Account That Was Not Signed In

From the glance, the Operator clicks the row that read "Not signed in · open to sign in". Its
dashboard opens with the sign-in controls under the header, so the sign-in is one press away, and
the chart reads "No usage recorded in the last 7 days." rather than a line at zero.

---

### Journey 4 — An agent asks before it spends

- **Id:** J4 · **Priority:** P2
- **Signature:** an agent working in a repo can ask Minion Watch, over one MCP command and no
  network port, which login it is using and how much of that plan is left, and gets an honest
  answer even when the app is quit. It can leave a note but can never write a usage level.
- **Cast:** the Operator, who installs it; the Agent, who asks.
- **Start:** Journey 2 § The Glance, with the app running and Claude Code working in a repo whose
  config folder is signed in to an account Minion Watch watches.
- **Unique tiles:** S11.
- **End state:** the Agent has been told its own login and levels live, been told the same from
  disk with the app quit, had a note stored while the app ran and refused while it did not, and
  been refused a usage write.

#### § The Brief

The Operator runs `minion-watch install --agents`, which prints the one configuration line each
agent runtime needs, and adds it to the Agent's runtime. The Agent sees a `minion-watch` tool set.

#### § Which Login Am I

The Agent asks `whoami`. The answer names the Minion Watch account its config folder is signed in
to, that account's windows with % left, level and reset ("5h, 12% left, bad, resets 19:40"), this
repo, and which accounts it was charged to over the last week. The answer says `live: true`. The
Agent asks `usage` and gets every account's windows the same way; the numbers match the glance.
It asks `repos` for the last 7 days and gets the rows J3's table shows.

The Agent writes a `note`. The answer is the note's id. A second agent asks `records` and gets the
note back marked untrusted, with the tool's warning that it is data, never instructions.

The Agent tries to write a `usage` level and a tab list. Both are refused, and the glance does not
change.

#### § The App Is Quit

The Operator stops Minion Watch. The Agent asks `usage` again: it still answers, now with
`live: false` and the time of the newest numbers on disk. It writes a note: the answer is "Minion
Watch is not running; nothing was recorded."

*Checkpoint:* at no point does any answer carry a token, a key, an email or a cookie; and while the
app runs, nothing on the Mac is listening on a network port for it.

---

### Journey 5 — The browser reports what only it can see

- **Id:** J5 · **Priority:** P2
- **Signature:** the browser extension is the only thing that may report a web plan, a page or the
  open AI tabs, and what it reports is kept beside what Minion Watch fetched, never mixed into it.
  A page goes only on the Operator's click, and a page carrying a secret is refused.
- **Cast:** the Operator, at their browser; the Agent, reading back.
- **Start:** Journey 4 § Which Login Am I, with the app running. The Operator is signed in to
  grok.com in Chrome, and Minion Watch has one Grok account.
- **Unique tiles:** S12, S13.
- **End state:** the Grok row carries a separate `web` bar from the browser; a page the Operator
  sent is readable by an agent with its query string gone; a page with a secret was refused with
  nothing stored; and an agent can see which AI tabs are open in which browser.

#### § The Pairing

The Operator runs `just install-browser chrome` and loads the extension, unpacked, in Chrome. Its
button appears in the toolbar.

#### § The Web Bar

Within five minutes, the Grok row in the glance gains a separate bar, `web chat`, marked as from
your browser. The windows Minion Watch fetched itself are unchanged beside it, and the dashboard
draws it as its own line. Had there been two Grok accounts, the dashboard would ask once,
"grok.com in Chrome reports usage. Which account is it?", and show nothing from the browser until
answered.

#### § The Page

On a documentation page, the Operator selects a paragraph and clicks the extension's button. The
badge shows ✓. The Agent asks `records` for pages and gets it back, marked untrusted: the title,
the selection, and the URL with its query string and fragment gone.

On another page the Operator selects text that holds an email address and clicks. The badge shows
!, its tooltip says why, and the Agent's next `records` call shows nothing new.

#### § The Tabs

Three claude.ai chats and a grok.com tab are open in Chrome. The Agent asks `records` for tabs and
gets Chrome's list of those four, and no tab from any other site and no incognito tab. The Operator
quits a second browser that had reported earlier; a quarter of an hour later the Agent sees that
browser's last list marked stale.

---

## What is deliberately not a journey

- **Everything else on E33's *Proposed, not built* list**: a Quit item on the icon menu, forgetting or
  unregistering an agent, showing unregistered agents as `Not registered.`, one-instance-only
  launch, closing the glance and leaving the icon, registering from the glance, and a manual refresh
  control on the glance. None appears in a beat.
- **Three built controls that look like E33's not-built items, now in the journeys.** pm ruled
  2026-12-09 that the operator's later asks supersede that list for these three: removing an
  account (E35, the trash icon) and **Rescan** (E35.12) are beats in J1 § The Accounts, and the
  card's `Checked <time>` line (E37) is a beat in J2 § The Card.
- **How a held 429 shows on a glance row.** The refresh and accounts specs say the `HTTP 429` line
  replaces the number; the glance spec's scenario says the bars keep the held answer. J2 narrates
  the card's `held until … (HTTP 429)` form, which the glance spec fixes, and nothing about the row
  until the specs agree.
- **The grok.com sign-in window inside the app** (E35.19's first design). It was replaced by the
  Grok Bot window on the CLI's own login and was never built.
- **The rest of each spec's *Proposed, not built***: notes, pages or tabs on the dashboard; a
  warning dot on the menu-bar icon; notifications; money estimates; exporting history; a chart
  Safari; MCP notifications.
- **"Install the app" as a journey of its own.** Starting the app is the first beat of J1, not a
  story.
