// The dashboard (docs/EPICS.md § E15.17, docs/DESIGN.md § Home).
//
// One card per REACHABLE project: three counts — the sessions the SERVER attributes to it,
// worktrees on that repo, daemons that project registered — and under them, up to three named
// sessions and up to three named worktrees. Choosing a count opens that domain already filtered
// to the project. Unreachable projects stay listed, below the cards, name and path only.
//
// THE WORKTREE COUNT COSTS A REAL SUBPROCESS PER CARD. It is the same `/reap/<path>/preview`
// route E15.28 already pays for, run once per reachable project and cached until the next
// rescan — docs/DESIGN.md's own wiring table lists "reap preview" as a Home input, so this
// is the join the design anticipated rather than a second mechanism invented for Home.

import type { ConsoleState } from '../state.js'

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag)
  if (cls !== undefined) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function basename(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/')
  return parts[parts.length - 1] ?? path
}

/** A count that is also a button — clicking it opens the matching domain, filtered to
 *  this project. A count of zero is the digit `0`, not a hidden row, and it is still
 *  clickable: opening Sessions on a project with no sessions is how the operator starts one. */
function countButton(label: string, n: number | null, onClick: () => void): HTMLElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ic-home-count'
  // `null` IS NOT ZERO. The worktree count costs a reap subprocess per project, so it is not
  // known at first paint — and rendering `0` for "not read yet" states a fact the page does
  // not have. docs/DESIGN.md § Tokens wants zero distinguishable from absent, and this is the
  // one count where they differ: a project with no worktrees and a project whose worktrees
  // have not been counted would otherwise read identically.
  if (n === null) b.dataset.pending = 'true'
  b.append(
    el('span', 'ic-home-count-n', n === null ? '…' : String(n)),
    el('span', 'ic-field-label', ` ${label}`),
  )
  b.addEventListener('click', onClick)
  return b
}

/** A labelled group of names. THE LABEL IS THE POINT: sessions and worktrees are two groups in
 *  § Home, and rendered as two bare lists they are indistinguishable — `_shared/console-e1517.sh`
 *  builds one of each deliberately, and a reader given two bare name lists has no way to tell
 *  which is the live agent and which is the checkout. */
function namedList(label: string, names: string[], cap = 3): HTMLElement {
  const wrap = el('div', 'ic-home-named')
  wrap.appendChild(el('span', 'ic-field-label', label))
  for (const n of names.slice(0, cap)) wrap.appendChild(el('span', 'ic-row-meta', n))
  return wrap
}

export function renderHomeBody(state: ConsoleState, body: HTMLElement, openDomain: (id: string) => void): void {
  const daemonStrip = state.daemons.filter((d) => typeof d.source === 'string' && d.source.startsWith('skill:'))
  if (daemonStrip.length > 0) {
    const strip = el('div', 'ic-home-strip')
    strip.appendChild(el('div', 'ic-pane-head', 'daemons a skill registered'))
    for (const d of daemonStrip) {
      const row = el('span', 'ic-home-strip-item')
      row.append(el('span', 'ic-id', String(d.id ?? '')), el('span', 'ic-daemon-state', String(d.state)))
      strip.appendChild(row)
    }
    body.appendChild(strip)
  }

  const reachable = state.projects.filter((p) => p.reachable)
  const unreachable = state.projects.filter((p) => !p.reachable)

  const cards = el('div', 'ic-home-cards')
  for (const p of reachable) {
    const base = basename(p.path)
    // THE COUNT READS THE SERVER'S ATTRIBUTION, NOT A PATH. It used to be
    // `s.cwd === p.path || s.cwd.startsWith(p.path + '/')`, and that is wrong in a way the
    // page cannot see its way out of: a linked worktree of this repo lives BESIDE it, so its
    // cwd does not start with the repo's path and the card rendered `0 sessions` over a live
    // agent — while the same server's project row carried `checkouts: 2`. The server already
    // knows which registered projects a session belongs to and now says so on `/sessions`
    // (`Session.projects`), because the only map this page held — the reap preview's rows —
    // carries branch names, never worktree paths. A count that cannot be computed from what
    // the page has is a count that will eventually be computed from something it does not.
    const sessions = state.sessions.filter((s) => s.projects.includes(p.key))
    const worktrees = state.homeWorktrees[p.key]
    const daemonCount = state.daemons.filter((d) => d.source === `project:${base}`).length

    const card = el('div', 'ic-home-card')
    card.dataset.project = p.key
    // ITS OWN CLASS, not the bare `ic-pane-head`, because § Home asks for two facts — the
    // project's name and its path — and that class sets no gap: the two spans render as one
    // unbroken string (`full-project/private/var/folders/…`), which reads as a single path
    // whose first segment happens to be the name.
    const head = el('div', 'ic-pane-head ic-home-card-head')
    head.append(el('span', 'ic-id', p.name), el('span', 'ic-row-meta', p.path))
    card.appendChild(head)

    // ONE READ, OF THE DESTINATION. Going through `selectProject` here read HOME first --
    // sessions, daemons and a reap preview per project -- and opened the destination only
    // after that resolved, so the press paid for the list it was leaving and the nav moved
    // a second or more late. `setProjectForNavigation` sets the project without reading.
    const counts = el('div', 'ic-home-counts')
    counts.appendChild(countButton('sessions', sessions.length, () => {
      state.setProjectForNavigation(p.key)
      openDomain('sessions')
    }))
    counts.appendChild(countButton('worktrees', worktrees === undefined ? null : worktrees.rows.length, () => {
      state.setProjectForNavigation(p.key)
      openDomain('worktrees')
    }))
    counts.appendChild(countButton('daemons', daemonCount, () => {
      state.serversProjectFilter = base
      state.setProjectForNavigation(p.key)
      openDomain('servers')
    }))
    card.appendChild(counts)

    if (sessions.length > 0) card.appendChild(namedList('sessions', sessions.map((s) => s.name)))
    if (worktrees !== undefined && worktrees.rows.length > 0) {
      card.appendChild(namedList('worktrees', worktrees.rows.map((r) => r.branch)))
    }
    cards.appendChild(card)
  }
  body.appendChild(cards)

  if (unreachable.length > 0) {
    const un = el('div', 'ic-home-unreachable')
    un.appendChild(el('div', 'ic-pane-head', 'unreachable'))
    for (const p of unreachable) {
      const row = el('div', 'ic-row-rest')
      row.textContent = `${p.name}  ${p.path}  unreachable`
      un.appendChild(row)
    }
    body.appendChild(un)
  }

  // Agents `inventory()` drops are still activity. The steer list stays the allow-list
  // for inject; this section is the ones that list excludes, with or without a repo.
  const engaged = new Set(state.sessions.map((s) => s.name))
  const loose = state.observed.filter((s) => !engaged.has(s.name))
  if (loose.length > 0) {
    const block = el('div', 'ic-home-agents')
    block.appendChild(el('div', 'ic-pane-head', reachable.length === 0 ? 'agents' : 'also running'))
    for (const s of loose) {
      const row = el('div', 'ic-row-rest')
      row.textContent = `${s.name}  ${s.cwd}`
      block.appendChild(row)
    }
    body.appendChild(block)
  }

  if (reachable.length === 0 && unreachable.length === 0) {
    body.appendChild(el('p', 'ic-empty', 'no project is registered'))
  }
}
