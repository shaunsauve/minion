// Apocrypha, Worktrees and the decision list (docs/EPICS.md § E15.28).
//
// Three domains in one file because they are one claim: "what the server can already do,
// and the page has not shown yet". None of them invents a capability — each is a reader
// over a route that exists, plus the two refusals the prose requires to be VISIBLE rather
// than designed away:
//
//   - Apply is drawn, and says it is unavailable. Hiding it would make the worktree screen
//     look finished. As of E15.15 the SERVER can apply; the page still does not send it,
//     pending a decision on what confirmation a one-click delete needs — so the label names
//     that, rather than a server refusal that no longer happens.
//   - A quarantine row has no delete. Not a disabled delete — no delete, because the row
//     is waiting on a judgement nobody has made and a greyed button invites the judgement
//     to be made by clicking.
//
// Apocrypha is the one editor on the page, and it is digest-gated: the write carries the
// digest the read returned, and a stale digest comes back as the server's refusal. The
// page does NOT merge, and § Interactions says why — the operator's unsent text is theirs
// to resend, and a merge nobody asked for is a write nobody authored.

import type { ConsoleState } from '../state.js'

/** The server's refusal, shown BESIDE the control that caused it. The status line is the
 *  other half and keeps its job; on a tall screen it is a thousand pixels from the button,
 *  and § Apocrypha asks for the sentence in the detail. */
function refusalNear(state: ConsoleState, where: string): HTMLElement | null {
  const r = state.lastRefusal
  if (r === null || r.where !== where) return null
  const box = el('p', 'ic-inline-refusal', r.text)
  return box
}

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
  // The WORD, on the control. § Capability is unconditional about it and the nav already
  // writes it for the four routeless domains; a control that said only "greyed out" would
  // be the one place on the page where the state is a colour.
  wrap.append(b, el('span', 'ic-state', 'unavailable'), el('span', 'ic-field-label', reason))
  return wrap
}

function field(label: string, value: string): HTMLElement {
  const wrap = el('div', 'ic-field')
  wrap.append(el('span', 'ic-field-label', label), el('span', 'ic-field-value', value))
  return wrap
}

/** § Servers' two launches, as the pair a reader has to see together: what the process is
 *  running NOW and what the next start would use. The data attribute is on the field, not
 *  only on the text, because "says they differ" is a claim a check has to be able to make
 *  without matching a sentence — and because a change to the wording is not then a change to
 *  the claim. */
function launchField(which: 'running' | 'pending', value: string): HTMLElement {
  const wrap = field(which === 'running' ? 'launch it is running' : 'launch it would run next', value)
  wrap.dataset.launch = which
  return wrap
}

/** WHICH RELOAD MODE, in the operator's words rather than as the recipe's own token. `self` is
 *  the mode whose whole point is that nobody else is watching, so a bare `self` on screen
 *  would be the one place the page shows the implementation and not the consequence. */
const RELOAD_WORDS: Record<string, string> = {
  self: 'the daemon watches itself — iahp handed it these paths at launch and does not poll them',
  watch: 'iahp polls these paths and restarts the daemon when one changes',
}

/** WHAT A PENDING CHANGE IS, in one sentence per differing field. POSITIONAL, and carrying the
 *  flag the token hangs off: "removes 1 and adds 2" names two numbers and no reader can tell
 *  which argument they are, where "--gen 1 → --gen 2" is the edit the operator made. A token
 *  that moved without its flag — a flag inserted or dropped — is reported with no flag rather
 *  than with a neighbour's, because borrowing one would be a sentence about something else. */
function changeSentence(change: Record<string, any>): string {
  if (change.field === 'cwd') return `the working directory moves from ${String(change.was)} to ${String(change.now)}`
  const was = Array.isArray(change.was) ? change.was.map(String) : []
  const now = Array.isArray(change.now) ? change.now.map(String) : []
  const parts: string[] = []
  const n = Math.max(was.length, now.length)
  for (let i = 0; i < n; i++) {
    if (was[i] === now[i]) continue
    const before = was[i - 1]
    const flag = before !== undefined && before === now[i - 1] && /^-/.test(before) ? `${before} ` : ''
    parts.push(`${flag}${was[i] ?? '(nothing)'} → ${flag}${now[i] ?? '(nothing)'}`)
  }
  return `the arguments change: ${parts.join('; ') || 'the order changes'}`
}

/** A control this page will NEVER enable, regardless of config or behavior — docs/DESIGN.md
 *  § Laya: "decide is shown locked. Terminate, reap, and delete stay locked." Distinct from
 *  `unavailableButton`: that one names a MISSING route; this one names a route this page
 *  refuses to use on principle, which is why the state word is `locked`, not `unavailable`. */
function lockedButton(label: string, reason: string): HTMLElement {
  const wrap = el('span', 'ic-unavailable-control')
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-button'
  b.dataset.capability = 'locked'
  b.disabled = true
  b.textContent = label
  wrap.append(b, el('span', 'ic-state', 'locked'), el('span', 'ic-field-label', reason))
  return wrap
}

// --- apocrypha -------------------------------------------------------------

export function renderApocryphaBody(state: ConsoleState, body: HTMLElement): void {
  if (state.apocryphaRefusal !== null) {
    body.appendChild(el('p', 'ic-inline-refusal', state.apocryphaRefusal.detail))
  }
  const groups = Object.entries(state.apocryphaGroups)
  if (groups.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'reading\u2026'))
    return
  }
  const selected = state.selection.get()
  for (const [projectKey, group] of groups) {
    const section = el('div', 'ic-apocrypha-group')
    section.appendChild(el('div', 'ic-pane-head', group.name))
    if (!group.hasKey) {
      // § Apocrypha's own sentence, verbatim — a project with no key is not an empty
      // list, it is a different fact about the project.
      section.appendChild(el('p', 'ic-empty', 'this project has no apocrypha key'))
      body.appendChild(section)
      continue
    }
    if (group.files.length === 0) {
      section.appendChild(el('p', 'ic-empty', 'no private material'))
      body.appendChild(section)
      continue
    }
    const list = el('div', 'ic-rows')
    for (const f of group.files) {
      const id = `${projectKey}::${f.name}`
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-row'
      row.dataset.file = id
      const isSelected = selected?.kind === 'apocrypha' && selected.id === id
      if (isSelected) row.setAttribute('aria-current', 'true')
      row.append(
        el('span', 'ic-row-mark', isSelected ? '>' : ''),
        el('span', 'ic-id', f.name),
        // The heading comes from the file itself — "the page does not build a second
        // index" (§ Apocrypha) — so an empty heading is shown as empty, never guessed.
        // WHICH IS ALSO WHY A REFUSAL IS NOT AN EMPTY HEADING: `state.ts` puts the
        // server's own sentence here when the read was refused, and that is the same rule
        // read from the other side. "Never guessed" means never invented, and a sentence
        // the server wrote about this file is not an invention — an empty cell would be
        // one, because it says the file has no heading when what is true is that nobody
        // was able to ask.
        el('span', 'ic-row-rest', f.heading),
      )
      row.addEventListener('click', () => {
        state.selection.set({ kind: 'apocrypha', id })
        state.changed()
        void state.openApocrypha(group.path, f.name)
      })
      list.appendChild(row)
    }
    section.appendChild(list)
    body.appendChild(section)
  }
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
  // Three states, per § Components, and `conflict` is not a flavour of `dirty`: one says
  // the operator has unsaved work, the other says the server refused it, and the operator
  // does different things about each.
  root.appendChild(field('state', open.conflict ? 'conflict' : open.dirty ? 'dirty' : 'clean'))
  const nearby = refusalNear(state, 'apocrypha')
  if (nearby !== null) root.appendChild(nearby)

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
  form.appendChild(button('load what is on disk', () => void state.openApocrypha(open.projectPath, open.path)))
  root.appendChild(form)
}

// --- worktrees -------------------------------------------------------------

/** Apply's label, scoped to what is actually on this screen.
 *
 *  THE SENTENCE WAS TRUE OF THE SERVER AND FALSE OF THE SCREEN. "The server can apply" rendered
 *  unchanged on a project with zero rows and on one whose only row is a `keep`, where there is
 *  nothing for an apply to act on — and an L0 judge named why that ordering matters: a token
 *  that is too prominent misleads a reader about the PAGE, while this misleads them about the
 *  REPOSITORY. On the library's only deleting verb that is the worse of the two.
 *
 *  Both halves stay true at once: the server's capability is still stated, because the label
 *  must not claim a refusal that no longer happens, and the screen's own emptiness is stated
 *  first because that is the part an operator is about to act on. */
function applyReason(reapableHere: number): string {
  if (reapableHere === 0) {
    return 'Nothing on this screen is reapable, so there is nothing here to apply. '
      + 'The server can apply where there is; this page does not send it yet — '
      + 'the confirmation step is undecided.'
  }
  return 'The server can apply; this page does not send it yet — the confirmation step is undecided.'
}

export function renderWorktreesBody(state: ConsoleState, body: HTMLElement): void {
  if (state.reapRefusal !== null) {
    body.appendChild(el('p', 'ic-inline-refusal', state.reapRefusal.detail))
    return
  }
  const preview = state.reap
  if (preview === null) {
    // SAY WHAT IS HAPPENING, AND WHY IT IS NOT AN ANSWER. E20.5: this screen opened on
    // exactly this sentence for about a second, because the preview is a POST that shells
    // out to the reaper. On the one screen that fronts a DELETING verb, "the preview has
    // not been read" and "there is nothing to delete" must not look alike — and a reader
    // who acts on the first reading of an empty deleting screen is the failure this
    // console exists to prevent.
    body.appendChild(el('p', 'ic-empty', 'reading the preview — this shells out to the reaper, which is why it takes a moment'))
    body.appendChild(button('refresh', () => void state.loadReap()))
    return
  }

  // THE ONE-LINE ANSWER. E20.5 asked "can I delete anything without losing work?" and the
  // answer existed only as a per-row verdict — correct, and useless at a glance on a screen
  // whose whole purpose is deciding whether to press the only deleting button in the
  // product. A verdict nobody has to read a table to reach is the difference between a
  // verdict and a table.
  {
    const rows = preview.rows ?? []
    const byVerdict = new Map<string, number>()
    for (const r of rows) byVerdict.set(r.verdict, (byVerdict.get(r.verdict) ?? 0) + 1)
    const parts = [...byVerdict.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${n} ${v}`)
    const line = rows.length === 0
      ? 'nothing here is reapable'
      : `${parts.join(' · ')} — ${byVerdict.get('reapable') === rows.length ? 'every seat is clear'
        : byVerdict.get('reapable') === 0 ? 'nothing may be deleted safely as it stands'
        : 'some may not'}`
    body.appendChild(el('p', 'ic-pane-head', 'verdict'))
    body.appendChild(el('p', byVerdict.get('reapable') === rows.length && rows.length > 0
      ? 'ic-field-value' : 'ic-field-label', line))
  }
  // A PREVIEW THAT FOUND NOTHING IS A RESULT, AND SAYS SO. Without this the rows loop runs
  // zero times, an empty list is appended, and the screen is blank — indistinguishable from
  // "the preview has not been read" above, which is the one state it most needs to differ from.
  // docs/DESIGN.md § Tokens wants zero distinguishable from absent, and on the only screen in
  // the console that fronts a deleting verb the two readings are "there is nothing to delete"
  // and "I do not know yet".
  if (preview.rows.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'the preview found nothing to reap in this project'))
    const none = el('div', 'ic-form')
    none.setAttribute('data-form', 'reap-domain')
    none.appendChild(button('refresh', () => void state.loadReap()))
    none.appendChild(unavailableButton('apply', applyReason(0)))
    body.appendChild(none)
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
      // The verdict is its own field. Rendered inside the reason sentence it read as part
      // of the prose rather than as the reaper's classification.
      el('span', 'ic-verdict', r.verdict),
      el('span', 'ic-row-rest', r.reason),
    )
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'worktrees', id: r.branch })
      state.changed()
    })
    list.appendChild(row)
  }
  body.appendChild(list)
  const actions = el('div', 'ic-form')
  actions.setAttribute('data-form', 'reap-domain')
  actions.appendChild(button('refresh', () => void state.loadReap()))
  // Apply is a DOMAIN action, so it is on the domain — not hidden until a row happens to
  // be selected, which made a control the prose lists look absent.
  // The SERVER can apply as of E15.15 — `POST /reap/<repo>/apply` deletes behind a one-time
  // token and a staleness gate. The PAGE still does not send it, and that is a deliberate
  // stop rather than missing wiring: putting the library's only deleting verb behind a
  // single click is a safety-affordance decision (confirm step? typed confirmation? none?)
  // that docs/DESIGN.md § Worktrees currently answers "unavailable", and the label must not
  // claim a refusal that no longer happens.
  // Counted from the reaper's own verdict word, not from the row count: a screen full of
  // `keep` rows has rows and nothing to apply to, which is the case that misled.
  const reapableHere = preview.rows.filter((r) => r.verdict === 'reapable').length
  actions.appendChild(unavailableButton('apply', applyReason(reapableHere)))
  body.appendChild(actions)

}

export function renderWorktreesDetail(state: ConsoleState, root: HTMLElement): void {
  const preview = state.reap
  const selected = state.selection.get()
  const row = preview !== null && selected?.kind === 'worktrees'
    ? preview.rows.find((r) => r.branch === selected.id) ?? null
    : null
  if (row === null) {
    root.appendChild(el('p', 'ic-empty', 'no row is selected'))
    return
  }
  const quarantined = (preview?.needing_adjudication ?? []).some((r) => r.branch === row.branch)
  root.appendChild(el('h4', undefined, row.branch))
  // AFTER THE EARLY RETURN, so the token is never shown beside "no row is selected". A detail
  // panel states what the operator picked; a value sitting there while nothing is picked reads
  // as a fact about nothing, and this one is a 32-character hex string that looks like it
  // identifies the thing on screen. The token belongs to the preview, but it is only
  // actionable per row -- Apply would send it with a branch.
  if (preview !== null) root.appendChild(field('preview token', preview.token))
  // IN THE DETAIL, because § Worktrees puts it there: "the detail shows the same five fields
  // in full, plus the raw preview behind a disclosure". It sat in the list column below Apply,
  // which is the page contradicting its own section — found by an L0 judge reading the frames
  // against the prose rather than against the code.
  // The rows are a view of this output; this is the thing itself.
  if (preview !== null) {
    const raw = document.createElement('details')
    raw.className = 'ic-raw'
    const summary = document.createElement('summary')
    summary.textContent = "the reaper's own output"
    raw.appendChild(summary)
    const pre = document.createElement('pre')
    pre.className = 'ic-raw-body'
    pre.textContent = preview.raw
    raw.appendChild(pre)
    root.appendChild(raw)
  }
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
    actions.appendChild(el('p', 'ic-empty', 'Apply is on the domain, below the list.'))
  }
  root.appendChild(actions)
}

// --- decisions -------------------------------------------------------------

/** docs/DESIGN.md § Laya: three hug regions, top to bottom — activity, config, behavior —
 *  and explicitly NO list and no detail region. `T-CONSOLE-LAYA-REGIONS` (docs/TODO.md) is
 *  the defect this replaces: the generic list body claimed Laya was live while showing a
 *  shape its own section does not have. */
export function renderLayaBody(state: ConsoleState, body: HTMLElement): void {
  if (state.layaRefusal !== null) {
    body.appendChild(el('p', 'ic-inline-refusal', state.layaRefusal.detail))
    return
  }
  const laya = state.laya
  if (laya === null) {
    body.appendChild(el('p', 'ic-empty', 'reading'))
    return
  }

  // --- activity ---------------------------------------------------------------
  const activity = el('div', 'ic-form')
  activity.setAttribute('data-form', 'laya-activity')
  activity.appendChild(el('div', 'ic-pane-head', 'activity'))
  const configured = laya.config.daemon_id !== null || laya.config.endpoint !== null
  activity.appendChild(field('state', configured ? 'idle' : 'not configured'))
  const lc = laya.last_consultation
  activity.appendChild(field('last consultation', lc === null
    ? 'none yet'
    : `${lc.at} — ${lc.type}, option count ${lc.option_count}, confidence ${lc.confidence}, suggested ${lc.suggested}, decided by ${lc.decided_by}`))
  activity.appendChild(field('corpus', `${laya.corpus_count} / ~${laya.corpus_target}`))
  // LABELLED AS A RECORDED MEASUREMENT, with when. § Laya asks for the wording: these three
  // numbers sit directly under a state that reads `not configured` and a corpus of `0`, and an
  // L0 judge reading the screen called them "three scores for a model this machine has never
  // run". They are the project's own historical figures — `server_laya.py` shows them verbatim
  // and recomputes nothing — and the label is what keeps the screen from claiming otherwise.
  activity.appendChild(field('held-out', `${Object.entries(laya.held_out).map(([k, v]) => `${k} ${v}`).join(' · ')} — recorded 2026-09-30, not measured here`))
  body.appendChild(activity)

  // --- config -------------------------------------------------------------
  const configForm = el('div', 'ic-form')
  configForm.setAttribute('data-form', 'laya-config')
  configForm.appendChild(el('div', 'ic-pane-head', 'config'))
  const daemonId = textInput('daemon_id', laya.config.daemon_id ?? '', 'daemon id or localhost endpoint', (v) => {
    if (state.laya !== null) state.laya = { ...state.laya, config: { ...state.laya.config, daemon_id: v || null } }
    state.changed()
  })
  const corpusPath = textInput('corpus_path', laya.config.corpus_path ?? '', 'corpus path', (v) => {
    if (state.laya !== null) state.laya = { ...state.laya, config: { ...state.laya.config, corpus_path: v || null } }
    state.changed()
  })
  const ceiling = textInput('option_ceiling', String(laya.config.option_ceiling), 'option-count ceiling', (v) => {
    if (state.laya !== null) state.laya = { ...state.laya, config: { ...state.laya.config, option_ceiling: Number(v) || 0 } }
    state.changed()
  })
  const minConfidence = textInput('min_confidence', String(laya.config.min_confidence), 'minimum confidence to surface', (v) => {
    if (state.laya !== null) state.laya = { ...state.laya, config: { ...state.laya.config, min_confidence: Number(v) || 0 } }
    state.changed()
  })
  configForm.append(daemonId, corpusPath, ceiling, minConfidence)
  configForm.appendChild(button('save config', () => void state.saveLaya({
    daemon_id: laya.config.daemon_id, endpoint: laya.config.endpoint, corpus_path: laya.config.corpus_path,
    option_ceiling: laya.config.option_ceiling, min_confidence: laya.config.min_confidence,
  })))
  const nearby = refusalNear(state, 'laya')
  if (nearby !== null) configForm.appendChild(nearby)
  body.appendChild(configForm)

  // --- behavior -------------------------------------------------------------
  const behaviorForm = el('div', 'ic-form')
  behaviorForm.setAttribute('data-form', 'laya-behavior')
  behaviorForm.appendChild(el('div', 'ic-pane-head', 'behavior'))
  behaviorForm.appendChild(selectInput('mode', laya.behavior.mode,
    [{ value: 'off', label: 'off' }, { value: 'propose', label: 'propose' }], (v) => {
      if (state.laya !== null) state.laya = { ...state.laya, behavior: { ...state.laya.behavior, mode: v as 'off' | 'propose' } }
      state.changed()
    }))
  for (const t of state.decisionTypes) {
    const row = el('label', 'ic-field')
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.checked = laya.behavior.types.includes(t.name)
    cb.addEventListener('change', () => {
      if (state.laya === null) return
      const types = cb.checked
        ? [...state.laya.behavior.types, t.name]
        : state.laya.behavior.types.filter((x) => x !== t.name)
      state.laya = { ...state.laya, behavior: { ...state.laya.behavior, types } }
      state.changed()
    })
    row.append(cb, el('span', 'ic-field-label', t.name))
    behaviorForm.appendChild(row)
  }
  behaviorForm.appendChild(button('save behavior', () => void state.saveLaya(undefined, {
    mode: laya.behavior.mode, types: laya.behavior.types,
  })))
  body.appendChild(behaviorForm)

  // Shown unconditionally, never gated on config or behavior — docs/DESIGN.md: "decide is
  // shown locked. Terminate, reap, and delete stay locked."
  const locked = el('div', 'ic-form')
  locked.setAttribute('data-form', 'laya-locked')
  locked.appendChild(lockedButton('decide', 'laya may propose and rank, never decide'))
  locked.appendChild(lockedButton('terminate', 'a destructive verb never reads a laya answer'))
  locked.appendChild(lockedButton('reap', 'a destructive verb never reads a laya answer'))
  locked.appendChild(lockedButton('delete', 'a destructive verb never reads a laya answer'))
  body.appendChild(locked)
}

// --- usage -----------------------------------------------------------------

/** E15.24's two tables, and the one word that is not a number.
 *
 * `unreported` is not `0`. A platform nobody has connected has told this server nothing,
 * and printing a zero there would be the page inventing a measurement — the same class of
 * claim as a status code read as an effect. The part says so outright: "a figure nobody
 * reported is the word unreported".
 *
 * No money. The part forbids estimating it and there is nothing here to estimate from. */
export function renderUsageBody(state: ConsoleState, body: HTMLElement): void {
  if (state.usageRefusal !== null) {
    body.appendChild(el('p', 'ic-inline-refusal', state.usageRefusal.detail))
    return
  }
  const usage = state.usage
  if (usage === null) {
    body.appendChild(el('p', 'ic-empty', 'usage has not been read'))
    return
  }

  const platforms = el('div', 'ic-form')
  platforms.setAttribute('data-form', 'usage-platforms')
  platforms.appendChild(el('div', 'ic-pane-head', 'per platform'))
  // Column heads, because a bare number whose population nobody states is not a
  // measurement. `sent` and `delivered` are different populations and the heads say so.
  const head = el('div', 'ic-row ic-usage-head')
  head.append(
    el('span', 'ic-id', 'platform'),
    el('span', 'ic-usage-cell', 'sent'),
    el('span', 'ic-usage-cell', 'delivered'),
    el('span', 'ic-usage-cell', 'fires'),
    el('span', 'ic-usage-cell', 'reads'),
    el('span', 'ic-reported', 'reported'),
  )
  platforms.appendChild(head)
  for (const row of usage.platforms) {
    const line = el('div', 'ic-row')
    line.dataset.platform = row.platform
    // The numbers as DATA as well as as text. A harness reading them out of rendered prose
    // is the same fragility as a count recovered by parsing the ledger's detail sentence —
    // the wording is free to change and takes the reading with it. This is the second time
    // that lesson has come up in this epic, so it is applied here rather than relearned.
    line.dataset.sent = String(row.counted_here.sends)
    line.dataset.delivered = String(row.counted_here.sends_delivered)
    line.dataset.fires = String(row.counted_here.fires)
    line.dataset.reads = 'n/a'
    line.dataset.readsServerWide = String(row.counted_here.dashboard_reads)
    line.dataset.reported = row.reported === null ? 'unreported' : String(row.reported)
    line.append(
      el('span', 'ic-id', row.platform),
      el('span', 'ic-usage-cell', String(row.counted_here.sends)),
      el('span', 'ic-usage-cell', String(row.counted_here.sends_delivered)),
      el('span', 'ic-usage-cell', String(row.counted_here.fires)),
      // `n/a`, NOT the server-wide number. Printing the same 64 in all four rows made a
      // server-wide figure read as a per-platform one, with a footnote three lines below
      // as the only thing standing against it — the column summed to 256 for a server
      // that served 64. The column stays, because § Usage puts reads inside this row;
      // what it says is that this row cannot carry one. The total is on its own line.
      el('span', 'ic-usage-cell', 'n/a'),
      // The word, never a zero — and beside its own column head, so it is labelled.
      el('span', 'ic-reported', row.reported === null ? 'unreported' : String(row.reported)),
    )
    platforms.appendChild(line)
  }
  const first = usage.platforms[0]
  if (first !== undefined) {
    platforms.appendChild(el('p', 'ic-empty', `sent: ledger rows whose delivery foreground was measured. delivered: those whose outcome was delivered.`))
    // A reader holding a ledger of three sends against a page showing two needs a path on
    // screen from one number to the other. Without this the shortfall sat in a different
    // panel with nothing tying it to the row it is missing from.
    if (usage.sends_without_a_measured_foreground > 0) {
      platforms.appendChild(el('p', 'ic-empty',
        `${usage.sends_without_a_measured_foreground} send(s) are in no row above: the ledger never recorded what they went into, usually because the session never reached a turn boundary. They are counted under "sends with no measured foreground" below.`))
    }
    platforms.appendChild(el('p', 'ic-empty', `fires: ${first.counted_here.fires_counted_from}`))
    platforms.appendChild(el('p', 'ic-empty', `reads: ${first.counted_here.dashboard_reads_scope} — the server-wide total is below`))
    platforms.appendChild(el('p', 'ic-empty', `reported: ${first.reported_unavailable_because}`))
  }
  body.appendChild(platforms)

  const reads = el('div', 'ic-form')
  reads.setAttribute('data-form', 'usage-reads')
  reads.appendChild(el('div', 'ic-pane-head', 'what was counted, and over what'))
  const readsTotal = field('dashboard reads', String(usage.dashboard_reads))
  readsTotal.dataset.reads = String(usage.dashboard_reads)
  reads.appendChild(readsTotal)
  reads.appendChild(field('counting since', usage.counting_since === null
    ? 'nothing has been counted yet'
    : new Date(usage.counting_since * 1000).toISOString()))
  reads.appendChild(field('ledgers read', String(usage.ledgers_read)))
  // Two different senses of "not attributed", kept apart and both shown. A zero for one
  // beside an all-unknown table for the other reads as completeness.
  reads.appendChild(field('sends with no measured foreground', String(usage.sends_without_a_measured_foreground)))
  const nonPlatform = Object.entries(usage.sends_into_a_non_platform)
  reads.appendChild(field('sends into a non-platform',
    nonPlatform.length === 0 ? '0' : nonPlatform.map(([k, v]) => `${k} ${v}`).join(', ')))
  // THE FIRES TWINS OF THE TWO LINES ABOVE, in the same shape for the same reason. `server_usage
  // .platform_rows()` sends all three of these (T-SWEEP-4) and the panel drew none of them: a page
  // whose fires all went into a plain shell read as four per-platform zeros with no total
  // anywhere to say otherwise — the same "nothing happened" answer the sweep found on the screen
  // while the ledger held a real fire. The total goes first, because it is the number that says
  // whether the column above counts zero or counts nothing.
  reads.appendChild(field('scheduled fires', String(usage.scheduled_fires)))
  const firesNonPlatform = Object.entries(usage.fires_into_a_non_platform)
  reads.appendChild(field('fires into a non-platform',
    firesNonPlatform.length === 0 ? '0' : firesNonPlatform.map(([k, v]) => `${k} ${v}`).join(', ')))
  reads.appendChild(field('fires with no measured foreground', String(usage.fires_without_a_measured_foreground)))
  reads.appendChild(field('unparseable ledger rows', String(usage.unparseable_ledger_rows)))
  body.appendChild(reads)

  const parts = el('div', 'ic-form')
  parts.setAttribute('data-form', 'usage-parts')
  parts.appendChild(el('div', 'ic-pane-head', 'per part — the 14-day gate reads this'))
  parts.appendChild(el('p', 'ic-empty', usage.parts_population))
  const partHead = el('div', 'ic-row ic-usage-head')
  partHead.append(
    el('span', 'ic-id', 'part'),
    el('span', 'ic-usage-cell', 'requests'),
    el('span', 'ic-row-rest', 'by source — the gate discounts traffic that is the server observing itself'),
  )
  parts.appendChild(partHead)
  // Numerically, not lexically: E15.19 above E15.2 reads as corrupt ordering.
  for (const name of Object.keys(usage.parts).sort(byPartNumber)) {
    const row = usage.parts[name]
    const sources = Object.entries(row.by_source).map(([k, v]) => `${k} ${v}`).join(', ')
    const line = el('div', 'ic-row')
    line.dataset.part = name
    line.dataset.total = String(row.total)
    line.append(
      el('span', 'ic-id', name),
      el('span', 'ic-usage-cell', String(row.total)),
      // A part at zero is what the gate looks for, so it says so in words rather than
      // leaving an empty cell that reads as missing data.
      el('span', 'ic-row-rest', row.total === 0 ? 'nothing has been done through this part' : sources),
    )
    parts.appendChild(line)
  }
  body.appendChild(parts)
}

/** `E15.10` sorts before `E15.2` as a string. The health bar already orders by number and
 *  a second ordering on the same page would be the page disagreeing with itself. */
function byPartNumber(a: string, b: string): number {
  const key = (p: string): [number, number] | null => {
    const m = /^E(\d+)\.(\d+)$/.exec(p)
    return m === null ? null : [Number(m[1]), Number(m[2])]
  }
  const ka = key(a); const kb = key(b)
  if (ka === null || kb === null) return a.localeCompare(b)
  return ka[0] - kb[0] || ka[1] - kb[1]
}

// --- servers: what agents asked for, and what iahp did about it ----------------

/** How a settled request reads, in one word, so a list of them is scannable. `acting` is the
 *  claim the server writes BEFORE it runs the verb, and it is shown rather than hidden because
 *  it is the one state that may never resolve: a server that stopped mid-actuation leaves it
 *  there, and an operator who cannot see that cannot tell "never ran" from "finished". */
const REQUEST_STATE_WORDS: Record<string, string> = {
  acting: 'the server is acting on it now',
  done: 'done',
  refused: 'refused',
  failed: 'could not be done',
}

/** ONE REQUEST, AS A LINE THE OPERATOR CAN ACT ON.
 *
 *  The operator's own words for the verb are not used: the page prints `restart` and `stop`
 *  because those are the names the request file carries, and a line that renamed them would be
 *  quoting something the server did not say. What the page DOES supply is the missing half —
 *  **who asked, and why** — because a request with neither is a change an operator cannot
 *  account for, which is the same rule `changed_paths` follows for a file that moved.
 *
 *  The outcome is the server's OWN sentence, read straight out of the receipt rather than
 *  recomputed here: a page that summarised the refusals would be a second copy of them, and the
 *  copy is what goes stale. */
function requestLine(ask: Record<string, any>): HTMLElement {
  const line = el('div', 'ic-row-request')
  const settled = (ask.settled && typeof ask.settled === 'object') ? ask.settled : null
  const state = String(settled?.state ?? 'unanswered')
  line.setAttribute('data-form', 'daemon-request')
  line.dataset.requestState = state
  const who = ask.requested_by ? String(ask.requested_by) : 'an agent'
  const verb = ask.verb ? String(ask.verb) : '(no verb)'
  const ident = ask.id ? String(ask.id) : '(no daemon named)'
  line.appendChild(el('span', 'ic-row-meta', `${String(ask.project_name ?? '')} ${verb} ${ident}`))
  if (ask.why) line.appendChild(el('span', 'ic-row-rest', String(ask.why)))
  line.appendChild(el('span', 'ic-daemon-state',
    REQUEST_STATE_WORDS[state] ?? (ask.invalid ? 'not a request' : state)))
  const head = el('p', 'ic-empty',
    `asked by ${who}${ask.requested_at ? ` at ${String(ask.requested_at)}` : ''}`
    + ` — on the operator's behalf, in ${String(ask.path ?? '')}`)
  line.appendChild(head)
  const reason = settled?.reason ?? ask.invalid
  if (reason) line.appendChild(el('p', state === 'refused' ? 'ic-inline-refusal' : 'ic-empty',
    String(reason)))
  if (settled && settled.at) line.appendChild(el('p', 'ic-empty', `answered at ${String(settled.at)}`))
  return line
}

/** The requests block, for the Servers screen and for one daemon's detail.
 *
 *  IT IS SHOWN EVEN WHEN THERE IS NOTHING TO SHOW, as a sentence saying so. A block that
 *  appears only when an agent has asked for something teaches the operator that the block means
 *  "something happened", and a block that appears on some rows and not others is the same
 *  defect one level up — the two exist for the same reason `projectLifetimeNote` is rendered on
 *  BOTH kinds of row. */
function requestBlock(asks: Record<string, any>[], title: string): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'daemon-requests')
  box.appendChild(el('div', 'ic-pane-head', title))
  const list = asks.filter((a) => a && typeof a === 'object')
  if (list.length === 0) {
    box.appendChild(el('p', 'ic-empty',
      'no agent has asked iahp to act on a daemon here — an agent writes a request into its own project and iahp settles it on its own loop'))
    return box
  }
  for (const ask of list) box.appendChild(requestLine(ask))
  return box
}

// --- servers ---------------------------------------------------------------

/** § Servers. A row is one REGISTERED DAEMON, and it exists while the process is stopped —
 *  registration is the recipe, not a claim that something should be running.
 *
 *  The row shows the first token of the command rather than the whole argv, because the
 *  whole argv is the detail's job and a list whose rows wrap is a list nobody scans. The
 *  PORT is the one the server allocated: a row never shows a port the process picked for
 *  itself, and a daemon that has never been started has none. */
export function renderServersBody(state: ConsoleState, body: HTMLElement): void {
  if (state.daemonsRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.daemonsRefusal.detail))
    return
  }
  // The requests block, in ONE place, placed BELOW the rows. It was above them first, and the
  // perceptual capture showed the defect exactly: nine requests pushed every daemon row — the
  // reason this screen exists — off the bottom of the viewport, so an operator who opened
  // Servers to look at a daemon saw a wall of somebody else's asks instead. The block still
  // renders when there are NO rows, which is the case it most has to cover: a request can name a
  // daemon that is not there (an unknown id, a file that does not parse), and those refusals are
  // invisible by construction.
  const requests = requestBlock(state.daemonRequests,
    'requests agents made — what an agent asked iahp to do, and what iahp did')
  // Home's daemon count opens this domain "already filtered to the project" — applied
  // here, against the same `source` field the count itself was computed from, so the
  // number the operator clicked and the rows they land on agree by construction. `gone:` is
  // the SAME project under a row whose recipe has been deleted, and it is included on
  // purpose: filtering to a project and seeing no trace of the daemon whose recipe they
  // just removed there would read as "the delete did nothing", which is nearly the truth —
  // it freed nothing, but it did stop the registration.
  const filter = state.serversProjectFilter
  const rows = filter === null
    ? state.daemons
    : state.daemons.filter((d) => d.source === `project:${filter}` || d.source === `gone:${filter}`)
  if (rows.length === 0) {
    body.appendChild(el('p', 'ic-empty', filter === null
      ? 'no skill or managed project ships a daemon.json'
      : `${filter} registers no daemon`))
    body.appendChild(requests)
    return
  }
  const list = el('div', 'ic-rows')
  const selected = state.selection.get()
  for (const d of rows) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'ic-row ic-daemon'
    row.dataset.daemon = d.key ?? d.id ?? ''
    row.dataset.state = d.state
    // A recipe that is GONE is a fact about the row and not about the detail somebody has to
    // click into, because the port on this row is now held by a daemon nothing can start and
    // `forget` is the only verb left for it. `registered` is the server's own word for the
    // condition `forget` refuses on, so the row does not recompute it.
    row.dataset.registered = d.registered === false ? 'gone' : 'yes'
    // A recipe edited since this started is a fact about the ROW, not only about the detail
    // somebody has to click into — it is the difference between pressing Restart and being
    // told there was nothing to apply. Appended LAST so the fixed cells the row is read by
    // position (the port is children[3]) keep their positions.
    row.dataset.pending = d.pending_differs ? 'differs' : 'same'
    const isSelected = selected?.kind === 'servers' && selected.id === (d.key ?? '')
    if (isSelected) row.setAttribute('aria-current', 'true')
    row.append(
      el('span', 'ic-row-mark', isSelected ? '>' : ''),
      el('span', 'ic-id', d.id ?? '(unnamed)'),
      el('span', 'ic-row-meta', d.source ?? ''),
      // No port until the first start. An empty cell here is a fact about this daemon,
      // not a missing value.
      el('span', 'ic-row-meta', d.port === null || d.port === undefined ? '' : String(d.port)),
      // The state as a WORD, never only a colour.
      el('span', 'ic-daemon-state', d.state + (d.state === 'exited' && d.exit_code !== null && d.exit_code !== undefined ? ` (${d.exit_code})` : '')),
      el('span', 'ic-row-rest', Array.isArray(d.command) ? String(d.command[0] ?? '') : ''),
      // Two facts that are not about the launch, so they share the last cell rather than
      // each taking one: the recipe being gone is the more urgent of them (nothing can
      // start this row and forget is the only verb left), and a recipe that is gone cannot
      // also have changed. Kept to the same three words as `recipe changed` beside it: a
      // longer sentence here wrapped this cell to six lines and turned one list row into a
      // block, and the detail below says what forget is for.
      el('span', 'ic-row-meta', d.registered === false
        ? 'recipe gone'
        : (d.pending_differs ? 'recipe changed' : '')),
    )
    row.addEventListener('click', () => {
      state.selection.set({ kind: 'servers', id: d.key ?? '' })
      state.changed()
      void state.loadDaemonLog(d.key ?? '')
    })
    list.appendChild(row)
  }
  body.appendChild(list)
  body.appendChild(el('p', 'ic-empty', `ports are allocated from ${state.daemonPortRange?.join('–') ?? '4300–4399'}, on 127.0.0.1, at first start`))
  body.appendChild(requests)
}

export function renderServersDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const d = selected?.kind === 'servers'
    ? state.daemons.find((x) => (x.key ?? '') === selected.id) ?? null
    : null
  if (d === null) {
    root.appendChild(el('p', 'ic-empty', 'no daemon is selected'))
    return
  }
  root.appendChild(el('h4', undefined, String(d.id ?? '')))
  if (d.state === 'invalid') {
    // A recipe that does not parse keeps its row and says why. Dropping it would make a
    // registration that failed look like one nobody wrote.
    root.appendChild(field('registration', String(d.path ?? '')))
    root.appendChild(el('p', 'ic-inline-refusal', `this daemon.json does not register: ${String(d.invalid ?? '')}`))
    return
  }
  root.appendChild(field('registered by', String(d.source ?? '')))
  // A RECIPE THAT IS GONE SAYS SO WHERE THE RECIPE FIELD IS, not in a paragraph further
  // down. Every field below it is about a file that no longer exists, and a reader who takes
  // `command in the recipe` at its word will believe iahp can still start this row.
  const gone = d.registered === false
  root.appendChild(field('recipe', gone
    ? `${String(d.path ?? '')} — gone, so nothing can start this daemon again`
    : String(d.path ?? '')))
  root.appendChild(field('command in the recipe', gone
    ? `nothing — the server has no recipe, and only what it last ran (${Array.isArray(d.command) ? d.command.join(' ') : 'nothing'})`
    : (Array.isArray(d.command) ? d.command.join(' ') : '')))
  root.appendChild(field('cwd', String(d.cwd ?? '')))
  if (!gone) {
    root.appendChild(field('reload', RELOAD_WORDS[String(d.reload ?? 'watch')] ?? `unknown mode ${String(d.reload)}`))
    root.appendChild(field('watch', Array.isArray(d.watch) && d.watch.length > 0 ? d.watch.join(', ') : 'nothing'))
  }
  // THE TWO LAUNCHES, TOGETHER, and the sentence that says whether they differ. The recipe is
  // re-read on every request while the process keeps the argv it was spawned with, so without
  // this an operator who edits `daemon.json` sees nothing change and cannot tell whether
  // there is anything to apply — which is the whole of what E25.1 asked this page to show.
  // The running launch is shown only while a process holds it; a launch nobody is running is
  // not a launch, and printing the last one's argv under that label would be a claim.
  const changes = Array.isArray(d.pending_changes) ? d.pending_changes : []
  if (d.running && typeof d.running === 'object') {
    root.appendChild(launchField('running', Array.isArray(d.running.argv) ? d.running.argv.join(' ') : ''))
  }
  root.appendChild(launchField('pending', gone
    ? 'nothing — there is no recipe, so there is no next launch'
    : (Array.isArray(d.pending?.argv) ? d.pending.argv.join(' ') : '')))
  const pendingNote = el('div', 'ic-form')
  pendingNote.dataset.launchNote = changes.length > 0 ? 'differs' : 'same'
  if (gone) {
    pendingNote.appendChild(el('p', 'ic-inline-refusal',
      'the recipe that registered this daemon is gone — the server keeps its record and the port it was given, and forget is the one verb that gives the port back'))
  } else if (changes.length > 0) {
    pendingNote.appendChild(el('p', 'ic-inline-refusal',
      'the recipe changed after this was started — Restart applies it, and until then the running launch is the one above'))
    for (const change of changes) pendingNote.appendChild(el('p', 'ic-state', changeSentence(change)))
  } else if (d.running) {
    pendingNote.appendChild(el('p', 'ic-empty', 'the recipe has not changed since this started'))
  } else {
    pendingNote.appendChild(el('p', 'ic-empty', 'nothing is running — the launch above is what the next start would use'))
  }
  root.appendChild(pendingNote)
  root.appendChild(field('port', d.port === null || d.port === undefined ? 'none allocated yet' : String(d.port)))
  root.appendChild(field('state', String(d.state)))
  if (d.pid !== null && d.pid !== undefined) root.appendChild(field('pid', String(d.pid)))
  if (d.exit_code !== null && d.exit_code !== undefined) root.appendChild(field('exit code', String(d.exit_code)))
  // Why it last restarted or exited — § Servers asks for it by name, and "it restarted"
  // with no reason is a restart the operator cannot account for.
  if (d.last_restart_reason) root.appendChild(field('last start', String(d.last_restart_reason)))

  const actions = el('div', 'ic-form')
  actions.setAttribute('data-form', 'daemon')
  // A row whose recipe is gone has nothing to start, so `start` is not shown as a button at
  // all — there is no route that could answer it, and a control that could only ever produce
  // a refusal is a control inviting the operator to make the mistake. `stop` is different: it
  // works from the record alone, which is the only way a daemon with no recipe can still be
  // ended, and `forget` is refused until it is.
  if (!gone) {
    actions.appendChild(button('start', () => void state.daemonAction(String(d.key), 'start')))
  } else {
    actions.appendChild(unavailableButton('start', `no registered daemon with key '${String(d.key)}'`))
  }
  actions.appendChild(button('stop', () => void state.daemonAction(String(d.key), 'stop')))
  // J6 § The Port names this press. The log it reads sits below the project note, and a
  // capture of the verb row showed the press off the fold, so the same control is here,
  // beside stop, where the row is already on screen. The one under the log stays.
  actions.appendChild(button('refresh output', () => void state.loadDaemonLog(String(d.key))))
  // RESTART IS STOP-THEN-START AND THERE IS NO START, so a row with no recipe has no restart
  // either — the server refuses it with `no registered daemon with key`, which is true and
  // obscure. Rendered the SAME WAY as the start above rather than merely greyed: a control
  // that is dimmed and still clickable is § Capability's word lying about the control, and
  // the first version of this row showed exactly that pairing.
  if (gone) {
    actions.appendChild(unavailableButton('restart', `no registered daemon with key '${String(d.key)}'`))
  } else {
    actions.appendChild(button('restart', () => void state.daemonAction(String(d.key), 'restart')))
  }
  // Shown ONLY when the state is running: a link to a port nothing is listening on is an
  // error the operator did not make.
  if (d.state === 'running' && d.port) {
    const open = document.createElement('a')
    open.className = 'ic-button'
    open.href = `http://127.0.0.1:${d.port}`
    open.target = '_blank'
    open.rel = 'noreferrer'
    open.textContent = `open 127.0.0.1:${d.port}`
    actions.appendChild(open)
  }
  root.appendChild(actions)
  // FORGET IS ITS OWN BLOCK, DIRECTLY UNDER THE OTHER THREE VERBS AND ABOVE THE OUTPUT.
  // It is the only destructive control on the screen, so it does not belong in the same
  // undifferentiated line as three verbs that put everything back — and it is nowhere near
  // the bottom, because the log below it can be a thousand pixels of monospace and a
  // confirmation whose buttons are off the fold is a dialog the operator has to go looking
  // for. The first version put it last and the perceptual capture showed exactly that.
  const forget = forgetControl(state, d)
  root.appendChild(forget)
  // SCROLLED FROM HERE, NOT FROM INSIDE `forgetControl`, and that is the whole reason it
  // works. A function that builds its own block has not yet had that block appended to the
  // document, so a `scrollIntoView` inside it addresses a detached node and does nothing —
  // the capture showed the confirm sitting under the fold with its buttons off screen, and
  // `sessions.ts § terminateControl` has the same latent no-op beside it.
  // The closed control has the same fold once start and restart carry the server's
  // gone-recipe sentence: that row is taller, the refusal renders under the button, and
  // the status line clips the same sentence. `nearest` moves only a refusal that is
  // actually off the pane.
  if (forget.dataset.forgetOpen === 'confirm') forget.scrollIntoView({ block: 'center' })
  else {
    const shown = forget.querySelector('.ic-inline-refusal')
    if (shown) shown.scrollIntoView({ block: 'nearest' })
  }
  // THE PROJECT'S OWN LIFETIME, WHICH IS NOT THIS DAEMON'S. See `projectLifetimeNote`.
  root.appendChild(projectLifetimeNote(d))
  // AND WHAT AN AGENT ASKED FOR ON THIS ROW, which is the operator's only view of a change they
  // did not press. Same block, filtered by the server to this daemon's key — so an operator
  // reading one daemon never has to scan everybody's requests to find the one about it.
  root.appendChild(requestBlock(Array.isArray(d.requests) ? d.requests : [],
    'requests agents made about this daemon'))

  const log = el('div', 'ic-form')
  log.setAttribute('data-form', 'daemon-log')
  log.appendChild(el('div', 'ic-pane-head', 'its own output, stdout and stderr together'))
  const pre = document.createElement('pre')
  pre.className = 'ic-raw-body'
  pre.textContent = state.daemonLog || '(nothing yet)'
  log.appendChild(pre)
  log.appendChild(button('refresh output', () => void state.loadDaemonLog(String(d.key))))
  root.appendChild(log)
}

// --- servers: the project the recipe lives in, and the one verb that frees a port --------

/** WHAT THE REGISTRY SAYS ABOUT THE PROJECT THIS RECIPE LIVES IN, in the operator's words.
 *
 *  E25.1 made a registry row outlive the declaration that produced it — `rescan` is a union
 *  merge — so `POST /daemons/<key>/forget` and `POST /projects/<key>/forget` are now two
 *  verbs with two different lifetimes, and the operator meets both. Worse, the second one is
 *  refused outright, for ever, while the registry row's `origin` is `declared`
 *  (`minion-watch/server/server_registry.py § forget`).
 *
 *  THE JUDGEMENT, WHICH IS THE POINT OF THE BLOCK: **a project whose row cannot be forgotten
 *  still has a daemon whose port can be freed, and the two must not bleed into each other.**
 *  The failure the whole of E25.2 exists to end is a port held against every future daemon,
 *  and an operator who reads "my project cannot be forgotten" as "my daemon cannot be
 *  released" will leave it held. So the block is shown on BOTH kinds of row, states which
 *  of the two verbs this row's `forget` is, and says in each case what the OTHER one does not
 *  do. A button that silently does nothing is worse than one that explains why it cannot; a
 *  row that omits a lifetime is the same defect one level up.
 *
 *  `forgettable === null` is "the registry has never been written for this project", and it
 *  is NOT rendered as permission. `server_daemons.project_fact` returns None rather than
 *  True for exactly that case, so an absent fact cannot be read as a promise the registry
 *  may refuse. */
function projectLifetimeNote(d: Record<string, any>): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'daemon-project')
  const project = (d.project && typeof d.project === 'object') ? d.project : null
  const name = String(d.source ?? '').replace(/^(project|gone):/, '') || 'this project'
  if (project === null) {
    // NO REGISTRY ROW AT ALL — a recipe served through the declared list before the first
    // rescan, or a skill's own recipe, which belongs to no project. Saying nothing here
    // would leave the operator unable to tell "nothing to say" from "nobody worked it out".
    box.appendChild(el('div', 'ic-pane-head', 'the project this daemon belongs to'))
    box.appendChild(el('p', 'ic-empty', d.source?.startsWith('skill:')
      ? `a skill's own recipe, so it belongs to no project — ${name} has no project row and nothing to forget`
      : `iahp has no registry row for ${name} yet, so nothing is known about forgetting the project — rescanning writes one`))
    return box
  }
  const declared = project.origin === 'declared'
  box.appendChild(el('div', 'ic-pane-head', 'the project this daemon belongs to'))
  box.appendChild(field('its project row', project.registered === false
    ? 'not in the registry — no rescan has found it yet'
    : (declared
      ? `declared in server.managed — this row cannot be forgotten for as long as it is declared`
      : `found by a scan (${String(project.origin)}) — this row can be forgotten`)))
  if (project.registered !== false) {
    box.appendChild(el('p', declared
      ? 'forgetting the PROJECT is not this daemon\'s forget: it would drop the project from the registry and leave this daemon\'s record and its port exactly where they are — and only removing the project from server.managed can end a declared row'
      : 'forgetting the PROJECT drops the project from the registry and leaves this daemon\'s record and its port exactly where they are — only this daemon\'s own forget gives the port back'))
  }
  box.appendChild(el('p', 'ic-state', d.port === null || d.port === undefined
    // A daemon nobody ever started was never given a port, so there is nothing to release and
    // saying "releases no port" reads as a shortcoming of the verb rather than of the daemon.
    ? 'this daemon\'s forget is the other verb: this one was never given a port, so what goes is iahp\'s record of it — and the project stays registered'
    : `this daemon's forget is the other verb: it releases port ${d.port} and iahp's record of the daemon, and it leaves the project registered`))
  return box
}

/** Whether the forget confirm is open, and for which row. Module state rather than a field on
 *  the draft for the reason `setup.ts` gives for `clearOpen`: the confirm has to SURVIVE the
 *  rebuild a poll causes, and a poll lands mid-decision often enough that a confirm closing
 *  itself under the operator's cursor is the failure this avoids. */
let forgetOpen = ''

/** FORGET — the only destructive control on this screen, so the only one that confirms.
 *
 *  It confirms for the same three reasons `terminate` and `delete` do, in the same
 *  in-page form: a browser `confirm()` blocks every later automation event, and this screen
 *  is driven by one.
 *
 *  IT NAMES WHAT IT RELEASES, and the two halves are the port and the record. "Forget?"
 *  names neither, and an operator who cannot say what a press costs will press it.
 *
 *  IT SAYS WHAT THE SERVER WILL REFUSE, BEFORE THE PRESS, and it still sends. The two
 *  refusals `server_daemons.forget()` enforces are facts about the world — the recipe is
 *  still registered, the process is still alive — and a control that pre-emptively disabled
 *  itself would be a SECOND COPY OF THE SERVER'S RULES in the page, hand-applied per row,
 *  which is the shape that decays: the moment the server gains or loses a refusal, the page
 *  is wrong and nothing notices. So the page states the situation, the server decides, and
 *  the server's own sentence is what ends up in the status line. This is also why the
 *  "forget on a registered daemon" case is not a dead button: it is a button that says
 *  "this will be refused until you delete the recipe", which is information, where a
 *  greyed-out control is none.
 */
function forgetControl(state: ConsoleState, d: Record<string, any>): HTMLElement {
  const box = el('div', 'ic-form')
  box.setAttribute('data-form', 'daemon-forget')
  const key = String(d.key ?? '')
  const port = d.port === null || d.port === undefined ? null : Number(d.port)
  const gone = d.registered === false
  const running = d.state === 'running' && d.pid !== null && d.pid !== undefined

  // The sentence the server returned for THIS row, at the control. The status line
  // also carries it; a long one was clipped there, so the control is where it is read.
  const attachRefusal = (): void => {
    const r = state.lastRefusal
    if (r !== null && r.where === 'servers' && r.subject === key) {
      box.appendChild(el('p', 'ic-inline-refusal', r.text))
    }
  }

  if (forgetOpen !== key) {
    box.dataset.forgetOpen = 'closed'
    box.appendChild(el('div', 'ic-pane-head', 'forget — the one verb that gives the port back'))
    box.appendChild(button('forget', () => { forgetOpen = key; state.changed() }))
    attachRefusal()
    return box
  }
  box.dataset.forgetOpen = 'confirm'

  box.appendChild(el('p', 'ic-confirm-subject', `Forget ${String(d.id ?? key)}?`))
  const parts: string[] = []
  if (gone) {
    parts.push(port === null
      ? 'It releases nothing iahp is holding for a port — this daemon was never given one — and deletes the record the server keeps.'
      : `Port ${port} goes back into the pool and the server deletes its record of this daemon. Its output goes with it.`)
  } else {
    // THE REGISTRATION REFUSAL, said as the operator's situation rather than as the
    // server's rule: the recipe is what keeps this row here, so freeing the port now would
    // leave a row that still lists and no longer owns the port.
    // The sentence `server_daemons.forget()` returns, with nothing after it. The port
    // number stays in the port field above this control; appending it here made the
    // sentence no longer the server's.
    parts.push(
      `${key} is still registered — remove its daemon.json (or take the project out of `
      + `server.managed) before forgetting it, or a future daemon will be handed the port `
      + `this one is holding`)
  }
  if (running) {
    // The sentence `server_daemons.forget()` returns, not a paraphrase of it. The
    // previous wording ended "iahp can reach it by", and that is a different sentence.
    parts.push(`${key} is still running on pid ${String(d.pid)} — stop it before forgetting it, `
      + 'or the process is left with no handle this server can reach it by')
  }
  for (const part of parts) box.appendChild(el('p', 'ic-confirm-consequence', part))
  box.appendChild(button('confirm forget', () => {
    forgetOpen = ''
    void state.daemonAction(key, 'forget')
  }))
  box.appendChild(button('cancel', () => {
    forgetOpen = ''
    state.status = { text: 'cancelled — nothing was forgotten', kind: 'plain' }
    state.changed()
  }))
  attachRefusal()
  // No scroll here: this block is not in the document yet, and the caller scrolls it once it
  // is. See the note at the call site, which is where the capture's problem was fixed.
  return box
}

// --- connectors --------------------------------------------------------------

/** A field with its name BESIDE it, not only inside it.
 *
 *  A placeholder is gone the moment the field has a value, so a filled input is anonymous:
 *  Laya's config rendered `20` and `0` one above the other with nothing to say which was the
 *  option-count ceiling and which the minimum confidence, and the operator was asked to press
 *  "save config" on them. An L0 judge of the whole-shell strip ranked it second of five —
 *  "the operator saves values they cannot name". The placeholder stays, because it is the hint
 *  that belongs in an empty field. */
function textInput(name: string, value: string, placeholder: string, onInput: (v: string) => void, label: string = placeholder): HTMLElement {
  const input = document.createElement('input')
  input.className = 'ic-input'
  input.type = name === 'secret' ? 'password' : 'text'
  input.name = name
  input.placeholder = placeholder
  input.value = value
  input.addEventListener('input', () => onInput(input.value))
  // F11. THE LABEL WAS THE PLACEHOLDER STRING. Every empty field therefore read its own name
  // twice — once as the muted label beside the box and once in mono inside it. Measured on
  // Connectors ("platform, e.g. facebook" beside a placeholder of the same text) and Laya
  // ("daemon id or localhost endpoint" / "corpus path"). The outside label is right once the
  // field is filled; while empty it is doubled.
  //
  // The fix is a separate LABEL argument, defaulting to the placeholder so every existing
  // call site keeps working and no form loses its name. `placeholder` stays the hint that
  // belongs in an empty field — it is the one that disappears when the value lands.
  const row = document.createElement('label')
  row.className = 'ic-field ic-field-input'
  row.append(el('span', 'ic-field-label', label), input)
  return row
}

export function renderConnectorsBody(state: ConsoleState, body: HTMLElement): void {
  if (state.connectorsRefusal !== null) {
    body.appendChild(el('p', 'ic-empty', state.connectorsRefusal.detail))
    return
  }
  if (state.connectors.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'no connector is established'))
  } else {
    const list = el('div', 'ic-rows')
    const selected = state.selection.get()
    for (const c of state.connectors) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-row ic-connector'
      row.dataset.connector = c.id
      row.dataset.state = c.state
      const isSelected = selected?.kind === 'connectors' && selected.id === c.id
      if (isSelected) row.setAttribute('aria-current', 'true')
      row.append(
        el('span', 'ic-row-mark', isSelected ? '>' : ''),
        el('span', 'ic-id', c.label),
        el('span', 'ic-row-meta', c.platform),
        // The state as a WORD, same posture as the daemon row above it.
        el('span', 'ic-connector-state', c.state),
      )
      row.addEventListener('click', () => {
        state.selection.set({ kind: 'connectors', id: c.id })
        state.changed()
      })
      list.appendChild(row)
    }
    body.appendChild(list)
  }

  const nearby = refusalNear(state, 'connectors')
  if (nearby !== null) body.appendChild(nearby)

  // Establish: always a NEW row. § Connectors — "Two Facebook accounts are two rows" —
  // so this form has no id field and never updates one already on the list; replacing an
  // existing login's secret is the detail panel's own form, beside the row it replaces.
  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'connector-establish')
  form.appendChild(el('div', 'ic-pane-head', 'establish a login'))
  form.appendChild(textInput('platform', state.connectorDraft.platform, 'platform, e.g. facebook', (v) => {
    state.connectorDraft = { ...state.connectorDraft, platform: v }
    state.changed()
  }))
  form.appendChild(textInput('label', state.connectorDraft.label, 'label, e.g. work', (v) => {
    state.connectorDraft = { ...state.connectorDraft, label: v }
    state.changed()
  }))
  form.appendChild(textInput('secret', state.connectorDraft.secret, 'secret', (v) => {
    state.connectorDraft = { ...state.connectorDraft, secret: v }
    state.changed()
  }))
  form.appendChild(button('establish', () => void state.establishConnector()))
  body.appendChild(form)
}

export function renderConnectorsDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const c = selected?.kind === 'connectors'
    ? state.connectors.find((x) => x.id === selected.id) ?? null
    : null
  if (c === null) {
    root.appendChild(el('p', 'ic-empty', 'no connector is selected'))
    return
  }
  root.appendChild(el('h4', undefined, `${c.platform} / ${c.label}`))
  root.appendChild(field('platform', c.platform))
  root.appendChild(field('label', c.label))
  root.appendChild(field('state', c.state))
  root.appendChild(field('last accepted', c.last_accepted))
  // § Connectors — "the detail shows ... which schedules and agents last asked for it."
  // Never the secret: this row, same as the list, came from the server's `_public()` view,
  // which structurally cannot carry one.
  root.appendChild(field('last asked by', c.recent_uses.length === 0
    ? 'nothing yet'
    : c.recent_uses.map((u) => `${u.by} (${u.at})`).join(', ')))

  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'connector-replace')
  form.appendChild(el('div', 'ic-pane-head', 'replace this login'))
  form.appendChild(textInput('secret', state.connectorReplaceDraft[c.id] ?? '', 'new secret', (v) => {
    state.connectorReplaceDraft = { ...state.connectorReplaceDraft, [c.id]: v }
    state.changed()
  }))
  form.appendChild(button('replace', () => void state.replaceConnector(c.id)))
  root.appendChild(form)
}

// --- schedule ----------------------------------------------------------------

function selectInput(name: string, value: string, options: Array<{ value: string; label: string }>, onInput: (v: string) => void): HTMLElement {
  const select = document.createElement('select')
  select.className = 'ic-input'
  select.name = name
  const blank = document.createElement('option')
  blank.value = ''
  blank.textContent = '(none)'
  select.appendChild(blank)
  for (const o of options) {
    const opt = document.createElement('option')
    opt.value = o.value
    opt.textContent = o.label
    if (o.value === value) opt.selected = true
    select.appendChild(opt)
  }
  select.value = value
  select.addEventListener('change', () => onInput(select.value))
  return select
}

export function renderScheduleBody(state: ConsoleState, body: HTMLElement): void {
  if (state.schedulesRefusal !== null) {
    body.appendChild(el('p', 'ic-inline-refusal', state.schedulesRefusal.detail))
    return
  }
  if (state.schedules.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'no schedule is saved for this project'))
  } else {
    const list = el('div', 'ic-rows')
    const selected = state.selection.get()
    for (const s of state.schedules) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-row ic-schedule'
      row.dataset.schedule = s.id
      const isSelected = selected?.kind === 'schedule' && selected.id === s.id
      if (isSelected) row.setAttribute('aria-current', 'true')
      row.append(
        el('span', 'ic-row-mark', isSelected ? '>' : ''),
        el('span', 'ic-id', s.tmux),
        el('span', 'ic-row-meta', s.time),
        el('span', 'ic-row-meta', s.payload.kind),
        el('span', 'ic-schedule-result', s.last_result),
      )
      row.addEventListener('click', () => {
        state.selection.set({ kind: 'schedule', id: s.id })
        state.changed()
      })
      list.appendChild(row)
    }
    body.appendChild(list)
  }

  const nearby = refusalNear(state, 'schedule')
  if (nearby !== null) body.appendChild(nearby)

  const form = el('div', 'ic-form')
  form.setAttribute('data-form', 'schedule-create')
  form.appendChild(el('div', 'ic-pane-head', 'save a schedule'))
  form.appendChild(textInput('tmux', state.scheduleDraft.tmux, 'tmux name', (v) => {
    state.scheduleDraft = { ...state.scheduleDraft, tmux: v }
    state.changed()
  }))
  // THE PLACEHOLDER NAMED THE FIELD AND NOTHING ELSE. `time` is a placeholder instant: the
  // field was a field nothing read (T-SWEEP-3), a `*/1 * * * *` schedule sat across three
  // wall-clock minutes and added no ledger row, and the expression was shown under a neutral
  // word. It is now the five-field cron subset `minion-watch/server/server_cron.SUPPORTED` names, and an
  // expression outside it is REFUSED at save with that same subset in the message — so the
  // field states the order rather than leaving the operator to guess it and read a 400 to learn
  // it. Spelled the way `server_cron._FIELDS` and its refusals spell it to the reader, which is
  // crontab(5)'s spelling.
  //
  // THE LABEL IS PASSED EXPLICITLY, because it used to default to the placeholder and F11 is the
  // defect that made it default there: an empty field reading its own name twice, and a filled
  // one anonymous. Leaving the label to follow the new placeholder would put a fifty-character
  // cron grammar beside every box instead of the field's name.
  form.appendChild(textInput('time', state.scheduleDraft.time,
    'cron: minute hour day-of-month month day-of-week', (v) => {
      state.scheduleDraft = { ...state.scheduleDraft, time: v }
      state.changed()
    }, 'time'))
  form.appendChild(selectInput('kind', state.scheduleDraft.kind,
    [{ value: 'prompt', label: 'prompt' }, { value: 'keys', label: 'keys' }], (v) => {
      state.scheduleDraft = { ...state.scheduleDraft, kind: v as 'prompt' | 'keys' }
      state.changed()
    }))
  form.appendChild(textInput('text', state.scheduleDraft.text, 'prompt text, or keys', (v) => {
    state.scheduleDraft = { ...state.scheduleDraft, text: v }
    state.changed()
  }))
  form.appendChild(textInput('agent', state.scheduleDraft.agent, 'agent to launch if absent', (v) => {
    state.scheduleDraft = { ...state.scheduleDraft, agent: v }
    state.changed()
  }))
  // Keys name no login (docs/DESIGN.md § Schedule) — the field still renders so switching
  // kind back to prompt does not lose what was typed, but it is visibly a prompt-only
  // field by sitting beside the kind selector that gates whether it is honoured.
  form.appendChild(selectInput('login_id', state.scheduleDraft.loginId,
    state.connectors.map((c) => ({ value: c.id, label: `${c.platform}/${c.label}` })), (v) => {
      state.scheduleDraft = { ...state.scheduleDraft, loginId: v }
      state.changed()
    }))
  form.appendChild(button('save', () => void state.createSchedule()))
  body.appendChild(form)
}

export function renderScheduleDetail(state: ConsoleState, root: HTMLElement): void {
  const selected = state.selection.get()
  const s = selected?.kind === 'schedule'
    ? state.schedules.find((x) => x.id === selected.id) ?? null
    : null
  if (s === null) {
    root.appendChild(el('p', 'ic-empty', 'no schedule is selected'))
    return
  }
  root.appendChild(el('h4', undefined, s.tmux))
  root.appendChild(field('time', s.time))
  root.appendChild(field('payload', s.payload.kind))
  root.appendChild(field('text', s.payload.text))
  root.appendChild(field('agent', s.agent ?? '(none — this tmux must already exist)'))
  root.appendChild(field('login', s.login_id ?? '(none)'))
  root.appendChild(field('last result', s.last_result))

  const actions = el('div', 'ic-form')
  actions.setAttribute('data-form', 'schedule-actions')
  actions.appendChild(button('fire now', () => void state.fireSchedule(s.id)))
  actions.appendChild(button('delete', () => void state.deleteSchedule(s.id)))
  root.appendChild(actions)
}
