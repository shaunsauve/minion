// Apocrypha, Worktrees and the decision list (docs/EPICS.md § E15.28).
//
// Three domains in one file because they are one claim: "what the server can already do,
// and the page has not shown yet". None of them invents a capability — each is a reader
// over a route that exists, plus the two refusals the prose requires to be VISIBLE rather
// than designed away:
//
//   - Apply is drawn, and says it is unavailable until E15.15. Hiding it would make the
//     worktree screen look finished.
//   - A quarantine row has no delete. Not a disabled delete — no delete, because the row
//     is waiting on a judgement nobody has made and a greyed button invites the judgement
//     to be made by clicking.
//
// Apocrypha is the one editor on the page, and it is digest-gated: the write carries the
// digest the read returned, and a stale digest comes back as the server's refusal. The
// page does NOT merge, and § Interactions says why — the operator's unsent text is theirs
// to resend, and a merge nobody asked for is a write nobody authored.

import type { ConsoleState } from '../state.js'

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

/** A control that exists, is visible, and does not pretend it can act. § Capability: it
 *  stays on screen and names what is missing. */
function unavailableButton(label: string, reason: string): HTMLElement {
  const wrap = el('span', 'ic-unavailable-control')
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-button'
  b.dataset.capability = 'unavailable'
  b.disabled = true
  b.textContent = label
  wrap.append(b, el('span', 'ic-field-label', reason))
  return wrap
}

function field(label: string, value: string): HTMLElement {
  const wrap = el('div', 'ic-field')
  wrap.append(el('span', 'ic-field-label', label), el('span', 'ic-field-value', value))
  return wrap
}

// --- apocrypha -------------------------------------------------------------

export function renderApocryphaBody(state: ConsoleState, body: HTMLElement): void {
  if (state.apocryphaRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.apocryphaRefusal.detail))
    return
  }
  if (state.apocryphaFiles.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'this project has no private material'))
    return
  }
  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const f of state.apocryphaFiles) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row'
    row.dataset.file = f
    const isSelected = selected?.kind === 'apocrypha' && selected.id === f
    if (isSelected) row.setAttribute('aria-current', 'true')
    row.append(el('span', 'ic-row-mark', isSelected ? '>' : ''), el('span', 'ic-id', f))
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'apocrypha', id: f })
      state.changed()
      void state.openApocrypha(f)
    })
    list.appendChild(row)
  }
  body.appendChild(list)
}

/** The digest editor: body, the digest it was read at, save, and a reload that replaces
 *  the editor from a fresh read. Three states, per § Components. */
export function renderApocryphaDetail(state: ConsoleState, root: HTMLElement): void {
  const open = state.apocryphaOpen
  if (open === null) {
    root.appendChild(el('p', 'ic-empty', 'no file is open'))
    return
  }
  root.appendChild(el('h4', undefined, open.path))
  // The digest is shown in full. It is the thing the save is gated on, so an operator who
  // cannot read it cannot understand a refusal when one arrives.
  root.appendChild(field('digest', open.digest))
  root.appendChild(field('state', open.dirty ? 'dirty' : 'clean'))

  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'apocrypha')
  const area = document.createElement('textarea')
  area.className = 'ic-input'
  area.name = 'content'
  area.value = open.draft
  area.addEventListener('input', () => {
    state.apocryphaOpen = { ...open, draft: area.value, dirty: area.value !== open.content }
    state.changed()
  })
  form.appendChild(area)
  form.appendChild(button('save', () => void state.saveApocrypha()))
  // § Components names this one "load what is on disk" — the operator's escape from a
  // conflict, and the only correct one, because the page must not merge.
  form.appendChild(button('load what is on disk', () => void state.openApocrypha(open.path)))
  root.appendChild(form)
}

// --- worktrees -------------------------------------------------------------

export function renderWorktreesBody(state: ConsoleState, body: HTMLElement): void {
  if (state.reapRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.reapRefusal.detail))
    return
  }
  const preview = state.reap
  if (preview === null) {
    body.appendChild(el('p', 'ic-empty', 'the preview has not been read'))
    body.appendChild(button('refresh', () => void state.loadReap()))
    return
  }
  const quarantined = new Set((preview.needing_adjudication ?? []).map((r) => r.branch))
  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const r of preview.rows) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row'
    row.dataset.branch = r.branch
    if (quarantined.has(r.branch)) row.dataset.quarantine = 'true'
    const isSelected = selected?.kind === 'worktrees' && selected.id === r.branch
    if (isSelected) row.setAttribute('aria-current', 'true')
    row.append(
      el('span', 'ic-row-mark', isSelected ? '>' : ''),
      el('span', 'ic-badge', r.code),
      el('span', 'ic-id', r.branch),
      // The reaper's own verdict word, relayed. The page does not re-derive it: a second
      // landed-check computed here would call squash-merged work stranded, which is the
      // defect the delegate's own classification exists to catch.
      el('span', 'ic-row-rest', `${r.verdict} — ${r.reason}`),
    )
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'worktrees', id: r.branch })
      state.changed()
    })
    list.appendChild(row)
  }
  body.appendChild(list)
  body.appendChild(button('refresh', () => void state.loadReap()))
}

export function renderWorktreesDetail(state: ConsoleState, root: HTMLElement): void {
  const preview = state.reap
  const selected = state.selection.get()
  const row = preview !== null && selected?.kind === 'worktrees'
    ? preview.rows.find((r) => r.branch === selected.id) ?? null
    : null
  if (preview !== null) {
    // The token this preview issued. Apply would need it; Apply does not exist.
    root.appendChild(field('preview token', preview.token))
  }
  if (row === null) {
    root.appendChild(el('p', 'ic-empty', 'no row is selected'))
    return
  }
  const quarantined = (preview?.needing_adjudication ?? []).some((r) => r.branch === row.branch)
  root.appendChild(el('h4', undefined, row.branch))
  root.appendChild(field('verdict', row.verdict))
  root.appendChild(field('code', row.code))
  root.appendChild(field('reason', row.reason))
  root.appendChild(field('repo', row.repo))

  const actions = el('div', 'ic-form')
  actions.setAttribute('data-form', 'reap')
  if (quarantined) {
    actions.appendChild(el('div', 'ic-pane-head', 'quarantine'))
    // NO delete, not a disabled one. The row is waiting on a judgement nobody has made,
    // and a greyed button invites that judgement to be made by clicking it.
    actions.appendChild(el('p', 'ic-empty', 'A quarantined branch is adjudicated, never deleted from here.'))
  } else {
    actions.appendChild(unavailableButton('apply', 'the server performs no deletion yet — E15.15'))
  }
  root.appendChild(actions)
}

// --- decisions -------------------------------------------------------------

export function renderDecisionsBody(state: ConsoleState, body: HTMLElement): void {
  if (state.decisionsRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.decisionsRefusal.detail))
  } else if (state.decisions.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'no decision has been recorded'))
  } else {
    const list = el('div', 'ic-rows')
    for (const d of state.decisions) {
      const row = el('div', 'ic-row')
      row.dataset.decision = String(d.id ?? '')
      row.append(
        el('span', 'ic-id', String(d.id ?? '')),
        el('span', 'ic-row-rest', `${String(d.type ?? '')} — chosen ${String(d.chosen ?? '')} by ${String(d.decided_by ?? '')}`),
      )
      list.appendChild(row)
    }
    body.appendChild(list)
  }

  // The refusal this part exists to show. A decision whose decider is laya is refused by
  // the SERVER, with its own sentence — so the form offers the field rather than
  // withholding it, exactly as the inject target is editable on the Sessions screen.
  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'decision')
  form.appendChild(el('div', 'ic-pane-head', 'record a decision'))
  const type = document.createElement('input')
  type.type = 'text'
  type.className = 'ic-input'
  type.name = 'type'
  type.placeholder = 'type'
  const options = document.createElement('input')
  options.type = 'text'
  options.className = 'ic-input'
  options.name = 'options'
  options.placeholder = 'options, comma separated'
  const chosen = document.createElement('input')
  chosen.type = 'text'
  chosen.className = 'ic-input'
  chosen.name = 'chosen'
  chosen.placeholder = 'chosen'
  const by = document.createElement('input')
  by.type = 'text'
  by.className = 'ic-input'
  by.name = 'decided_by'
  by.placeholder = 'decided by'
  form.append(type, options, chosen, by)
  form.appendChild(button('record', () => void state.recordDecision({
    type: type.value,
    options: options.value.split(',').map((o) => o.trim()).filter((o) => o.length > 0),
    chosen: chosen.value,
    decided_by: by.value,
  })))
  body.appendChild(form)

  if (state.decisionTypes.length > 0) {
    body.appendChild(el('p', 'ic-empty', `known types: ${state.decisionTypes.join(', ')}`))
  }
}
