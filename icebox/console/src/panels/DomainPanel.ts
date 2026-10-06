import type { PanelInstance } from '@tswb/core'
import type { ConsoleState } from '../state.js'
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
    counts.textContent = capability === 'live'
      ? (this.domain.read === undefined ? '' : `${this.state.rows.length}`)
      : 'unavailable'
    head.appendChild(counts)
    this.element.appendChild(head)

    const body = document.createElement('div')
    body.className = 'ic-domain-body'
    this.element.appendChild(body)

    if (capability !== 'live') {
      body.appendChild(this.unavailableBody())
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
      roots.textContent = this.state.projects.length === 0
        ? 'This server has no directories to scan and no managed projects. Add at least one directory that exists, then rescan.'
        : `${this.state.projects.length} project(s) are registered. The roots field and its digest-gated save arrive with E15.28.`
      wrap.appendChild(roots)
      return wrap
    }
    const reachable = this.state.projects.filter((p) => p.reachable)
    const unreachable = this.state.projects.filter((p) => !p.reachable)
    const summary = document.createElement('p')
    summary.textContent = `${reachable.length} reachable project(s), ${unreachable.length} unreachable. The per-project cards and their counts arrive with E15.28.`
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
    if (this.domain.read !== undefined && this.domain.read.path(this.state.projectKey) === null) {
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
