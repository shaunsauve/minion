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
    // F7. THE LANE NAME WAS PRINTED TWICE. `counts` reads "backlog 1  doing 0  done 0" and
    // the list nav then printed the active lane's name again — measured 30px apart, with
    // weight as the only separator between a muted count key and a bold active lane. Two
    // readings of one word, and the reader has to work out which is which.
    //
    // The active lane is now marked IN PLACE, by weight, on its own count. § Tokens makes
    // weight (not hue) the selection encoding, and this removes a duplicate rather than
    // adding a mark — the rhythm half of this finding (every group in the head sits at the
    // same spacing, so control groups are not distinguishable) is a DESIGN decision and is
    // recorded beside F2 rather than guessed at here.
    counts.textContent = ''
    for (const l of LANES) {
      counts.appendChild(el('span', state.lane === l ? 'ic-lane-count is-active' : 'ic-lane-count',
        `${l} ${board.lanes[l]?.length ?? 0}`))
    }
  }
  head.appendChild(counts)

  const nav = el('span', 'ic-list-nav')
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
    // § Board is unconditional: colour is NEVER the only signal, and the lane's bar was
    // carrying it alone. The E19.2 audit found no lane word anywhere on a row — and E19.4's
    // F7 fix made that worse by design, moving the lane name out of the nav so it stopped
    // printing twice. Both were right; together they left the row with no lane signal at all.
    // The word is the signal, the bar is the decoration, and only one of them survives
    // greyscale, a projector or a colour-blind reader.
    row.append(el('span', 'ic-lane-name', c.lane))
    row.append(el('span', 'ic-row-mark', isSelected ? '>' : ''))
    row.append(el('span', 'ic-held', c.holder ? `@${c.holder}` : ''))
    // An empty badge means the server sent an empty badge — it is not a missing value the
    // page should fill in.
    row.append(el('span', 'ic-badge', c.priority))
    row.append(el('span', 'ic-id', c.id))
    // THE TITLE CELL, BUILT FIRST, because the collision rides inside it — see
    // `collisionNote` for why it is a child of this span rather than a column of its own.
    const rest = el('span', 'ic-row-rest', title(c.text, c.id))
    const note = collisionNote(c)
    if (note !== '') rest.appendChild(el('span', 'ic-collision', note))
    row.append(rest)
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'board', id: c.id })
      state.changed()
    })
    list.appendChild(row)
  }
  body.appendChild(list)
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

/** THE DUPLICATE-ID NOTICE, or `''` when this line's id is unique. `[]` in, `[]` out.
 *
 *  A duplicate is not an error to hide. It is the reason a write naming the bare id is refused,
 *  and an operator who cannot see it will read two ordinary rows, pick one, and act on the wrong
 *  one — the collision is only ever resolved by the id, and the id is the thing that collides.
 *
 *  WHY IT SITS INSIDE THE TITLE CELL AND NOT BESIDE IT. The card is a hand-placed grid: seven
 *  tracks for seven children, each naming its own column, because a template that ends while the
 *  markup continues is the whole defect `minion-watch/console/tests/board-row-columns.mjs` exists to catch —
 *  an eighth child lands in an implicit track of min-content width, which is how the title was
 *  laid out 3px wide and wrapped one word per line. Adding a track instead would cost EVERY card
 *  a `max-content` column and a gap to give a column only a duplicate row needs. So the notice is
 *  a child of the title cell: no new grid item, and the cell already wraps with
 *  `overflow-wrap: anywhere`, so the notice cannot be clipped and cannot widen the row.
 *
 *  BRANCHED ON `collides_with` BEING EMPTY, never on `id`. The parser already answered the
 *  question, `[]` means "not ambiguous" in both the unique case and the id-less one, and the
 *  shape of `id` carries no answer at all: `_identify()`'s own comment says `cid` cannot make
 *  the distinction "because both mint". */
function collisionNote(c: Card): string {
  if (c.collides_with.length === 0) return ''
  return `the id ${c.raw_id} is not unique — also at ${c.collides_with.join(', ')}`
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
  // WHAT THE LINE WROTE, beside the id it resolved to. The two are the same string on every
  // ordinary card, and different on exactly the cards the notice below is about.
  root.appendChild(field('written id', card.raw_id === '' ? '(the line wrote none)' : card.raw_id))
  root.appendChild(field(card.kind === 'part' ? 'priority' : 'rank', card.priority))
  root.appendChild(field('holder', card.holder ? `${card.holder} since ${card.since ?? ''}` : 'nobody'))
  root.appendChild(field('lane', card.lane))
  root.appendChild(field('kind', card.kind))

  // THE SAME FACT AS THE ROW'S, IN FULL. The row carries it in one line beside the title; this
  // panel is where the operator decides WHICH of the two cards to act on, and it is the only
  // place a name can be copied without reading it off a squeezed cell. The page states the data
  // the server sent and stops there — the sentence the server would refuse with belongs to the
  // server, and writing it here would fork one rule across two owners.
  if (card.collides_with.length > 0) {
    root.appendChild(el('p', 'ic-inline-refusal',
      `the line wrote ${card.raw_id}, and so did ${card.collides_with.join(', ')} — two cards carry that id`))
  }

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
  // LIVE UNTIL THE SERVER SAYS OTHERWISE, and then the state word and the server's sentence sit
  // ON the control. § Capability defines its three states in the past tense of an answer
  // already received — `live` is "the last answer was data", `refused` is "the server answered
  // and declined" — so they are states the page has observed, not ones it predicts. Marking
  // this refused up front, on a card whose `kind` is task, would be the page writing its own
  // copy of kb's rule, and § Components is explicit that a refused control keeps *their*
  // reason visible: a sentence the page was given, never one it composed.
  //
  // What § Board asks for and the status line alone could not give: "A refused write stays on
  // the card and shows the server's REFUSED sentence."
  prio.appendChild(button('set priority', () => void state.setCardPriority(card.id, prioInput.value)))
  const refusal = state.lastRefusal
  if (refusal !== null && refusal.where === 'board:priority' && refusal.subject === card.id) {
    const state_ = el('span', 'ic-state', 'refused')
    prio.appendChild(state_)
    prio.appendChild(el('p', 'ic-inline-refusal', refusal.text))
  }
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
