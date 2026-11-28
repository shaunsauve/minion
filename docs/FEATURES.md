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
- Desktop window — journey: none — concept: Shell

**The two `none`s are a gap in the catalog, not in the product.** The desktop app is built —
`desktop/` holds `cli.mjs`, `instance.mjs`, `main.mjs` and `policy.mjs`, `E28.2`–`E28.4` each
carry a `core-open=0` verdict line and `E29`'s reads `perceptual=MATCHED` — and no journey
covers it: all sixteen journeys in `docs/USER-JOURNEY.md` are console journeys. The intent a journey would carry is
already written: `docs/EPICS.md` § E28.2 holds the prose, § E30.2 holds the newer one. The
gap is a row in `docs/TODO.md` (`T-DESKTOP-JOURNEY`).

**Five concepts resolve to the journey, not to `ONTOLOGY.md`.** `Card`, `Private file`,
`Prompt`, `Login` and `Cost` are the console's own nouns; the ontology defines none of them,
and each is used here as its journey names it.

**One name, two things.** `docs/DESIGN.md` § Shell is the console's chrome — the top bar and the
status line. `ONTOLOGY.md` § Shell is the desktop process in `desktop/`. The rows above tell
them apart; nothing else in the repo does.
