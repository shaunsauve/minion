// The Sessions screen (docs/EPICS.md § E15.26, docs/DESIGN.md § Sessions).
//
// Inject is the primary action here, and the shape of this screen follows from one fact
// about the route behind it: `POST /inject` behaves differently depending on whether the
// project already has a session. With sessions, the target must BE one of them and the agent is
// irrelevant. With none, the operator's chosen tmux name and agent start a session and
// then the payload goes in. So the form asks for exactly what that case needs and no
// more — asking for an agent while a session is selected would collect a field the server
// ignores, which reads as a choice the operator made.
//
// Start and Inject stay separate. An empty start is `POST /sessions`, writes no send row,
// and § Sessions keeps it as its own action for the operator who wants a session before any
// prompt.
//
// Liveness is a separate read and the detail says WHEN it was read. It is never stored:
// the amux gate in docs/EPICS.md § E15 is explicit that a status field in the server's
// own database is the defect, not the feature, so a pane's aliveness is asked for and
// stamped rather than remembered.

import type { Sender } from '../api.js'
import type { ConsoleState } from '../state.js'

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag)
  if (cls !== undefined) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function field(label: string, value: string): HTMLElement {
  const wrap = el('div', 'ic-field')
  wrap.append(el('span', 'ic-field-label', label), el('span', 'ic-field-value', value))
  return wrap
}

/** The `tokens` object from one agent read, or null when that read has no tokens field. */
export function tokensOf(agent: { data?: unknown } | undefined): { kind?: string; value?: unknown } | null {
  const data = agent?.data
  if (data == null || typeof data !== 'object') return null
  const fields = (data as { fields?: unknown }).fields
  if (fields == null || typeof fields !== 'object') return null
  const tokens = (fields as { tokens?: unknown }).tokens
  if (tokens == null || typeof tokens !== 'object') return null
  return tokens as { kind?: string; value?: unknown }
}

/** What one row shows for spend. An absent or missing figure is the words `not reported`.
 *  A value the server actually returned, including zero, is that value. */
export function spendText(tokens: { kind?: string; value?: unknown } | null | undefined): string {
  if (tokens == null || tokens.kind !== 'value') return 'not reported'
  const value = tokens.value
  if (value === undefined || value === null || value === '') return 'not reported'
  return String(value)
}

export interface LiveSessionRow<T> {
  session: T
  spend: string
}

/** The Sessions list: a row only when liveness says the pane is alive, labelled with
 *  that session's spend. A session with no liveness read is not a row. */
export function liveSessionRows<T extends { name: string }>(
  sessions: readonly T[],
  liveness: Readonly<Record<string, { paneAlive: boolean | null } | undefined>>,
  tokensByName: Readonly<Record<string, { kind?: string; value?: unknown } | null | undefined>>,
): LiveSessionRow<T>[] {
  const rows: LiveSessionRow<T>[] = []
  for (const session of sessions) {
    if (liveness[session.name]?.paneAlive !== true) continue
    rows.push({ session, spend: spendText(tokensByName[session.name]) })
  }
  return rows
}

/** The list half. Rows are the live sessions and each one's spend. */
export function renderSessionsBody(state: ConsoleState, body: HTMLElement): void {
  if (state.sessionsRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.sessionsRefusal.detail))
    return
  }
  const here = state.sessionsHere()
  if (here.length === 0) {
    // Two different empties, and § Sessions gives them different sentences. An
    // unconfigured server is a setup problem; a configured one with no session is an
    // invitation to start one, which is what Inject does.
    if (state.managed.length === 0) {
      const p = el('p', 'ic-empty', 'No managed roots are configured, so no session can be inside one. Add one in Setup.')
      body.appendChild(p)
      return
    }
    body.appendChild(el('p', 'ic-empty', 'no session is inside this project'))
    body.appendChild(injectForm(state, null))
    // Start belongs here too, and this is the case § Sessions wrote it for: "a separate
    // Start remains for an empty session the operator wants before any prompt". Putting it
    // only on the detail made it reachable exactly when a session already existed, which is
    // when it is least useful — and the server refuses a second live pane in a project
    // that has one, so the control was unreachable in every state it could succeed in.
    body.appendChild(startForm(state))
    return
  }
  const readsKey = here.map((s) => s.name).sort().join('\0')
  if (state.sessionReadsKey !== readsKey) {
    body.appendChild(el('p', 'ic-empty', 'reading'))
    return
  }

  const rows = liveSessionRows(
    here,
    state.liveness,
    Object.fromEntries(here.map((s) => [s.name, tokensOf(state.agentState[s.name])])),
  )
  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const { session: s, spend } of rows) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row'
    row.dataset.session = s.name
    const isSelected = selected?.kind === 'sessions' && selected.id === s.name
    if (isSelected) row.setAttribute('aria-current', 'true')
    // The cwd is a PATH, so it is mono and complete — `ic-row-rest` ellipsises, which is
    // right for a card title and wrong for the token that tells alpha from beta. § Tokens
    // puts paths in monospace and says an id is always the full string; a path clipped at
    // `.../projects/al…` has lost exactly the part that identifies it.
    const cwd = el('span', 'ic-row-path', s.cwd)
    // LABELLED, because a bare number directly after a path reads as part of the path. § Sessions
    // asks for "created" by name, and `.../projects/full-project 1791507583` gives the operator
    // a 10-digit token with nothing saying what it counts.
    const created = el('span', 'ic-row-meta', `created ${String(s.created)}`)
    row.append(
      el('span', 'ic-row-mark', isSelected ? '>' : ''),
      el('span', 'ic-id', s.name),
      cwd,
      created,
      el('span', 'ic-row-spend', spend),
    )
    if (s.panes.some((p) => p.dead)) row.append(el('span', 'ic-row-meta', 'dead'))
    if (s.browser_holder) row.append(el('span', 'ic-row-meta', 'holds the browser'))
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'sessions', id: s.name })
      state.changed()
      // The recorded rows for THIS session, re-read on selection. Without this the detail
      // could only ever show the inject performed in this same selection.
      void state.loadLedger(s.name)
    })
    list.appendChild(row)
  }
  body.appendChild(list)
}

/** The detail half: the selected session's panes, its liveness read, and the actions. */
export function renderSessionsDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const session = selected?.kind === 'sessions'
    ? state.sessionsHere().find((s) => s.name === selected.id) ?? null
    : null

  if (session === null) {
    root.appendChild(el('p', 'ic-empty', 'no session is selected'))
    if (state.sessionsHere().length === 0 && state.managed.length > 0) {
      root.appendChild(el('p', 'ic-empty', 'Inject starts one.'))
    }
    return
  }

  root.appendChild(el('h4', undefined, session.name))
  if (session.browser_holder) root.appendChild(field('browser', 'holds the browser'))
  root.appendChild(field('cwd', session.cwd))
  root.appendChild(field('created', String(session.created)))

  // E19.3 — the per-agent surface. Every row renders a VALUE OR A NAMED ABSENCE, never a
  // blank where a zero belongs: an empty cell next to a real one reads as "measured, and the
  // answer is nothing", which is a different claim from "not measurable". The provenance line
  // is what makes this panel auditable rather than decorative — it names the file the number
  // came from, so an operator can open it and check.
  void state.loadAgentState(session.name)
  const a = state.agentState[session.name]
  if (a === undefined) {
    root.appendChild(el('p', 'ic-empty', 'reading the agent transcript…'))
  } else if (a.loading && a.data === null) {
    root.appendChild(el('p', 'ic-empty', 'reading the agent transcript…'))
  } else {
    const d = (a.data ?? {}) as Record<string, unknown>
    // THE ROUTE'S OWN SHAPE. `server_agentstate.as_payload()` returns `attribution`, NOT
    // `ok`/`reason` — so the old `d.ok !== true` test never fired for a refusal and the
    // pane sat on the loading sentence indefinitely. **A panel reading a field the route
    // does not send is a panel that cannot say "no".**
    const refusal = typeof d.attribution === 'string' && d.attribution.startsWith('refused')
    if (refusal || d.ok === false) {
      const why = typeof d.attribution === 'string' ? d.attribution.replace(/^refused:?\s*/, '')
        : (typeof d.reason === 'string' ? d.reason : 'no agent state for this session')
      root.appendChild(el('p', 'ic-inline-refusal', `no agent state: ${why}`))
    } else {
      // The route returns `fields` (server_agentstate.AgentState.fields), not `detail`.
      // Reading `detail` gave {} on every call, so all seven rows rendered 'not reported'
      // while the route answered 200 with real values — A127's two channels disagreeing.
      const det = (d.fields ?? {}) as Record<string, unknown>
      // Each entry is a Field object ({kind:'value'|'absent', value, reason, ...}), NOT a
      // scalar — String(det[k]) would render [object Object]. `reason` is why a field is
      // absent, which is exactly what E19.3a promised to show rather than a bare blank.
      const f = (k: string, label: string) => {
        const e = (det[k] ?? {}) as Record<string, unknown>
        if (e.kind === 'absent') {
          const why = typeof e.reason === 'string' && e.reason ? e.reason : 'not reported'
          root.appendChild(field(label, `not reported — ${why}`))
          return
        }
        const v = e.value
        root.appendChild(field(label, v === undefined || v === null || v === ''
          ? 'not reported' : String(v)))
      }
      // The KEYS are the route's, not the page's: server_agentstate serves
      // `reasoning_effort`, and serves `tokens` as ONE total carrying a four-counter
      // breakdown in its `detail` — there is no `tokens_in`/`tokens_out` field to read, which
      // is why three rows rendered a bare `not reported` while the route served a value for
      // each (A127). A mis-keyed row is byte-identical to an unanswerable one, which is the
      // confusion this criterion exists to prevent.
      f('model', 'model')
      f('reasoning_effort', 'reasoning')
      f('branch', 'branch')
      // Tokens: the route's total is the sum of its four counters, so split them here rather
      // than asking for fields that do not exist. A128 grades the total agreeing three ways.
      const tok = (det.tokens ?? {}) as Record<string, unknown>
      const td = (tok.detail ?? {}) as Record<string, unknown>
      const n = (v: unknown) => typeof v === 'number' ? v.toLocaleString() : '—'
      root.appendChild(field('tokens', tok.kind === 'absent' ? 'not reported' : String(tok.value ?? '—')))
      root.appendChild(field('tokens in', n(td.input_tokens)))
      root.appendChild(field('tokens out', n(td.output_tokens)))
      root.appendChild(field('tokens cached',
        `${n(td.cache_read_input_tokens)} read · ${n(td.cache_creation_input_tokens)} written`))
      // Served by the route with a real reason and previously shown nowhere.
      f('tokens_tool_reported', 'tool-reported tokens')
      f('last_message', 'last message')
      f('prompt', 'prompt')
      // Provenance is PER FIELD, not on the fields map — `det.source_path` read the map and
      // was always undefined, so A126's provenance line never rendered. The map-level read
      // time is the AgentState's own `read_at`.
      const sourced = Object.values(det) as Array<Record<string, unknown>>
      const src = sourced.find(e => typeof e.source_path === 'string') as
        { source_path?: string; read_at?: string } | undefined
      if (src?.source_path) {
        root.appendChild(el('p', 'ic-field-label',
          `read ${src.read_at ?? d.read_at ?? '—'} · ${src.source_path}`))
      }
    }
  }

  for (const [i, pane] of session.panes.entries()) {
    const box = el('div', 'ic-pane')
    box.append(
      el('div', 'ic-pane-head', `pane ${i}${pane.dead ? ' — dead' : ''}`),
      field('pid', String(pane.pid ?? '')),
      field('cwd', String(pane.cwd ?? '')),
      field('active', pane.active ? 'yes' : 'no'),
    )
    root.appendChild(box)
  }

  const live = state.liveness[session.name]
  const liveBox = el('div', 'ic-liveness')
  if (live === undefined) {
    liveBox.appendChild(el('span', 'ic-field-label', 'liveness not read'))
  } else {
    // The stamp is the point: a liveness answer with no read time is indistinguishable
    // from a stored one.
    liveBox.appendChild(el('span', 'ic-field-label', `liveness read at ${live.at}`))
    liveBox.appendChild(field('session', live.exists ? 'exists' : 'does not exist'))
    liveBox.appendChild(field('pane', live.paneAlive === null ? 'no pane reported' : live.paneAlive ? 'alive' : 'dead'))
    // The server's own sentence for why, never a word of this page's.
    liveBox.appendChild(field('reason', live.reason))
  }
  const readLive = button('read liveness', () => void state.readLiveness(session.name))
  liveBox.appendChild(readLive)
  root.appendChild(liveBox)

  ledgerLine(state, root, session.name)
  root.appendChild(injectForm(state, session.name))
  root.appendChild(startForm(state))
  root.appendChild(renameForm(state, session.name))
  root.appendChild(terminateControl(state, session.name))
}

/** The ledger line the SERVER recorded for this session, newest first.
 *
 *  Two different claims live here and they are kept apart. `lastInject` is what the
 *  inject call answered a moment ago — an immediate outcome. The rows below are what the
 *  ledger holds, re-read when the session is selected, and they survive a reload and a
 *  different operator. Showing only the first and calling it the ledger is what made the
 *  block vanish from a session that had received a payload one step earlier. */
function ledgerLine(state: ConsoleState, root: HTMLElement, session: string): void {
  const row = state.ledger[0] ?? null
  if (row === null && state.lastInject === null) return

  const box = el('div', 'ic-ledger')
  box.appendChild(el('div', 'ic-pane-head', row === null ? 'last inject (not yet in the ledger)' : 'ledger — last recorded send'))

  if (row !== null) {
    box.appendChild(field('session', String(row.session?.name_at_send ?? session)))
    box.appendChild(field('at', new Date(row.at * 1000).toISOString()))
    box.appendChild(field('outcome', row.outcome))
    // WHO SENT IT. The ledger records this as an object of measured credentials, so the
    // page spells the fields out. Rendering it with String() printed "[object Object]" —
    // which is worse than blank, because it tells the operator the field exists and that
    // the console cannot read it.
    box.appendChild(field('sender', describeSender(row.sender)))
    // That it waited for a turn boundary — the server's own sentence, unparaphrased.
    box.appendChild(field('boundary', row.detail))
    box.appendChild(field('row', row.row_id))
    if (row.content !== null) box.appendChild(field('text', row.content))
    if (state.ledger.length > 1) {
      box.appendChild(el('div', 'ic-pane-head', `${state.ledger.length - 1} earlier row(s) for this session`))
    }
  }

  const l = state.lastInject
  if (l !== null && (row === null || row.row_id !== l.row_id)) {
    box.appendChild(el('div', 'ic-pane-head', 'this session'))
    box.appendChild(field('delivered', l.delivered ? 'yes' : 'no'))
    box.appendChild(field('started', l.started ? 'yes, this run' : 'no'))
    box.appendChild(field('boundary', l.reason ?? ''))
    box.appendChild(field('sender', describeSender(l.sender)))
  }
  root.appendChild(box)
}

/** Every field the ledger measured, in full. A pid and a uid are read character by
 *  character or not at all, so nothing here is abbreviated to fit. */
function describeSender(sender: Sender | null): string {
  if (sender === null || sender === undefined) return '(none recorded)'
  const parts: string[] = []
  if (sender.user) parts.push(sender.user)
  if (sender.argv0) parts.push(sender.argv0)
  if (sender.pid !== null && sender.pid !== undefined) parts.push(`pid ${sender.pid}`)
  if (sender.uid !== null && sender.uid !== undefined) parts.push(`uid ${sender.uid}`)
  if (sender.via) parts.push(`via ${sender.via}`)
  if (sender.host) parts.push(`on ${sender.host}`)
  return parts.length === 0 ? '(recorded, but every field is empty)' : parts.join('  ')
}

function button(label: string, onClick: () => void, capability: 'live' | 'unavailable' = 'live'): HTMLElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-button'
  b.dataset.capability = capability
  b.textContent = label
  if (capability === 'live') b.addEventListener('click', onClick)
  return b
}

function input(name: string, placeholder: string): HTMLInputElement {
  const i = document.createElement('input')
  i.type = 'text'
  i.className = 'ic-input'
  i.name = name
  i.placeholder = placeholder
  return i
}

/** With a session named, this sends into it. With none, it collects the tmux name and the
 *  agent the server needs to start one first. */
function injectForm(state: ConsoleState, session: string | null): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'inject')
  form.appendChild(el('div', 'ic-pane-head', session === null ? 'inject — starts a session' : 'inject'))
  const name = input('session', 'tmux name')
  const agent = input('agent', 'agent, one command token')
  // EDITABLE even when a session is selected, and prefilled with it. Locking the field would
  // make the PAGE the thing that refuses a bad target, and then "a target that is neither
  // an inventoried session nor that named start is refused" would be true of a control that
  // never asked. The server owns that refusal, and § Capability says a refused control
  // shows the server's own sentence — which it cannot do if the request is never sent.
  if (session !== null) name.value = session
  form.appendChild(name)
  if (session === null) form.appendChild(agent)
  const text = input('text', 'prompt')
  form.appendChild(text)
  form.appendChild(button('inject', () => {
    void state.inject(name.value, text.value, session === null ? agent.value : null)
  }))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

/** Start with no text. Adds no send row — that is the whole reason it is separate. */
function startForm(state: ConsoleState): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'start')
  form.appendChild(el('div', 'ic-pane-head', 'start an empty session'))
  // THE DRAFT IS THE POINT. This panel polls, and every poll re-renders it, and a
  // re-render rebuilds this form -- so an input with no draft comes back EMPTY. The
  // operator types a name, a poll lands, and pressing Start submits an empty one, and
  // the server answers "a session named '' already exists". The connector's, the
  // schedule's and the apocrypha's forms all keep a draft for the same reason; this
  // one did not, and it is the one that polls.
  const name = input('start-name', 'tmux name')
  name.value = state.sessionStartDraft
  name.addEventListener('input', () => { state.sessionStartDraft = name.value })
  form.appendChild(name)
  form.appendChild(button('start', () => void state.startSession(name.value)))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

function renameForm(state: ConsoleState, session: string): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'rename')
  form.appendChild(el('div', 'ic-pane-head', 'rename'))
  const next = input('rename-to', 'new name')
  form.appendChild(next)
  form.appendChild(button('rename', () => void state.renameSession(session, next.value)))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

/** Terminate confirms, names the session, and says a session may hold uncommitted work.
 *  The confirm is in the page rather than a browser dialog on purpose: a `confirm()`
 *  blocks every later automation event, and this screen is driven by one. */
function terminateControl(state: ConsoleState, session: string): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'terminate')
  const ask = button('terminate', () => {
    box.innerHTML = ''
    box.appendChild(el('p', 'ic-confirm-subject', `Terminate ${session}?`))
    box.appendChild(el('p', 'ic-confirm-consequence', 'A session may hold uncommitted work.'))
    box.appendChild(button('confirm terminate', () => void state.terminateSession(session)))
    box.appendChild(button('cancel', () => {
      state.status = { text: 'cancelled', kind: 'plain' }
      state.changed()
    }))
    // A confirm whose buttons are below the fold is a dialog the operator has to go
    // looking for, and the one it guards is destructive. The detail scrolls, so the
    // control brings itself into view at the moment it appears rather than trusting that
    // it was already visible.
    box.scrollIntoView({ block: 'nearest' })
  })
  box.appendChild(ask)
  return box
}
