import { LayoutEngine, PanelRegistry, CommandRegistry } from '@tswb/core'
import type { LayoutNode, PanelContext } from '@tswb/core'
import { DOMAINS } from './domains.js'
import { ConsoleState } from './state.js'
import { DomainPanel } from './panels/DomainPanel.js'
import { DetailPanel } from './panels/DetailPanel.js'

/** Under this width the nav is one row of names and the detail sits under the list.
 *  docs/EPICS.md § E15.25 states the number, so it is the number, and the two presets
 *  below are the only two layouts this page has. */
const NARROW_MAX = 800

/** The locked console. docs/DESIGN.md § Shell.
 *
 * The top bar, the nav and the status line are the host's own chrome; the domain area
 * is the LayoutEngine's, in `static` mode — resize only, no tab dragging and no dock
 * drops. That split is deliberate: the nav has to become a single horizontal row of
 * names under 800 pixels, which is a different arrangement rather than a different
 * size, and a layout tree expresses sizes. Putting the nav in the tree would have
 * bought one concept and cost the narrow case.
 *
 * Commands exist only for actions the page is allowed to perform — so the registry
 * below holds rescan and the two navigations, and nothing that has no route.
 */
export class ConsoleShell {
  private readonly state = new ConsoleState()
  private readonly registry = new PanelRegistry()
  private readonly commands = new CommandRegistry()
  private readonly engine: LayoutEngine

  private readonly topbar = document.createElement('div')
  private readonly nav = document.createElement('nav')
  private readonly layoutRoot = document.createElement('div')
  private readonly status = document.createElement('div')
  private readonly switcherRows = document.createElement('div')

  /** The arrangement currently applied, so a resize that stays on one side of 800
   *  does not re-apply a tree (which would rebuild every panel and lose the
   *  selection). */
  private applied: 'wide' | 'narrow' | null = null

  constructor(root: HTMLElement) {
    root.innerHTML = ''
    this.topbar.className = 'ic-topbar'
    this.nav.className = 'ic-nav'
    this.layoutRoot.className = 'ic-layout-root'
    this.status.className = 'ic-status'

    const body = document.createElement('div')
    body.className = 'ic-body'
    body.append(this.nav, this.layoutRoot)
    root.append(this.topbar, body, this.status)

    const ctx: PanelContext = { state: this.state, selection: this.state.selection, commands: this.commands }
    this.engine = new LayoutEngine(this.layoutRoot, this.registry, ctx)
    this.engine.setLayoutMode('static')

    for (const d of DOMAINS) {
      this.registry.register({
        id: d.id,
        label: d.label,
        category: 'tool',
        package: 'iahp',
        closable: false,
        factory: () => new DomainPanel(this.state, d),
      })
    }
    this.registry.register({
      id: 'detail',
      label: 'Detail',
      category: 'tool',
      package: 'iahp',
      closable: false,
      factory: () => new DetailPanel(this.state),
    })

    this.state.subscribe(() => this.renderChrome())
    window.addEventListener('resize', () => this.applyArrangement())
  }

  async start(): Promise<void> {
    this.applyArrangement()
    this.renderChrome()
    await this.state.loadHealth()
    await this.state.loadProjects()
    await this.state.openDomain(this.state.domainId)
    this.applyArrangement()
  }

  /** One preset per side of 800. Both are the same two regions; what changes is the
   *  split direction and which one is fixed. */
  private tree(arrangement: 'wide' | 'narrow'): LayoutNode {
    // `dedicated` is what makes this the LOCKED layout rather than a workbench: the
    // one panel takes the whole leaf chromelessly, so there is no tab strip, no close
    // button and no add button on a page where a region cannot be closed or added.
    const list = { type: 'leaf' as const, panels: [this.state.domainId], activePanel: this.state.domainId, dedicated: true, dismissable: false, joinable: false }
    const detail = { type: 'leaf' as const, panels: ['detail'], activePanel: 'detail', dedicated: true, dismissable: false, joinable: false }
    if (arrangement === 'wide') {
      return {
        type: 'split',
        direction: 'horizontal',
        children: [
          { node: list, size: 1 },
          { node: detail, size: 0, fixedPx: 420 },
        ],
      }
    }
    return {
      type: 'split',
      direction: 'vertical',
      children: [
        { node: list, size: 1 },
        { node: detail, size: 0, fixedPx: 240 },
      ],
    }
  }

  private arrangement(): 'wide' | 'narrow' {
    return window.innerWidth < NARROW_MAX ? 'narrow' : 'wide'
  }

  private applyArrangement(): void {
    const want = this.arrangement()
    document.body.dataset.width = want
    if (this.applied === want) return
    this.applied = want
    this.engine.applyLayout(this.tree(want))
  }

  /** Re-applies the tree when the open domain changes — a different domain is a
   *  different panel in the list leaf. */
  private openDomain(id: string): void {
    void this.state.openDomain(id).then(() => {
      this.engine.applyLayout(this.tree(this.applied ?? this.arrangement()))
    })
  }

  private renderChrome(): void {
    this.renderTopbar()
    this.renderNav()
    this.renderStatus()
  }

  private renderTopbar(): void {
    this.topbar.innerHTML = ''

    const mark = document.createElement('span')
    mark.className = 'ic-mark'
    mark.textContent = 'iahp'
    this.topbar.appendChild(mark)

    this.topbar.appendChild(this.projectSwitcher())

    const spacer = document.createElement('span')
    spacer.className = 'ic-topbar-spacer'
    this.topbar.appendChild(spacer)

    this.topbar.appendChild(this.healthReadout())
    this.topbar.appendChild(this.rescanButton())
  }

  private projectSwitcher(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ic-switcher'
    const current = document.createElement('button')
    current.type = 'button'
    current.className = 'ic-switcher-current'
    const selected = this.state.projects.find((p) => p.key === this.state.projectKey)
    current.textContent = selected ? selected.name : 'no project'
    current.addEventListener('click', () => {
      this.switcherRows.hidden = !this.switcherRows.hidden
    })
    this.switcherRows.className = 'ic-switcher-rows'
    this.switcherRows.hidden = true
    this.switcherRows.innerHTML = ''
    for (const p of this.state.projects) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'ic-switcher-row'
      if (p.key === this.state.projectKey) row.setAttribute('aria-current', 'true')
      const name = document.createElement('div')
      name.textContent = p.name
      const path = document.createElement('div')
      path.className = 'ic-path'
      path.textContent = p.path
      const reach = document.createElement('div')
      reach.className = 'ic-reach'
      // Unreachable stays in the list.
      reach.textContent = p.reachable ? 'here' : 'unreachable'
      row.append(name, path, reach)
      row.addEventListener('click', () => {
        this.switcherRows.hidden = true
        // The key sent to the server is the registry key, which is a filesystem
        // path, never the display name.
        void this.state.selectProject(p.key)
      })
      this.switcherRows.appendChild(row)
    }
    wrap.append(current, this.switcherRows)
    return wrap
  }

  private healthReadout(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'ic-health'
    const h = this.state.health
    el.dataset.state = h === null ? 'down' : 'live'
    const dot = document.createElement('span')
    dot.className = 'ic-health-dot'
    dot.textContent = h === null ? '×' : '●'
    el.appendChild(dot)
    if (h === null) {
      const why = document.createElement('span')
      why.textContent = this.state.healthRefusal?.detail ?? 'health has not answered'
      el.appendChild(why)
      return el
    }
    el.appendChild(this.field('pid', String(h.pid)))
    el.appendChild(this.field('uptime', `${h.uptime_s}s`))
    el.appendChild(this.field('parts', h.parts.join(' ')))
    return el
  }

  private field(label: string, value: string): HTMLElement {
    const wrap = document.createElement('span')
    const l = document.createElement('span')
    l.textContent = `${label} `
    const v = document.createElement('span')
    v.className = 'ic-health-value'
    v.textContent = value
    wrap.append(l, v)
    return wrap
  }

  private rescanButton(): HTMLElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ic-button'
    const busy = this.state.rescanning
    btn.dataset.capability = busy ? 'busy' : 'live'
    btn.textContent = busy ? 'scanning' : 'rescan'
    btn.addEventListener('click', () => {
      // A second press while one is running does not send; the server's own 409
      // sentence is what appears if one arrives anyway.
      if (!this.state.rescanning) void this.state.rescan()
    })
    return btn
  }

  private renderNav(): void {
    this.nav.innerHTML = ''
    for (const d of DOMAINS) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'ic-nav-item'
      const capability = this.state.capability(d)
      item.dataset.capability = capability
      if (d.id === this.state.domainId) item.setAttribute('aria-current', 'true')
      const mark = document.createElement('span')
      mark.className = 'ic-nav-mark'
      mark.textContent = d.id === this.state.domainId ? '>' : ''
      const label = document.createElement('span')
      label.textContent = d.label
      item.append(mark, label)
      // A domain whose route is missing keeps its entry and opens: its body is where
      // the missing part is named.
      item.addEventListener('click', () => this.openDomain(d.id))
      this.nav.appendChild(item)
    }
  }

  private renderStatus(): void {
    const s = this.state.status
    this.status.dataset.kind = s?.kind ?? 'plain'
    this.status.textContent = s?.text ?? ''
  }
}
