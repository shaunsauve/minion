// The only place this page talks to the server.
//
// Every call returns the server's own sentence on failure rather than a thrown
// string the page then has to invent words for: the status line is specified as
// "the last sentence the server returned, including refusals", so a refusal that
// arrives as an exception with a client-authored message would put words on
// screen the server never said.
//
// Same origin, always. The page is served by the process it talks to, so there is
// no base URL to configure and nothing to point at another machine.

export interface Refusal {
  ok: false
  /** The server's error code, e.g. `stale_config`, `scan_in_progress`. */
  code: string
  /** The server's own detail sentence. Never rewritten here. */
  detail: string
  status: number
}

export interface Success<T> {
  ok: true
  value: T
}

export type Answer<T> = Success<T> | Refusal

export interface Health {
  ok: boolean
  pid: number
  started_at: number
  uptime_s: number
  config_mtime_ns: number
  registry_taken_at: number | null
  parts: string[]
}

export interface Project {
  key: string
  name: string
  path: string
  reachable: boolean
  /** WHY THIS PROJECT IS REGISTERED, as the server decided it: `declared` when a `managed`
   *  path named the repo, `footprint`/`discovered` when a scan root found it
   *  (`iahp-desktop/server/server_registry.py` § rescan). It is the only attribution the page has — the
   *  page cannot derive one, because a scan root is the string the operator typed while a
   *  project path is the server's realpath (`panels/home.ts` records that defect).
   *  Optional because a registry entry written before this field existed carries none, and an
   *  absent value has to read as "a scan found it" rather than crash the page. */
  origin?: 'declared' | 'footprint' | 'discovered'
}

/** Called as every OPERATOR request STARTS. docs/DESIGN.md § Shell: the status line "clears
 *  when the next request starts" — a rule about requests, so it is enforced where requests
 *  begin rather than at each of the dozen call sites. One of those sites was missed and a
 *  delivery sentence about one project stayed on screen under another project's empty
 *  list, which is the failure this placement makes impossible.
 *
 *  "OPERATOR" IS NOT A PROPERTY OF THE ROUTE, IT IS A PROPERTY OF THE CALLER, and the
 *  distinction is carried by `backgroundDepth` below rather than by which of two spellings
 *  of a method was called. */
let onRequestStart: (() => void) | null = null
export function setOnRequestStart(fn: () => void): void {
  onRequestStart = fn
}

/** How many reads the PAGE sent on its own are in flight.
 *
 *  § Shell's "the last sentence the server returned, including refusals" was written when
 *  every request was a user action, and a timer-driven read is not one — so a read the page
 *  sent on its own clock must not clear the line an operator is reading. That was fixed by
 *  giving `/health` and `/config` a SECOND METHOD each (`healthQuietly`, `configQuietly`),
 *  and a second method is a promise to remember: the next read added to a timer has to
 *  remember to have a quiet twin, and nothing anywhere says it has to.
 *
 *  SO THE FLAG IS A WINDOW, NOT A NAME. `asBackground` marks everything sent inside it,
 *  including routes that do not exist yet, and `call` asks the counter rather than the call
 *  site. Adding a read to the liveness tick cannot regress the status line, because there
 *  is nothing to regress — which is the difference between a rule and a habit.
 *
 *  A COUNTER rather than a boolean because the shell's tick reads more than one route and an
 *  early throw must not leave the page permanently quiet, which would look exactly like a
 *  status line nobody can clear. */
let backgroundDepth = 0
export async function asBackground<T>(read: () => Promise<T>): Promise<T> {
  backgroundDepth += 1
  try {
    return await read()
  } finally {
    backgroundDepth -= 1
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<Answer<T>> {
  if (backgroundDepth === 0) onRequestStart?.()
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: {
        // The console says who it is on every request. Without it the usage counter's
        // source split was 100% `unknown`, so the gate's rule — a part whose only traffic
        // is the server observing itself counts as zero — could not be applied to any
        // part either way. A caller that does not declare itself is still counted, as
        // `unknown`; this makes the console's own traffic nameable.
        'X-Iahp-Source': 'console',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    // The process is gone or never started. This is the one sentence on screen
    // the server did not write, and it says so by naming the request instead of
    // claiming a server answer.
    return { ok: false, code: 'unreachable', detail: `${method} ${path} did not reach the server`, status: 0 }
  }
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text.length > 0 ? JSON.parse(text) : null
  } catch {
    return { ok: false, code: 'bad_response', detail: `${method} ${path} answered with ${res.status} and a body that is not JSON`, status: res.status }
  }
  if (!res.ok) {
    const obj = (parsed ?? {}) as { error?: string; detail?: string }
    return {
      ok: false,
      code: obj.error ?? `http_${res.status}`,
      detail: obj.detail ?? `${method} ${path} answered ${res.status}`,
      status: res.status,
    }
  }
  return { ok: true, value: parsed as T }
}

export interface Pane {
  pid: number | null
  cwd: string | null
  active: boolean
  dead: boolean
}

export interface Session {
  name: string
  cwd: string
  created: string
  panes: Pane[]
  /** The registry keys (`GET /projects` → `key`) this session belongs to, carried by the
   *  server rather than worked out here.
   *
   *  The page cannot derive this. A session holding a LINKED WORKTREE of a registered repo has
   *  a cwd that does not start with the repo's path — the worktree lives beside the repo,
   *  which is what `git worktree add` means — so matching `cwd` against `path` renders a
   *  confident `0 sessions` over a live agent, while the same server's project row carries
   *  `checkouts: 2` (docs/EPICS.md § E20.1 FINDING 1). The alternative the page *does*
   *  hold, `/reap/<repo>/preview`'s rows, carries `branch`/`verdict`/`code`/`reason` and
   *  the repo the preview was issued for — never a worktree path. So the server resolves it
   *  (`iahp-desktop/server/server_routes/sessions.py` § `_keys_for_cwd`) and the page reads the answer. */
  projects: string[]
  /** True when this session holds the browser grant. Absent means it does not. */
  browser_holder?: boolean
}

/** The sender's measured credentials, as the ledger recorded them. An OBJECT, not a
 *  string — rendering it with String() put `[object Object]` on screen where the part
 *  asks for who sent it. */
export interface Sender {
  pid: number | null
  uid: number | null
  user: string | null
  start_time: number | null
  argv0: string | null
  host: string | null
  via: string | null
}

export interface LedgerRow {
  row_id: string
  at: number
  outcome: string
  kind: string
  session: { name_at_send?: string; cwd_at_send?: string; [k: string]: unknown }
  sender: Sender
  content: string | null
  settled_at: number | null
  detail: string
}

/** What POST /inject answers. `sender` and `reason` are the ledger's own words — who sent
 *  it, and what the boundary wait rested on — and the page prints them rather than
 *  summarising them. */
export interface InjectResult {
  delivered: boolean
  session: string
  started: boolean
  reason: string | null
  row_id: string | null
  sender: Sender | null
}

/** What GET /sessions/<name>/liveness answers. `pane_alive` is null when the session
 *  exists but tmux reported no panes — a third state, not a false. The page prints the
 *  server's `reason` rather than reducing the three to a boolean of its own. */
export interface LivenessBody {
  exists: boolean
  pane_alive: boolean | null
  reason: string
}

export interface Card {
  id: string
  /** WHAT THE LINE WROTE, which is not always what `id` is.
   *
   *  The two come apart on a duplicate id, and this is the field that says so: `_shared/kb_board.py`
   *  `_identify()` mints a POSITIONAL `id` (`T001@TODO.md:12`) so two cards sharing a written
   *  `T001` stay separately addressable, and a positional id reads as an ordinary qualified id to
   *  anyone who has not read that function. `raw_id` is the namespace kb's claim store compares
   *  in, and the write it guards — one naming the bare `T001` — is refused *because* two cards
   *  carry it. `''` when the line wrote no id at all. */
  raw_id: string
  /** THE OTHER CARDS CARRYING THIS LINE'S `raw_id`, in the server's own order — the answer,
   *  copied from the parser that knows it, never re-derived here.
   *
   *  `[]` on a card whose written id is unique AND on a line that wrote none, so a panel branches
   *  on EMPTINESS. It cannot branch on `id`: `_shared/kb_board.py` `_identify()`'s own comment
   *  says `cid` cannot make the distinction "because both mint" — a colliding line mints
   *  `T001@TODO.md:12` and an id-less one mints `TODO.md:140` — so the shape of the id carries
   *  no answer, and re-deriving one in TypeScript would be a second implementation of the rule
   *  whose whole purpose is that one exists. */
  collides_with: string[]
  kind: string
  lane: string
  /** The whole source line, markdown and all. */
  text: string
  /** The BADGE STRING the server composed — a task's rank, or `P` plus an epic part's
   *  priority field. Empty means the server sent an empty badge, not a missing value. */
  priority: string
  holder: string | null
  since: string | null
  path: string
  line: number
}

export interface BoardBody {
  repo: string
  view: string
  lanes: Record<string, Card[]>
  unparsed: number
}

/** `/decision-types` answers OBJECTS, not names. Typing this `string[]` and joining it is
 *  how `[object Object]` reached the screen for the second time in this console — the
 *  first was the ledger's sender. Both were untyped because nobody had opened the route.
 *  `logged_max_options` is the proof value § E15.10 asks for: counted from the log, never
 *  a restatement of the declared ceiling. */
export interface DecisionType {
  name: string
  description: string
  declared_max_options: number
  logged_max_options: number
}

export interface PlatformRow {
  platform: string
  counted_here: {
    sends: number
    sends_delivered: number
    fires: number
    /** What the `fires` column is COUNTED FROM, plus the current state — `iahp-desktop/server/server_usage.py`
     *  `_fires_note()`, printed verbatim under the column. It was `fires_unavailable_because` and
     *  held the sentence "no scheduler exists yet — E15.18", which stopped being true while the
     *  column it annotated stayed hardcoded at zero (T-SWEEP-4). A key that reads as an excuse
     *  and carries a counting rule is a type an agent skips re-opening, so the server deferred the
     *  rename to this side and it landed here. `reported_unavailable_because` below is NOT the
     *  same case and keeps its name: that value really is an unavailability. */
    fires_counted_from: string
    dashboard_reads: number
    dashboard_reads_scope: string
  }
  /** null means UNREPORTED — nobody told us — which is a different answer from 0. */
  reported: number | null
  reported_unavailable_because: string
}

export interface UsageBody {
  platforms: PlatformRow[]
  dashboard_reads: number
  counting_since: number | null
  sends_without_a_measured_foreground: number
  sends_into_a_non_platform: Record<string, number>
  /** Every scheduled fire across every ledger, stated ONCE rather than per row (T-SWEEP-4).
   *  Without it a page whose fires all went into a plain shell reads as four per-platform
   *  zeros and nothing else — the same "nothing happened" answer the sweep found sitting
   *  there while a fire was in the ledger. Its two unattributed buckets follow, and they are
   *  the fires-side twins of the two sends-side keys above: both senses of "not attributed"
   *  are shown, because a zero for one beside an all-unknown table for the other reads as
   *  completeness. */
  scheduled_fires: number
  fires_into_a_non_platform: Record<string, number>
  fires_without_a_measured_foreground: number
  unparseable_ledger_rows: number
  ledgers_read: number
  parts_population: string
  parts: Record<string, { total: number; by_source: Record<string, number>; first_at: number | null; last_at: number | null }>
}

/** ONE REPOSITORY `GET /candidates` FOUND UNDER A DIRECTORY, and nothing about it yet.
 *
 *  A candidate is a POSSIBILITY, not a project: it is not in `server.managed`, it is in no
 *  registry cache, and nothing the operator does to it has any effect until the Setup page
 *  stages it into `managed` and the existing digest-gated save sends that. The route writes
 *  nothing (`iahp-desktop/server/server_routes/candidates.py`), which is why this type has no `origin`
 *  and no `reachable` — a candidate cannot be "declared" or "discovered" yet, and typing
 *  those fields here would be inventing a state the server never reports. */
export interface Candidate {
  /** The git common dir — the registry's PRIMARY KEY, the same string `Project.key` is.
   *  `path` is a display path and is resolved (realpath), `declared_as` is whatever string
   *  the operator typed; joining on any of the three would be a second identity. */
  key: string
  path: string
  name: string
  /** This repo is ALREADY a `managed` declaration, matched on `key` rather than on the
   *  path string — the two differ on macOS (`/tmp/x` declared, `/private/tmp/x` resolved)
   *  and a string comparison would report a duplicate for a project already declared. */
  managed: boolean
  /** The declaration's own text when it is declared and differs from `path`, else null. */
  declared_as: string | null
  /** The registry cache already holds this key — some scan found it. Computed live by the
   *  server from the cache file; read-only, and a cache that is an hour old still answers
   *  "true" for a repo that is registered, which is the direction that errs safe. */
  registered: boolean
}

export interface CandidatesBody {
  /** What the operator typed, verbatim. */
  root: string
  /** What that path actually is (`os.path.realpath`) — the same resolution every project
   *  path goes through, so a candidate and its later project row read alike. */
  resolved_root: string
  count: number
  duration_ms: number
  candidates: Candidate[]
}

export interface ReapRow {
  repo: string
  verdict: string
  branch: string
  code: string
  reason: string
}

export interface ReapPreview {
  repo: string
  token: string
  raw: string
  rows: ReapRow[]
  needing_adjudication: ReapRow[]
}

export interface ConfigBody {
  config: { scanRoots?: string[]; managed?: string[]; [k: string]: unknown }
  digest: string
}

/** A row the server never sends `secret` or `browser_profile` on — see
 *  `iahp-desktop/server/server_connectors.py`'s `_public()`. The type says so by omitting both
 *  fields entirely, rather than typing them `string | undefined` and inviting a reader
 *  to wonder whether an absent value in one response means something different from an
 *  absent one in another. */
export interface LayaConfig {
  daemon_id: string | null
  endpoint: string | null
  corpus_path: string | null
  option_ceiling: number
  min_confidence: number
}

export interface LayaBehavior {
  mode: 'off' | 'propose'
  types: string[]
}

export interface LayaConsultation {
  at: string
  type: string
  option_count: number
  confidence: number
  suggested: string
  decided_by: string
}

export interface LayaState {
  config: LayaConfig
  behavior: LayaBehavior
  digest: string
  corpus_count: number
  corpus_target: number
  /** The held-out figures as STRINGS. They are recorded measurements shown verbatim and
   *  recomputed by nothing, so they carry the precision they were measured at: a float
   *  renders 0.530 as 0.53, and DESIGN.md's Laya argument is exactly that the difference
   *  matters. `string` is the honest type for a recorded measurement. */
  held_out: Record<string, string>
  last_consultation: LayaConsultation | null
}

export interface SchedulePayload {
  kind: 'prompt' | 'keys'
  text: string
}

export interface Schedule {
  id: string
  tmux: string
  time: string
  payload: SchedulePayload
  agent: string | null
  login_id: string | null
  last_result: 'never' | 'fired' | 'started' | 'connector expired'
}

export interface Connector {
  id: string
  platform: string
  label: string
  state: 'ready' | 'expired' | 'unknown'
  last_accepted: string
  recent_uses: Array<{ by: string; at: string }>
}

export const api = {
  // NO `healthQuietly` / `configQuietly` TWINS, and that is the first half of T-SWEEP-14:
  // the shell wraps its timer in `asBackground(...)`, so every read it makes is quiet
  // because of WHERE IT WAS CALLED FROM rather than because someone remembered to call the
  // quiet twin of that route. Those two names were the whole mechanism, and it was two names
  // — which is why a third read added to the timer later would have had to remember on its own.
  health: () => call<Health>('GET', '/health'),
  config: () => call<ConfigBody>('GET', '/config'),
  /** Digest-gated, like the apocrypha editor: the write carries the digest the read
   *  returned, and a stale one comes back as the server's own `stale_config` sentence. The
   *  page re-reads and asks again; it never merges. `set` carries only hand-written keys —
   *  the server refuses any other, which is what keeps a derived key from being saved back. */
  configPatch: (digest: string, set: Record<string, unknown>) =>
    call<ConfigBody>('PATCH', '/config', { digest, set }),
  projects: () => call<{ projects: Project[] }>('GET', '/projects'),
  rescan: () => call<Record<string, unknown>>('POST', '/rescan'),
  /** WHAT A DIRECTORY HOLDS, BEFORE ANYTHING IS REGISTERED FROM IT (E24.1). A read, on a
   *  GET, with the directory in the query — the server matches routes on the path alone and
   *  splits the query off before matching, which is why `console-contract.py` drops it
   *  before checking this call against the route table.
   *
   *  IT REGISTERS NOTHING. The picker on the Setup page calls this to draw a box per
   *  candidate and `PATCH /config` to register the ticked ones; there is deliberately no
   *  second way in. A query string rather than a path segment because a path segment under
   *  `/projects/` would collide with a project whose common dir happened to be spelled
   *  "candidates", and `/candidates?path=` is the one spelling that cannot. */
  candidates: (path: string) =>
    call<CandidatesBody>('GET', `/candidates?path=${encodeURIComponent(path)}`),
  /** A domain's own read. Generic on purpose while the per-domain screens are
   *  E15.26–E15.28's — but the METHOD and the PATH are now observed from the route
   *  modules rather than assumed. Three of the four were assumed first and all three
   *  were wrong: the reap preview is a POST under /reap/<path>/preview, apocrypha
   *  lists under /apocrypha/<path>/files, and the board answers `lanes` rather than
   *  `cards`. None of it showed up until a server with real projects existed, because
   *  with no project selected the page never sent the request at all. */
  read: <T>(method: 'GET' | 'POST', path: string) => call<T>(method, path),

  sessions: () => call<{ sessions: Session[]; observed?: Session[] }>('GET', '/sessions'),

  apocryphaList: (repo: string) =>
    call<{ files: string[]; apocrypha_key: string | null }>('GET', `/apocrypha/${encodeURIComponent(repo)}/files`),
  apocryphaRead: (repo: string, rel: string) =>
    call<{ content: string; digest: string }>('GET', `/apocrypha/${encodeURIComponent(repo)}/files/${encodeURIComponent(rel)}`),
  /** Digest-gated. A stale digest comes back as the server's refusal and the page does
   *  not merge — the operator's unsent text stays theirs to resend. */
  apocryphaWrite: (repo: string, rel: string, content: string, expectDigest: string) =>
    call<{ digest: string }>('POST', `/apocrypha/${encodeURIComponent(repo)}/files/${encodeURIComponent(rel)}`,
      { content, expect_digest: expectDigest }),

  reapPreview: (repo: string) =>
    call<ReapPreview>('POST', `/reap/${encodeURIComponent(repo)}/preview`, {}),

  usage: () => call<UsageBody>('GET', '/usage'),
  daemons: () => call<{ daemons: Record<string, any>[]; port_range: number[]; requests: Record<string, any>[] }>('GET', '/daemons'),
  daemonLog: (key: string) => call<{ log: string }>('GET', `/daemons/${encodeURIComponent(key)}/log`),
  // Named for the same reason as the board writes above: a verb built from a variable is
  // a path the contract check cannot answer for.
  daemonStart: (key: string) => call<Record<string, unknown>>('POST', `/daemons/${encodeURIComponent(key)}/start`, {}),
  daemonStop: (key: string) => call<Record<string, unknown>>('POST', `/daemons/${encodeURIComponent(key)}/stop`, {}),
  daemonRestart: (key: string) => call<Record<string, unknown>>('POST', `/daemons/${encodeURIComponent(key)}/restart`, {}),
  /** The ONLY verb that releases a port, and the only destructive one — so it is the only one
   *  the page confirms before sending. Named beside the other three rather than folded into
   *  `daemonStop` because a client composing "stop then forget" would be composing a
   *  transaction the server has to keep whole, and the refusal on a running daemon has to
   *  reach the operator as the server's sentence rather than as a guess made here. */
  daemonForget: (key: string) => call<Record<string, unknown>>('POST', `/daemons/${encodeURIComponent(key)}/forget`, {}),
  decisionTypes: () => call<{ types: DecisionType[] }>('GET', '/decision-types'),
  laya: () => call<LayaState>('GET', '/laya'),
  /** One combined save for both regions, same posture as § Laya: "the same digest-gated
   *  write as the other server config." Either patch may be omitted — a behavior-only
   *  save does not have to restate the config fields it is not changing. */
  layaSave: (digest: string, configPatch?: Partial<LayaConfig>, behaviorPatch?: Partial<LayaBehavior>) =>
    call<LayaState>('POST', '/laya', { digest, config: configPatch, behavior: behaviorPatch }),

  board: (key: string, view: string) =>
    call<BoardBody>('GET', `/projects/${encodeURIComponent(key)}/board?view=${encodeURIComponent(view)}`),
  /** Every board write answers `{message}` — kb's own string, which carries a `REFUSED `
   *  prefix on a stale write rather than raising. A 200 here is not a success.
   *
   *  FOUR NAMED CALLS, not one with the verb interpolated. The verb was a parameter and
   *  `iahp-desktop/console/drivers/console-contract.py` could not check the resulting path against the route
   *  table — a call site assembled from a variable is exactly the shape whose wrong verb
   *  and wrong path cost this drive six defects. Naming them makes every one checkable
   *  without a browser. */
  boardPriority: (key: string, cid: string, value: string) =>
    call<{ message: string }>('POST', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/priority`, { value }),
  boardText: (key: string, cid: string, value: string) =>
    call<{ message: string }>('POST', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/text`, { value }),
  boardComplete: (key: string, cid: string) =>
    call<{ message: string }>('POST', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/complete`, {}),
  boardReorder: (key: string, cid: string, direction: 'up' | 'down', view: string) =>
    call<{ message: string }>('POST', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}/reorder`, { direction, view }),
  boardDelete: (key: string, cid: string) =>
    call<{ message: string }>('DELETE', `/projects/${encodeURIComponent(key)}/board/${encodeURIComponent(cid)}`),
  sendlog: (repo: string, session: string) =>
    call<{ rows: LedgerRow[] }>('GET', `/sendlog/${encodeURIComponent(repo)}?session=${encodeURIComponent(session)}`),
  liveness: (name: string) => call<LivenessBody>('GET', `/sessions/${encodeURIComponent(name)}/liveness`),
  inject: (body: { project: string; session: string; text: string; agent?: string }) =>
    call<InjectResult>('POST', '/inject', body),
  startSession: (name: string, cwd: string) => call<Record<string, unknown>>('POST', '/sessions', { name, cwd }),
  renameSession: (name: string, next: string) =>
    call<Record<string, unknown>>('POST', `/sessions/${encodeURIComponent(name)}/rename`, { new: next }),
  terminateSession: (name: string) =>
    call<Record<string, unknown>>('POST', `/sessions/${encodeURIComponent(name)}/terminate`, {}),

  schedules: (repo: string) => call<{ schedules: Schedule[] }>('GET', `/schedule/${encodeURIComponent(repo)}`),
  scheduleCreate: (repo: string, tmux: string, time: string, payload: SchedulePayload, agent?: string, loginId?: string) =>
    call<Schedule>('POST', `/schedule/${encodeURIComponent(repo)}`,
      { tmux, time, payload, agent, login_id: loginId }),
  scheduleUpdate: (repo: string, id: string, tmux: string, time: string, payload: SchedulePayload, agent?: string, loginId?: string) =>
    call<Schedule>('POST', `/schedule/${encodeURIComponent(repo)}/${encodeURIComponent(id)}`,
      { tmux, time, payload, agent, login_id: loginId }),
  scheduleDelete: (repo: string, id: string) =>
    call<{ deleted: string }>('DELETE', `/schedule/${encodeURIComponent(repo)}/${encodeURIComponent(id)}`),
  scheduleFire: (repo: string, id: string) =>
    call<{ result: string; row_id: string | null; sender: Record<string, unknown> | null }>(
      'POST', `/schedule/${encodeURIComponent(repo)}/${encodeURIComponent(id)}/fire`, {}),

  connectors: () => call<{ connectors: Connector[] }>('GET', '/connectors'),
  connectorDetail: (id: string) => call<Connector>('GET', `/connectors/${encodeURIComponent(id)}`),
  connectorEstablish: (platform: string, label: string, secret: string, browserProfile?: string) =>
    call<Connector>('POST', '/connectors', { platform, label, secret, browser_profile: browserProfile }),
  connectorReplace: (id: string, secret: string, browserProfile?: string) =>
    call<Connector>('POST', `/connectors/${encodeURIComponent(id)}/replace`, { secret, browser_profile: browserProfile }),

}

/** E19.3 — the per-agent surface. Read-only, and every field carries `read_at` and
 *  `source_path` so the pane can show where a number came from. A refusal is an ANSWER, not
 *  an error: the pane renders a named absence rather than an empty row. */
export interface AgentState {
  ok: boolean
  reason?: string
  detail?: Record<string, unknown>
  [k: string]: unknown
}

export async function sessionAgent(name: string, signal?: AbortSignal): Promise<AgentState> {
  const res = await fetch(`/sessions/${encodeURIComponent(name)}/agent`, { signal })
  if (!res.ok) return { ok: false, reason: `route answered ${res.status}` }
  return (await res.json()) as AgentState
}
