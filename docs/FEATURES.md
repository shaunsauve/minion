# Features — iahp

*pm-owned. One line per implemented surface a person can see. `journey:` points at
`docs/USER-JOURNEY.md`; `concept:` points at `ONTOLOGY.md`, or at the journey's own vocabulary
where the ontology defines no noun for that domain. Nothing here is copied from either file —
the journey says what the surface means, the concept says what the noun is, and this file says
only which surfaces exist.*

- Home — journey: J1 · concept: Registered project
- Setup — journey: J2 · concept: Marker
- Board — journey: J10 · concept: Card
- Sessions — journey: J9 · concept: Session
- Servers — journey: J6 · concept: Daemon
- Worktrees — journey: J11 · concept: Worktree
- Apocrypha — journey: J12 · concept: Private file
- Schedule — journey: J13 · concept: Prompt
- Connectors — journey: J14 · concept: Login
- Laya — journey: J15 · concept: Ranker
- Usage — journey: J16 · concept: Cost
- Console top bar — journey: J1 · concept: Registered project
- Console status line — journey: J6 · concept: Server
- Desktop menu icon — journey: none — concept: Shell
- Desktop usage surface — journey: none — concept: Plan remaining
- Desktop settings pane — journey: none — concept: Login
- Desktop account import — journey: none — concept: Login

**The four `none`s are a gap in the catalog, not in the product.** `docs/EPICS.md` E33 is the
desktop from scratch: one click on the menu-bar icon glances at the usage quotas of the agents
registered and logged in through the app; a double click opens the app, which holds a settings
pane to set up and register each of Claude, ChatGPT, Gemini, Grok and MiniMax; usage comes from
each provider's own API and refreshes every 5 minutes. It is built in `minion-watch/tray/`; the
E28 console-in-a-window shell is superseded and is archived at `minion-watch/icebox/tray.archive/` for
function reuse. All sixteen journeys in `docs/USER-JOURNEY.md` are still console journeys. The
gap is a row in `docs/TODO.md` (`T-DESKTOP-JOURNEY`).

**Five concepts resolve to the journey, not to `ONTOLOGY.md`.** `Card`, `Private file`,
`Prompt`, `Login` and `Cost` are the console's own nouns; the ontology defines none of them,
and each is used here as its journey names it.

**One name, two things.** `docs/DESIGN.md` § Shell is the console's chrome — the top bar and the
status line. `ONTOLOGY.md` § Shell is the desktop process in `minion-watch/tray/`. The rows
above tell them apart; nothing else in the repo does.
