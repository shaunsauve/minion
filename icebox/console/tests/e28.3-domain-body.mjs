// E28.3: the shipped console chooses the domain body.
//
// The entry is the page the server serves: iahp-desktop/console/index.html loads console/dist
// through /app/main.js. This file does not reimplement that choice. It serves that
// page, answers the reads the shell makes on boot, and reads the nav and the body
// the page drew.
//
// exit 0: the eleven labels are the nav; Sessions shows the names it was given, or
// the console's own empty sentence; Servers shows its row; Usage, whose part is
// absent, shows that domain's own missing sentence. The body is never blank.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOMAINS } from '../dist/domains.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const CONSOLE = dirname(HERE)
const TSWB = join(CONSOLE, 'node_modules', '@tswb', 'core')
const LABELS = ['Home', 'Setup', 'Board', 'Sessions', 'Servers', 'Worktrees', 'Apocrypha', 'Schedule', 'Connectors', 'Laya', 'Usage']
const EMPTY_PROJECT = 'no session is inside this project'
const EMPTY_ROOTS = 'No managed roots are configured, so no session can be inside one. Add one in Setup.'

const PROJECT = { key: 'proj-key', name: 'Desk', path: '/repo/desk', reachable: true, origin: 'declared' }

function session(name) {
  return { name, cwd: '/repo/desk', created: '100', panes: [], projects: ['proj-key'] }
}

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
      // The next root is the fallthrough, the same rule as the Python mount.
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
    const body = jsonFor(url.pathname, scenario)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function jsonFor(path, scenario) {
  if (path === '/health') {
    return {
      ok: true,
      pid: 1,
      started_at: 1,
      uptime_s: 1,
      config_mtime_ns: 1,
      registry_taken_at: 1,
      parts: ['E15.1', 'E15.4', 'E15.16'],
    }
  }
  if (path === '/config') {
    const managed = scenario === 'noroots' ? [] : ['/repo/desk']
    return { config: { scanRoots: [], managed }, digest: 'd1' }
  }
  if (path === '/projects') return { projects: [PROJECT] }
  // Home stores this body and reads `.rows`. `{}` is not an empty preview.
  if (path.startsWith('/reap/') && path.endsWith('/preview')) return { rows: [] }
  if (path === '/sessions') {
    const sessions = scenario === 'named' ? [session('alpha-session'), session('beta-session')] : []
    return { sessions }
  }
  if (path.startsWith('/sessions/') && path.endsWith('/liveness')) {
    return { exists: true, pane_alive: true, reason: 'pane pid is running' }
  }
  if (path.startsWith('/sessions/') && path.endsWith('/agent')) {
    return { attribution: 'fixture', fields: { tokens: { kind: 'value', value: '12', detail: {} } } }
  }
  if (path === '/daemons') {
    return {
      daemons: scenario === 'named' ? [{
        id: 'desk-daemon',
        key: 'desk-daemon',
        state: 'running',
        source: 'project:proj-key',
        port: 9,
        command: ['node'],
        registered: true,
        pending_differs: false,
        exit_code: null,
      }] : [],
      port_range: [],
      requests: [],
    }
  }
  return {}
}

async function open(page, port) {
  const errors = []
  page.on('pageerror', (err) => errors.push(String(err)))
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction((n) => document.querySelectorAll('.ic-nav-label').length === n, LABELS.length, { timeout: 15000 })
  return errors
}

async function bodyOf(page, id) {
  await page.locator(`.ic-nav-item[data-domain="${id}"]`).click()
  const body = page.locator(`.ic-domain[data-domain="${id}"] .ic-domain-body`)
  if (id === 'sessions') {
    await page.waitForFunction(() => {
      const el = document.querySelector('.ic-domain[data-domain="sessions"] .ic-domain-body')
      if (el === null) return false
      if (el.querySelector('.ic-row[data-session]')) return true
      const text = el.textContent || ''
      return text.includes('no session is inside this project')
        || text.includes('No managed roots are configured')
    }, null, { timeout: 15000 })
  } else {
    await page.waitForFunction((domain) => {
      const el = document.querySelector(`.ic-domain[data-domain="${domain}"] .ic-domain-body`)
      return el !== null && el.textContent.trim().length > 0
    }, id, { timeout: 15000 })
  }
  return (await body.innerText()).trim()
}

test('the nav is the eleven domains', async () => {
  assert.deepEqual(DOMAINS.map((d) => d.label), LABELS)
  const server = await listen('named')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = await open(page, port)
    const labels = await page.locator('.ic-nav-label').allTextContents()
    assert.deepEqual(labels, LABELS)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.close()
  }
})

test('Sessions shows the session names it was given', async () => {
  const server = await listen('named')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await open(page, port)
    const text = await bodyOf(page, 'sessions')
    assert.ok(text.includes('alpha-session'), text)
    assert.ok(text.includes('beta-session'), text)
    assert.ok(!text.includes(EMPTY_PROJECT), text)
  } finally {
    await browser.close()
    server.close()
  }
})

test('an empty inventory shows the console empty sentence', async () => {
  const server = await listen('empty')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await open(page, port)
    const text = await bodyOf(page, 'sessions')
    assert.ok(text.includes(EMPTY_PROJECT), text)
    assert.ok(text.trim().length > 0)
  } finally {
    await browser.close()
    server.close()
  }
})

test('no managed roots uses that empty sentence', async () => {
  const server = await listen('noroots')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await open(page, port)
    const text = await bodyOf(page, 'sessions')
    assert.ok(text.includes(EMPTY_ROOTS), text)
    assert.ok(text.trim().length > 0)
  } finally {
    await browser.close()
    server.close()
  }
})

test('Servers shows its row and an absent part shows that domain missing sentence', async () => {
  const usage = DOMAINS.find((d) => d.id === 'usage')
  assert.ok(usage)
  const server = await listen('named')
  const port = server.address().port
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await open(page, port)
    const servers = await bodyOf(page, 'servers')
    assert.ok(servers.includes('desk-daemon'), servers)
    assert.ok(servers.trim().length > 0)
    const missing = await bodyOf(page, 'usage')
    assert.ok(missing.includes(usage.missing), missing)
    assert.ok(missing.trim().length > 0)
  } finally {
    await browser.close()
    server.close()
  }
})
