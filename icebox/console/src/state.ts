import { api, asBackground, sessionAgent, setOnRequestStart, type BoardBody, type ConfigBody, type Connector, type DecisionType, type LayaBehavior, type LayaConfig, type LayaState, type ReapPreview, type Schedule, type UsageBody, type Health, type InjectResult, type LedgerRow, type Project, type Refusal, type Session } from './api.js'
import { ConsoleSelection } from './selection.js'
import { DOMAINS, type Domain, type Row } from './domains.js'

/** One line built only from fields the server actually sent. Returns null when the body
 *  carried nothing to report, so the status line stays empty rather than claiming a
 *  success nobody described. */
function summarise(body: unknown): { text: string; kind: 'plain' } | null {
  if (body === null || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const parts: string[] = []
  if (Array.isArray(b.roots)) parts.push(`${b.roots.length} root(s)`)
  if (b.counted !== null && typeof b.counted === 'object') {
    const c = b.counted as Record<string, unknown>
    if (typeof c.repos === 'number') parts.push(`${c.repos} repo(s)`)
    if (typeof c.checkouts === 'number') parts.push(`${c.checkouts} checkout(s)`)
  }
  if (Array.isArray(b.registered)) parts.push(`${b.registered.length} registered`)
  if (typeof b.duration_ms === 'number') parts.push(`${b.duration_ms}ms`)
  if (parts.length === 0) return null
  return { text: `rescan: ${parts.join(', ')}`, kind: 'plain' }
}

/** The reap preview, in the status line. The reaper's OWN verdict words, counted — the same
 *  rule `renderWorktreesBody`'s verdict line follows, because a summary that re-derived the
 *  verdicts here would be a second implementation of the classification whose whole purpose
 *  is that one exists. Reaped first, because that is the number the operator pressed refresh
 *  to move.
 *
 *  Returns the empty string rather than a null-ish sentinel for an empty preview, and the
 *  caller states that in words: "0 worktrees" and "nothing here is reapable" are different
 *  facts about the same project and § Tokens wants zero distinguishable from absent. */
function summariseReap(body: ReapPreview): string {
  const rows = body.rows ?? []
  const byVerdict = new Map<string, number>()
  for (const r of rows) byVerdict.set(r.verdict, (byVerdict.get(r.verdict) ?? 0) + 1)
  if (rows.length === 0) return 'preview re-read — the reaper found nothing in this project'
  const parts = [...byVerdict.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${n} ${v}`)
  return `preview re-read: ${parts.join(', ')}`
}

/** Everything the Schedule screen draws about one row, in one string. A poll compares these
 *  rather than comparing object identity, because the server sends a fresh array every time
 *  and identity would report a change on every tick. `last_result` is in here on purpose: it
 *  is the field a fire changes, so it is what makes the page learn. */
function scheduleFingerprint(s: Schedule): string {
  return [s.id, s.tmux, s.time, s.payload.kind, s.payload.text, s.agent ?? '', s.login_id ?? '', s.last_result].join('')
}

/** The five domains § Shell names. Servers is not one of them, by that section's own
 *  sentence. */
const SETUP_DOMAINS = new Set(['board', 'sessions', 'worktrees', 'apocrypha', 'schedule'])

export function showsSetup(domainId: string, state: { needsSetup(): boolean }): boolean {
  return SETUP_DOMAINS.has(domainId) && state.needsSetup()
}

/** live, unavailable, refused — docs/DESIGN.md § Capability of a control. The state
 *  is written on the control, so it is a value the page carries, never a style. */
export type Capability = 'live' | 'unavailable' | 'refused' | 'busy'

type Listener = () => void

/** What the status line carries. `plain` is an answer, `refused` is the server declining —
 *  § Capability of a control's two states, written on the line itself. */
export type Status = { text: string; kind: 'plain' | 'refused' }

/** Everything on screen is derived from this. One store rather than per-panel state
 *  because the top bar, the nav and the domain body all answer from `parts` and the
 *  current project, and three copies of that answer is three chances to disagree. */
export class ConsoleState {
  readonly selection = new ConsoleSelection()

  health: Health | null = null
  /** Why health is absent, when it is. The page says this rather than drawing a
   *  server that is merely quiet. */
  healthRefusal: Refusal | null = null
  projects: Project[] = []
  projectKey: string | null = null
  /** `scanRoots` and `managed` from GET /config. The shell needs both to answer the
   *  setup question below, which is why config is read at load rather than when the
   *  Setup domain is opened. */
  scanRoots: string[] = []
  managed: string[] = []
  configDigest: string | null = null
  /** The Setup screen's two lists while they are being edited, as the text on screen
   *  rather than as arrays: one directory per line is what the operator types, and
   *  splitting on every keystroke would discard a half-typed line's trailing newline.
   *  `conflict` is not a flavour of `dirty` — one says there is unsaved work, the other
   *  says the server refused the write, and the operator does something different about
   *  each (§ Components, digest-editor). */
  setupDraft: { roots: string; managed: string; dirty: boolean; conflict: boolean } | null = null
  domainId: string = DOMAINS[0].id
  /** The last sentence the server returned, including refusals. Cleared when the next
   *  OPERATOR request starts — never carried over, because a sentence from the previous
   *  request reads as this one's answer.
   *
   *  A PROPERTY WITH A SETTER RATHER THAN A PLAIN FIELD, and that is the whole of the second
   *  half of T-SWEEP-14. The line's lifetime used to be an accident of the page's traffic:
   *  it lasted until the next request the page happened to send, so a message could be gone
   *  in a second or sit there for a minute with nothing deciding which. There are about
   *  twenty writes to this field across this file and two more in the panels, and arming a
   *  timer in each of them would be twenty-two places to forget — so the field IS the seam:
   *  every write, from anywhere, goes through the setter and therefore through the lifetime.
   *
   *  `docs/DESIGN.md` § Shell still says the line clears when the next request starts, and
   *  that is unchanged and still true: `api`'s `asBackground` is what keeps the page's OWN
   *  reads from being that next request. What this adds is the answer to the question § Shell
   *  does not ask — how long the line holds when nothing else happens. */
  private _status: Status | null = null
  private statusExpires: ReturnType<typeof setTimeout> | null = null

  get status(): Status | null {
    return this._status
  }

  set status(next: Status | null) {
    // ONE TIMER, RE-ARMED, NEVER STACKED. Every write cancels the previous expiry, so a
    // burst of actions cannot leave an old timer to clear a sentence that arrived after it.
    if (this.statusExpires !== null) {
      clearTimeout(this.statusExpires)
      this.statusExpires = null
    }
    this._status = next
    if (next === null) return
    this.statusExpires = setTimeout(() => {
      this.statusExpires = null
      this._status = null
      this.changed()
    }, ConsoleState.STATUS_TTL_MS)
  }

  /** HOW LONG A SENTENCE STAYS ON THE LINE WHEN NOTHING REPLACES IT, and why it is not
   *  infinite and not two seconds.
   *
   *  The defect (T-SWEEP-14) is not that the line cleared; it is that nothing decided. A
   *  reap sentence measured visible at +1500ms and gone by +2500ms, and an operator reading
   *  the verdict a beat late saw nothing at all — a refusal that arrives, says its piece
   *  and leaves before it has been read is not a refusal anybody acted on.
   *
   *  THIRTY SECONDS IS THE FLOOR UNDER "LONG ENOUGH TO READ", and it is not a round number
   *  chosen for symmetry: the refusals this line exists to carry are sentences, not words
   *  (`the time field takes a cron subset, and "whenever" is not one`), and the operator
   *  holding one generally has to look away from the line to act on it — at the board, at
   *  the row, at a form 1000px up on a tall screen. `minion-watch/console/drivers/console-ui-suite.mjs` already
   *  asserts the line still carries a board refusal twelve seconds after a liveness tick, so
   *  anything under that was already out of contract before this number existed.
   *
   *  AND IT IS NOT INFINITE because the line is not a log. Its claim is "the last sentence
   *  the server returned"; thirty seconds after the operator stopped asking anything, the
   *  sentence is no longer the answer to a live question, and a line still carrying one reads
   *  as a server that is still refusing. The operator's next action replaces it immediately
   *  — the sentence they are waiting for is never the one this timer takes away. */
  private static readonly STATUS_TTL_MS = 30_000
  rows: Row[] = []
  rowsRefusal: Refusal | null = null

  /** The Sessions screen's own state. It is here rather than in the panel because the
   *  list and the detail are siblings in the layout tree, not parent and child. */
  sessions: Session[] = []
  /** Every live session, including ones `sessions` excludes. The dashboard reads this.
   *  Absent on an older server, in which case the dashboard has only the steer list. */
  observed: Session[] = []
  sessionsRefusal: Refusal | null = null
  /** Liveness, with the time it was READ. Never persisted and never merged into the
   *  session record: the amux gate forbids a stored status field, and a liveness answer
   *  without its read time is indistinguishable from one. */
  liveness: Record<string, { exists: boolean; paneAlive: boolean | null; reason: string; at: string }> = {}
  /** Sorted session names whose liveness (and, for the live ones, agent read) the
   *  list has already taken. The list stays on "reading" until this matches. */
  sessionReadsKey = ''
  /** The last inject's own answer — the immediate outcome, which is a different claim
   *  from the recorded row below and is kept separate from it. */
  lastInject: InjectResult | null = null
  /** § Apocrypha: "The list is grouped by project." One entry per REGISTERED project —
   *  including an unreachable one, unlike Home's cards — cached until the next rescan.
   *  `hasKey` is what lets the page say "this project has no apocrypha key" rather than
   *  showing an empty list indistinguishable from a project that has a key and zero
   *  files; see `loadApocryphaAll` for why unreachable is exactly that case. */
  apocryphaGroups: Record<string, { path: string; name: string; hasKey: boolean; files: Array<{ name: string; heading: string }> }> = {}
  apocryphaRefusal: Refusal | null = null
  /** `conflict` is its own state, not a flavour of dirty — § Components names three and a
   *  refused save renders identically to an unsaved edit without it. The open file carries
   *  its OWN project path, independent of whichever project is selected elsewhere on the
   *  page — the list spans every project at once, so the open file does not move if the
   *  operator switches the project selector. */
  apocryphaOpen: { projectPath: string; path: string; content: string; draft: string; digest: string; dirty: boolean; conflict: boolean } | null = null
  reap: ReapPreview | null = null
  reapRefusal: Refusal | null = null
  decisionTypes: DecisionType[] = []
  laya: LayaState | null = null
  layaRefusal: Refusal | null = null
  usage: UsageBody | null = null
  usageRefusal: Refusal | null = null
  daemons: Record<string, any>[] = []
  /** WHAT AGENTS ASKED iahp TO DO, AND WHAT IT DID — the requests every registered project's
   *  agents have written and the server has settled. Read off `GET /daemons`, which reads the
   *  receipt files themselves rather than a second copy, so what this screen shows and what the
   *  server would answer are the same fact rather than two that agree today. */
  daemonRequests: Record<string, any>[] = []
  daemonsRefusal: Refusal | null = null
  daemonPortRange: number[] | null = null
  daemonLog = ''
  connectors: Connector[] = []
  connectorsRefusal: Refusal | null = null
  /** The establish form's own draft — a platform/label/secret the operator is typing,
   *  not yet sent. Cleared on a successful establish; kept on a refusal, same as
   *  apocrypha's draft, so a rejected secret is not retyped from scratch. */
  connectorDraft: { platform: string; label: string; secret: string; browserProfile: string } =
    { platform: '', label: '', secret: '', browserProfile: '' }
  /** The replace form's draft, keyed by connector id so switching the selected row does
   *  not carry one row's half-typed secret onto another's. */
  connectorReplaceDraft: Record<string, string> = {}

  schedules: Schedule[] = []
  schedulesRefusal: Refusal | null = null
  /** The create form's own draft. Cleared on a successful create. */
  scheduleDraft: { tmux: string; time: string; kind: 'prompt' | 'keys'; text: string; agent: string; loginId: string } =
    { tmux: '', time: '', kind: 'prompt', text: '', agent: '', loginId: '' }
  /** The start form's own draft — the tmux name the operator is typing. The Sessions panel
   *  POLLS, and every poll re-renders it: `DomainPanel.render()` does `innerHTML = ''` and
   *  rebuilds, so a form rebuilt without a draft comes back EMPTY. The operator types a
   *  name, a poll lands, and pressing Start then submits an empty one — and the server
   *  answers "a session named '' already exists". The same house pattern as the connector's
   *  and the schedule's drafts, for the same reason: a poll must not take the text a person
   *  is in the middle of typing. Cleared on a successful start; kept on a refusal, so a
   *  refused name is not retyped from scratch. */
  sessionStartDraft: string = ''
  /** Set once, by ConsoleShell, to the thing that actually swaps the visible panel. State
   *  alone can change `domainId` and reload rows, but it has no access to the layout
   *  engine — only the shell does. A caller OTHER than the nav itself (Home's count
   *  buttons are the first) must go through this, not through `openDomain` directly:
   *  calling `openDomain` alone moves the data and the nav highlight but leaves whatever
   *  panel was already mounted on screen, which is a page that LOOKS like it navigated
   *  and did not. */
  onNavigate: ((id: string) => void) | null = null

  /** Filter set when Home's daemon count sends the operator to Servers. Cleared when the
   *  operator opens Servers any other way — a filter that outlives its own reason is a
   *  filter the operator forgot is there. */
  serversProjectFilter: string | null = null
  /** One reap preview per reachable project, cached until the next rescan. docs/DESIGN.md
   *  § Home needs a worktree COUNT per card; the only route that answers is the one E15.28
   *  already pays for, so Home reuses it rather than inventing a cheaper one that does not
   *  exist. Undefined means "not read yet", not zero — the card says "reading…" rather
   *  than claiming a count it has not asked for. */
  homeWorktrees: Record<string, ReapPreview> = {}
  /** The last refusal, held BESIDE the control that caused it. The status line is a thousand
   *  pixels from the button on a tall screen, § Apocrypha asks for the server's sentence in the
   *  detail, and § Board asks for it on the card. `subject` scopes it to one row where a domain
   *  has rows — a refusal about the card you were looking at a moment ago, still on screen
   *  beside the card you are looking at now, is a claim about the wrong thing. */
  lastRefusal: { where: string; text: string; subject?: string } | null = null

  /** The board, and which of its three lists is on screen. One at a time, per § Board. */
  board: BoardBody | null = null
  boardRefusal: Refusal | null = null
  lane: 'backlog' | 'doing' | 'done' = 'backlog'
  boardView = 'combined'

  /** The ledger rows the SERVER recorded for the selected session, re-read on selection.
   *  Page state would show a line for the inject you just performed and nothing for a
   *  session you merely selected, which is not what "the ledger line the server recorded"
   *  means. */
  ledger: LedgerRow[] = []
  loadingRows = false
  rescanning = false

  private readonly listeners = new Set<Listener>()

  constructor() {
    // Every request clears the line. A sentence left over from the previous request reads
    // as this one's answer, and across a project switch it reads as a delivery into a
    // project that never received one.
    setOnRequestStart(() => { this.status = null })
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  changed(): void {
    for (const l of this.listeners) l()
  }

  domain(id = this.domainId): Domain {
    return DOMAINS.find((d) => d.id === id) ?? DOMAINS[0]
  }

  /** The selected project's whole record. A domain's read needs both identifiers — the
   *  registry key for the board, the working-tree path for reap and apocrypha — so
   *  carrying only the key is what made three of the four reads unsendable. */
  project(): Project | null {
    return this.projects.find((p) => p.key === this.projectKey) ?? null
  }

  /** docs/DESIGN.md § Shell: "When `scanRoots` and `managed` are both empty and the
   *  project list is empty, Board, Sessions, Worktrees, Apocrypha, and Schedule show
   *  the setup region." A server with nothing to scan has nothing for those five to
   *  list, and an empty list there would read as "none found" rather than "nothing was
   *  ever looked at" — which is the inversion the whole page is built to avoid. Servers
   *  is deliberately not in the set: a daemon a skill registered needs no project. */
  needsSetup(): boolean {
    return this.scanRoots.length === 0 && this.managed.length === 0 && this.projects.length === 0
  }

  /** A domain is live when the part its routes ship in is loaded. The verdict comes
   *  from the server's `parts`, never from the domain table. */
  capability(d: Domain): Capability {
    if (this.health === null) return 'unavailable'
    return this.health.parts.includes(d.requires) ? 'live' : 'unavailable'
  }

  clearStatus(): void {
    this.status = null
  }

  private note(answer: { ok: false } & Refusal): void {
    this.status = { text: answer.detail, kind: 'refused' }
  }

  /** `quietly` is for the shell's liveness timer: the read happens, the status line is left
   *  alone. A poll that cleared it would wipe the sentence the person is reading.
   *
   *  T-SWEEP-14 IS THIS, THE ORDER BELOW, AND `STATUS_TTL_MS`, and all three are needed: a
   *  poll that clears the line removes the sentence, the order decides whether the action's
   *  OWN re-read removes it, and the TTL decides how long it lives when nothing does.
   *  AND THE OTHER HALF OF THAT RULE IS THE ORDER OF THE TWO LINES IN AN ACTION. Read
   *  `asBackground` in `api.ts` for why a page-sent read does not count as "the next
   *  request"; read `STATUS_TTL_MS` for how long a sentence lives when nothing replaces it;
   *  and read the setter above for why the lifetime is not an accident of the page's
   *  traffic.
   *
   *  THE SENTENCE GOES AFTER THE REFRESH, NOT BEFORE IT. § Shell says the status line clears
   *  when the next request starts, so an action that sets its answer and THEN re-reads the
   *  list it changed sends a request one line later and wipes what it just said — measured
   *  at 100ms, which is the round trip of the re-read and not anything a person did.
   *  `daemonAction` already states the rule and already follows it ("the list is re-read
   *  afterwards and the sentence set LAST, so an action's own refresh cannot clear the
   *  answer it just produced"); five other actions had the other order, and the line is
   *  shared by every one of them, so fixing one would have looked like a fixed page while
   *  the next press of a different button put the sentence back to zero.
   *
   *  THE ORDER IS THE FIX, NOT A FLAG ON THE REFRESH. Marking those five re-reads as
   *  background would also stop the wipe, and it would be wrong: they ARE the reaction to
   *  the operator's own press, and § Shell's rule exists so the sentence on screen belongs
   *  to the request the person is waiting for.
   *
   *
   *  AND A QUIET POLL THAT CHANGED NOTHING DOES NOT WAKE ANY LISTENER. This is the second
   *  half of T-SWEEP-6 and the larger one: fixing the timer to call `paintHealth` instead
   *  of `renderTopbar` changed nothing, because `changed()` at the bottom of this function
   *  re-rendered the whole chrome anyway and the bar went with it — measured, focus still
   *  on `<body>` ten seconds after the press.
   *
   *  What a poll can change is pid and uptime, and the only things on the page that read
   *  them are the top bar's readout (`ConsoleShell.paintHealth`, which writes them in
   *  place) and `capability()`, which reads `parts` and whether health is null — nothing
   *  else. So a poll whose `parts` are the same list and whose liveness has not flipped has
   *  changed nothing any other listener can see, and telling them so costs a rebuild of
   *  every panel to say "the number went up".
   *
   *  A poll that DOES change `parts` — a server restart — or liveness falls through to
   *  `changed()`, because that genuinely re-decides which domains are available and every
   *  screen has to redraw. */
  async loadHealth(quietly = false): Promise<void> {
    // `asBackground` rather than a quiet twin of the route: see api.ts. The count of
    // background reads is what `call` asks, so a read added to the timer later is quiet
    // without anybody remembering that it has to be.
    const answer = quietly ? await asBackground(() => api.health()) : await api.health()
    const partsBefore = this.health === null ? null : this.health.parts.join(' ')
    if (answer.ok) {
      this.health = answer.value
      this.healthRefusal = null
    } else {
      this.health = null
      this.healthRefusal = answer
      this.note(answer)
    }
    const partsAfter = this.health === null ? null : this.health.parts.join(' ')
    if (!quietly || partsAfter !== partsBefore) this.changed()
  }

  /** `quietly` leaves the status line alone — used when the page re-reads on the operator's
   *  behalf rather than at their request. Re-reading after a refused save through the ordinary
   *  path wiped the refusal that caused the re-read: the sentence was on screen for as long as
   *  one request took. */
  /** E19.3. Per SELECTION, not per poll: this reads a whole transcript, and the list already
   *  polls on a timer. */
  agentState: Record<string, { loading: boolean; data: unknown }> = {}

  /** E20.8: FETCH ONCE PER SESSION, NOT ONCE PER RENDER. `loadAgentState` was called from
   *  the render path with a guard that only blocked CONCURRENT calls, so a completed fetch
   *  was repeated on every render — **measured at 17 requests in 4 seconds** while the pane
   *  sat on "reading the agent transcript…" forever, because the request that would have
   *  settled it also re-triggered the render that made it. A fetch keyed on a RENDER rather
   *  than on a SELECTION is a fetch that never finishes. */
  async loadAgentState(name: string, force = false, quiet = false): Promise<void> {
    if (this.agentState[name] && !force) return
    this.agentState[name] = { loading: true, data: this.agentState[name]?.data ?? null }
    if (!quiet) this.changed()
    const data = await sessionAgent(name).catch((e) => ({ ok: false, reason: String(e) }))
    this.agentState[name] = { loading: false, data }
    if (!quiet) this.changed()
  }

  async loadConfig(quietly = false): Promise<void> {
    const answer = quietly ? await asBackground(() => api.config()) : await api.config()
    if (answer.ok) {
      const c = (answer.value as ConfigBody).config ?? {}
      this.scanRoots = Array.isArray(c.scanRoots) ? c.scanRoots : []
      this.managed = Array.isArray(c.managed) ? c.managed : []
      this.configDigest = (answer.value as ConfigBody).digest ?? null
    } else {
      this.note(answer)
    }
    this.changed()
  }

  /** The draft, seeded from what the server last answered. Called when Setup is drawn and
   *  by "load what is on disk" — never on every render, or a fresh read would wipe what
   *  the operator is typing. */
  seedSetupDraft(): void {
    this.setupDraft = {
      roots: this.scanRoots.join('\n'),
      managed: this.managed.join('\n'),
      dirty: false,
      conflict: false,
    }
  }

  /** "load what is on disk" — a fresh read, then the editor is replaced from it. The one
   *  correct escape from a conflict, because the page must not merge (§ Setup). */
  async reloadSetup(): Promise<void> {
    await this.loadConfig()
    this.seedSetupDraft()
    this.lastRefusal = null
    this.changed()
  }

  /** § Setup: save is `PATCH /config` with the digest from the last `GET /config`; a stale
   *  digest comes back `stale_config`, the page re-reads and asks again and does not merge;
   *  after a successful save it runs rescan.
   *
   *  THE RESCAN IS PART OF THE SAVE, not a thing to remember afterwards. A saved scan root
   *  changes nothing an operator can see until the registry is rebuilt, and a screen that
   *  accepted a directory and then showed the same empty list is a screen that looks broken
   *  while being correct. */
  async saveSetup(): Promise<void> {
    const draft = this.setupDraft
    if (draft === null) return
    if (this.configDigest === null) {
      this.status = { text: 'config has not been read yet, so there is no digest to save against', kind: 'refused' }
      this.changed()
      return
    }
    const lines = (t: string): string[] => t.split('\n').map((l) => l.trim()).filter((l) => l.length > 0)
    const answer = await api.configPatch(this.configDigest, {
      scanRoots: lines(draft.roots),
      managed: lines(draft.managed),
    })
    if (answer.ok) {
      const c = answer.value.config ?? {}
      this.scanRoots = Array.isArray(c.scanRoots) ? c.scanRoots : []
      this.managed = Array.isArray(c.managed) ? c.managed : []
      // The digest the write RETURNED, so a second save from the same editor is gated on
      // what the first one produced rather than on one that is now stale.
      this.configDigest = answer.value.digest ?? null
      this.seedSetupDraft()
      this.lastRefusal = null
      this.status = { text: 'saved — rescanning', kind: 'plain' }
      this.changed()
      await this.rescan()
      return
    }
    // NOT merged, and the typed text is kept: the operator's unsent work is theirs. A
    // stale digest additionally re-reads the config, so the next attempt is gated on what
    // is on disk now — the re-read replaces the digest, never the draft.
    draft.conflict = true
    this.note(answer)
    this.lastRefusal = { where: 'setup', text: answer.detail }
    if (answer.code === 'stale_config') await this.loadConfig(true)
    this.changed()
  }

  async loadProjects(): Promise<void> {
    const answer = await api.projects()
    if (answer.ok) {
      this.projects = answer.value.projects ?? []
      if (this.projectKey === null) {
        const here = this.projects.find((p) => p.reachable) ?? this.projects[0]
        this.projectKey = here ? here.key : null
      }
    } else {
      this.projects = []
      this.note(answer)
    }
    this.changed()
  }

  /** The open domain's list. A domain with no `read` has a composed body instead
   *  and holds no rows; it is not an error and it is not an empty list. */
  /** The list for the current domain, with the loading flag GUARANTEED to clear.
   *
   *  The flag is cleared in a `finally` rather than at each exit because `loadRowsFor` has
   *  one early return per domain and several of them never touched it. Setting it before the
   *  first render (which `openDomain` must do, so the nav highlight moves at once) would
   *  otherwise strand those domains reading "reading" with nothing ever arriving. */
  async loadRows(): Promise<void> {
    try {
      await this.loadRowsFor()
    } finally {
      this.loadingRows = false
      this.changed()
    }
  }

  private async loadRowsFor(): Promise<void> {
    const d = this.domain()
    if (d.id === 'servers') {
      this.rows = []
      this.selection.set(null)
      this.daemonLog = ''
      if (this.capability(d) === 'live') await this.loadDaemons()
      else this.changed()
      return
    }
    if (d.id === 'usage') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live') await this.loadUsage()
      else this.changed()
      return
    }
    if (d.id === 'connectors') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live') await this.loadConnectors()
      else this.changed()
      return
    }
    if (d.id === 'apocrypha' || d.id === 'worktrees') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) !== 'live' || showsSetup(d.id, this)) { this.changed(); return }
      if (d.id === 'apocrypha') await this.loadApocryphaAll()
      if (d.id === 'worktrees') await this.loadReap(true)
      return
    }
    if (d.id === 'laya') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live') await this.loadLaya()
      else this.changed()
      return
    }
    if (d.id === 'home') {
      this.rows = []
      this.selection.set(null)
      await this.loadSessions()
      await this.loadDaemons()
      await this.loadHomeWorktrees()
      return
    }
    if (d.id === 'board') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live' && !showsSetup(d.id, this)) await this.loadBoard()
      else this.changed()
      return
    }
    if (d.id === 'sessions') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live' && !showsSetup(d.id, this)) await this.loadSessions()
      else this.changed()
      return
    }
    if (d.id === 'schedule') {
      this.rows = []
      this.selection.set(null)
      if (this.capability(d) === 'live' && !showsSetup(d.id, this)) {
        await this.loadSchedules()
        // The login field is a CHOICE from the registry (docs/DESIGN.md § Schedule), so
        // the form needs the list even though Connectors is a different domain.
        await this.loadConnectors()
      } else {
        this.changed()
      }
      return
    }
    this.rows = []
    this.rowsRefusal = null
    this.selection.set(null)
    if (d.read === undefined || this.capability(d) !== 'live' || showsSetup(d.id, this)) {
      this.changed()
      return
    }
    const request = d.read.request(this.project())
    if (request === null) {
      this.changed()
      return
    }
    this.loadingRows = true
    this.clearStatus()
    this.changed()
    const answer = await api.read<unknown>(request.method, request.url)
    this.loadingRows = false
    if (answer.ok) {
      try {
        this.rows = d.read.rows(answer.value)
      } catch (e) {
        // A read that answered in a shape this domain does not know is reported as
        // itself. Drawing an empty list here would claim the server said "none".
        this.rowsRefusal = { ok: false, code: 'unexpected_shape', detail: `${request.url} answered in a shape this page does not read yet`, status: 200 }
      }
    } else {
      this.rowsRefusal = answer
      this.note(answer)
    }
    this.changed()
  }

  /** Sessions lists sessions whose cwd is inside a MANAGED root — not a scan root. A server
   *  that has scanned projects but manages none lists nothing, and that is a configuration
   *  answer rather than an empty inventory, which is why § Sessions gives it its own
   *  sentence. */
  /** Every reachable project's worktree preview, fetched once and cached. Called from
   *  Home's own load so the dashboard's three counts arrive together rather than one
   *  domain's read silently depending on another domain having been opened first. */
  async loadHomeWorktrees(): Promise<void> {
    const reachable = this.projects.filter((p) => p.reachable)
    // T-SWEEP-14, AND IT IS NOT THE TTL. The 30s lifetime in `STATUS_TTL_MS` was never the
    // thing being measured: a reap sentence set by pressing `refresh` was nulled 322ms later
    // and empty on screen 823ms later, against a 30,000ms TTL, while the page was still
    // walking Home's four projects. **The killer is a REQUEST START, not an expiry and not a
    // summary.** `api.call` runs `onRequestStart()` on every read outside a background window,
    // and the setter that answers it is `status = null` — so each project's own read emptied
    // the line the operator was reading. Nothing in this loop ever reports to the line (the
    // comment below says why), so it had no business clearing one.
    //
    // SO THE LOOP IS THE QUIET WINDOW, not each read inside it. `asBackground` marks
    // everything sent within it, which is the only arrangement that stays correct when a read
    // is added to this loop later: a fifth project would be quiet because it is inside the
    // window, not because somebody remembered. Wrapping the individual calls instead would
    // make the next one a new place to forget.
    //
    // WHAT THIS DOES NOT CHANGE: a refusal here is still not surfaced as the page's own status
    // (see below), navigation still re-reads, and the operator's OWN next request still clears
    // the line — which is § Shell's rule and is what the sentence is for.
    await asBackground(async () => {
      for (const p of reachable) {
        if (this.homeWorktrees[p.key] !== undefined) continue
        const answer = await api.reapPreview(p.path)
        if (answer.ok) {
          this.homeWorktrees[p.key] = answer.value
          this.changed()
        }
        // A refusal here is not surfaced as the page's own status — Home reads many
        // projects in one visit, and one failed preview must not overwrite the sentence a
        // different card's read just set. The card shows "reading…" forever instead,
        // which is honest: a read that never finished looks exactly like one not yet sent.
      }
    })
  }

  async loadSessions(): Promise<void> {
    const answer = await api.sessions()
    if (answer.ok) {
      this.sessions = answer.value.sessions ?? []
      this.observed = answer.value.observed ?? this.sessions
      this.sessionsRefusal = null
    } else {
      this.sessions = []
      this.observed = []
      this.sessionsRefusal = answer
      this.note(answer)
    }
    if (this.domainId === 'sessions' && this.sessionsRefusal === null) {
      await this.refreshSessionReads()
    }
    this.changed()
  }

  /** Liveness for every session on this project, then the agent read for each live one.
   *  One paint after both, so a row is never shown before its spend is known. */
  private async refreshSessionReads(): Promise<void> {
    const names = this.sessionsHere().map((s) => s.name)
    await Promise.all(names.map(async (name) => {
      const answer = await api.liveness(name)
      if (!answer.ok) return
      this.liveness[name] = {
        exists: answer.value.exists,
        paneAlive: answer.value.pane_alive,
        reason: answer.value.reason,
        at: new Date().toISOString(),
      }
    }))
    const live = names.filter((name) => this.liveness[name]?.paneAlive === true)
    await Promise.all(live.map((name) => this.loadAgentState(name, true, true)))
    this.sessionReadsKey = names.slice().sort().join('\0')
  }

  /** `/sessions` answers every session under every managed root, with no project parameter.
   *  The screen is per project — § Sessions' empty sentence is "no session is inside this
   *  project" — so the narrowing happens here.
   *
   *  BY THE KEY THE SERVER CARRIED, and that is the same rule Home's session count uses. It
   *  used to be a path test here and in `home.ts`, in two places that could disagree: a session
   *  holding a LINKED WORKTREE of this project has a cwd that does not start with the
   *  project's path, so the count said `1` and the list it opened said "no session is inside
   *  this project". Clicking a number has to land on the rows that number counts, so there
   *  is one rule and it is `Session.projects` — computed once, on the server, where git can
   *  be asked. */
  sessionsHere(): Session[] {
    const project = this.project()
    if (project === null) return this.sessions
    return this.sessions.filter((s) => s.projects.includes(project.key))
  }

  /** The recorded rows for one session, keyed by the project's working-tree path. */
  async loadLedger(session: string): Promise<void> {
    const project = this.project()
    if (project === null) {
      this.ledger = []
      this.changed()
      return
    }
    const answer = await api.sendlog(project.path, session)
    this.ledger = answer.ok ? (answer.value.rows ?? []) : []
    if (!answer.ok) this.note(answer)
    this.changed()
  }

  /** One list of files per reachable project — the group § Apocrypha asks for — cached
   *  until the next rescan. A project with no key is recorded with `hasKey: false` and no
   *  file read is attempted against it, because `apocrypha_dir_for` falls back to TMPDIR
   *  for a repo with no key and listing that is not "this project's" knowledge. */
  /** One project's group, (re)loaded unconditionally — the per-file loop that follows a
   *  save calls this directly rather than going through the "only if missing" cache rule
   *  `loadApocryphaAll` uses, or a save that invalidated its own cache entry would leave
   *  that project's list simply gone until some OTHER trigger happened to repopulate it. */
  private async loadApocryphaGroup(p: Project): Promise<void> {
    const answer = await api.apocryphaList(p.path)
    if (!answer.ok) {
      // T-SWEEP-18. A GROUP REFUSAL IS NEVER CLEARED BY A LATER READ, and that is the
      // property the walk below depends on: `apocryphaGroups` caches a project's list, so
      // the whole screen is built out of reads this page sent on its own account, and any
      // of them — the next project's list, the next file in THIS project — used to empty
      // the status line 322ms after a sentence landed on it (see `loadApocryphaAll`).
      //
      // SO THE "TIDY" VERSION OF THIS IS THE DEFECT. Writing `this.apocryphaRefusal = null`
      // on the next success is the obvious cleanup and it would put the same defect back
      // one layer down: the walk reads four projects, so a refusal on the first is cleared
      // by the second. **A refusal is a fact about this project until something better is
      // known**, and "something better is known" is the operator's own rescan, which drops
      // `apocryphaGroups` and re-walks from the top. The stickiness is load-bearing; it is
      // also the one thing here that makes the walk below safe to make quiet.
      this.apocryphaRefusal = answer
      this.changed()
      return
    }
    const hasKey = answer.value.apocrypha_key !== null
    const files: Array<{ name: string; heading: string }> = []
    this.apocryphaGroups[p.key] = { path: p.path, name: p.name, hasKey, files }
    this.changed()
    if (!hasKey) return
    for (const f of answer.value.files ?? []) {
      const one = await api.apocryphaRead(p.path, f)
      // A REFUSED FILE READ IS CARRIED, NOT RENDERED AS AN EMPTY HEADING. This was `''`,
      // and `access.ts`'s comment — "an empty heading is shown as empty, never guessed" — was
      // true while quietly making two different facts look alike: a file whose first
      // non-blank line is not a heading, and a file the server would not hand over at all.
      // § Apocrypha asks for the sentence beside the file it is about, and this cell IS
      // that place, so the server's own words go in it verbatim rather than being dropped
      // for a blank.
      //
      // WHY THE ROW AND NOT `apocryphaRefusal`: that field is ONE field for every project,
      // so a second refusing project overwrites the first and an operator reading the top
      // of the panel cannot tell whose refusal they are looking at. This refusal is scoped
      // to the file it happened on, and it is written into an entry the cache already holds,
      // so every read that follows — the next file, the next project — walks straight past
      // it instead of over it.
      const heading = one.ok
        ? (one.value.content.split('\n').find((l) => l.trim().length > 0) ?? '').replace(/^#+\s*/, '').trim()
        : one.detail
      files.push({ name: f, heading })
      this.changed()
    }
  }

  /** EVERY registered project, reachable or not — unlike Home, which only cards a
   *  reachable one. `reachable()` and `apocrypha_repo_key()` resolve from the SAME git
   *  call (both run `git rev-parse --git-common-dir` and fail together), so a project
   *  whose git broke after it was registered is simultaneously "unreachable" and "has no
   *  apocrypha key" — the one state § Apocrypha's own sentence is for. Excluding
   *  unreachable projects here would make that sentence unreachable too. */
  async loadApocryphaAll(): Promise<void> {
    this.apocryphaOpen = null
    // T-SWEEP-18, THE SAME DEFECT AS T-SWEEP-14 ON A SECOND SCREEN, AND THE SHAPE IS NOT
    // THE SAME ANSWER FOR THE WHOLE WAY ROUND.
    //
    // THE MECHANISM IS IDENTICAL. `api.call` runs `onRequestStart()` on every read outside a
    // background window and `onRequestStart` is `status = null`, so each of this walk's
    // reads — one list per project, then one per file inside it — emptied the line
    // milliseconds after a sentence landed on it. Four projects with three files each is
    // sixteen reads, so the sentence an operator had just been given about a project had
    // less than a second in front of them.
    //
    // **THE WINDOW IS THE WALK, AND THAT IS THE SAME ARGUMENT AS HOME'S** — `asBackground`
    // marks everything sent inside it, so a project or a file added to this loop later is
    // quiet because it is inside the window rather than because somebody remembered.
    //
    // WHAT IS ACTUALLY DIFFERENT FROM HOME, AND IT IS WHY THE ANSWER IS NOT A BLANKET.
    //
    // **ONE — A WALK IN WHICH A READ CAN BE REFUSED IS A WALK WHOSE REFUSAL HAS NOWHERE TO
    // GO IF THE WINDOW SWALLOWS IT.** `asBackground` does not swallow one: it skips
    // `onRequestStart` and nothing else, `call` returns the refusal either way, and writing
    // it is an explicit act by the caller. So the window is safe. What is NOT safe is the
    // shape that reads as "make the walk quiet" and stops there — because a walk that is
    // entirely quiet about a refusal it never recorded is a walk that fails silently, and
    // that is the worse defect of the two. So the two refusals this walk can produce are
    // written down where the operator reads them, and neither is a status-line sentence:
    // the group's goes to `apocryphaRefusal` and the panel draws it above the groups, and
    // the file's goes into its own row. **Home's walk is allowed to be silent here because
    // Home's refusals are not its content; Apocrypha's refusals are its entire content**,
    // which is why "quiet" here means "does not interrupt the operator", not "says nothing".
    //
    // **TWO — `loadApocryphaGroup` IS ALSO CALLED BY THE OPERATOR'S OWN SAVE, AND A WINDOW
    // INSIDE IT WOULD CHANGE THAT PATH.** `saveApocrypha` re-reads the saved project's group
    // and then writes "saved <path>" to the line; those reads are the reaction to a press
    // the person made, and § Shell's rule exists so the sentence on screen belongs to the
    // request they are waiting for. `loadHomeWorktrees` has no such second caller, so its
    // loop and its loader are the same function; here they are not, and putting the window
    // in the shared loader would quietly mark the save's own re-read as the page's business.
    // **THE WINDOW IS ON THE WALK, NOT ON THE LOADER** — which is the same sentence as
    // above and here it is also the only placement that leaves `saveApocrypha` alone.
    await asBackground(async () => {
      for (const p of this.projects) {
        if (this.apocryphaGroups[p.key] !== undefined) continue
        await this.loadApocryphaGroup(p)
      }
    })
  }

  async openApocrypha(projectPath: string, rel: string): Promise<void> {
    const answer = await api.apocryphaRead(projectPath, rel)
    if (answer.ok) {
      this.apocryphaOpen = {
        projectPath,
        path: rel,
        content: answer.value.content,
        draft: answer.value.content,
        digest: answer.value.digest,
        dirty: false,
        conflict: false,
      }
    } else {
      this.apocryphaOpen = null
      this.note(answer)
    }
    this.changed()
  }

  async saveApocrypha(): Promise<void> {
    const open = this.apocryphaOpen
    if (open === null) return
    const answer = await api.apocryphaWrite(open.projectPath, open.path, open.draft, open.digest)
    if (answer.ok) {
      // The new digest replaces the old one, so a second save from the same editor is
      // gated on what the first one produced rather than on a digest that is now stale.
      this.apocryphaOpen = { ...open, content: open.draft, digest: answer.value.digest, dirty: false, conflict: false }
      this.lastRefusal = null
      // The group's own heading list may now be stale (a save can change the first
      // line), so this project's group is RE-READ now, not merely dropped — a dropped
      // entry with nothing to repopulate it left every other file in this project
      // invisible until some unrelated trigger happened to reload the whole cache.
      const owner = this.projects.find((p) => p.path === open.projectPath)
      if (owner !== undefined) {
        delete this.apocryphaGroups[owner.key]
        await this.loadApocryphaGroup(owner)
      }
      // Last, so the group's own re-read above cannot clear it — see `loadHealth`.
      this.status = { text: `saved ${open.path}`, kind: 'plain' }
    } else {
      // NOT merged, and the draft is kept. § Interactions: the operator's unsent text is
      // theirs; a merge nobody asked for is a write nobody authored. The state becomes
      // CONFLICT — distinct from dirty, because "I have not saved" and "the server
      // rejected me" are different situations and the operator acts differently on each.
      this.apocryphaOpen = { ...open, conflict: true }
      this.note(answer)
      this.lastRefusal = { where: 'apocrypha', text: answer.detail }
    }
    this.changed()
  }

  /** `quietly` is the shell's liveness timer and the reads a NAVIGATION makes on its own:
   *  a refresh the operator asked for is answered, one the page asked for itself is not.
   *  A refusal is never quiet — § Shell's rule is that the status line carries the server's
   *  sentence, and a sentence nobody is waiting for is the only kind worth keeping. */
async loadReap(quietly = false): Promise<void> {
    const p = this.project()
    if (p === null) { this.reap = null; this.changed(); return }
    const answer = await api.reapPreview(p.path)
    if (answer.ok) {
      this.reap = answer.value
      this.reapRefusal = null
      // A refresh that came back 200 and re-read the preview DID something, and the status
      // line is where this page reports what it did. It was empty: the operator pressed
      // `refresh`, the screen visibly re-read, and the line at the foot of the page said
      // nothing at all — a control that works and a page that reports neither way. The
      // sentence is built from the body the server just sent, the same rule `summarise`
      // follows for a rescan: one the page can quote, never one it congratulates itself on.
      if (!quietly) this.status = { text: summariseReap(answer.value), kind: 'plain' }
    } else {
      this.reap = null
      this.reapRefusal = answer
      this.note(answer)
    }
    this.changed()
  }

  /** `quietly` because the shell's clock re-reads this domain while it is on screen, and an
   *  ordinary read CLEARS THE STATUS LINE at the moment it starts (§ Shell) — which would
   *  wipe the sentence a verb produced a moment earlier, ten times over. Before E25.2 nothing
   *  needed it here: every change to this list came from a verb sent through this same method.
   *  A recipe deleted on disk is now the fourth, and it arrives with no verb attached. */
  async loadDaemons(quietly = false): Promise<void> {
    const answer = quietly ? await asBackground(() => api.daemons()) : await api.daemons()
    if (answer.ok) {
      this.daemons = answer.value.daemons ?? []
      this.daemonPortRange = answer.value.port_range ?? null
      this.daemonRequests = answer.value.requests ?? []
      this.daemonsRefusal = null
    } else {
      this.daemons = []
      this.daemonRequests = []
      this.daemonsRefusal = answer
      this.note(answer)
    }
    // A re-read can drop the row the detail is showing — a daemon whose recipe AND record
    // are both gone — and a detail left describing a daemon that is no longer listed reads as
    // a page that has not caught up. Clearing the SELECTION is the honest response: the
    // operator loses the row because the world lost it, not because the page did.
    const sel = this.selection.get()
    if (sel?.kind === 'servers' && !this.daemons.some((d: any) => d.key === sel.id)) {
      this.selection.set(null)
    }
    this.changed()
  }

  /** `quietly` because `daemonAction` refreshes the log and then states the ACTION's own
   *  sentence — a refresh sentence in between would be the two racing, and the action is
   *  what the operator pressed. */
  async loadDaemonLog(key: string, quietly = false): Promise<void> {
    // A daemon whose recipe does not parse has no key, and `GET /daemons//log` has no route.
    // Without this gate, selecting that row puts a server error in the status line on the one
    // screen whose whole job is explaining the bad file — an error the operator did not cause
    // and cannot act on. Having no key means there is no log to fetch, which is not a failure.
    if (key === '') {
      this.daemonLog = ''
      this.changed()
      return
    }
    const answer = await api.daemonLog(key)
    this.daemonLog = answer.ok ? (answer.value.log ?? '') : ''
    if (!answer.ok) this.note(answer)
    // THE SAME GAP `loadReap` HAD, on the same screen's other refresh control: a real 200 and
    // a fresh read, and the status line said nothing. `refresh output` is a request for an
    // answer, so it gets one — built from the key that was read, not from the log's length,
    // which says nothing about whether the read worked.
    else if (!quietly) this.status = { text: `log re-read for ${key}`, kind: 'plain' }
    this.changed()
  }

  /** start, stop, restart, forget. The list is re-read afterwards and the sentence set LAST,
   *  so an action's own refresh cannot clear the answer it just produced.
   *
   *  `forget` IS HERE RATHER THAN IN THE PANEL because it is the one verb whose result
   *  changes what the LIST is: the row is gone afterwards, the log route has nothing to
   *  read, and the selection points at a key that no longer exists. Only this method holds
   *  the re-read, and a panel that forgot to call it would leave the operator looking at a
   *  daemon they had just released.
   *
   *  AND A FORGET THAT THE SERVER REFUSED LEAVES EVERYTHING ALONE — including the
   *  selection. Clearing it on an attempt that changed nothing is the one way this method
   *  could lose the operator's place, so the clearing is conditioned on the server's own
   *  answer rather than on the press. */
  async daemonAction(key: string, verb: 'start' | 'stop' | 'restart' | 'forget'): Promise<void> {
    const answer = verb === 'start' ? await api.daemonStart(key)
      : verb === 'stop' ? await api.daemonStop(key)
      : verb === 'forget' ? await api.daemonForget(key)
      : await api.daemonRestart(key)
    await this.loadDaemons()
    await this.loadDaemonLog(key, true)
    if (answer.ok) {
      const v = answer.value as Record<string, unknown>
      // A successful forget also has no `reason` — it answers `forgotten` and the port it
      // released — and "forget done" would be a sentence that names nothing the operator
      // came here for. The port goes back into the pool and it is the whole of what was
      // asked for, so it is the whole of what is said.
      this.status = { text: String(v.reason ?? (verb === 'forget'
        ? `forgotten — port ${v.port ?? 'unknown'} is released and iahp no longer keeps a record of ${key}`
        : `${verb} done`)), kind: 'plain' }
      if (verb === 'forget' && v.forgotten === true) {
        const sel = this.selection.get()
        if (sel?.kind === 'servers' && sel.id === key) this.selection.set(null)
      }
      if (this.lastRefusal?.where === 'servers' && this.lastRefusal.subject === key) this.lastRefusal = null
    } else {
      // Beside the control as well as on the status line. The line is one row at the
      // edge of the screen, and the sentence the server just returned was clipped there
      // while the control still showed an earlier, different refusal.
      this.note(answer)
      this.lastRefusal = { where: 'servers', text: answer.detail, subject: key }
    }
    this.changed()
  }

  async loadUsage(): Promise<void> {
    const answer = await api.usage()
    if (answer.ok) { this.usage = answer.value; this.usageRefusal = null }
    else { this.usage = null; this.usageRefusal = answer; this.note(answer) }
    this.changed()
  }

  async loadConnectors(): Promise<void> {
    const answer = await api.connectors()
    if (answer.ok) { this.connectors = answer.value.connectors ?? []; this.connectorsRefusal = null }
    else { this.connectors = []; this.connectorsRefusal = answer; this.note(answer) }
    this.changed()
  }

  /** Establish is a NEW row, always — never an update to one already selected. §
   *  Connectors: "Two Facebook accounts are two rows." A successful establish clears the
   *  draft (there is nothing left unsent) and selects the row it just created, so the
   *  operator lands on what they just made rather than wherever the list happened to put
   *  it. */
  async establishConnector(): Promise<void> {
    const { platform, label, secret, browserProfile } = this.connectorDraft
    const answer = await api.connectorEstablish(platform, label, secret, browserProfile || undefined)
    if (answer.ok) {
      this.connectorDraft = { platform: '', label: '', secret: '', browserProfile: '' }
      await this.loadConnectors()
      // Last, so the re-read above cannot clear it — see `loadHealth`.
      this.status = { text: `established ${answer.value.platform}/${answer.value.label}`, kind: 'plain' }
      this.selection.set({ kind: 'connectors', id: answer.value.id })
    } else {
      this.note(answer)
    }
    this.changed()
  }

  /** Replace keeps the SAME row — same id, same platform and label, a fresh secret. The
   *  operator reaches for this once a login shows `expired`, not to make a second row. */
  /** `quietly` is the shell's poll, not the operator: this read must not clear the status
   *  line, and a refusal it meets is held beside the domain rather than written over whatever
   *  the operator is reading — the same rule `loadHealth` and `loadConfig` already follow.
   *
   *  T-SWEEP-15. A `* * * * *` schedule fired three times underneath a page held open for
   *  165 seconds — three rows in the send log, thirty seconds apart — and the Schedule screen
   *  read `never` for the whole of it. The interval worked underneath; the page never
   *  learned, because the only thing that re-read this list is a navigation or a press, and
   *  the operator was doing neither. A row that says `never` beside a schedule that has
   *  demonstrably fired is the page asserting something false, and it is the sort of false
   *  this console is built against.
   *
   *  THE FINGERPRINT IS WHY A POLL THAT CHANGED NOTHING STAYS QUIET. Re-rendering every
   *  panel every ten seconds to say the number did not move is the cost `loadHealth` already
   *  declined to pay (`ConsoleState.loadHealth`: "a poll whose `parts` are the same list
   *  ... has changed nothing any other listener can see"). The same list of ids, times,
   *  payloads and results is the same answer, so it does not wake anyone. A fire changes a
   *  `last_result`, which changes the fingerprint, which is what wakes the screen. */
  async loadSchedules(quietly = false): Promise<void> {
    const p = this.project()
    if (p === null) { this.schedules = []; this.schedulesRefusal = null; this.changed(); return }
    const answer = quietly ? await asBackground(() => api.schedules(p.path)) : await api.schedules(p.path)
    if (answer.ok) {
      const next = answer.value.schedules ?? []
      if (quietly && next.map(scheduleFingerprint).join(' ') === this.schedules.map(scheduleFingerprint).join(' ')) return
      this.schedules = next
      this.schedulesRefusal = null
    }
    // F5. A REFUSAL IS NOT AN EMPTY LIST, AND THIS LINE WAS WHERE IT BECAME ONE. Setting
    // `schedules = []` on a refusal made the head render `0` directly above a body reading
    // "…is not inside a managed root" — a screen claiming it looked and found nothing,
    // one line after saying it was never allowed to look. Measured by an L0 judge; the
    // other six domains were checked and each is consistent.
    //
    // The refusal carries its own message, so the head does not need a second one: the count
    // is what the hoisted guard in DomainPanel already knows to print when the list is not
    // available. Clearing the list AND keeping the refusal is what makes the two agree —
    // before, one said zero and the other said refused, on the same screen.
    else { this.schedules = []; this.schedulesRefusal = answer; this.note(answer) }
    this.changed()
  }

  async createSchedule(): Promise<void> {
    const p = this.project()
    if (p === null) {
      this.status = { text: 'no project is selected, so there is nowhere to save this schedule', kind: 'refused' }
      this.changed()
      return
    }
    const d = this.scheduleDraft
    const payload = { kind: d.kind, text: d.text }
    const answer = await api.scheduleCreate(p.path, d.tmux, d.time, payload, d.agent || undefined, d.loginId || undefined)
    if (answer.ok) {
      this.scheduleDraft = { tmux: '', time: '', kind: 'prompt', text: '', agent: '', loginId: '' }
      await this.loadSchedules()
      // Last, so the re-read above cannot clear it — see `loadHealth`.
      this.status = { text: `saved schedule for ${answer.value.tmux}`, kind: 'plain' }
      this.selection.set({ kind: 'schedule', id: answer.value.id })
    } else {
      this.note(answer)
    }
    this.changed()
  }

  async deleteSchedule(id: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    const answer = await api.scheduleDelete(p.path, id)
    if (answer.ok) {
      this.selection.set(null)
      await this.loadSchedules()
      // Last, so the re-read above cannot clear it — see `loadHealth`.
      this.status = { text: 'schedule deleted', kind: 'plain' }
    } else {
      this.note(answer)
    }
    this.changed()
  }

  /** Fire NOW, not at the stored time — the operator's own "run it" action, same row this
   *  reads `last_result` from afterward, so the page shows the result it just caused rather
   *  than one left over from whenever the schedule last actually fired on its own. */
  async fireSchedule(id: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    const answer = await api.scheduleFire(p.path, id)
    if (answer.ok) {
      await this.loadSchedules()
      // Last, so the re-read above cannot clear it — see `loadHealth`.
      this.status = { text: `fire: ${answer.value.result}`, kind: answer.value.result === 'connector expired' ? 'refused' : 'plain' }
    } else {
      this.note(answer)
    }
    this.changed()
  }

  async replaceConnector(id: string): Promise<void> {
    const secret = this.connectorReplaceDraft[id] ?? ''
    const answer = await api.connectorReplace(id, secret)
    if (answer.ok) {
      delete this.connectorReplaceDraft[id]
      await this.loadConnectors()
      // Last, so the re-read above cannot clear it — see `loadHealth`.
      this.status = { text: `replaced the login for ${answer.value.platform}/${answer.value.label}`, kind: 'plain' }
    } else {
      this.note(answer)
    }
    this.changed()
  }

  /** docs/DESIGN.md § Laya: three regions, no list. `decisionTypes` is read alongside —
   *  not because Laya owns the decision log, but because Behavior's "which decision types
   *  propose covers" is a set of checkboxes over those same type names. */
  async loadLaya(): Promise<void> {
    const answer = await api.laya()
    if (answer.ok) { this.laya = answer.value; this.layaRefusal = null }
    else { this.laya = null; this.layaRefusal = answer; this.note(answer) }
    const types = await api.decisionTypes()
    if (types.ok) this.decisionTypes = types.value.types ?? []
    this.changed()
  }

  async saveLaya(configPatch?: Partial<LayaConfig>, behaviorPatch?: Partial<LayaBehavior>): Promise<void> {
    if (this.laya === null) return
    const answer = await api.layaSave(this.laya.digest, configPatch, behaviorPatch)
    if (answer.ok) {
      this.laya = answer.value
      this.status = { text: behaviorPatch !== undefined ? 'laya behavior saved' : 'laya config saved', kind: 'plain' }
      this.lastRefusal = null
    } else {
      this.note(answer)
      this.lastRefusal = { where: 'laya', text: answer.detail }
    }
    this.changed()
  }

  async loadBoard(): Promise<void> {
    const project = this.project()
    if (project === null) {
      this.board = null
      this.changed()
      return
    }
    const answer = await api.board(project.key, this.boardView)
    if (answer.ok) {
      this.board = answer.value
      this.boardRefusal = null
    } else {
      this.board = null
      this.boardRefusal = answer
      this.note(answer)
    }
    this.changed()
  }

  async setBoardView(view: string): Promise<void> {
    this.boardView = view
    this.selection.set(null)
    await this.loadBoard()
  }

  /** Every board write goes through here, because they all share the one thing that makes
   *  them dangerous: a 200 whose `message` begins `REFUSED` is a refusal, and a page that
   *  read the status code would record a stale write as done. The sentence on screen is
   *  kb's own, either way. */
  private async boardWrite(label: string, cid: string, run: () => Promise<{ ok: true; value: { message: string } } | Refusal>): Promise<void> {
    const answer = await run()
    await this.loadBoard()
    if (answer.ok) {
      const message = answer.value.message ?? ''
      const refused = message.startsWith('REFUSED')
      this.status = { text: message, kind: refused ? 'refused' : 'plain' }
      // § Board: "A refused write stays on the card and shows the server's REFUSED sentence."
      // The status line alone does not satisfy that — it is not on the card, and the next
      // request clears it. The sentence is kb's own either way; the page never writes its own
      // version of it, which would fork one rule across two owners.
      this.lastRefusal = refused ? { where: `board:${label}`, text: message, subject: cid } : null
    } else {
      this.note(answer)
      this.lastRefusal = { where: `board:${label}`, text: answer.detail, subject: cid }
    }
    this.changed()
  }

  async moveCard(cid: string, direction: 'up' | 'down'): Promise<void> {
    const p = this.project()
    if (p === null) return
    await this.boardWrite('move', cid, () => api.boardReorder(p.key, cid, direction, this.boardView))
  }

  async setCardPriority(cid: string, value: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    await this.boardWrite('priority', cid, () => api.boardPriority(p.key, cid, value))
  }

  async setCardText(cid: string, value: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    await this.boardWrite('text', cid, () => api.boardText(p.key, cid, value))
  }

  async completeCard(cid: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    await this.boardWrite('complete', cid, () => api.boardComplete(p.key, cid))
  }

  async deleteCard(cid: string): Promise<void> {
    const p = this.project()
    if (p === null) return
    this.selection.set(null)
    await this.boardWrite('delete', cid, () => api.boardDelete(p.key, cid))
  }

  async readLiveness(name: string): Promise<void> {
    this.clearStatus()
    const answer = await api.liveness(name)
    if (answer.ok) {
      // The three fields the route actually answers: exists, pane_alive, reason. Guessing
      // other names (e.g. `alive`/`live`/`running`) finds none of them and lets this print
      // "not alive" about a session that is running — a page asserting a state the server
      // never reported.
      this.liveness[name] = {
        exists: answer.value.exists,
        paneAlive: answer.value.pane_alive,
        reason: answer.value.reason,
        at: new Date().toISOString(),
      }
    } else {
      this.note(answer)
    }
    this.changed()
  }

  /** `project` is the working-tree PATH, which is what /inject takes — and it must be
   *  inside a managed root or the server refuses it by its own rule. */
  async inject(session: string, text: string, agent: string | null): Promise<void> {
    const project = this.project()
    if (project === null) {
      this.status = { text: 'no project is selected, so there is nothing to inject into', kind: 'refused' }
      this.changed()
      return
    }
    this.clearStatus()
    this.changed()
    const body: { project: string; session: string; text: string; agent?: string } =
      { project: project.path, session, text }
    if (agent !== null && agent !== '') body.agent = agent
    const answer = await api.inject(body)
    // The refreshes run FIRST and the sentence is set LAST. Clearing on request start is
    // the right rule — a sentence from the previous request reads as this one's answer —
    // but an action that refreshes after itself would then erase its own refusal before
    // the operator ever saw it.
    await this.loadSessions()
    const shown = this.selection.get()
    await this.loadLedger(shown?.kind === 'sessions' ? shown.id : session)
    if (answer.ok) {
      this.lastInject = answer.value
      // A 200 that did not deliver is not a success, and the server says which it was.
      this.status = {
        text: answer.value.delivered
          ? `delivered to ${answer.value.session}: ${answer.value.reason ?? ''}`
          : `not delivered: ${answer.value.reason ?? 'no reason given'}`,
        kind: answer.value.delivered ? 'plain' : 'refused',
      }
    } else {
      this.lastInject = null
      this.note(answer)
    }
    this.changed()
  }

  async startSession(name: string): Promise<void> {
    const project = this.project()
    if (project === null) {
      this.status = { text: 'no project is selected, so there is nowhere to start a session', kind: 'refused' }
      this.changed()
      return
    }
    this.clearStatus()
    const answer = await api.startSession(name, project.path)
    await this.loadSessions()
    if (answer.ok) {
      const v = answer.value as Record<string, unknown>
      this.status = { text: `start ${name}: ${String(v.reason ?? (v.started ? 'started' : 'no reason given'))}`, kind: 'plain' }
      // The draft is CLEARED ON A SUCCESSFUL START, and KEPT ON A REFUSAL -- the same
      // house rule as the connector's and the schedule's drafts. A refused name is
      // still the name the operator meant; a started one is spent.
      this.sessionStartDraft = ''
    } else {
      this.note(answer)
    }
    this.changed()
  }

  async renameSession(name: string, next: string): Promise<void> {
    this.clearStatus()
    const answer = await api.renameSession(name, next)
    await this.loadSessions()
    if (answer.ok) {
      const v = answer.value as Record<string, unknown>
      this.status = { text: `rename ${name}: ${String(v.reason ?? 'done')}`, kind: 'plain' }
      this.selection.set({ kind: 'sessions', id: next })
    } else {
      this.note(answer)
    }
    this.changed()
  }

  async terminateSession(name: string): Promise<void> {
    this.clearStatus()
    const answer = await api.terminateSession(name)
    await this.loadSessions()
    if (answer.ok) {
      const v = answer.value as Record<string, unknown>
      this.status = { text: `terminate ${name}: ${String(v.reason ?? 'done')}`, kind: 'plain' }
      this.selection.set(null)
    } else {
      this.note(answer)
    }
    this.changed()
  }

  async openDomain(id: string): Promise<void> {
    this.domainId = id
    // The filter is only ever set by Home, in the same breath as the navigation it
    // precedes. Opening Servers any other way must not inherit a stale one.
    if (id !== 'servers') this.serversProjectFilter = null
    // RENDER AT ONCE, BUT WITH THE ROWS MARKED LOADING. Both halves matter and each was
    // wrong on its own. Rendering without the flag draws the NEW domain's panel while `rows`
    // still holds the OLD domain's answer, so the list takes its empty branch and states
    // "the server answered with no rows" about a request that has not been sent — the page
    // asserting what it cannot know. Deferring the render until the load finishes instead
    // leaves the NAV HIGHLIGHT on the domain being left for as long as the read takes, so a
    // click looks like it did nothing. One frame of either is enough to be read.
    this.loadingRows = true
    this.changed()
    await this.loadRows()
  }

  /** Set the project WITHOUT reading, for a caller that is about to navigate.
   *
   *  `selectProject` reads the current domain's rows, which is right when the operator
   *  switches project while staying put. It is wrong for Home's count buttons: they read
   *  HOME — three sequential loads, one of them a reap subprocess per project — and only
   *  then open the destination, so the click pays for a list it is leaving and the nav moves
   *  a second or more after the press. Pair this with the navigation instead: one read, of
   *  the destination. */
  setProjectForNavigation(key: string): void {
    this.projectKey = key
  }

  async selectProject(key: string): Promise<void> {
    this.projectKey = key
    // Same reason: the rows on screen belong to the project being navigated away from, so
    // rendering them against this project would show another project's answer as this one's.
    this.loadingRows = true
    this.changed()
    await this.loadRows()
  }

  /** Live. A second press while one is running is refused by the server with its
   *  own 409 sentence, so the control reads "scanning" and does not send. */
  async rescan(): Promise<void> {
    if (this.rescanning) return
    this.rescanning = true
    this.clearStatus()
    this.changed()
    const answer = await api.rescan()
    this.rescanning = false
    if (answer.ok) {
      // The status line carries what the server returned, not a word of this page's
      // own — docs/DESIGN.md: "It never says success when the body was empty." So an
      // empty body leaves the line empty rather than reading "rescan finished", which
      // would be the page congratulating itself on a request whose answer it never
      // looked at.
      this.status = summarise(answer.value)
      // A rescan can change which repos exist; a cached worktree count from before it is
      // a count of the wrong state.
      this.homeWorktrees = {}
      this.apocryphaGroups = {}
      await this.loadProjects()
    } else {
      this.note(answer)
      this.changed()
    }
  }
}
