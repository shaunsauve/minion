// The Sessions screen (docs/EPICS.md § E15.26, docs/DESIGN.md § Sessions).
//
// Inject is the primary action here, and the shape of this screen follows from one fact
// about the route behind it: `POST /inject` behaves differently depending on whether the
// project already has a seat. With seats, the target must BE one of them and the agent is
// irrelevant. With none, the operator's chosen tmux name and agent start a session and
// then the payload goes in. So the form asks for exactly what that case needs and no
// more — asking for an agent while a seat is selected would collect a field the server
// ignores, which reads as a choice the operator made.
//
// Start and Inject stay separate. An empty start is `POST /sessions`, writes no send row,
// and § Sessions keeps it as its own action for the operator who wants a seat before any
// prompt.
//
// Liveness is a separate read and the detail says WHEN it was read. It is never stored:
// the amux gate in docs/EPICS.md § E15 is explicit that a status field in the server's
// own database is the defect, not the feature, so a pane's aliveness is asked for and
// stamped rather than remembered.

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

/** The list half. Rows are name, cwd and created; a dead pane puts the word "dead" on the
 *  row, from the server's own `dead` field rather than from anything this page decides. */
export function renderSessionsBody(state: ConsoleState, body: HTMLElement): void {
  if (state.sessionsRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.sessionsRefusal.detail))
    return
  }
  const here = state.sessionsHere()
  if (here.length === 0) {
    // Two different empties, and § Sessions gives them different sentences. An
    // unconfigured server is a setup problem; a configured one with no seat is an
    // invitation to start one, which is what Inject does.
    if (state.managed.length === 0) {
      const p = el('p', 'ic-empty', 'No managed roots are configured, so no seat can be inside one. Add one in Setup.')
      body.appendChild(p)
      return
    }
    body.appendChild(el('p', 'ic-empty', 'no seat is inside this project'))
    body.appendChild(injectForm(state, null))
    // Start belongs here too, and this is the case § Sessions wrote it for: "a separate
    // Start remains for an empty seat the operator wants before any prompt". Putting it
    // only on the detail made it reachable exactly when a seat already existed, which is
    // when it is least useful — and the server refuses a second live pane in a project
    // that has one, so the control was unreachable in every state it could succeed in.
    body.appendChild(startForm(state))
    return
  }

  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const s of here) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row'
    row.dataset.session = s.name
    const isSelected = selected?.kind === 'sessions' && selected.id === s.name
    if (isSelected) row.setAttribute('aria-current', 'true')
    row.append(
      el('span', 'ic-row-mark', isSelected ? '>' : ''),
      el('span', 'ic-id', s.name),
      el('span', 'ic-row-rest', `${s.cwd}${s.panes.some((p) => p.dead) ? '  dead' : ''}`),
    )
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'sessions', id: s.name })
      state.changed()
    })
    list.appendChild(row)
  }
  body.appendChild(list)
}

/** The detail half: the selected seat's panes, its liveness read, and the actions. */
export function renderSessionsDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const seat = selected?.kind === 'sessions'
    ? state.sessionsHere().find((s) => s.name === selected.id) ?? null
    : null

  if (seat === null) {
    root.appendChild(el('p', 'ic-empty', 'no seat is selected'))
    if (state.sessionsHere().length === 0 && state.managed.length > 0) {
      root.appendChild(el('p', 'ic-empty', 'Inject starts one.'))
    }
    return
  }

  root.appendChild(el('h4', undefined, seat.name))
  root.appendChild(field('cwd', seat.cwd))
  root.appendChild(field('created', String(seat.created)))

  for (const [i, pane] of seat.panes.entries()) {
    const box = el('div', 'ic-pane')
    box.append(
      el('div', 'ic-pane-head', `pane ${i}${pane.dead ? ' — dead' : ''}`),
      field('pid', String(pane.pid ?? '')),
      field('cwd', String(pane.cwd ?? '')),
      field('active', pane.active ? 'yes' : 'no'),
    )
    root.appendChild(box)
  }

  const live = state.liveness[seat.name]
  const liveBox = el('div', 'ic-liveness')
  if (live === undefined) {
    liveBox.appendChild(el('span', 'ic-field-label', 'liveness not read'))
  } else {
    // The stamp is the point: a liveness answer with no read time is indistinguishable
    // from a stored one.
    liveBox.appendChild(el('span', 'ic-field-label', `liveness read at ${live.at}`))
    liveBox.appendChild(el('span', 'ic-field-value', live.alive ? 'alive' : 'not alive'))
  }
  const readLive = button('read liveness', () => void state.readLiveness(seat.name))
  liveBox.appendChild(readLive)
  root.appendChild(liveBox)

  ledgerLine(state, root)
  root.appendChild(injectForm(state, seat.name))
  root.appendChild(startForm(state))
  root.appendChild(renameForm(state, seat.name))
  root.appendChild(terminateControl(state, seat.name))
}

/** The ledger line for the last inject, directly under the seat it names. It sits ABOVE
 *  the four action forms because it is the outcome of the action just taken, and a result
 *  the operator has to scroll past a form to find reads as absent. */
function ledgerLine(state: ConsoleState, root: HTMLElement): void {
  const l = state.lastInject
  if (l === null) return
  const ledger = el('div', 'ic-ledger')
  ledger.appendChild(el('div', 'ic-pane-head', 'last inject'))
  ledger.appendChild(field('session', l.session))
  ledger.appendChild(field('delivered', l.delivered ? 'yes' : 'no'))
  ledger.appendChild(field('started', l.started ? 'yes, this run' : 'no'))
  // Who sent it, and what the boundary wait rested on — the server's own words from the
  // ledger row, never this page's summary of them.
  ledger.appendChild(field('sender', l.sender ?? '(none recorded)'))
  ledger.appendChild(field('boundary', l.reason ?? ''))
  ledger.appendChild(field('row', l.row_id ?? ''))
  root.appendChild(ledger)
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

/** With a seat named, this sends into it. With none, it collects the tmux name and the
 *  agent the server needs to start one first. */
function injectForm(state: ConsoleState, seat: string | null): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'inject')
  form.appendChild(el('div', 'ic-pane-head', seat === null ? 'inject — starts a session' : 'inject'))
  const name = input('session', 'tmux name')
  const agent = input('agent', 'agent, one command token')
  // EDITABLE even when a seat is selected, and prefilled with it. Locking the field would
  // make the PAGE the thing that refuses a bad target, and then "a target that is neither
  // an inventoried seat nor that named start is refused" would be true of a control that
  // never asked. The server owns that refusal, and § Capability says a refused control
  // shows the server's own sentence — which it cannot do if the request is never sent.
  if (seat !== null) name.value = seat
  form.appendChild(name)
  if (seat === null) form.appendChild(agent)
  const text = input('text', 'prompt')
  form.appendChild(text)
  form.appendChild(button('inject', () => {
    void state.inject(name.value, text.value, seat === null ? agent.value : null)
  }))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

/** Start with no text. Adds no send row — that is the whole reason it is separate. */
function startForm(state: ConsoleState): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'start')
  form.appendChild(el('div', 'ic-pane-head', 'start an empty seat'))
  const name = input('start-name', 'tmux name')
  form.appendChild(name)
  form.appendChild(button('start', () => void state.startSeat(name.value)))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

function renameForm(state: ConsoleState, seat: string): HTMLElement {
  const form = el('form', 'ic-form')
  form.setAttribute('data-form', 'rename')
  form.appendChild(el('div', 'ic-pane-head', 'rename'))
  const next = input('rename-to', 'new name')
  form.appendChild(next)
  form.appendChild(button('rename', () => void state.renameSeat(seat, next.value)))
  form.addEventListener('submit', (e) => e.preventDefault())
  return form
}

/** Terminate confirms, names the session, and says a session may hold uncommitted work.
 *  The confirm is in the page rather than a browser dialog on purpose: a `confirm()`
 *  blocks every later automation event, and this screen is driven by one. */
function terminateControl(state: ConsoleState, seat: string): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'terminate')
  const ask = button('terminate', () => {
    box.innerHTML = ''
    box.appendChild(el('p', 'ic-confirm-subject', `Terminate ${seat}?`))
    box.appendChild(el('p', 'ic-confirm-consequence', 'A session may hold uncommitted work.'))
    box.appendChild(button('confirm terminate', () => void state.terminateSeat(seat)))
    box.appendChild(button('cancel', () => {
      state.status = { text: 'cancelled', kind: 'plain' }
      state.changed()
    }))
  })
  box.appendChild(ask)
  return box
}
