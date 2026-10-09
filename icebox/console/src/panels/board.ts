// The Board screen (docs/EPICS.md § E15.27, docs/DESIGN.md § Board).
//
// ONE LIST AT A TIME. Three counts stay in the head whichever list is on screen, because
// the counts are the whole picture and the list is the detail. There is deliberately no
// gesture that moves a card between lists: a card is in `doing` because something claimed
// it, and offering a drag would promise an operation the board does not have.
//
// THE ID IS NEVER ELIDED. § Tokens is unconditional about it, and the board is where it
// matters most — two ids sharing a 35-character prefix collapse into the same string the
// moment anything shortens them, which is a defect this project has already paid for once
// (A84, kb's own label()). The title takes what the row has left; the id takes what it
// needs.
//
// A refused write STAYS ON THE CARD and shows the server's `REFUSED ...` sentence. kb
// returns that string rather than raising, so a page that treated a 200 as success would
// report a stale write as done — which is the inversion this whole surface is built
// against.

import type { BoardBody, Card } from '../api.js'
import type { ConsoleState } from '../state.js'

export const LANES = ['backlog', 'doing', 'done'] as const
export type Lane = (typeof LANES)[number]
export const VIEWS = ['todos', 'epics', 'combined'] as const

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag)
  if (cls !== undefined) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function button(label: string, onClick: () => void): HTMLElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-button'
  b.textContent = label
  b.addEventListener('click', onClick)
  return b
}

/** The three counts, the view control, and which of the three lists is on screen. */
export function renderBoardHead(state: ConsoleState, head: HTMLElement): void {
  const board = state.board
  const counts = el('span', 'ic-counts')
  if (board === null) {
    counts.textContent = ''
  } else {
    // All three, always — the two lists that are not on screen are still part of the
    // picture, and a count that appears only when its list does is a count nobody can
    // use to decide what to look at.
    counts.textContent = LANES.map((l) => `${l} ${board.lanes[l]?.length ?? 0}`).join('   ')
  }
  head.appendChild(counts)

  const nav = el('span', 'ic-list-nav')
  nav.appendChild(el('span', 'ic-lane-name', state.lane))
  nav.appendChild(el('span', 'ic-field-label', `list ${LANES.indexOf(state.lane) + 1} of 3`))
  nav.appendChild(button('next list', () => {
    state.lane = LANES[(LANES.indexOf(state.lane) + 1) % LANES.length]
    state.selection.set(null)
    state.changed()
  }))
  head.appendChild(nav)

  const views = el('span', 'ic-view-control')
  for (const v of VIEWS) {
    const b = button(v, () => void state.setBoardView(v))
    if (state.boardView === v) b.setAttribute('aria-current', 'true')
    views.appendChild(b)
  }
  head.appendChild(views)
}

/** The add form. A LIST-LEVEL action, not a per-card one, so it lives in the body rather
 *  than the detail pane: there is no card selected when you are creating one.
 *
 *  THE PLACEHOLDER CARRIES THE ID CONVENTION, because the server will not invent one.
 *  `kb.act_add()` appends whatever text it is given, and `claim.sh` reads the id out of
 *  the line — so a card added without one renders fine and can never be claimed by name.
 *  The terminal front-end's own prompt says the same thing; this is the same guidance in
 *  the same words, not a second rule. */
function addForm(state: ConsoleState): HTMLElement {
  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'add')
  form.appendChild(el('div', 'ic-pane-head', 'a new task, appended to Queued Work'))
  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'ic-input'
  input.name = 'add'
  input.placeholder = 'id first, e.g. T-FOO — what it is and why'
  form.appendChild(input)
  const send = (): void => {
    const text = input.value.trim()
    if (text === '') return
    input.value = ''
    void state.addCard(text)
  }
  // Enter submits as well as the button: this is the one board control whose whole job is
  // typing, and reaching for the mouse to commit a line you just typed is a tax.
  input.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); send() }
  })
  form.appendChild(button('add task', send))
  return form
}

export function renderBoardBody(state: ConsoleState, body: HTMLElement): void {
  if (state.boardRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.boardRefusal.detail))
    return
  }
  const board: BoardBody | null = state.board
  if (board === null) {
    body.appendChild(el('p', 'ic-empty', 'the board has not been read'))
    return
  }
  const cards = board.lanes[state.lane] ?? []
  if (cards.length === 0) {
    body.appendChild(el('p', 'ic-empty', `the ${state.lane} list is empty`))
    // STILL OFFERED HERE. An empty backlog is exactly when someone wants to add to it, and
    // returning early before the form is why an empty list used to be a dead end.
    body.appendChild(addForm(state))
    return
  }

  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const c of cards) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row ic-card'
    row.dataset.card = c.id
    row.dataset.lane = c.lane
    const isSelected = selected?.kind === 'board' && selected.id === c.id
    if (isSelected) row.setAttribute('aria-current', 'true')

    // § Board's row order, exactly: held mark, badge, the full id, then the title.
    row.append(el('span', 'ic-lane-bar', ''))
    row.append(el('span', 'ic-row-mark', isSelected ? '>' : ''))
    row.append(el('span', 'ic-held', c.holder ? `@${c.holder}` : ''))
    // An empty badge means the server sent an empty badge — it is not a missing value the
    // page should fill in.
    row.append(el('span', 'ic-badge', c.priority))
    row.append(el('span', 'ic-id', c.id))
    row.append(el('span', 'ic-row-rest', title(c.text, c.id)))
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'board', id: c.id })
      state.changed()
    })
    list.appendChild(row)
  }
  body.appendChild(list)
  body.appendChild(addForm(state))
}

/** A card's `text` is the whole source line, so the id and the markdown emphasis are
 *  stripped for the title column. The id is already beside it, in full. */
function title(text: string, id: string): string {
  let t = text.trim()
  if (t.startsWith('**')) t = t.slice(2)
  if (t.endsWith('**')) t = t.slice(0, -2)
  if (t.startsWith(id)) t = t.slice(id.length).replace(/^\s*[—–-]\s*/, '')
  return t.trim()
}

function field(label: string, value: string): HTMLElement {
  const wrap = el('div', 'ic-field')
  wrap.append(el('span', 'ic-field-label', label), el('span', 'ic-field-value', value))
  return wrap
}

/** The whole card: its text, where it lives, its rank or priority, who holds it, its lane
 *  — and the actions § Board lists, each of which is live today. */
export function renderBoardDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const card: Card | null = selected?.kind === 'board'
    ? (state.board?.lanes[state.lane] ?? []).find((c) => c.id === selected.id) ?? null
    : null
  if (card === null) {
    root.appendChild(el('p', 'ic-empty', 'no card is selected'))
    return
  }

  root.appendChild(el('h4', undefined, card.id))
  const whole = el('p', 'ic-card-text', card.text)
  root.appendChild(whole)
  root.appendChild(field('file', `${card.path}:${card.line}`))
  root.appendChild(field(card.kind === 'part' ? 'priority' : 'rank', card.priority))
  root.appendChild(field('holder', card.holder ? `${card.holder} since ${card.since ?? ''}` : 'nobody'))
  root.appendChild(field('lane', card.lane))
  root.appendChild(field('kind', card.kind))

  const moves = el('div', 'ic-form')
  moves.setAttribute('data-form', 'move')
  moves.appendChild(el('div', 'ic-pane-head', 'order'))
  moves.appendChild(button('move up', () => void state.moveCard(card.id, 'up')))
  moves.appendChild(button('move down', () => void state.moveCard(card.id, 'down')))
  root.appendChild(moves)

  const prio = el('div', 'ic-form')
  prio.setAttribute('data-form', 'priority')
  prio.appendChild(el('div', 'ic-pane-head', "an epic part's priority"))
  const prioInput = document.createElement('input')
  prioInput.type = 'text'
  prioInput.className = 'ic-input'
  prioInput.name = 'priority'
  prioInput.placeholder = 'priority'
  prio.appendChild(prioInput)
  // Live for a part, refused for a task — and the refusal is the SERVER's sentence, not a
  // disabled button. A control the page greys out teaches the operator nothing about why.
  prio.appendChild(button('set priority', () => void state.setCardPriority(card.id, prioInput.value)))
  root.appendChild(prio)

  const edit = el('div', 'ic-form')
  edit.setAttribute('data-form', 'text')
  edit.appendChild(el('div', 'ic-pane-head', "the card's line"))
  // A textarea, not a one-line input: a card's line is long by construction, and an
  // editor that clips mid-string shows about half of the thing it edits.
  const textInput = document.createElement('textarea')
  textInput.className = 'ic-input'
  textInput.name = 'text'
  textInput.value = card.text
  edit.appendChild(textInput)
  edit.appendChild(button('save line', () => void state.setCardText(card.id, textInput.value)))
  root.appendChild(edit)

  const done = el('div', 'ic-form')
  done.setAttribute('data-form', 'complete')
  done.appendChild(button('mark complete', () => void state.completeCard(card.id)))
  root.appendChild(done)

  root.appendChild(deleteControl(state, card.id))
}

/** Delete confirms and NAMES THE ID. The confirm is in the page, not a browser dialog: a
 *  `confirm()` blocks every later automation event, and this screen is driven by one. */
function deleteControl(state: ConsoleState, id: string): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'delete')
  box.appendChild(button('delete', () => {
    box.innerHTML = ''
    box.appendChild(el('p', 'ic-confirm-subject', `Delete ${id}?`))
    box.appendChild(el('p', 'ic-confirm-consequence', 'The card and the lines it owns are removed from the file.'))
    box.appendChild(button('confirm delete', () => void state.deleteCard(id)))
    box.appendChild(button('cancel', () => {
      state.status = { text: 'cancelled', kind: 'plain' }
      state.changed()
    }))
    box.scrollIntoView({ block: 'nearest' })
  }))
  return box
}
