// The Setup domain: the three regions docs/DESIGN.md § Setup declares — explanation, roots,
// save — and nothing else.
//
// WHY THIS FILE EXISTS. Setup rendered its explanation and stopped there, so the one screen
// whose job is to let an operator add a scan root had nothing to type into. `needsSetup()` is
// true exactly when scanRoots, managed and projects are ALL empty, which means the state this
// screen exists for was the state in which the product could not be configured at all without
// hand-editing `.agents.json`. The server half was already finished and tested: `PATCH /config`
// is digest-gated, refuses a key outside the hand-written set, refuses a scanRoots entry that
// is not an existing directory, and answers `stale_config` when the file moved underneath.
//
// IT IS A DIGEST EDITOR, which is the component § Components already declares for exactly this:
// body, the digest it was read at, three states (clean, dirty, conflict), save, and "load what
// is on disk". The apocrypha editor is the same component; this is the second user of it, and
// the states mean the same things in both — `conflict` says the server refused the write, not
// that there is unsaved work.
//
// ONE DIRECTORY PER LINE, and the page does not merge. § Setup: "A stale digest comes back as
// `stale_config`; the page re-reads config and asks again, and does not merge." So a refusal
// keeps the operator's text exactly as typed and re-reads only the digest.

import type { ConsoleState } from '../state.js'
import { count } from './DomainPanel.js'

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag)
  if (cls !== undefined) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function field(label: string, value: string): HTMLElement {
  const row = el('div', 'ic-field')
  row.append(el('span', 'ic-field-label', label), el('span', 'ic-field-value', value))
  return row
}

function button(label: string, onClick: () => void): HTMLElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-button'
  b.dataset.capability = 'live'
  b.textContent = label
  b.addEventListener('click', onClick)
  return b
}

/** A labelled list of directory strings, one per line. */
function listField(name: string, label: string, value: string, onInput: (v: string) => void): HTMLElement {
  const wrap = el('div', 'ic-field-block')
  wrap.appendChild(el('div', 'ic-field-label', label))
  const area = document.createElement('textarea')
  area.className = 'ic-input'
  area.name = name
  area.rows = 4
  area.spellcheck = false
  // The hint belongs in an empty field and nowhere else: a placeholder disappears the moment
  // there is a value, so it can never be the only thing that says what a field is.
  area.placeholder = 'one directory per line'
  area.value = value
  area.addEventListener('input', () => onInput(area.value))
  wrap.appendChild(area)
  return wrap
}

export function renderSetupBody(state: ConsoleState, body: HTMLElement): void {
  if (state.setupDraft === null) state.seedSetupDraft()
  const draft = state.setupDraft!

  // --- explanation ----------------------------------------------------------
  //
  // § Setup's copy, verbatim, while the server is unconfigured — the same sentence the five
  // fallback domains show, because they are showing THIS screen's explanation. Once there is
  // something registered the sentence would be false, so the region says what is configured
  // instead; the region itself never disappears.
  // F10. The box's BORDER GRAMMAR follows what it is holding: dashed while the server is
  // unconfigured (an absence, which is what § Capability's dashed treatment means), solid
  // once something is registered (a fact). Carrying a success fact in the dashed box made
  // the same pixels say two opposite things.
  const explain = el('div', state.needsSetup() ? 'ic-unavailable' : 'ic-note')
  explain.appendChild(el('span', 'ic-state', 'setup'))
  explain.appendChild(el('p', undefined, state.needsSetup()
    ? 'This server has no directories to scan and no managed projects. Add at least one directory that exists, then rescan.'
    // F12. This sentence hand-wrote `2 project(s)` — the exact lazy form
    // `DomainPanel.count()`'s own comment names as reading as unfinished copy. It hand-wrote
    // it because that helper was module-private, so the fix is the call now that it is
    // exported; a correct helper nobody can reach is a helper that gets reimplemented wrong.
    : `${count(state.projects.length, 'project')} registered from ${count(state.scanRoots.length, 'scan root')}, with ${count(state.managed.length, 'managed project')}.`))
  body.appendChild(explain)

  // --- roots ----------------------------------------------------------------
  const roots = el('div', 'ic-form')
  roots.setAttribute('data-form', 'setup-roots')
  roots.appendChild(el('div', 'ic-pane-head', 'roots'))
  roots.appendChild(listField('scanRoots', 'Directories to scan', draft.roots, (v) => {
    draft.roots = v
    draft.dirty = true
    state.changed()
  }))
  // § Setup names this label in full, and the reason it exists is on the Sessions screen:
  // Sessions only lists sessions whose cwd is inside this list.
  roots.appendChild(listField('managed', 'Managed, even if a scan would miss them.', draft.managed, (v) => {
    draft.managed = v
    draft.dirty = true
    state.changed()
  }))
  body.appendChild(roots)

  // --- save -----------------------------------------------------------------
  const save = el('div', 'ic-form')
  save.setAttribute('data-form', 'setup-save')
  save.appendChild(el('div', 'ic-pane-head', 'save'))
  // The digest in full. It is the thing the save is gated on, so an operator who cannot read
  // it cannot understand a refusal when one arrives.
  save.appendChild(field('digest', state.configDigest ?? 'config has not been read'))
  save.appendChild(field('state', draft.conflict ? 'conflict' : draft.dirty ? 'dirty' : 'clean'))
  const refusal = state.lastRefusal
  if (refusal !== null && refusal.where === 'setup') {
    // AT the control, not only on the status line: the line is a thousand pixels away on a
    // tall screen, and a refusal the operator has to go looking for is one they will miss.
    save.appendChild(el('p', 'ic-inline-refusal', refusal.text))
  }
  save.appendChild(button('save and rescan', () => void state.saveSetup()))
  save.appendChild(button('load what is on disk', () => void state.reloadSetup()))
  body.appendChild(save)
}

/** The route from a screen that cannot act to the one that can.
 *
 *  The five domains § Shell sends to setup all tell the operator to add a directory and
 *  rescan, and none of them could do it — an L0 judge of the setup capture found the
 *  instruction unactionable from the screen that issues it. This is the same defect the copy
 *  itself was corrected for a day earlier, one level up: the screen that issues an instruction
 *  is not the screen that can carry it out. */
export function setupLink(state: ConsoleState, onNavigate: (id: string) => void): HTMLElement {
  const wrap = el('div', 'ic-form')
  wrap.setAttribute('data-form', 'setup-link')
  wrap.appendChild(button('open Setup', () => onNavigate('setup')))
  return wrap
}
