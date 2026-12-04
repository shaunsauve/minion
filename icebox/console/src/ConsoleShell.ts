import { LayoutEngine, PanelRegistry, CommandRegistry } from '@tswb/core'
import type { LayoutNode, PanelContext } from '@tswb/core'
import { asBackground } from './api.js'
import { DOMAINS } from './domains.js'
import { ConsoleState, showsSetup } from './state.js'
import { DomainPanel } from './panels/DomainPanel.js'
import { DetailPanel } from './panels/DetailPanel.js'

/** Under this width the nav is one row of names. docs/EPICS.md § E15.25 states the number,
 *  so it is the number, and it is the answer to ONE question: does the chrome fit on one
 *  line. It is not the answer to "is there room for the detail pane beside the list", which
 *  is a different question with a different number - see `WIDE_MIN`. */
const NARROW_MAX = 800

/** The narrowest LEAF the list can be given and still draw a board row. `console.css`'s
 *  `@container ic-row (min-width: 320px)` is the same floor for the card, and it is 32px
 *  smaller because the page padding sits between the leaf's edge and the card's own;
 *  320 + 32 = this. The 320 is measured, not chosen - `console.css` carries the
 *  arithmetic, and `iahp-desktop/console/tests/board-row-columns.mjs` re-measures the result across
 *  twelve widths on every commit. */
const LIST_LEAF_MIN = 352

/** THE WIDTH AT WHICH THE SPLIT MAY PUT THE DETAIL PANE BESIDE THE LIST, and it is not
 *  `NARROW_MAX`, which is the entire T-SWEEP-11 defect.
 *
 *  THE TWO QUESTIONS USED TO SHARE ONE NUMBER, AND 800 WAS THE ANSWER TO THE WRONG ONE.
 *  `arrangement()` asked `window.innerWidth < 800` and drove both the chrome and the split,
 *  so at 900px the shell drew a nav column (168px + its border) AND a 420px detail pane
 *  side by side, and the list leaf was left with 900 - 169 - 420 - 1 = 310px. Measured on
 *  the shipped page, the board row's title column read 635 / 295 / 219 / 195 / 155 / 95 /
 *  45 / ZERO px at 1440/1100/1024/1000/960/900/850/800, with the median card at 1615px
 *  tall and the worst at 2703px. At 800 the leaf was 211px, too narrow even for the
 *  STACKED row, so the card's own container query could not save it either.
 *
 *  So the split gets its own threshold, built out of the widths the shell actually hands
 *  out rather than out of the window:
 *      168 nav + 1 its border + 1 the sash + 420 the pane + 352 the narrowest usable leaf
 *  The nav's 168 is `console.css`'s `.ic-nav` and the leaf's 352 is `LIST_LEAF_MIN`; both
 *  are stated once and both are measured. `NARROW_MAX` stays 800 because the nav really
 *  does fit on one line at 900 and the page reads better for it: one question, one answer,
 *  and this is no longer two questions sharing a number.
 *
 *  THE CARD DEPENDS ON NEITHER. Its arrangement is `@container` on the leaf, so a layout
 *  that hands it a narrow box gets the stacked row whether or not this number agrees,
 *  which is what makes the band closed rather than closed-until-someone-re-picks 942. */
const WIDE_MIN = 170 + 420 + LIST_LEAF_MIN

/** The locked console. docs/DESIGN.md § Shell.
 *
 * The top bar, the nav and the status line are the host's own chrome; the domain area
 * is the LayoutEngine's, in `static` mode — resize only, no tab dragging and no dock
 * drops. That split is deliberate: the nav has to become a single horizontal row of
 * names under 800 pixels, which is a different arrangement rather than a different
 * size, and a layout tree expresses sizes. Putting the nav in the tree would have
 * bought one concept and cost the narrow case.
 *
 * The CommandRegistry below is CONSTRUCTED AND EMPTY. It is handed to the panels in
 * their context so a later part can register against it without rewiring anything, but
 * nothing is registered yet: rescan, project selection and navigation are plain click
 * handlers on this page. So the "command bus in front of real routes" this host is
 * meant to exercise for tswb is NOT exercised by E15.25 — that starts with E15.26,
 * where the first action a command would front (inject) exists. Said plainly because
 * an empty registry handed around reads like a wired one.
 */
export class ConsoleShell {
  private readonly state = new ConsoleState()
  private readonly registry = new PanelRegistry()
  private readonly commands = new CommandRegistry()
  private readonly engine: LayoutEngine

  private readonly topbar = document.createElement('div')
  private readonly nav = document.createElement('nav')
  private readonly layoutRoot = document.createElement('div')
  private readonly status = document.createElement('div')
  private readonly switcherRows = document.createElement('div')

  /** The arrangement currently applied, so a resize that stays on one side of 800
   *  does not re-apply a tree (which would rebuild every panel and lose the
   *  selection). */
  /** Arrangement plus whether a detail region is present — a domain change can add or
   *  remove that region without the width changing, and keying only on the width left
   *  a detail panel on screen for a domain that has none. */
  private appliedShape: string | null = null
  /** Whether the project switcher is open. It lives HERE and not in the DOM, because the
   *  top bar re-renders on every state change and a freshly built element starts closed —
   *  so the list shut itself the moment anything else answered, including the health read
   *  the page performs on its own. Measured: a click landed on a row that had vanished
   *  between the open and the click. */
  private switcherOpen = false

  constructor(root: HTMLElement) {
    root.innerHTML = ''
    this.topbar.className = 'ic-topbar'
    this.nav.className = 'ic-nav'
    this.layoutRoot.className = 'ic-layout-root'
    this.status.className = 'ic-status'

    const body = document.createElement('div')
    body.className = 'ic-body'
    body.append(this.nav, this.layoutRoot)
    root.append(this.topbar, body, this.status)

    const ctx: PanelContext = { state: this.state, selection: this.state.selection, commands: this.commands }
    this.engine = new LayoutEngine(this.layoutRoot, this.registry, ctx)
    this.engine.setLayoutMode('static')

    for (const d of DOMAINS) {
      this.registry.register({
        id: d.id,
        label: d.label,
        category: 'tool',
        package: 'iahp',
        closable: false,
        factory: () => new DomainPanel(this.state, d),
      })
    }
    this.registry.register({
      id: 'detail',
      label: 'Detail',
      category: 'tool',
      package: 'iahp',
      closable: false,
      factory: () => new DetailPanel(this.state),
    })

    this.state.subscribe(() => this.renderChrome())
    window.addEventListener('resize', () => this.applyArrangement())
    // The one door into navigation that also moves the layout. The nav's own click
    // handler already calls openDomain() directly because it has `this`; anything that
    // does not — Home's count buttons — goes through this instead.
    this.state.onNavigate = (id) => this.openDomain(id)
  }

  /** HEALTH IS RE-READ, because a single read at startup is a cache in front of it.
   *
   *  `docs/e15-server-design.md` marks `GET /health` `no-cache` and says why: it is "the
   *  canonical liveness answer (`pid`, `uptime_s`, `registry_taken_at`) — the exact shape of the
   *  amux `workers list` defect if a cache ever sat in front of it". Reading it once and never
   *  again IS that cache, relocated from an HTTP layer into the browser tab. Two independent
   *  perceptual judges found the symptom before anyone found the rule: `uptime` identical across
   *  every frame of two different capture sets, one of them spanning five seconds of wall clock.
   *
   *  ON A TIMER, not only on navigation. Re-reading when the operator moves between domains
   *  leaves the domain they are SITTING IN stale, which is where a frozen liveness number is
   *  read most and trusted most.
   *
   *  `parts` rides along and that is a bonus, not the reason. The same document is explicit that
   *  `parts` is "fixed once at startup" and "not a liveness answer, so caching it at startup does
   *  not collide with § The amux gate" — so within one server process it cannot go stale. The
   *  case where it could is a server RESTART while the page is open, and then `pid` changes too,
   *  which the liveness rule above already covers.
   *
   *  Ten seconds because the server describes this route as running no scan and doing one cheap
   *  read. It is a liveness readout; a number that updates slower than a person notices is the
   *  thing being fixed. */
  private static readonly HEALTH_INTERVAL_MS = 10_000

  /** THE SCHEDULE LIST RIDES THE SAME TICK, and not a timer of its own. A second interval
   *  would be a second thing to start, stop and reason about, and the two would drift;
   *  `iahp-desktop/server/server_schedule.py`'s pass asks its question every 20 seconds
   *  (`DEFAULT_PASS_INTERVAL_S`), so a ten-second read is comfortably more often than the
   *  thing it is watching. It is the same clock, the same "the page asked, not the operator"
   *  wrapper, and the same rule that a poll which changed nothing does not wake anyone —
   *  which is T-SWEEP-15, where a `* * * * *` schedule fired three times under a page held
   *  open for 165 seconds and the screen read `never` for all of it. */
  private async pollSchedule(): Promise<void> {
    // Only while the Schedule domain is ON SCREEN. Every other domain re-reads on navigation,
    // which is the whole of its freshness story, and a poll for a screen nobody is looking
    // at is a request nobody asked for.
    if (this.state.domainId !== 'schedule') return
    const d = this.state.domain()
    if (this.state.capability(d) !== 'live') return
    if (showsSetup(d.id, this.state)) return
    await this.state.loadSchedules(true)
  }

  /** THE SERVERS DOMAIN'S OWN FRESHNESS STORY, which navigation cannot provide.
   *
   *  Servers re-read on navigation, which was enough while every row was a recipe on disk and
   *  the only thing that changed a row was a verb this screen sent. E25.2 made that false: the
   *  operator now un-registers a daemon by DELETING A FILE, and the row they are looking at
   *  does not know it happened. The page would go on offering `start` for a daemon the server
   *  refuses to start, and `forget` would answer a refusal naming a recipe that has been gone
   *  for a minute — which is the "a button that silently does nothing" failure arriving one
   *  level up, in a screen that has stopped agreeing with the server about a fact it can read.
   *
   *  Same guard as the schedule poll and for the same reason: on screen, live, and not showing
   *  the setup region. `asBackground` is already what says "this read is the shell's" — see the
   *  clock's own comment, which says two reads and now means three.
   */
  private async pollDaemons(): Promise<void> {
    if (this.state.domainId !== 'servers') return
    const d = this.state.domain()
    if (this.state.capability(d) !== 'live') return
    if (showsSetup(d.id, this.state)) return
    await this.state.loadDaemons(true)
  }

  /** The health readout's own nodes, so the liveness poll can WRITE into them instead of
   *  rebuilding the bar. `null` until the first render. See `paintHealth`. */
  private healthNodes:
    | { state: 'live'; pid: HTMLElement; uptime: HTMLElement }
    | { state: 'down'; why: HTMLElement }
    | null = null

  async start(): Promise<void> {
    this.applyArrangement()
    this.renderChrome()
    await this.state.loadHealth()
    setInterval(() => {
      // QUIETLY: this read is the shell's, not the person's. A request clears the status line
      // (§ Shell), so polling through the ordinary path gave every server sentence a life of at
      // most ten seconds and wiped some of them within one.
      // ONE CLOCK, THREE READS, AND ALL OF THEM THE PAGE'S OWN. `asBackground` is what says
      // so, and it says it for every read inside the window rather than for the two routes
      // that happened to have a quiet twin of their own.
      void asBackground(async () => {
        await this.state.loadHealth(true)
        await this.pollSchedule()
        await this.pollDaemons()
      }).then(() => this.paintHealth())
    }, ConsoleShell.HEALTH_INTERVAL_MS)
    await this.state.loadConfig()
    await this.state.loadProjects()
    await this.state.openDomain(this.state.domainId)
    this.applyArrangement()
  }

  /** THE LIVENESS POLL'S WRITE. The numbers change; the bar does not have to.
   *
   *  The one case it hands back to a full render is liveness flipping between `live` and
   *  `down`, because those are two different readouts — the live one carries pid and
   *  uptime, the down one carries the server's sentence — and a reader cannot be told the
   *  server went away by clearing a field that is not there. That rebuild is rare and it is
   *  caused by the server rather than by a timer, which is the only thing that makes it
   *  worth a whole bar.
   *
   *  Nothing else here draws `health.parts`. The loaded-parts list left the top bar; the
   *  nav still reads the same field through `ConsoleState.capability`, and Usage still
   *  draws the per-part table, so this stops painting it without touching the data. */
  private paintHealth(): void {
    const nodes = this.healthNodes
    const h = this.state.health
    const shape = h === null ? 'down' : 'live'
    if (nodes === null || nodes.state !== shape) {
      this.renderTopbar()
      return
    }
    if (nodes.state === 'down') {
      nodes.why.textContent = this.state.healthRefusal?.detail ?? 'health has not answered'
      return
    }
    nodes.pid.textContent = String(h!.pid)
    nodes.uptime.textContent = `${h!.uptime_s}s`
  }

  /** One preset per side of `WIDE_MIN`. Both are the same two regions; what changes is the
   *  split direction and which one is fixed. */
  private tree(arrangement: 'wide' | 'narrow'): LayoutNode {
    // `dedicated` is what makes this the LOCKED layout rather than a workbench: the
    // one panel takes the whole leaf chromelessly, so there is no tab strip, no close
    // button and no add button on a page where a region cannot be closed or added.
    const list = { type: 'leaf' as const, panels: [this.state.domainId], activePanel: this.state.domainId, dedicated: true, dismissable: false, joinable: false }
    const detail = { type: 'leaf' as const, panels: ['detail'], activePanel: 'detail', dedicated: true, dismissable: false, joinable: false }
    // A domain with no rows has nothing to show the detail OF, and § Home's layout block
    // declares only library-daemons and cards — so a detail panel there is a region its
    // own layout does not have. Drawing one invents a region and fills it with "nothing
    // is selected", which is a claim about a selection the domain cannot make.
    if (!this.hasDetail()) return list
    if (arrangement === 'wide') {
      return {
        type: 'split',
        direction: 'horizontal',
        children: [
          { node: list, size: 1 },
          { node: detail, size: 0, fixedPx: 420 },
        ],
      }
    }
    return {
      type: 'split',
      direction: 'vertical',
      children: [
        { node: list, size: 1 },
        { node: detail, size: 0, fixedPx: 240 },
      ],
    }
  }

  private hasDetail(): boolean {
    const d = this.state.domain()
    if (showsSetup(d.id, this.state)) return false
    return d.read !== undefined && this.state.capability(d) === 'live'
  }

  /** The CHROME's arrangement: does the nav and the top bar go to one row. `data-width`
   *  is this flag and nothing else reads it but the stylesheet's own chrome rules and the
   *  card row's, and the card no longer uses it - see `WIDE_MIN`. */
  private chromeArrangement(): 'wide' | 'narrow' {
    return window.innerWidth < NARROW_MAX ? 'narrow' : 'wide'
  }

  /** The SPLIT's arrangement: is there room beside the list for the detail pane. Separate
   *  from `chromeArrangement` because the two answer different questions and have always
   *  needed different numbers; sharing one was T-SWEEP-11. */
  private splitArrangement(): 'wide' | 'narrow' {
    return window.innerWidth < WIDE_MIN ? 'narrow' : 'wide'
  }

  private applyArrangement(): void {
    // The chrome flag is written EVERY time, because the stylesheet's rules for it are not
    // the ones this method keys the tree on: a resize from 850 to 790 changes `data-width`
    // and nothing else, and skipping the write there left the nav as a column at a width
    // its own rule says it cannot be.
    document.body.dataset.width = this.chromeArrangement()
    const split = this.splitArrangement()
    const shape = `${split}:${this.hasDetail()}`
    if (this.appliedShape === shape) return
    this.appliedShape = shape
    this.engine.applyLayout(this.tree(split))
  }

  /** Re-applies the tree when the open domain changes — a different domain is a
   *  different panel in the list leaf.
   *
   *  THE ARRANGEMENT IS APPLIED BEFORE THE READ, NOT AFTER IT. It used to be the `.then()`
   *  of the read, which left a measured hole: `DomainPanel.render` empties itself the
   *  moment `state.domainId` stops naming it, so the outgoing panel was already blank and
   *  nothing was mounted in its place until the read landed — 1040-1360ms of empty domain
   *  area across seven trials, and about 3.0s going to Home, which reads four things in
   *  series. The nav highlight moved immediately, which is exactly the half of the frame
   *  that made it read as a stall rather than as a broken layout.
   *
   *  `ConsoleState.openDomain` sets `domainId` and flags `loadingRows` synchronously before
   *  its first `await`, so the incoming panel can be mounted on the same tick as the click.
   *  It then renders its own pre-read state — `reading` on the generic path and the
   *  domain's own "not been read" sentence on the composed ones. Both are true, and
   *  neither is an empty area. */
  private openDomain(id: string): void {
    void this.state.openDomain(id)
    const split = this.splitArrangement()
    this.appliedShape = `${split}:${this.hasDetail()}`
    this.engine.applyLayout(this.tree(split))
  }

  private renderChrome(): void {
    this.renderTopbar()
    this.renderNav()
    this.renderStatus()
  }

  private renderTopbar(): void {
    // THE REBUILD CARRIES KEYBOARD FOCUS WITH IT. Every `state.changed()` empties this
    // bar, so every one of them dropped whatever in it the operator was standing on onto
    // `<body>`: a read landing, a row clicked, a rescan answering — not only the ten-second
    // poll this was first measured against. The sweep named the poll because the poll is
    // the one that happens while nobody is doing anything, but a stack through the rebuilt
    // bar reads `renderChrome → changed → loadBoard`, which is the same destruction with a
    // more ordinary cause.
    //
    // So the bar re-focuses what it replaced, by a stable `data-focus` key rather than by
    // position — a rebuilt bar has the same two controls in the same order, and matching
    // on position would put focus on a neighbour if one of them ever went away. If the
    // control is genuinely GONE — the health flipped to `down` — focus stays on `<body>`,
    // because there is nothing left to be standing on and silently landing it on the
    // rescan button would be a different lie.
    const active = document.activeElement
    const focusedKey = active instanceof HTMLElement && this.topbar.contains(active)
      ? active.dataset.focus
      : undefined

    this.topbar.innerHTML = ''

    const mark = document.createElement('span')
    mark.className = 'ic-mark'
    mark.textContent = 'iahp'
    this.topbar.appendChild(mark)

    this.topbar.appendChild(this.projectSwitcher())

    const spacer = document.createElement('span')
    spacer.className = 'ic-topbar-spacer'
    this.topbar.appendChild(spacer)

    this.topbar.appendChild(this.healthReadout())
    this.topbar.appendChild(this.rescanButton())

    if (focusedKey !== undefined) {
      const back = this.topbar.querySelector<HTMLElement>(`[data-focus="${focusedKey}"]`)
      // `preventScroll` because a bar rebuild must not also move the operator's viewport.
      back?.focus({ preventScroll: true })
    }
  }

  private projectSwitcher(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ic-switcher'
    const current = document.createElement('button')
    current.type = 'button'
    current.className = 'ic-switcher-current'
    // See `renderTopbar`: the bar is rebuilt on every state change and has to be able to
    // find this control again by name rather than by position.
    current.dataset.focus = 'switcher'
    const selected = this.state.projects.find((p) => p.key === this.state.projectKey)
    current.textContent = selected ? selected.name : 'no project'
    current.addEventListener('click', () => {
      this.switcherOpen = !this.switcherOpen
      this.switcherRows.hidden = !this.switcherOpen
    })
    this.switcherRows.className = 'ic-switcher-rows'
    this.switcherRows.hidden = !this.switcherOpen
    this.switcherRows.innerHTML = ''
    for (const p of this.state.projects) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-switcher-row'
      if (p.key === this.state.projectKey) row.setAttribute('aria-current', 'true')
      const name = document.createElement('div')
      name.textContent = p.name
      const path = document.createElement('div')
      path.className = 'ic-path'
      path.textContent = p.path
      const reach = document.createElement('div')
      reach.className = 'ic-reach'
      // Unreachable stays in the list.
      reach.textContent = p.reachable ? 'here' : 'unreachable'
      row.append(name, path, reach)
      row.addEventListener('click', () => {
        this.switcherOpen = false
        this.switcherRows.hidden = true
        // The key sent to the server is the registry key, which is a filesystem
        // path, never the display name.
        void this.state.selectProject(p.key)
      })
      this.switcherRows.appendChild(row)
    }
    wrap.append(current, this.switcherRows)
    return wrap
  }

  /** Builds the readout AND records its nodes on `this.healthNodes`, so the liveness poll
   *  can write new numbers into the same elements instead of replacing them. The nodes are
   *  a field rather than an argument because the one caller that matters is the poll, ten
   *  seconds away, and threading them through `renderTopbar` would make every rebuild look
   *  like the poll's business.
   *
   *  THE TWO SHAPES ARE SEPARATE CASES BECAUSE THEY ARE TWO DIFFERENT READOUTS. A live
   *  server shows pid and uptime; a down one shows the server's sentence and has no fields
   *  to clear. Encoding that as a union rather than as one bag of possibly-absent nodes is
   *  what lets `paintHealth` decide in one comparison whether it can write, and what stops
   *  it reaching for a field that was never built. */
  private healthReadout(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'ic-health'
    const h = this.state.health
    el.dataset.state = h === null ? 'down' : 'live'
    const dot = document.createElement('span')
    dot.className = 'ic-health-dot'
    dot.textContent = h === null ? '×' : '●'
    el.appendChild(dot)
    // The dot carries liveness in colour; the word carries it for anyone the colour
    // does not reach. Colour is never the only signal here, the same rule the board's
    // lanes keep.
    const word = document.createElement('span')
    word.className = 'ic-health-word'
    word.textContent = h === null ? 'down' : 'live'
    el.appendChild(word)
    if (h === null) {
      const why = document.createElement('span')
      why.textContent = this.state.healthRefusal?.detail ?? 'health has not answered'
      el.appendChild(why)
      this.healthNodes = { state: 'down', why }
      return el
    }
    const pid = this.field('pid', String(h.pid))
    const uptime = this.field('uptime', `${h.uptime_s}s`)
    el.append(pid.wrap, uptime.wrap)
    this.healthNodes = { state: 'live', pid: pid.value, uptime: uptime.value }
    return el
  }

  /** The label/value pair, with the VALUE NODE HANDED BACK so the poll can write into it.
   *  `querySelector('.ic-health-value')` out of the wrapper would have been one line shorter
   *  and would have needed a cast to say what is true: the caller has to have this node, not
   *  a promise about where it might be. */
  private field(label: string, value: string): { wrap: HTMLElement; value: HTMLElement } {
    const wrap = document.createElement('span')
    const l = document.createElement('span')
    l.textContent = `${label} `
    const v = document.createElement('span')
    v.className = 'ic-health-value'
    v.textContent = value
    wrap.append(l, v)
    return { wrap, value: v }
  }

  private rescanButton(): HTMLElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ic-button'
    btn.dataset.focus = 'rescan'
    const busy = this.state.rescanning
    btn.dataset.capability = busy ? 'busy' : 'live'
    btn.textContent = busy ? 'scanning' : 'rescan'
    btn.addEventListener('click', () => {
      // A second press while one is running does not send; the server's own 409
      // sentence is what appears if one arrives anyway.
      if (!this.state.rescanning) void this.state.rescan()
    })
    return btn
  }

  private renderNav(): void {
    this.nav.innerHTML = ''
    for (const d of DOMAINS) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'ic-nav-item'
      const capability = this.state.capability(d)
      item.dataset.capability = capability
      // A stable hook for the capture. The accessible name now reads "Servers
      // unavailable" — correct, and the reason a name-based selector cannot address
      // these entries.
      item.dataset.domain = d.id
      if (d.id === this.state.domainId) item.setAttribute('aria-current', 'true')
      const mark = document.createElement('span')
      mark.className = 'ic-nav-mark'
      mark.textContent = d.id === this.state.domainId ? '>' : ''
      const text = document.createElement('span')
      text.className = 'ic-nav-text'
      const label = document.createElement('span')
      label.className = 'ic-nav-label'
      label.textContent = d.label
      text.appendChild(label)
      item.append(mark, text)
      // § Capability of a control: the state is written on the control. Greying the
      // label was the whole encoding and it reads as DISABLED — which is a different
      // claim, and the wrong one: an unavailable domain still opens.
      if (capability !== 'live') {
        const tag = document.createElement('span')
        tag.className = 'ic-nav-state'
        tag.textContent = 'unavailable'
        text.appendChild(tag)
      }
      // A domain whose route is missing keeps its entry and opens: its body is where
      // the missing part is named.
      item.addEventListener('click', () => this.openDomain(d.id))
      this.nav.appendChild(item)
    }
  }

  private renderStatus(): void {
    const s = this.state.status
    this.status.dataset.kind = s?.kind ?? 'plain'
    this.status.textContent = s?.text ?? ''
  }
}
