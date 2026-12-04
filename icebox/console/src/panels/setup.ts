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
//
// THE PICKER (E24.1), AND THE ONE DISTINCTION IT HAS TO HOLD. Before it, an operator could
// only name a DIRECTORY, and the server registered everything one level under it. The picker
// lets them name a directory, SEE the projects inside it, and tick the ones they want — so
// the page now offers two acts that read alike and are not alike:
//
//   - naming a scan root REGISTERS A DIRECTORY. Every repo one level under it is found on
//     the next scan, now and for ever, whether or not anyone ticks anything.
//   - ticking a candidate REGISTERS A SELECTION. Exactly the ticked repos, and nothing
//     else, and nothing that was not ticked.
//
// The picker writes the SECOND one, and it writes it into `managed` rather than somewhere
// new — a deliberate pick is a declaration, which is what `managed` already means ("declared,
// and retained even if unreachable"), and which the registry already treats that way
// (`server_registry.rescan` seeds a declared path even when no scan root reaches it). The
// cost of that choice is stated in DESIGN.md § Setup and is worth repeating here: a PICKED
// PROJECT THAT LATER DISAPPEARS BEHAVES LIKE A PICK, NOT LIKE A SCAN ROOT. It stays in
// `managed`, `POST /rescan` names it under `declared_unreachable`, `GET /config` lists it
// under `unreachable.managed`, and `GET /projects` keeps the row with a live `reachable:
// false` — the registry's union merge is what holds it. That is the opposite of the scan-root
// case, which is refused at the door because a root is walked the instant the server runs.
// The distinction is not incidental and it is not implemented by this panel: the server's two
// validations already differ, and all this region does is refuse to blur them.
//
// WHICH IS WHY THE PICKER'S OWN DIRECTORY IS NEVER WRITTEN ANYWHERE. `scanDir` is an input to
// a read. The label says so where the risk is, and nothing in this file can turn it into a
// scan root — the only thing a press here stages is a list of ticked PATHS into `managed`.

import type { Candidate } from '../api.js'
import { api } from '../api.js'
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

/** The save is the next press, and the rebuild has to put it on screen.
 *
 *  Staging appends managed rows. Those rows push the save below the fold of `.ic-domain-body`,
 *  which is the pane that scrolls — the document does not. `restoreFocus` keeps `preventScroll`
 *  on every other rebuild, because a keystroke or a poll must not jump the pane. This flag is
 *  the one rebuild that exists to name the next press, and a focus that does not scroll leaves
 *  that press off the screen the operator is looking at. */
let bringSaveIntoView = false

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

/** The picker's own state: a directory, the candidates the server found under it, and which
 *  of them the operator has ticked.
 *
 *  MODULE STATE, LIKE `clearOpen` AND `focusedKey`, and for a stronger version of the same
 *  reason. `DomainPanel.render` empties this whole region on every `state.changed()` — a
 *  keystroke, the ten-second poll, a staged edit — so a picker that kept its answer in the
 *  DOM would show an operator an empty list the instant they ticked anything, and would show
 *  them a STALE list the instant the poll landed. The answer is a fact about one directory at
 *  one moment; the region is redrawn many times between those two moments.
 *
 *  A FIELD ON THE DRAFT WOULD NOT DO, either, and that is the reason it is not one: the
 *  draft is what the save sends, and `server_config.patch_hand_keys` refuses any key outside
 *  HAND_KEYS. Anything put in the draft would either have to be stripped before the PATCH or
 *  would become a second thing this page is asking the server to accept.
 *
 *  `asked` is what the answer is ABOUT, and it is the field that keeps the two honest: the
 *  answer is only rendered while the input still holds the directory that produced it. Edit
 *  the field and the list goes, because a list of candidates under a directory that was never
 *  scanned is the one thing this region must never show — the page's own re-rendering would
 *  otherwise present a stale read as a current one, which is the same defect as a status
 *  field the server owns and does not refresh. */
interface PickerState {
  /** The input's text, as typed. */
  dir: string
  /** The directory the current answer is about, or null when there is no answer. */
  asked: string | null
  answer: Candidate[] | null
  /** Candidate KEYS, not paths: `key` is the registry's own primary key, so a tick survives
   *  the server re-resolving a path and cannot be confused with the same repo under two
   *  spellings (`/tmp/x` and `/private/tmp/x` are one repo and two strings). */
  ticks: string[]
  loading: boolean
  /** The server's own sentence for a refused scan, shown at the directory field. */
  refusal: string | null
  /** How many projects the last press staged, awaiting the save — or null when the picker has
   *  nothing outstanding. This is what makes the add control read `unavailable` after it has
   *  done its work, rather than inviting a second press that would change nothing. */
  staged: number | null
}

function freshPicker(seed: string): PickerState {
  return { dir: seed, asked: null, answer: null, ticks: [], loading: false, refusal: null, staged: null }
}

let picker: PickerState = freshPicker('')

/** Whether the picker's directory has been seeded from the config yet. A flag rather than a
 *  value comparison, because the value the seed writes IS the empty string whenever there is
 *  no scan root — a check on `picker.dir === ''` cannot tell "not seeded" from "seeded with
 *  nothing", so it would re-seed on every rebuild of an empty picker and that is the one
 *  case where a rebuild most often happens. */
let pickerSeeded = false

/** Seeded from the first scan root, because that is the directory an operator who has one
 *  most likely wants to look inside — and NEVER written back, so the seed cannot become a
 *  scan root the operator did not type. */
function pickerSeed(state: ConsoleState): string {
  return state.scanRoots[0] ?? ''
}

/** The candidates to STAGE: ticked, not already declared, and not already one of the draft's
 *  own lines.
 *
 *  THE `managed` CHECK IS THE SERVER'S ANSWER, not this page's comparison, and that is the
 *  whole reason the route computes it. A declaration is stored verbatim (`/tmp/x`) while a
 *  candidate is reported resolved (`/private/tmp/x`), so the page asking "is this path in
 *  the list?" would say no for a project that is declared and stage a second line for one
 *  repo. `server_routes/candidates.py` joins on the git common dir, which is the only
 *  identity both sides agree on.
 *
 *  THE DRAFT-LINE CHECK IS NOT REDUNDANT WITH IT: it catches a path the OPERATOR typed by
 *  hand this session, which no server has been told about yet and which is therefore
 *  legitimately absent from `managed` on disk. */
function tickedToStage(state: PickerState): Candidate[] {
  if (state.answer === null || state.asked !== state.dir.trim()) return []
  return state.answer.filter((c) => !c.managed && state.ticks.includes(c.key))
}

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

/** `HTMLButtonElement` and not `HTMLElement`, because a caller that cannot reach `disabled`
 *  has to cast to express "this control cannot act right now" — which is how a disabled
 *  control comes to exist as a class name alone, styled as unavailable while still focusable
 *  and still live to the keyboard. */
function button(label: string, onClick: () => void): HTMLButtonElement {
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
  if (bringSaveIntoView) {
    bringSaveIntoView = false
    root.querySelector<HTMLElement>('[data-setup-focus="save"]')?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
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
 *  root found it (`iahp-desktop/server/server_registry.py` § rescan). That attribution is the only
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

/** The picker's directory field's label.
 *
 *  IT NAMES WHAT THE FIELD IS NOT, in the field, because that is where an operator who has
 *  just read the scan-roots list above will be looking for the difference. The two acts read
 *  alike until you say otherwise: typing `/Users/you/src` into "Directories to scan" and
 *  typing it here both look like naming a directory, and only the first one registers
 *  everything under it. The sentence costs one line and removes the only way this page could
 *  have told an operator it registered something it did not. */
const PICKER_DIR_LABEL =
  'Directory to look in — the picker only reads it. Registering a whole directory is a '
  + 'different act, and that is the scan roots list above.'

/** Said before there is any answer at all. It carries the half the operator would otherwise
 *  have to infer: looking is not registering, and the picker has no save of its own. */
const PICKER_NEVER_SCANNED =
  'Point the picker at a directory to see the repositories one level inside it. Nothing here '
  + 'is registered until the ticked ones are added to the managed list and save and rescan '
  + 'sends it.'

/** Said when the field no longer holds the directory the visible list is about. Without it
 *  the list would sit under a field naming somewhere else and read as that somewhere else's
 *  answer — which is the page inventing a fact, the one thing the out-of-page leg exists to
 *  catch. */
const PICKER_STALE =
  'The directory changed since the last scan. Find the projects in it again — the list is not '
  + 'about what the field says.'

/** Under the add control, always, because the control's label says what it does and not what
 *  it costs: a reader who presses it is about to change a list, and the list is not the one
 *  they pressed in. */
const PICKER_STAGING_NOTE =
  'Adding puts the ticked projects into the managed list. It registers nothing on its own — '
  + 'save and rescan sends it — and it never adds a project that was not ticked.'

/** What one candidate's row says about its present state, in the server's own terms. The
 *  three are genuinely different states and reading them all as "registered" is how an
 *  operator ticks something the server already had and then wonders why the board did not
 *  change. */
function candidateNote(c: Candidate): string {
  if (c.managed) {
    // BOTH SPELLINGS WHEN THEY DIFFER, because the difference is the interesting part: the
    // operator declared `/tmp/x` and the server reports `/private/tmp/x`, and a row that
    // named only the second would read as a different project.
    return c.declared_as !== null && c.declared_as !== c.path
      ? `already managed as ${c.declared_as}`
      : 'already managed'
  }
  if (c.registered) return 'already registered by a scan'
  return 'not registered'
}

/** Ask the server what a directory holds. THE LIST IS THE SERVER'S ANSWER, verbatim: this
 *  panel never globs, never counts a directory itself, and never invents a candidate. The
 *  refusal branch shows `answer.detail` because `api.call` refuses to invent one — a
 *  page-authored "could not read that directory" would put words on screen the server never
 *  wrote, and the operator's own text stays in their field either way.
 *
 *  A SECOND PRESS IS REFUSED IN HERE, not by disabling the control, and that is
 *  `ConsoleState.rescan()`'s own idiom rather than a new one: a guard at the top of the
 *  handler, a label that says the state, and a control that is still pressable. A disabled
 *  control that never comes back is the alternative, and it is reached whenever the request
 *  hangs — an operator whose server stopped answering would find a permanently dead "find
 *  projects in it" and the only way out a reload. A second identical read costs nothing: the
 *  same directory, the same answer, and the last one to land is the one shown. */
async function findCandidates(state: ConsoleState, dir: string): Promise<void> {
  if (picker.loading) return
  picker.dir = dir
  picker.loading = true
  picker.refusal = null
  picker.staged = null
  state.changed()
  const answer = await api.candidates(dir)
  picker.loading = false
  if (answer.ok) {
    picker.asked = dir.trim()
    const found = answer.value.candidates ?? []
    picker.answer = found
    // A FRESH SCAN, A FRESH SET OF TICKS. The boxes describe THIS reading; carrying ticks
    // across a re-read would stage a selection the operator made about a different list.
    // Already-declared candidates arrive ticked and disabled — they ARE registered, so
    // showing them empty would be a lie and offering them a press would stage nothing.
    picker.ticks = found.filter((c) => c.managed).map((c) => c.key)
  } else {
    picker.asked = null
    picker.answer = null
    picker.ticks = []
    picker.refusal = answer.detail
  }
  state.changed()
}

/** The ticked projects, staged into the managed list. NOT SAVED, for the reason the header
 *  gives: one digest gate, one caller, one place a refusal can arrive from.
 *
 *  IT APPENDS AND NEVER REWRITES. `managed` also holds declarations an operator typed by
 *  hand, and there is no way for this page to tell those apart from a previous pick — the
 *  server stores one list and deliberately keeps no provenance per entry. Replacing the list
 *  with the ticked set would therefore DELETE a hand-typed declaration nobody unticked, which
 *  is a removal smuggled in through an "add" control. Removing an entry is the list's own
 *  remove control, staged the same way and visible to the operator before it is sent. */
function stageTicked(state: ConsoleState, draft: NonNullable<ConsoleState['setupDraft']>): void {
  const wanted = tickedToStage(picker)
  if (wanted.length === 0) return
  const already = draftLines(draft.managed).map((i) => i.value)
  const add = wanted.filter((c) => !already.includes(c.path)).map((c) => c.path)
  if (add.length === 0) {
    // Every ticked path is already a line of this draft — the operator added it by hand a
    // moment ago. Say so rather than pretending to have done something.
    picker.staged = 0
    state.status = {
      text: 'the ticked projects are already in the managed list — press save and rescan to send it',
      kind: 'plain',
    }
    state.changed()
    return
  }
  draft.managed = [...already, ...add].join('\n')
  draft.dirty = true
  picker.staged = add.length
  // Focus to the save, because the save is the next press and the one that actually
  // registers anything. Leaving focus on a control that has just gone `unavailable` is how a
  // keyboard operator ends up tabbing through the region to find out what happened.
  focusedKey = 'save'
  bringSaveIntoView = true
  state.status = {
    text: `${count(add.length, 'project')} staged as managed — press save and rescan to send it`,
    kind: 'plain',
  }
  state.changed()
}

/** One row per candidate: a box, the project's name, the server's resolved path, and what the
 *  server says its present state is.
 *
 *  THE WHOLE ROW IS THE LABEL, so the accessible name carries the name AND the path the
 *  visible words already show — the same rule the remove controls follow, and for the same
 *  reason: four boxes that all read "checkbox" are four boxes nobody can tell apart. */
function candidateRows(state: ConsoleState): HTMLElement {
  const list = el('div', 'ic-picker-list')
  picker.answer!.forEach((c, index) => {
    const row = el('label', 'ic-pick')
    row.dataset.candidate = c.key
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'ic-pick-box'
    box.checked = c.managed || picker.ticks.includes(c.key)
    // DISABLED FOR ONE REASON ONLY: a project that is ALREADY managed, whose box is ticked
    // because that is its true state. Ticking cannot un-declare anything from here —
    // removal is the list's own remove control, which stages visibly, and a box that could
    // do it silently would be the second way into the registration write.
    box.disabled = c.managed
    box.addEventListener('change', () => {
      picker.ticks = box.checked
        ? [...new Set([...picker.ticks, c.key])]
        : picker.ticks.filter((k) => k !== c.key)
      // A DIFFERENT SELECTION IS A DIFFERENT PIECE OF UNFINISHED WORK: the staged count no
      // longer describes what the operator is looking at, so the control stops claiming it.
      picker.staged = null
      state.changed()
    })
    keyable(box, `pick-${index}`)
    row.appendChild(box)
    row.appendChild(el('span', 'ic-pick-name', c.name))
    row.appendChild(el('span', 'ic-pick-path', c.path))
    row.appendChild(el('span', 'ic-pick-note', candidateNote(c)))
    list.appendChild(row)
  })
  return list
}

/** The picker region: a directory, the candidates it holds, a box per candidate, and the one
 *  control that stages the ticked ones. It writes nothing itself — see the header. */
function pickerControl(state: ConsoleState, draft: NonNullable<ConsoleState['setupDraft']>): HTMLElement {
  // `ic-form` TOO, because it is the third region of this screen and should read as one:
  // a bordered region with a lowercase head, opened by the same margin rule as `roots` and
  // `save`. The only thing that makes it visually its own is that its rows carry a box.
  const box = el('div', 'ic-form ic-picker')
  box.setAttribute('data-form', 'setup-picker')
  box.appendChild(el('div', 'ic-pane-head', 'picker'))

  const field = el('div', 'ic-field-block')
  field.appendChild(el('div', 'ic-field-label', PICKER_DIR_LABEL))
  const dir = document.createElement('input')
  dir.type = 'text'
  dir.className = 'ic-input'
  dir.name = 'scanDir'
  dir.spellcheck = false
  // The hint belongs in an empty field and nowhere else — a placeholder disappears the
  // moment there is a value, so it can never be the only thing that says what a field is.
  dir.placeholder = 'a directory holding repositories'
  dir.value = picker.dir
  dir.addEventListener('input', () => {
    picker.dir = dir.value
    state.changed()
  })
  keyable(dir, 'picker-dir')
  field.appendChild(dir)
  // AT THE CONTROL: the sentence is about this field, and this field is a few lines above
  // the save region's refusal rather than next to it.
  if (picker.refusal !== null) field.appendChild(el('p', 'ic-inline-refusal', picker.refusal))
  box.appendChild(field)

  const scan = button(picker.loading ? 'finding…' : 'find projects in it',
    () => void findCandidates(state, picker.dir.trim()))
  // IT SAYS SO RATHER THAN DISAPPEARING. A press that is already running is refused inside
  // `findCandidates`, not here: disabling would leave this control permanently dead to any
  // request that never came back, and there is no other way to scan again.
  if (picker.loading) scan.dataset.capability = 'unavailable'
  keyable(scan, 'picker-scan')
  box.appendChild(scan)

  const asked = picker.asked !== null && picker.asked === picker.dir.trim()
  if (!asked) {
    box.appendChild(el('p', 'ic-picker-note ic-picker-state',
      picker.asked === null ? PICKER_NEVER_SCANNED : PICKER_STALE))
  } else if (picker.answer === null || picker.answer.length === 0) {
    // ZERO IS AN ANSWER and gets a sentence of its own. An empty list rendered as nothing
    // reads as a region that failed to load, which is a different fact from "there are no
    // repositories one level under this directory".
    box.appendChild(el('p', 'ic-picker-note ic-picker-state',
      `no repositories one level under ${picker.asked} — and none of their submodules either`))
  } else {
    box.appendChild(candidateRows(state))
  }

  const wanted = tickedToStage(picker)
  const add = button(
    wanted.length === 0 ? 'add the ticked to managed' : `add the ticked ${count(wanted.length, 'project')} to managed`,
    () => stageTicked(state, draft))
  // § Capability's `unavailable` is the word this sheet already owns for a control that
  // cannot act — a `clear all` with nothing staged, and here: nothing ticked, or a press
  // whose work is staged and waiting for the save.
  if (wanted.length === 0 || picker.staged !== null) add.dataset.capability = 'unavailable'
  keyable(add, 'picker-add')
  box.appendChild(add)
  box.appendChild(el('p', 'ic-picker-note', PICKER_STAGING_NOTE))
  return box
}

export function renderSetupBody(state: ConsoleState, body: HTMLElement): void {
  if (state.setupDraft === null) state.seedSetupDraft()
  // SEEDED ONCE PER PAGE LOAD, and the flag is module state for the same reason the rest of
  // the picker's is: the seed is a suggestion, and a rebuild — a keystroke, the ten-second
  // poll — must never overwrite what the operator has typed here. It is deliberately NOT
  // undone by "load what is on disk" either: that control is about the config draft, and
  // re-suggesting a directory would silently discard a scanned candidate list over a press
  // the operator read as being about the lists above.
  if (!pickerSeeded) {
    pickerSeeded = true
    picker = freshPicker(pickerSeed(state))
  }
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
    // registry's rescan is a UNION merge (`iahp-desktop/server/server_registry.py` § rescan), so a cleared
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

  // --- picker ---------------------------------------------------------------
  // BETWEEN ROOTS AND SAVE, and the order is the argument. `roots` states the two acts in
  // full (a directory to scan, a declaration that survives a scan missing it); the picker is
  // the way to compose the second one by choosing rather than typing, so it reads after the
  // list it writes into; and the save is last because it is the only press in this screen
  // that registers anything.
  body.appendChild(pickerControl(state, draft))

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
 *  (`iahp-desktop/server/server_registry.py` § rescan). A confirmation reading "5 projects will stop being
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
    bringSaveIntoView = true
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