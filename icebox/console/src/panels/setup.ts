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
//
// WHAT A REMOVE ACTS ON, AND WHY IT IS A LINE AND NOT A PROJECT. The operator asked to "clear
// all projects, or unregister one at a time", and a project is not what this server can
// unregister: a project is registered BY a directory entry — `scanRoots` finds repos one level
// under a root, `managed` names one outright — and one entry in both lists registers five
// projects at once. There is no exclusion concept anywhere in the server, so "unregister atlas"
// is not expressible; removing the entry that causes it is. Both controls here therefore act on
// the unit the server accepts, and neither adds a route: `PATCH /config` already takes an empty
// list and the save that sends it already exists.
//
// A REMOVE STAGES; IT DOES NOT SAVE. Three reasons, and the first is the whole one: a save that
// a single control can trigger is a save with a second entry point, so the digest gate would
// then have two callers to reason about and a refusal could arrive from a press the operator
// did not read as a write. Staged, one PATCH still leaves this screen, it still carries the
// digest it was read at, and a stale digest still surfaces the server's own sentence with the
// operator's text intact — including a staged removal, which is text now. It also composes:
// "remove one root and clear the rest" is one press of save, not two walks of the registry.

import type { ConsoleState } from '../state.js'
import { count } from './DomainPanel.js'

/** The empty case's sentence, exported because DomainPanel's setup card claims the same
 *  condition on five other domains and two spellings of one state is how they drift apart.
 *
 *  WHY IT NO LONGER ENDS IN "Add at least one directory that exists, then rescan." That
 *  imperative was written when an empty configuration could only mean an operator had not
 *  finished. It can now be reached on purpose — this panel has a control that empties both
 *  lists — so the same words became a way of telling an operator they were caught mid-edit.
 *  The sentence now states the fact, says the save accepts it, and offers the directory as a
 *  choice. It is deliberately short: the consequence of the empty state (what the registry
 *  keeps) belongs to the clear confirmation, which is the place an operator reads a
 *  consequence. */
export const NO_ROOTS_SENTENCE =
  'This server has no directories to scan and no managed projects. That is a configuration in '
  + 'its own right — the save accepts both lists empty — so add a directory below when you want '
  + 'one registered, or leave it as it is.'

/** Which of the two lists a control is acting on. The two are validated differently by the
 *  server (`scanRoots` refuses a directory that is not there; `managed` keeps it), so nothing
 *  here may treat them as one list. */
type ListKind = 'scanRoots' | 'managed'

/** FOCUS CARRIES ACROSS THE REBUILD, and it has to be remembered rather than read.
 *
 *  `DomainPanel.render` empties the whole domain body on every `state.changed()` — a
 *  keystroke, the ten-second poll, a staged removal — so whatever the operator was standing on
 *  is destroyed and focus lands on `<body>`. `ConsoleShell.renderTopbar` solved this for the
 *  top bar by reading `document.activeElement` BEFORE its own rebuild; here that read is
 *  impossible, because the panel has already been emptied by the time this module renders, so
 *  the key is remembered on focus instead. Without it a keyboard operator presses remove,
 *  loses the page, and has to tab from the top to find out what happened. */
let focusedKey: string | null = null

/** Whether the clear confirmation is open. Module state rather than a field on the draft
 *  because it is not part of what gets sent: the confirm must survive the rebuild a poll or a
 *  keystroke causes, and it must be gone the moment it is answered or cancelled. */
let clearOpen = false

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

/** Names a control for focus, and remembers it while it holds focus. */
function keyable(e: HTMLElement, key: string): HTMLElement {
  e.dataset.setupFocus = key
  e.addEventListener('focus', () => { focusedKey = key })
  return e
}

/** Put focus back where the operator left it, at the END of a render. Only when nothing holds
 *  it — a rebuild that has not cost the operator their place must not take it from wherever
 *  they have since moved to. */
function restoreFocus(root: HTMLElement): void {
  if (focusedKey === null) return
  const active = document.activeElement
  if (active !== null && active !== document.body) return
  root.querySelector<HTMLElement>(`[data-setup-focus="${focusedKey}"]`)?.focus({ preventScroll: true })
}

/** One line of a draft list, as the save would send it, and where it sits in the operator's
 *  own text.
 *
 *  THE VALUE IS TRIMMED AND THE INDEX IS NOT, because the two jobs are different: the save
 *  sends trimmed non-empty lines (`ConsoleState.saveSetup`), so a row's subject must be the
 *  string that will be sent, while a removal edits the text as typed — dropping one line of
 *  `/a\n/b\n` must leave the trailing newline alone rather than reformat what the operator
 *  wrote. Splitting on every keystroke would throw away a half-typed line; nothing here does. */
function draftLines(text: string): Array<{ value: string; at: number }> {
  const out: Array<{ value: string; at: number }> = []
  text.split('\n').forEach((raw, at) => {
    const value = raw.trim()
    if (value.length > 0) out.push({ value, at })
  })
  return out
}

/** The text with one line removed, and NOTHING ELSE changed — a staged edit an operator can
 *  see the effect of, in the textarea they typed it into. */
function dropLine(text: string, at: number): string {
  const raw = text.split('\n')
  raw.splice(at, 1)
  return raw.join('\n')
}

/** WHAT ONE ENTRY CONTRIBUTES RIGHT NOW — the server's answer, never this page's arithmetic.
 *
 *  A project is registered by a CAUSE and the server already says which one: `origin` is
 *  `declared` when a `managed` path named the repo and `footprint`/`discovered` when a scan
 *  root found it (`_shared/server_registry.py` § rescan). That attribution is the only
 *  honest source for these numbers, and `panels/home.ts` records why the page cannot make one
 *  itself: a scan root is the string the operator typed (`/tmp/projects`) while a project path
 *  is the server's realpath (`/private/tmp/projects/…`), so a `startsWith` here would answer
 *  zero for the very directory just typed — on macOS, for the most common root there is.
 *
 *  A `managed` entry attributes to the line exactly, because when nothing else found the repo
 *  the server stores the declared string VERBATIM as that project's path. Equality, not
 *  containment: an equality the server chose. A managed path that is ALSO under a scan root
 *  reads zero, and zero is the right answer — the scan would keep registering it, so removing
 *  the declaration drops nothing.
 *
 *  A scan root does not attribute per root, ever: the server says "a scan found this", not
 *  "THIS scan found this". With one scan root that is a complete answer and the whole scanned
 *  set is that root's. With more, this says the server does not divide it rather than dividing
 *  it anyway — a per-entry number here would be a guess wearing a count's clothes. */
function contribution(state: ConsoleState, kind: ListKind, entry: string): string {
  if (kind === 'managed') {
    const own = state.projects.filter((p) => p.origin === 'declared' && p.path === entry)
    // ZERO IS THE ANSWER IN TWO SITUATIONS AND THIS DOES NOT GUESS WHICH: a scan root finds
    // the same path, or nothing is registered from this declaration at all (it is offline, or
    // it has never resolved to a repo). Both say the same thing to the operator holding the
    // remove button — removing this drops nothing — so the sentence says that and stops.
    // Naming a reason the page cannot establish is how "nothing on its own" became "a scan
    // would keep it", which is false for a declared project on an unmounted volume.
    return own.length === 0
      ? 'registers nothing on its own'
      : `registers ${count(own.length, 'project')}`
  }
  const scanned = state.projects.filter((p) => p.origin !== 'declared').length
  if (state.scanRoots.length > 1) {
    return `part of the ${count(scanned, 'project')} a scan registered — with ${count(state.scanRoots.length, 'scan root')} the server does not say which found which`
  }
  return `registers ${count(scanned, 'project')} by scanning`
}

/** A row per line of the draft, each with the entry's own remove.
 *
 *  THE ROWS ARE BUILT FROM THE DRAFT, NOT FROM THE SAVED CONFIG, because a remove that edits
 *  the text must be undoable in the text: a line typed ten seconds ago and not yet saved is
 *  the one an operator most wants to take back out. Such a line says so instead of a count —
 *  the server has not been told about it, so there is nothing for it to contribute yet. */
function entryRows(state: ConsoleState, draft: NonNullable<ConsoleState['setupDraft']>, kind: ListKind): HTMLElement | null {
  const text = kind === 'scanRoots' ? draft.roots : draft.managed
  const items = draftLines(text)
  if (items.length === 0) return null
  const saved = kind === 'scanRoots' ? state.scanRoots : state.managed
  const list = el('div', 'ic-entry-list')
  items.forEach((item, index) => {
    const row = el('div', 'ic-entry')
    row.appendChild(el('span', 'ic-entry-path', item.value))
    row.appendChild(el('span', 'ic-entry-count', saved.includes(item.value)
      ? contribution(state, kind, item.value)
      : 'not saved yet'))
    // The accessible name says WHICH entry, because the visible word is only "remove" and a
    // screen reader user has no other way to tell five rows apart. The visible text is
    // contained in the name, so nothing is announced that is not on the control.
    const remove = button('remove', () => stageRemoval(state, draft, kind, item.at, index))
    remove.setAttribute('aria-label', `remove ${item.value} from ${kind === 'managed' ? 'managed projects' : 'scan roots'}`)
    keyable(remove, `remove-${kind}-${index}`)
    row.appendChild(remove)
    list.appendChild(row)
  })
  return list
}

/** Remove one line from the draft and mark the editor dirty. No request is sent: the save
 *  region owns every write this page makes, and a control that wrote on its own would take
 *  the digest gate down to two callers. The refusal that may already be on screen stays there
 *  — nothing was sent, so nothing has answered. */
function stageRemoval(
  state: ConsoleState,
  draft: NonNullable<ConsoleState['setupDraft']>,
  kind: ListKind,
  at: number,
  index: number,
): void {
  const text = kind === 'scanRoots' ? draft.roots : draft.managed
  const next = dropLine(text, at)
  if (kind === 'scanRoots') draft.roots = next
  else draft.managed = next
  draft.dirty = true
  // Focus lands on the row that took this one's place, so a keyboard operator removing several
  // entries does not have to tab back down the list each time — and on the textarea when the
  // list is now empty, which is the only control left to carry on from.
  const left = draftLines(next).length
  focusedKey = left === 0 ? `textarea-${kind}` : `remove-${kind}-${Math.min(index, left - 1)}`
  state.changed()
}

/** A labelled list of directory strings, one per line. */
function listField(
  name: string,
  label: string,
  value: string,
  onInput: (v: string) => void,
): HTMLElement {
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
  keyable(area, `textarea-${name}`)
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
  // F12. This sentence hand-wrote `2 project(s)` — the exact lazy form
  // `DomainPanel.count()`'s own comment names as reading as unfinished copy. It hand-wrote
  // it because that helper was module-private, so the fix is the call now that it is
  // exported; a correct helper nobody can reach is a helper that gets reimplemented wrong.
  explain.appendChild(el('p', undefined, state.needsSetup()
    ? NO_ROOTS_SENTENCE
    // THE RETAINED CLAUSE. This sentence used to be able to read "5 projects registered from
    // 0 scan roots, with 0 managed projects", which is true and impossible to act on: the
    // registry's rescan is a UNION merge (`_shared/server_registry.py` § rescan), so a cleared
    // list stops the server finding those repos again and keeps the ones it already holds.
    // Reachable only since this panel could empty the lists on purpose, and the operator who
    // gets here needs the difference between "stopped searching" and "unregistered".
    : `${count(state.projects.length, 'project')} registered from ${count(state.scanRoots.length, 'scan root')}, with ${count(state.managed.length, 'managed project')}.`
    + (state.scanRoots.length === 0 && state.managed.length === 0
      ? ' Both lists are empty: nothing is being searched for, and the registry is holding what an earlier scan found.'
      : '')))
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
  const rootRows = entryRows(state, draft, 'scanRoots')
  if (rootRows !== null) roots.appendChild(rootRows)
  // § Setup names this label in full, and the reason it exists is on the Sessions screen:
  // Sessions only lists sessions whose cwd is inside this list.
  roots.appendChild(listField('managed', 'Managed, even if a scan would miss them.', draft.managed, (v) => {
    draft.managed = v
    draft.dirty = true
    state.changed()
  }))
  const managedRows = entryRows(state, draft, 'managed')
  if (managedRows !== null) roots.appendChild(managedRows)
  roots.appendChild(clearAllControl(state, draft))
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
  save.appendChild(keyable(button('save and rescan', () => void state.saveSetup()), 'save'))
  save.appendChild(keyable(button('load what is on disk', () => void state.reloadSetup()), 'load-disk'))
  body.appendChild(save)

  restoreFocus(body)
}

/** Empty both lists, after a confirmation that names the consequence.
 *
 *  THE CONFIRM IS IN THE PAGE, not a browser dialog: § Components' `confirm` component is
 *  exactly this, and `confirm()` blocks every later automation event, which a screen driven by
 *  a headless browser cannot survive.
 *
 *  IT NAMES BOTH HALVES OF WHAT HAPPENS, because the obvious half is a promise the server does
 *  not keep. Clearing the lists stops the server FINDING those repos on the next scan; it does
 *  not unregister what it already holds, because rescan is a union merge
 *  (`_shared/server_registry.py` § rescan). A confirmation reading "5 projects will stop being
 *  registered" would be false on this server, and the operator who believed it would look for
 *  five projects that are still on the board. */
function clearAllControl(state: ConsoleState, draft: NonNullable<ConsoleState['setupDraft']>): HTMLElement {
  const box = el('div', 'ic-clear')
  box.setAttribute('data-form', 'setup-clear')
  const empty = draftLines(draft.roots).length === 0 && draftLines(draft.managed).length === 0
  const press = button('clear all', () => openClear())
  // A control that would change nothing says so, rather than sitting there inviting a press
  // that produces no difference. § Capability's `unavailable` is the word this sheet already
  // owns for a control that cannot act.
  if (empty) press.dataset.capability = 'unavailable'
  keyable(press, 'clear-all')
  box.appendChild(press)

  function openClear(): void {
    if (empty) return
    clearOpen = true
    box.innerHTML = ''
    box.appendChild(el('p', 'ic-confirm-subject', 'Clear both lists?'))
    const held = state.projects.length
    box.appendChild(el('p', 'ic-confirm-consequence', held === 0
      ? 'Nothing is registered now. The save sends both lists empty, and the server accepts it.'
      : `The save sends both lists empty, so ${count(held, 'project')} stop being found by a scan. `
        + 'The registry keeps what it has already found, so they stay on the board until each '
        + 'one is forgotten — and forget refuses a declared project, so a managed entry has to '
        + 'come out of this list first.'))
    box.appendChild(keyable(button('confirm clear all', () => stageClear()), 'confirm-clear'))
    box.appendChild(keyable(button('cancel', () => {
      clearOpen = false
      focusedKey = 'clear-all'
      state.status = { text: 'cancelled', kind: 'plain' }
      state.changed()
    }), 'cancel-clear'))
    box.scrollIntoView({ block: 'nearest' })
    // Focus moves to the confirm, not just to the top of the document: the press that opened
    // this rebuilt itself, and a keyboard operator left standing on <body> is an operator who
    // cannot finish the action they just started.
    const confirm = box.querySelector<HTMLElement>('[data-setup-focus="confirm-clear"]')
    confirm?.focus({ preventScroll: true })
  }

  /** The clear is STAGED, like every other edit here — see the header. */
  function stageClear(): void {
    draft.roots = ''
    draft.managed = ''
    draft.dirty = true
    clearOpen = false
    focusedKey = 'save'
    // The status line says the write has NOT happened, because that is the half of this the
    // press did not do and the only half the operator has not been shown yet.
    state.status = { text: 'both lists cleared here — press save and rescan to send it', kind: 'plain' }
    state.changed()
  }

  if (clearOpen) openClear()
  return box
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