// E29: the shipped Sessions list is the live set, and each row's spend is the agent read.
//
// Two drives, both the shipped code. renderSessionsBody is called with the three
// reads. The page test serves console/dist and answers the same three reads over HTTP,
// then reads the rows the page drew.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { liveSessionRows, renderSessionsBody, tokensOf } from '../dist/panels/sessions.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const CONSOLE = dirname(HERE)
const TSWB = join(CONSOLE, 'node_modules', '@tswb', 'core')
const PROJECT = { key: 'proj-key', name: 'Desk', path: '/repo/desk', reachable: true, origin: 'declared' }

const FIGURE = {
  name: 'live-figure', cwd: '/repo/desk', created: '100', panes: [], projects: ['proj-key'],
}
const ABSENT = {
  name: 'live-absent', cwd: '/repo/desk', created: '101', panes: [], projects: ['proj-key'],
}
const DEAD = {
  name: 'not-live', cwd: '/repo/desk', created: '102', panes: [{ dead: true }], projects: ['proj-key'],
}
const FIGURE_AGENT = { data: { fields: { tokens: { kind: 'value', value: '130' } } } }
const ABSENT_AGENT = { data: { fields: { tokens: { kind: 'absent', reason: 'no_usage' } } } }

function readsKey(sessions) {
  return sessions.map((s) => s.name).slice().sort().join('\0')
}

function element(tag) {
  return {
    tag,
    className: '',
    textContent: '',
    children: [],
    dataset: {},
    attrs: {},
    append(...kids) { this.children.push(...kids) },
    appendChild(child) { this.children.push(child); return child },
    setAttribute(key, value) { this.attrs[key] = value },
    addEventListener() {},
  }
}

function installDocument() {
  globalThis.document = { createElement: element }
}

function rowsOf(root) {
  const found = []
  const walk = (node) => {
    if (node.className === 'ic-row') found.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  walk(root)
  return found
}

function spendOf(row) {
  const walk = (node) => {
    if (String(node.className).split(' ').includes('ic-row-spend')) return node.textContent
    for (const child of node.children ?? []) {
      const hit = walk(child)
      if (hit !== null) return hit
    }
    return null
  }
  return walk(row)
}

function stateFor(sessions, liveness, agents) {
  return {
    sessionsRefusal: null,
    managed: ['/repo/desk'],
    sessionReadsKey: readsKey(sessions),
    sessionsHere: () => sessions,
    liveness,
    agentState: agents,
    selection: { get: () => null },
  }
}

test('renderSessionsBody shows the live figure, the live absence, and hides the session that is not live', () => {
  installDocument()
  const sessions = [FIGURE, ABSENT, DEAD]
  const liveness = {
    'live-figure': { paneAlive: true },
    'live-absent': { paneAlive: true },
    'not-live': { paneAlive: false },
  }
  const agents = { 'live-figure': FIGURE_AGENT, 'live-absent': ABSENT_AGENT }
  const decided = liveSessionRows(
    sessions,
    liveness,
    Object.fromEntries(sessions.map((s) => [s.name, tokensOf(agents[s.name])])),
  )
  assert.deepEqual(decided.map((row) => row.session.name), ['live-figure', 'live-absent'])
  assert.equal(decided[0].spend, String(FIGURE_AGENT.data.fields.tokens.value))
  assert.equal(decided[1].spend, 'not reported')

  const body = element('div')
  renderSessionsBody(stateFor(sessions, liveness, agents), body)
  const rows = rowsOf(body)
  assert.deepEqual(rows.map((row) => row.dataset.session), ['live-figure', 'live-absent'])
  assert.equal(spendOf(rows[0]), String(FIGURE_AGENT.data.fields.tokens.value))
  assert.equal(spendOf(rows[1]), 'not reported')
  assert.notEqual(spendOf(rows[1]), '0')
  assert.equal(body.textContent.includes('not-live') || rows.some((row) => row.dataset.session === 'not-live'), false)
})

test('renderSessionsBody shows no session row when none are live', () => {
  installDocument()
  const body = element('div')
  renderSessionsBody(stateFor(
    [DEAD],
    { 'not-live': { paneAlive: false } },
    {},
  ), body)
  assert.equal(rowsOf(body).length, 0)
  assert.equal(JSON.stringify(body).includes('not-live'), false)
})

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

function fileUnder(roots, rel) {
  for (const root of roots) {
    const path = join(root, rel)
    try {
      if (statSync(path).isFile()) return path
    } catch {
      // The next root is the fallthrough.
    }
  }
  return null
}

function staticPath(url) {
  if (url.pathname === '/') return fileUnder([CONSOLE], 'index.html')
  const rest = decodeURIComponent(url.pathname)
  if (rest.startsWith('/console/')) return fileUnder([join(CONSOLE, 'public')], rest.slice('/console/'.length))
  if (rest.startsWith('/app/')) return fileUnder([join(CONSOLE, 'dist')], rest.slice('/app/'.length))
  if (rest.startsWith('/@tswb/core/')) {
    const rel = rest.slice('/@tswb/core/'.length)
    return fileUnder([join(TSWB, 'dist'), TSWB], rel)
  }
  return null
}

function sessionName(path) {
  const parts = path.split('/')
  return decodeURIComponent(parts[2] ?? '')
}

function jsonFor(path, scenario) {
  if (path === '/health') {
    return {
      ok: true, pid: 1, started_at: 1, uptime_s: 1, config_mtime_ns: 1,
      registry_taken_at: 1, parts: ['E15.1', 'E15.4', 'E15.16'],
    }
  }
  if (path === '/config') return { config: { scanRoots: [], managed: ['/repo/desk'] }, digest: 'd1' }
  if (path === '/projects') return { projects: [PROJECT] }
  if (path === '/sessions') {
    const sessions = scenario === 'none-live' ? [DEAD] : [FIGURE, ABSENT, DEAD]
    return { sessions }
  }
  // Home stores a preview body and reads `.rows`. An empty object is not an empty preview.
  if (path.startsWith('/reap/') && path.endsWith('/preview')) return { rows: [] }
  if (path === '/daemons') return { daemons: [], port_range: [], requests: [] }
  if (path.startsWith('/sessions/') && path.endsWith('/liveness')) {
    const name = sessionName(path)
    const alive = scenario !== 'none-live' && name !== 'not-live'
    return { exists: true, pane_alive: alive, reason: alive ? 'pane pid is running' : 'pane is dead' }
  }
  if (path.startsWith('/sessions/') && path.endsWith('/agent')) {
    const name = sessionName(path)
    if (name === 'live-figure') return FIGURE_AGENT.data
    return { attribution: 'fixture', fields: { tokens: { kind: 'absent', reason: 'no_usage' } } }
  }
  return {}
}

function listen(scenario) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const file = staticPath(url)
    if (file !== null) {
      const type = TYPES[extname(file)] ?? 'application/octet-stream'
      res.writeHead(200, { 'content-type': type })
      res.end(readFileSync(file))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(jsonFor(url.pathname, scenario)))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

async function openSessions(page, port) {
  const errors = []
  page.on('pageerror', (err) => errors.push(`${err.stack || err}`))
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction((n) => document.querySelectorAll('.ic-nav-label').length === n, 11, { timeout: 15000 })
  await page.locator('.ic-nav-item[data-domain="sessions"]').click()
  await page.waitForFunction(() => {
    const el = document.querySelector('.ic-domain[data-domain="sessions"] .ic-domain-body')
    if (el === null) return false
    return el.querySelector('.ic-rows') !== null || (el.textContent || '').includes('no session is inside this project')
  }, null, { timeout: 15000 })
  assert.deepEqual(errors, [])
}

test('the page lists the live sessions and their agent spend', async () => {
  const server = await listen('mixed')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openSessions(page, port)
    const names = await page.locator('.ic-row[data-session]').evaluateAll((els) => els.map((el) => el.dataset.session))
    assert.deepEqual(names, ['live-figure', 'live-absent'])
    const figure = await fetch(`http://127.0.0.1:${port}/sessions/live-figure/agent`).then((res) => res.json())
    const absent = await fetch(`http://127.0.0.1:${port}/sessions/live-absent/agent`).then((res) => res.json())
    const dead = await fetch(`http://127.0.0.1:${port}/sessions/not-live/liveness`).then((res) => res.json())
    assert.equal(dead.pane_alive, false)
    assert.equal(absent.fields.tokens.kind, 'absent')
    const figureSpend = await page.locator('.ic-row[data-session="live-figure"] .ic-row-spend').innerText()
    const absentSpend = await page.locator('.ic-row[data-session="live-absent"] .ic-row-spend').innerText()
    assert.equal(figureSpend, String(figure.fields.tokens.value))
    assert.equal(absentSpend, 'not reported')
    assert.notEqual(absentSpend, '0')
    const body = await page.locator('.ic-domain[data-domain="sessions"] .ic-domain-body').innerText()
    assert.equal(body.includes('not-live'), false)
  } finally {
    await browser.close()
    server.close()
  }
})

test('the page shows no session row when none are live', async () => {
  const server = await listen('none-live')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openSessions(page, port)
    assert.equal(await page.locator('.ic-row[data-session]').count(), 0)
    const body = await page.locator('.ic-domain[data-domain="sessions"] .ic-domain-body').innerText()
    assert.equal(body.includes('not-live'), false)
  } finally {
    await browser.close()
    server.close()
  }
})
