import type { PanelInstance } from '@tswb/core'
import { showsSetup, type ConsoleState } from '../state.js'
import { renderApocryphaBody, renderConnectorsBody, renderLayaBody, renderScheduleBody, renderServersBody, renderUsageBody, renderWorktreesBody } from './access.js'
import { renderHomeBody } from './home.js'
import { renderBoardBody, renderBoardHead } from './board.js'
import { renderSessionsBody } from './sessions.js'
import { NO_ROOTS_SENTENCE, renderSetupBody, setupLink } from './setup.js'
import type { Domain } from '../domains.js'

/** The list half of a domain: its head, then either its rows or the sentence that
 *  says why there are none.
 *
 * One panel class serves every domain. A class per domain was the alternative and it
 * duplicates the three states (live, unavailable, empty) eleven times, which is
 * eleven places for "unavailable" to start looking like "disabled". What differs per
 * domain is data — docs/DESIGN.md's per-domain head and actions arrive with
 * E15.26–E15.28, in this panel, driven from the same table.
 */
/** "0 project(s)" is the lazy form and an operator reads it as unfinished copy. *
 *
 *  F12 — EXPORTED, AND THAT IS THE ACTUAL FIX. This was module-private, and `setup.ts`
 *  needed the same wording for "2 project(s) registered from 1 scan root(s)". Being unable
 *  to reach it is why that sentence was hand-written with the exact form this function's own
 *  comment calls out. **A helper that is correct but unreachable gets reimplemented wrong**
 *  — so the export is the fix and the call site is the consequence. */
export function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

export class DomainPanel implements PanelInstance {
  readonly element: HTMLElement
  private readonly unsubscribe: () => void

  constructor(private readonly state: ConsoleState, private readonly domain: Domain) {
    this.element = document.createElement('div')
    this.element.className = 'ic-domain'
    this.element.dataset.domain = domain.id
    this.unsubscribe = state.subscribe(() => this.render())
    this.render()
  }

  private render(): void {
    const capability = this.state.capability(this.domain)
    const open = this.state.domainId === this.domain.id
    this.element.dataset.capability = capability
    this.element.innerHTML = ''
    if (!open) return

    const head = document.createElement('div')
    head.className = 'ic-domain-head'
    const title = document.createElement('h2')
    title.textContent = this.domain.label
    head.appendChild(title)
    const counts = document.createElement('span')
    counts.className = 'ic-counts'
    // THE SETUP GUARD IS HOISTED, because three of the per-domain branches below remembered it
    // and two did not: apocrypha and worktrees checked only `capability === 'live'` and so
    // computed a count in the setup state, printing `0` where board, sessions and schedule
    // printed `setup`. Two screens then reported "I looked and found none" for a list they were
    // not showing, one line above a body saying the server has nothing to look in — a stronger
    // claim than the page can support, and the zero-vs-absent ambiguity § Tokens names.
    // Found by an L0 judge comparing the five fallback frames against each other.
    //
    // A guard every branch must repeat is a guard some branch will omit, so it is asked once.
    counts.textContent = showsSetup(this.domain.id, this.state)
      ? 'setup'
      : this.domain.id === 'sessions' && capability === 'live'
      ? `${this.state.sessionsHere().length}`
      : this.domain.id === 'apocrypha' && capability === 'live'
      ? `${Object.values(this.state.apocryphaGroups).reduce((n, g) => n + g.files.length, 0)}`
      : this.domain.id === 'worktrees' && capability === 'live'
      ? `${this.state.reap?.rows.length ?? 0}`
      : this.domain.id === 'laya' && capability === 'live'
      ? `${this.state.laya?.behavior.mode ?? ''}`
      : this.domain.id === 'usage' && capability === 'live'
      ? count(this.state.usage?.platforms.length ?? 0, 'platform')
      // `gone:` COUNTS WITH ITS PROJECT, because the count and the rows have to agree — the
      // body filters `project:X` and `gone:X` together (E25.2), and a head that counted only
      // the first would read `0` above a list of one the moment an operator unregistered a
      // daemon there.
      : this.domain.id === 'servers' && capability === 'live'
      ? `${this.state.serversProjectFilter === null ? this.state.daemons.length : this.state.daemons.filter((d) => d.source === `project:${this.state.serversProjectFilter}` || d.source === `gone:${this.state.serversProjectFilter}`).length}`
      : this.domain.id === 'connectors' && capability === 'live'
      ? `${this.state.connectors.length}`
      : this.domain.id === 'schedule' && capability === 'live'
      ? this.state.schedulesRefusal !== null
        // F5. A COUNT OVER A LIST THAT WAS NEVER FETCHED. The hoisted guard above handles
        // `needsSetup()`, and this domain has a second unavailability the guard cannot see:
        // the server REFUSES, which arrives as `schedulesRefusal` with the list cleared. The
        // head read `.length` regardless and printed `0` directly above a body saying "…is
        // not inside a managed root" — two claims about the same list, one of them a guess.
        //
        // The same shape could recur for any domain that gains a refusal later, so the rule
        // is general: **a domain with a refusal field must not print a count while one is
        // held.** `unavailable` is the word § Capability already owns for that.
        // CORRECTED: this said 'unavailable', which § Capability defines as "the server has no
        // route for this" — the Worktrees Apply meaning. A refusal is `refused`: "the server
        // answered and declined." The same word for two different facts, in the slot an operator
        // scans first. Caught by the E19.2 audit, on the finding my own F5 fix introduced.
        ? 'refused'
        : `${this.state.schedules.length}`
      : capability === 'live'
        ? (this.domain.read === undefined ? '' : `${this.state.rows.length}`)
        : 'unavailable'
    if (this.domain.id === 'board' && capability === 'live' && !showsSetup(this.domain.id, this.state)) {
      renderBoardHead(this.state, head)
    } else {
      head.appendChild(counts)
    }
    this.element.appendChild(head)

    const body = document.createElement('div')
    body.className = 'ic-domain-body'
    this.element.appendChild(body)

    // Setup outranks both, and § Shell is explicit about which domains: a server with
    // no roots and no managed projects has nothing for these five to show, and the
    // actionable sentence is "add a directory", not "this part is missing". A domain
    // that is ALSO unavailable keeps that fact on a line underneath — two true things,
    // neither hidden by the other.
    // SETUP ITSELF IS ALWAYS ITS OWN SCREEN, configured or not: its three regions are where
    // the roots are edited, and a screen that only exists while the server is empty cannot be
    // the place you go to change a root later.
    if (this.domain.id === 'setup') {
      renderSetupBody(this.state, body)
      return
    }
    if (showsSetup(this.domain.id, this.state)) {
      body.appendChild(this.setupBody(capability))
      return
    }
    if (capability !== 'live') {
      body.appendChild(this.unavailableBody())
      return
    }
    if (this.domain.id === 'home') {
      renderHomeBody(this.state, body, (id) => {
        // Through the SHELL's hook, never state.openDomain() directly — see state.ts
        // § onNavigate for why calling it directly left the layout engine still showing
        // the Home panel while the nav and the project switcher both said otherwise.
        this.state.onNavigate?.(id)
      })
      return
    }
    if (this.domain.id === 'board' && capability === 'live' && !showsSetup(this.domain.id, this.state)) {
      renderBoardBody(this.state, body)
      return
    }
    if (capability === 'live' && !showsSetup(this.domain.id, this.state)) {
      if (this.domain.id === 'apocrypha') { renderApocryphaBody(this.state, body); return }
      if (this.domain.id === 'worktrees') { renderWorktreesBody(this.state, body); return }
      if (this.domain.id === 'laya') { renderLayaBody(this.state, body); return }
      if (this.domain.id === 'usage') { renderUsageBody(this.state, body); return }
      if (this.domain.id === 'connectors') { renderConnectorsBody(this.state, body); return }
      if (this.domain.id === 'schedule') { renderScheduleBody(this.state, body); return }
      if (this.domain.id === 'servers') {
        if (this.state.serversProjectFilter !== null) {
          const note = document.createElement('div')
          note.className = 'ic-home-filter-note'
          const f = document.createElement('span')
          f.textContent = `showing only: ${this.state.serversProjectFilter}`
          const clear = document.createElement('button')
          clear.type = 'button'
          clear.className = 'ic-button'
          clear.textContent = 'show all'
          clear.addEventListener('click', () => {
            this.state.serversProjectFilter = null
            this.state.changed()
          })
          note.append(f, clear)
          body.appendChild(note)
        }
        renderServersBody(this.state, body)
        return
      }
    }
    if (this.domain.id === 'sessions') {
      // Sessions is the first domain with actions rather than a list, so it owns its own
      // body. The generic path below stays what every other domain uses until its own
      // part arrives (E15.27, E15.28).
      renderSessionsBody(this.state, body)
      return
    }
    if (this.domain.read === undefined) {
      body.appendChild(this.composedBody())
      return
    }
    if (this.state.loadingRows) {
      body.appendChild(this.line('reading'))
      return
    }
    if (this.state.rowsRefusal !== null) {
      body.appendChild(this.line(this.state.rowsRefusal.detail))
      return
    }
    if (this.state.rows.length === 0) {
      body.appendChild(this.line(this.emptyReason()))
      return
    }
    body.appendChild(this.rowList())
  }

  /** § Setup's copy, verbatim, in the domains § Shell sends here. */
  private setupBody(capability: string): HTMLElement {
    const wrap = document.createElement('div')
    const box = document.createElement('div')
    box.className = 'ic-unavailable'
    const state = document.createElement('span')
    state.className = 'ic-state'
    state.textContent = 'setup'
    box.appendChild(state)
    const copy = document.createElement('p')
    // THE SENTENCE IS setup.ts's, imported rather than retyped: these five screens and the
    // Setup screen are claiming ONE condition, and the copy that says it has to be one
    // sentence. It was two, and the second stopped being true advice when Setup gained a
    // control that empties both lists on purpose.
    copy.textContent = NO_ROOTS_SENTENCE
    box.appendChild(copy)
    // SESSIONS SAYS WHY ITS OWN LIST IS EMPTY, which § Setup asks for on this screen
    // specifically: "Sessions only lists sessions whose cwd is inside this list, so an empty
    // managed list is named on the Sessions screen as the reason the list is empty." The
    // generic sentence above says the server has no managed projects; this one says what that
    // means HERE. Five screens showing one paragraph cannot answer a question only one of
    // them raises.
    if (this.domain.id === 'sessions') {
      const why = document.createElement('p')
      why.className = 'ic-missing'
      why.textContent = 'Sessions lists only sessions whose working directory is inside a managed project, and no project is managed yet — so no session can appear here, however many are running.'
      box.appendChild(why)
    }
    if (capability !== 'live') {
      const also = document.createElement('p')
      also.className = 'ic-missing'
      also.textContent = `this domain also has no route yet — missing part: ${this.domain.requires}`
      box.appendChild(also)
    }
    wrap.appendChild(box)
    // AND A WAY TO ACT ON WHAT IT JUST SAID. These five screens tell the operator to add a
    // directory and rescan; the screen that can do that is Setup, and until this control
    // existed there was no route to it from here but the nav.
    wrap.appendChild(setupLink(this.state, (id) => this.state.onNavigate?.(id)))
    return wrap
  }

  /** The control stays visible and names what is missing. It does not pretend to save. */
  private unavailableBody(): HTMLElement {
    const box = document.createElement('div')
    box.className = 'ic-unavailable'
    const state = document.createElement('span')
    state.className = 'ic-state'
    state.textContent = 'unavailable'
    box.appendChild(state)
    const p = document.createElement('p')
    p.textContent = this.domain.missing
    box.appendChild(p)
    const missing = document.createElement('p')
    missing.className = 'ic-missing'
    missing.textContent = `missing part: ${this.domain.requires}`
    box.appendChild(missing)
    return box
  }

  /** Home and Setup compose their body from reads the top bar already performed, so
   *  there is nothing to fetch here. Their regions are E15.28's; until then the body
   *  states what the server answered rather than drawing an empty card grid. */
  private composedBody(): HTMLElement {
    const wrap = document.createElement('div')
    if (this.domain.id === 'setup') {
      const roots = document.createElement('p')
      roots.textContent = this.state.needsSetup()
        ? NO_ROOTS_SENTENCE
        : `${count(this.state.projects.length, 'project')} registered, ${count(this.state.scanRoots.length, 'scan root')}. The roots field and its digest-gated save arrive with E15.28.`
      wrap.appendChild(roots)
      return wrap
    }
    const reachable = this.state.projects.filter((p) => p.reachable)
    const unreachable = this.state.projects.filter((p) => !p.reachable)
    const summary = document.createElement('p')
    summary.textContent = `${count(reachable.length, 'reachable project')}, ${unreachable.length} unreachable. The per-project cards and their counts arrive with E15.28.`
    wrap.appendChild(summary)
    const list = document.createElement('div')
    list.className = 'ic-rows'
    for (const p of this.state.projects) {
      const row = document.createElement('div')
      row.className = 'ic-row'
      const id = document.createElement('span')
      id.className = 'ic-id'
      id.textContent = p.name
      const rest = document.createElement('span')
      rest.className = 'ic-row-rest'
      rest.textContent = `${p.path} — ${p.reachable ? 'here' : 'unreachable'}`
      row.append(id, rest)
      list.appendChild(row)
    }
    wrap.appendChild(list)
    return wrap
  }

  /** Which of the two empties this is. Asking the domain's own path function is the
   *  only way to tell them apart: a read that needs a project and has none never
   *  happened, and saying "the server answered with no rows" about a request nobody
   *  sent is the inversion § A Mechanism That Reports Success and Does Nothing warns
   *  about, in miniature. */
  private emptyReason(): string {
    if (this.domain.read !== undefined && this.domain.read.request(this.state.project()) === null) {
      return 'no project is selected, so this read was not sent'
    }
    return 'the server answered with no rows'
  }

  private rowList(): HTMLElement {
    const list = document.createElement('div')
    list.className = 'ic-rows'
    const selected = this.state.selection.get()
    for (const r of this.state.rows) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-row'
      const isSelected = selected?.kind === this.domain.id && selected.id === r.id
      if (isSelected) row.setAttribute('aria-current', 'true')
      const mark = document.createElement('span')
      mark.className = 'ic-row-mark'
      mark.textContent = isSelected ? '>' : ''
      const id = document.createElement('span')
      id.className = 'ic-id'
      id.textContent = r.id
      const rest = document.createElement('span')
      rest.className = 'ic-row-rest'
      rest.textContent = r.rest
      row.append(mark, id, rest)
      row.addEventListener('click', () => {
        this.state.selection.set({ kind: this.domain.id, id: r.id })
        this.state.changed()
      })
      list.appendChild(row)
    }
    return list
  }

  private line(text: string): HTMLElement {
    const p = document.createElement('p')
    p.className = 'ic-empty'
    p.textContent = text
    return p
  }

  dispose(): void {
    this.unsubscribe()
  }
}
