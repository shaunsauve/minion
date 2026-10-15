import type { PanelInstance } from '@tswb/core'
import type { ConsoleState } from '../state.js'
import { renderApocryphaDetail, renderConnectorsDetail, renderScheduleDetail, renderServersDetail, renderWorktreesDetail } from './access.js'
import { renderBoardDetail } from './board.js'
import { renderSessionsDetail } from './sessions.js'

/** The read side of the selected row. Every value is a full string — an id, a path or
 *  a digest is never shortened to make the column fit, which is why this panel is
 *  fixed at 420 and scrolls rather than eliding.
 *
 * The fields are whatever the server sent. Per-domain detail — the board card's
 * file and line, a session's panes, a reap row's verdict — is E15.26–E15.28's, and
 * shaping it here before those reads are wired would be a guess at a record this
 * page has not yet asked for. */
export class DetailPanel implements PanelInstance {
  readonly element: HTMLElement
  private readonly unsubscribe: () => void
  private readonly unsubscribeSelection: () => void

  constructor(private readonly state: ConsoleState) {
    this.element = document.createElement('div')
    this.element.className = 'ic-detail'
    this.unsubscribe = state.subscribe(() => this.render())
    this.unsubscribeSelection = state.selection.subscribe(() => this.render())
    this.render()
  }

  private render(): void {
    this.element.innerHTML = ''
    const selected = this.state.selection.get()
    const heading = document.createElement('h3')
    heading.textContent = 'Detail'
    this.element.appendChild(heading)
    if (this.state.domainId === 'sessions') {
      renderSessionsDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'board') {
      renderBoardDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'apocrypha') {
      renderApocryphaDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'worktrees') {
      renderWorktreesDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'servers') {
      renderServersDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'connectors') {
      renderConnectorsDetail(this.state, this.element)
      return
    }
    if (this.state.domainId === 'schedule') {
      renderScheduleDetail(this.state, this.element)
      return
    }
    if (selected === null) {
      const empty = document.createElement('p')
      empty.className = 'ic-empty'
      empty.textContent = 'nothing is selected'
      this.element.appendChild(empty)
      return
    }
    const row = this.state.rows.find((r) => r.id === selected.id)
    if (row === undefined) {
      const gone = document.createElement('p')
      gone.className = 'ic-empty'
      gone.textContent = `${selected.id} is not in the list the page last read`
      this.element.appendChild(gone)
      return
    }
    const dl = document.createElement('dl')
    for (const [k, v] of Object.entries(row.record)) {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = typeof v === 'string' ? v : JSON.stringify(v)
      dl.append(dt, dd)
    }
    this.element.appendChild(dl)
  }

  dispose(): void {
    this.unsubscribe()
    this.unsubscribeSelection()
  }
}
