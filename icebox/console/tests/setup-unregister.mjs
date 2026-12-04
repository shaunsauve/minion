// JOURNEY: an operator can take one directory entry out of Setup, and nothing can empty
// the registration by accident. The real console bundle, the real save path, a stub server
// that answers only what the server answers, and the gestures an operator makes.
//
// WHAT THIS GUARDS, and why it is a journey rather than a unit test: every claim here is
// about the PAGE, not about a function. "clear all needs a confirmation" is a claim about a
// press that must not wipe; "a remove stages rather than saves" is a claim about which
// requests leave the browser; "a conflict keeps the operator's text" is a claim about two
// reads of one textarea across a refused write. None of them is observable by calling
// anything, and none is observable without the bundle the server actually ships.
//
// THE PROJECT PATHS ARE THE SERVER'S REALPATHS AND THE SCAN ROOT IS NOT. `/tmp/projects`
// is what an operator types; `/private/tmp/projects/alpha` is what `server_registry`
// reports, because it resolves every path through `os.path.realpath`. That gap is the whole
// reason the counts below come from the server's `origin` and not from a path comparison, and
// a fixture that made the two agree would let a `startsWith` implementation pass while
// reporting 0 for every entry on a Mac. So the fixture keeps the gap, and the scan row is
// asserted at the number only a server attribution can produce.
//
// THE MUTATIONS ARE THE POINT. `--mutate=stray-wipe` gives the clear button the behaviour
// the confirm exists to prevent — one press, lists emptied — which is the defect a stray
// Enter key would cause. `--mutate=save-on-clear` makes the confirm write immediately, which
// is the second way this can go wrong (a second entry point into the digest-gated write).
// A mutation that cannot be applied exits 2 rather than passing: "the defect is gone" and
// "my mutation did not land" are different facts.
//
// usage:  node iahp-desktop/console/tests/setup-unregister.mjs [--mutate=stray-wipe|save-on-clear]
// exit:   0 every assertion passed
//         1 an assertion failed
//         2 the check could not run (stale bundle, mutation would not apply)
//         3 the pixel rung is absent — an unavailable instrument, not a failed check

import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONSOLE = dirname(dirname(fileURLToPath(import.meta.url)))
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is iahp-desktop/console; the repo root is two up
const DIST = join(CONSOLE, 'dist')
const BACKEND = join(CONSOLE, 'tests', 'picker-backend.py')
const SHARED = join(REPO, 'iahp-desktop', 'server')
const MUTATE = (process.argv.slice(2).find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const ALLOWED_MUTATIONS = ['stray-wipe', 'save-on-clear', 'connector-establish-drops-the-secret']

let pass = 0
let fail = 0
const ok = (kind, name, detail = '') => { pass++; console.log(`  ok    ${name}${detail ? '  — ' + detail : ''}`) }
const bad = (kind, name, why) => { fail++; console.log(`  FAIL  ${name} — ${why}`) }

// --- the rung, and the refusal that is not a failure -------------------------
let chromium
try {
  const pw = await import('playwright')
  chromium = pw.chromium
} catch {
  console.log('setup-unregister: playwright is not installed here — an unavailable instrument, not a failed check')
  process.exit(3)
}
if (!existsSync(join(DIST, 'main.js'))) {
  console.log(`setup-unregister: ${DIST} has no main.js — run \`npm run build\` in console/ first`)
  process.exit(2)
}
const PKG = join(CONSOLE, 'node_modules/@tswb/core')
if (!existsSync(join(PKG, 'dist', 'index.js'))) {
  console.log(`setup-unregister: ${PKG} has no dist/index.js — the layout engine is not installed here`)
  process.exit(2)
}

const INDEX_HTML = readFileSync(join(CONSOLE, 'index.html'), 'utf8')
let setupJs = readFileSync(join(DIST, 'panels', 'setup.js'), 'utf8')
// THE STORE, SERVED LIKE THE PANEL — read from disk once and served from memory, so a
// mutation applied to it is the mutation the browser gets. Reading it from disk inside the
// asset server instead is how a mutation reports green on the unmutated page.
let stateJs = readFileSync(join(DIST, 'state.js'), 'utf8')

// HALF THE MUTATIONS: the behaviour the confirm exists to prevent, restored onto the
// COMPILED panel. Never onto the assertions — a red-proof that changed what it looks at
// proves nothing about the page.
if (MUTATE === 'stray-wipe') {
  const before = setupJs
  setupJs = setupJs.replace(
    "const press = button('clear all', () => openClear());",
    "const press = button('clear all', () => { stageClear(); openClear(); });",
  )
  if (setupJs === before) {
    console.log('setup-unregister: --mutate=stray-wipe did not match the shipped clear button — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE === 'save-on-clear') {
  const before = setupJs
  setupJs = setupJs.replace(
    "button('confirm clear all', () => stageClear())",
    "button('confirm clear all', () => { stageClear(); state.saveSetup(); })",
  )
  if (setupJs === before) {
    console.log('setup-unregister: --mutate=save-on-clear did not match the shipped confirm — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE === 'connector-establish-drops-the-secret') {
  // THE ESTABLISH REACHES THE SERVER WITHOUT THE SECRET. The server's OWN route refuses it
  // ("establish needs a secret"), so the page shows that refusal instead of a login. The
  // defect it restores is the one a stub could hide: a page that believes it established a
  // login the server never heard of.
  const before = stateJs
  stateJs = stateJs.replace(
    'const answer = await api.connectorEstablish(platform, label, secret, browserProfile || undefined);',
    "const answer = await api.connectorEstablish(platform, label, '', browserProfile || undefined);",
  )
  if (stateJs === before) {
    console.log('setup-unregister: --mutate=connector-establish-drops-the-secret did not match the shipped establish — refusing to report green')
    process.exit(2)
  }
} else if (MUTATE !== '') {
  console.log(`setup-unregister: no mutation named "${MUTATE}" (${ALLOWED_MUTATIONS.join(' | ')}) — refusing to report green`)
  process.exit(2)
}

const readAsset = (url) => {
  if (url === '/' || url.startsWith('/?')) return INDEX_HTML
  if (url === '/app/panels/setup.js') return setupJs
  if (url === '/app/state.js') return stateJs
  if (url.startsWith('/app/')) return readFileSync(join(DIST, url.slice(5)), 'utf8')
  if (url.startsWith('/console/')) return readFileSync(join(CONSOLE, 'public', url.slice(9)), 'utf8')
  if (url.startsWith('/@tswb/core/')) {
    const rest = url.slice('/@tswb/core/'.length)
    for (const dir of [join(PKG, 'dist'), PKG]) {
      try { return readFileSync(join(dir, rest), 'utf8') } catch { /* try the next mount */ }
    }
    return null
  }
  return null
}

// --- the stub server --------------------------------------------------------
// THE SHAPES ARE THE SERVER'S. `iahp-desktop/server/server_routes/config.py` § `_config_body` is where
// `unreachable` and `digest` come from and `iahp-desktop/server/server_routes/projects.py` §
// `_project_view` is where `origin` comes from; `rescan` is a union merge, so the save the
// page makes afterwards answers with the same five projects it already had.
//
// THE ONE ROUTE THAT IS NOT A STUB. `/connectors` USED TO BE ANSWERED HERE — `if (url ===
// '/connectors') return json(res, { connectors: [] })` — and it answered every method, so
// the establish was never really called and the browser's path and the HTTP path could not
// disagree: they never met. It is the SERVER'S route now, dispatched through the same
// backend `project-picker.mjs` uses (`iahp-desktop/console/tests/picker-backend.py`, which loads the
// real route modules through the real loader and calls the same handler the dispatcher
// would), over a real `ConfigStore` and a real machine-local runtime directory.
const SCAN_ROOT = '/tmp/projects'                       // what the operator types
const MANAGED = '/private/tmp/elsewhere-repo'           // a declaration, verbatim
const ALPHA = '/private/tmp/projects/alpha'             // found by the scan AND declared, in section 3
const project = (key, name, path, origin) => ({ key, name, path, origin, reachable: true })
const PROJECTS = [
  project('/private/tmp/projects/.git', 'alpha', '/private/tmp/projects/alpha', 'footprint'),
  project('/private/tmp/projects/bravo/.git', 'bravo', '/private/tmp/projects/bravo', 'discovered'),
  project('/private/tmp/projects/charlie/.git', 'charlie', '/private/tmp/projects/charlie', 'footprint'),
  project('/private/tmp/projects/delta/.git', 'delta', '/private/tmp/projects/delta', 'discovered'),
  project('/private/tmp/elsewhere-repo/.git', 'elsewhere-repo', MANAGED, 'declared'),
]

// THE SERVER'S OWN ROOT FOR THIS FIXTURE, and it is a real directory because the login
// registry is real state on disk: `iahp-desktop/server/server_connectors.py` keeps the registry in the
// server's machine-local runtime directory ("the secret and the browser profile live in the
// machine-local server config, never in a project file"), so the route has to read a place
// that exists. Everything else in this fixture is a SHAPE the page is shown — `/tmp/projects`
// and `/private/tmp/elsewhere-repo` are strings the page reads, not places on this machine —
// and this is the one route here that keeps state, so it gets a real one. It is thrown away
// at the end of the run.
const SERVER_ROOT = mkdtempSync(join(tmpdir(), 'iahp-setup-unregister-'))

let config = { scanRoots: [SCAN_ROOT], managed: [MANAGED] }
let digest = 'd1'
let refuse = false
let registered = PROJECTS
/** Every write the browser made, in order. An empty list here IS the assertion that a
 *  staged edit sent nothing — which is the whole of the "removing an entry is not a save"
 *  decision, and the one a test that only looked at the screen could not tell from a save. */
const writes = []
const rescanCalls = []

const json = (res, body, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const server = createServer((req, res) => {
  const url = req.url ?? '/'
  if (url.startsWith('/health')) {
    return json(res, {
      ok: true, pid: 4242, started_at: 0, uptime_s: 12, config_mtime_ns: 0, registry_taken_at: 0,
      parts: ['E15.1', 'E15.2', 'E15.4', 'E15.6', 'E15.7', 'E15.10', 'E15.16', 'E15.18', 'E15.20', 'E15.24', 'E15.26', 'E15.27', 'E15.28'],
    })
  }
  if (url === '/config' && req.method === 'PATCH') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      const sent = JSON.parse(body)
      writes.push(sent)
      if (refuse) {
        // The server's own refusal, in the shape `iahp_server.py` emits: a 409 carrying the
        // code the page branches on and the sentence it shows at the control.
        return json(res, { error: 'stale_config', detail: `config changed: had '${sent.digest}', now 'd9'` }, 409)
      }
      config = { ...config, ...sent.set }
      digest = 'd2'
      return json(res, { config, sources: {}, paths: {}, digest, unreachable: { scanRoots: [], managed: [] } })
    })
    return
  }
  if (url.startsWith('/config')) {
    return json(res, { config, sources: {}, paths: {}, digest, unreachable: { scanRoots: [], managed: [] } })
  }
  if (url === '/rescan') {
    rescanCalls.push(Date.now())
    return json(res, { taken_at: 1, duration_ms: 3, roots: config.scanRoots, counted: { repos: PROJECTS.length, checkouts: 5 }, registered: PROJECTS.map((p) => p.key), retained_unreachable: [], declared_unreachable: [], skipped_forgotten: [] })
  }
  if (url === '/projects' || url === '/projects?') return json(res, { taken_at: 1, stale: false, projects: registered })
  if (url.includes('/reap/')) return json(res, { repo: 'x', token: 't', raw: '', rows: [], needing_adjudication: [] })
  if (url === '/sessions') return json(res, { sessions: [] })
  if (url.startsWith('/daemons')) return json(res, { daemons: [], port_range: [40000, 40100] })
  if (url === '/usage') return json(res, { platforms: [] })
  if (url === '/schedules') return json(res, { schedules: [] })
  if (url === '/connectors') {
    let body = null
    req.on('data', (c) => { body = (body ?? '') + c })
    req.on('end', () => {
      const parsed = body && body.length > 0 ? JSON.parse(body) : null
      const out = execFileSync(process.env.PYTHON_UNDER_TEST || 'python3',
        [BACKEND, SHARED, SERVER_ROOT,
          JSON.stringify({ method: req.method, path: url, query: {}, body: parsed })],
        { encoding: 'utf8' })
      const answer = JSON.parse(out)
      json(res, answer.body, answer.status)
    })
    return
  }
  const body = readAsset(url)
  if (body === null) { res.writeHead(404); return res.end('no route') }
  const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'text/html'
  res.writeHead(200, { 'content-type': type })
  res.end(body)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}/`
const ORIGIN = `http://127.0.0.1:${server.address().port}`

/** THE OUT-OF-PAGE CHANNEL: this file's own request to the same server the page is talking
 *  to — not the page's rendering, not the page's request, the server's answer. */
async function outOfPage(path, options = {}) {
  const res = await fetch(`${ORIGIN}${path}`, options)
  return { status: res.status, body: await res.json() }
}

const browser = await chromium.launch({ headless: true })
console.log(`setup-unregister: ${MUTATE ? `mutation "${MUTATE}" (a shipped defect, restored)` : 'shipped panel and shipped save path'} — ${PROJECTS.length} registered projects`)

const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push(String(e)))

async function openSetup() {
  await page.goto(base)
  await page.waitForFunction(() => document.querySelector('.ic-nav-item[data-domain="setup"]') !== null)
  await page.locator('.ic-nav-item[data-domain="setup"]').click()
  await page.waitForSelector('[data-form="setup-save"] button')
}

const scanRoots = () => page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]')
const managed = () => page.locator('[data-form="setup-roots"] textarea[name="managed"]')
const entryRows = () => page.locator('.ic-entry')
// A `.catch(() => '')` PROBE IS NOT A FREE ABSENCE CHECK: it is Playwright's 30-second
// default timeout, spent and swallowed. `innerText()` waits for the element, so a probe for
// a confirmation dialog a mutation removed cost 30s, and the two in section 5 cost 60 — the
// whole `--mutate=stray-wipe` red-proof took 62s against the shipped panel's 2s. That is not
// a slow test, it is an unpriced one ("a suite slow enough to skip is a gate that is not
// running", in run-suites' own words), and it is why this driver had no affordable runner.
//
// The bound is the one `pressRole` below already applies by hand for the same reason. It
// bounds WAITING, not an assertion: the readings are unchanged, the strings are still
// compared, and the clean run resolves every one of them in milliseconds.
const PROBE_MS = 3000
const probe = (sel) => page.locator(sel).innerText({ timeout: PROBE_MS }).catch(() => '')
const status = () => probe('.ic-status').then((t) => t.trim())
const lastWrite = () => writes[writes.length - 1]

/** Waits on what the SERVER received, not on the status line.
 *
 *  The status line is not an observable signal for "the save went through", and this is not a
 *  guess about it: `ConsoleState.rescan()` clears the line when it starts, and the
 *  `GET /projects` it makes afterwards clears it again by starting its own request
 *  (`api.call` → `onRequestStart`). A shipped setup save therefore ENDS with an empty status
 *  line, and a check that waited for text there would sit until its timeout on a page that
 *  saved correctly. The digest the save came back with, and the write the stub received, are
 *  the facts. */
/** A press that records its own absence instead of throwing.
 *
 *  A mutation run is expected to break the page, and a `.click()` on a control the mutation
 *  removed spent 30 seconds in Playwright's locator timeout and then died with a stack trace
 *  — an exit code of 1, but a report that stops at the first casualty instead of counting
 *  them. Every optional press goes through here so a red run finishes the whole journey and
 *  prints what it found. */
async function pressRole(name) {
  const locator = page.getByRole('button', { name })
  if (await locator.count() === 0) {
    bad('harness', `the "${name}" control is on the page`, 'it is not there')
    return false
  }
  await locator.click()
  return true
}

async function waitFor(what, test, ms = 10000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (test()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  bad('harness', `waited for ${what}`, 'it never happened')
  return false
}

// --- 1. what each entry contributes, from the server's own answer --------------
await openSetup()

const counts = await entryRows().locator('.ic-entry-count').allInnerTexts()
if (counts[0] === 'registers 4 projects by scanning') {
  ok('world', 'the scan row counts the four projects a scan registered')
} else {
  bad('world', 'the scan row counts the four projects a scan registered', `read "${counts[0]}"`)
}
if (counts[1] === 'registers 1 project') {
  ok('world', 'the managed row counts the one project only its declaration registers')
} else {
  bad('world', 'the managed row counts the one project only its declaration registers', `read "${counts[1]}"`)
}

// A managed path that a scan ALSO finds must read zero: removing it drops nothing. This is
// the half of the attribution that a count computed by path containment gets wrong in the
// other direction — `/private/tmp/projects/alpha` is under the scan root, so a prefix test
// would happily report it for both entries and the operator would press on a wrong number.
config = { scanRoots: [SCAN_ROOT], managed: [MANAGED, '/private/tmp/projects/alpha'] }
await openSetup()
const dup = await entryRows().locator('.ic-entry-count').allInnerTexts()
if (dup[2] === 'registers nothing on its own') {
  ok('world', 'a managed entry a scan also finds reads zero, not one')
} else {
  bad('world', 'a managed entry a scan also finds reads zero, not one', `read "${dup[2]}"`)
}

// --- 2. the controls are named, and reachable by keyboard ---------------------
// BY ACCESSIBLE NAME, through Playwright's role+name query, so this fails if the name is
// absent rather than asserting that a string exists in a file.
for (const [label, entry] of [['scan roots', SCAN_ROOT], ['managed projects', MANAGED]]) {
  const ctl = page.getByRole('button', { name: `remove ${entry} from ${label}` })
  if (await ctl.count() === 1) ok('render', `a remove control names the entry it removes (${label})`)
  else bad('render', `a remove control names the entry it removes (${label})`, `${await ctl.count()} matched`)
}

// Tab reaches it: focus the control before it and press Tab, rather than calling `.focus()`
// and calling that keyboard reachability. The scan root's LAST row is followed by the managed
// field, so that pair is what a Tab has to cross.
await page.getByRole('button', { name: `remove ${SCAN_ROOT} from scan roots` }).focus()
await page.keyboard.press('Tab')
const landed = await page.evaluate(() => document.activeElement?.getAttribute('data-setup-focus') ?? document.activeElement?.tagName ?? '')
if (landed === 'textarea-managed') ok('render', 'Tab carries focus off a remove control into the next field')
else bad('render', 'Tab carries focus off a remove control into the next field', `focus landed on ${landed}`)
// And Shift+Tab comes back, which is the half a keyboard operator notices when it is
// missing: a control reachable in one direction only is a control half the page cannot use.
await page.keyboard.press('Shift+Tab')
const back = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
if (back === `remove ${SCAN_ROOT} from scan roots`) ok('render', 'Shift+Tab comes back to the remove control')
else bad('render', 'Shift+Tab comes back to the remove control', `focus landed on ${back}`)

// --- 3. a remove STAGES: it edits the draft and sends nothing ----------------
// TWO ENTRIES IN THE MANAGED LIST, so both halves of the focus rule are exercised on one
// screen: a removal that leaves a row behind, and a removal that empties the list.
config = { scanRoots: [SCAN_ROOT], managed: [MANAGED, ALPHA] }
await openSetup()
await page.getByRole('button', { name: `remove ${MANAGED} from managed projects` }).click()
if ((await managed().inputValue()) === ALPHA) ok('render', 'the removed line is gone and the other entry is untouched')
else bad('render', 'the removed line is gone and the other entry is untouched', `textarea reads "${await managed().inputValue()}"`)
if (writes.length === 0) ok('world', 'no write left the browser (a remove is not a save)')
else bad('world', 'no write left the browser (a remove is not a save)', `${writes.length} write(s) sent`)
const stateWord = await page.locator('[data-form="setup-save"]').innerText()
if (/state\s+dirty/.test(stateWord.replace(/\s+/g, ' '))) ok('render', 'the editor reads dirty after a staged removal')
else bad('render', 'the editor reads dirty after a staged removal', `save region reads "${stateWord.replace(/\s+/g, ' ')}"`)

// Focus follows the removal: onto the row that took this one's place when there is one, and
// onto the textarea when the list just went empty, which is the only control left to carry on
// from. Both halves on one screen, because losing focus after emptying a list costs a
// keyboard operator the whole page.
const afterRemove = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '')
if (afterRemove === `remove ${ALPHA} from managed projects`) ok('render', 'focus follows the removal to the row that took its place')
else bad('render', 'focus follows the removal to the row that took its place', `focus landed on ${afterRemove}`)
await page.getByRole('button', { name: `remove ${ALPHA} from managed projects` }).click()
const afterLast = await page.evaluate(() => document.activeElement?.dataset?.setupFocus ?? '')
if (afterLast === 'textarea-managed') ok('render', 'removing the last entry hands focus to the field it emptied')
else bad('render', 'removing the last entry hands focus to the field it emptied', `focus is on ${afterLast}`)
await openSetup()

// --- 4. the save is the one that was already there, digest and all -----------
config = { scanRoots: [SCAN_ROOT], managed: [MANAGED] }
await openSetup()
const digestBefore = digest
await page.getByRole('button', { name: `remove ${MANAGED} from managed projects` }).click()
await page.getByRole('button', { name: 'save and rescan' }).click()
await waitFor('the save to reach the server', () => writes.length > 0)
await waitFor('the rescan the save runs', () => rescanCalls.length > 0)
const sent = lastWrite()
if (sent !== undefined && JSON.stringify(sent.set.managed) === '[]' && JSON.stringify(sent.set.scanRoots) === JSON.stringify([SCAN_ROOT])) {
  ok('world', 'the save sent the staged lists, not the loaded ones')
} else {
  bad('world', 'the save sent the staged lists, not the loaded ones', `sent ${JSON.stringify(sent?.set)}`)
}
if (sent?.digest === digestBefore) ok('world', 'the save is gated on the digest the page read', sent.digest)
else bad('world', 'the save is gated on the digest the page read', `sent digest ${sent?.digest}, page had read ${digestBefore}`)
if (rescanCalls.length > 0) ok('world', 'the save still ran the rescan it always ran')
else bad('world', 'the save still ran the rescan it always ran', 'no POST /rescan')

// --- 5. THE STRAY PRESS. Clear-all cannot empty the registration -------------
// THE WRITE LOG IS CLEARED HERE, and it is the log that makes every "nothing was sent"
// assertion below possible: run without resetting it, section 4's own save stands there and
// every one of them reports a write that happened thirty seconds earlier.
writes.length = 0
config = { scanRoots: [SCAN_ROOT], managed: [MANAGED] }
await openSetup()

await page.getByRole('button', { name: 'clear all' }).focus()
await page.keyboard.press('Enter')
const subject = await probe('.ic-confirm-subject')
if (subject.trim() === 'Clear both lists?') ok('render', 'the press opens a confirmation that names both lists')
else bad('render', 'the press opens a confirmation that names both lists', `subject reads "${subject.trim()}"`)

const consequence = await probe('.ic-confirm-consequence')
// The count, because "a confirmation that names the consequence" is a claim about what the
// number is, not about the existence of a paragraph.
if (consequence.includes('5 projects')) ok('render', 'the confirmation names how many projects stop being found', consequence.trim())
else bad('render', 'the confirmation names how many projects stop being found', consequence.trim())
// AND THE HALF THAT IS TRUE. Rescan is a union merge, so the five stay on the board; a
// confirmation that promised otherwise would send the operator looking for projects that
// never went anywhere.
if (/keeps what it has already found/.test(consequence)) ok('render', 'the confirmation says the registry keeps what it found')
else bad('render', 'the confirmation says the registry keeps what it found', consequence.trim())

// The confirmation as an operator sees it, since its whole job is to be read before a press
// decides anything.
await page.screenshot({ path: join(CONSOLE, 'dist', 'setup-unregister-confirm.png'), fullPage: true })

const focusedConfirm = await page.evaluate(() => document.activeElement?.dataset?.setupFocus ?? '')
if (focusedConfirm === 'confirm-clear') ok('render', 'focus moves to the confirm, so the action is finishable by keyboard')
else bad('render', 'focus moves to the confirm, so the action is finishable by keyboard', `focus is on ${focusedConfirm}`)

if ((await scanRoots().inputValue()) === SCAN_ROOT && (await managed().inputValue()) === MANAGED) {
  ok('world', 'THE STRAY PRESS WIPED NOTHING — both lists still hold what they held')
} else {
  bad('world', 'THE STRAY PRESS WIPED NOTHING — both lists still hold what they held',
    `scanRoots "${await scanRoots().inputValue()}", managed "${await managed().inputValue()}"`)
}
if (writes.length === 0) ok('world', 'the stray press sent no write')
else bad('world', 'the stray press sent no write', `${writes.length} write(s) sent`)

// Escape-equivalent: cancel puts both lists back in reach and changes nothing.
if (await pressRole('cancel') && (await scanRoots().inputValue()) === SCAN_ROOT && (await managed().inputValue()) === MANAGED && writes.length === 0) {
  ok('world', 'cancel leaves both lists and the server alone')
} else {
  bad('world', 'cancel leaves both lists and the server alone', 'something moved after cancel')
}

// --- 6. the confirmed clear stages, and the save is what sends it -------------
await page.getByRole('button', { name: 'clear all' }).focus()
await page.keyboard.press('Enter')
// KEYBOARD ALL THE WAY: the press above left focus ON the confirm (that is an assertion, not
// a convenience), so a second Enter is the whole action. Clicking it first and then pressing
// Enter would fire stageClear twice and then press the button the clear handed focus to.
if (await page.getByRole('button', { name: 'confirm clear all' }).count() === 0) {
  bad('render', 'the "confirm clear all" control is on the page', 'it is not there')
} else {
  await page.keyboard.press('Enter')
}
if ((await scanRoots().inputValue()) === '' && (await managed().inputValue()) === '') {
  ok('render', 'the confirmed clear empties both lists in the editor')
} else {
  bad('render', 'the confirmed clear empties both lists in the editor', 'a list still holds something')
}
if (writes.length === 0) ok('world', 'the confirmed clear still sent nothing — it is an edit, not a save')
else bad('world', 'the confirmed clear still sent nothing — it is an edit, not a save', `${writes.length} write(s) sent`)

await page.getByRole('button', { name: 'save and rescan' }).click()
await waitFor('the cleared save to reach the server', () => writes.length > 0)
const cleared = lastWrite()
if (cleared !== undefined && JSON.stringify(cleared.set) === JSON.stringify({ scanRoots: [], managed: [] })) {
  ok('world', 'one save sent both lists empty — the server already accepts this, so no route was added')
} else {
  bad('world', 'one save sent both lists empty — the server already accepts this, so no route was added', `sent ${JSON.stringify(cleared?.set)}`)
}

// --- 7. a conflict keeps the operator's text, INCLUDING a staged removal -------
config = { scanRoots: [SCAN_ROOT], managed: [MANAGED] }
refuse = true
await openSetup()
await page.getByRole('button', { name: 'remove ' + SCAN_ROOT + ' from scan roots' }).click()
// THE SERVER'S OWN ANSWER, captured as it arrives. The page's control is where the
// refusal is READ, but the refusal is the server's sentence and only the server can
// produce it: the world half of this claim is settled by the answer itself, and the
// page's text is compared against it.
const staleAnswer = await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/config') && r.request().method() === 'PATCH',
    { timeout: 10_000 }).catch(() => null),
  page.getByRole('button', { name: 'save and rescan' }).click(),
]).then(([r]) => r)
const serverRefusal = staleAnswer ? (await staleAnswer.json().catch(() => ({}))) : {}
await page.waitForSelector('[data-form="setup-save"] .ic-inline-refusal')
const refusalText = await page.locator('[data-form="setup-save"] .ic-inline-refusal').innerText()
const serverSentence = String(serverRefusal?.detail ?? '')
if (serverRefusal?.error === 'stale_config' && /config changed/.test(serverSentence)
    && /config changed/.test(refusalText)) {
  ok('world', 'a stale digest surfaces the server\'s refusal at the control',
    'the server answered stale_config, and the control shows its own sentence')
} else {
  bad('world', 'a stale digest surfaces the server\'s refusal at the control',
    `the server answered ${JSON.stringify(serverRefusal)}, the control shows "${refusalText}"`)
}
const conflictWord = await page.locator('[data-form="setup-save"]').innerText()
if (/state\s+conflict/.test(conflictWord.replace(/\s+/g, ' '))) ok('render', 'the editor reads conflict, not dirty')
else bad('render', 'the editor reads conflict, not dirty', `save region reads "${conflictWord.replace(/\s+/g, ' ')}"`)
// The staged removal IS the operator's text now. A page that re-seeded the draft here would
// silently undo the edit the operator made and told the server about — the worst possible
// outcome of a refusal, because nothing would say so.
if ((await scanRoots().inputValue()) === '' && (await managed().inputValue()) === MANAGED) {
  ok('render', 'the refused save kept the operator\'s text, the staged removal included')
} else {
  bad('render', 'the refused save kept the operator\'s text, the staged removal included',
    `scanRoots "${await scanRoots().inputValue()}", managed "${await managed().inputValue()}"`)
}
refuse = false

// --- 8. the empty state, and the two screens that claim the same condition ---
// NOTHING REGISTERED EITHER: `needsSetup()` is scanRoots AND managed AND projects all empty,
// so a stub still holding five projects would never reach the sentence this section is about.
config = { scanRoots: [], managed: [] }
registered = []
await openSetup()
const setupCopy = await page.locator('.ic-unavailable p').first().innerText()
if (!/at least one directory/i.test(setupCopy) && /empty/i.test(setupCopy)) {
  ok('render', 'the empty state no longer tells the operator they have left something out')
} else {
  bad('render', 'the empty state no longer tells the operator they have left something out', setupCopy)
}
await page.locator('.ic-nav-item[data-domain="board"]').click()
await page.waitForSelector('.ic-unavailable')
const cardCopy = await page.locator('.ic-unavailable').first().innerText()
if (cardCopy.includes(setupCopy.split('.')[0])) {
  ok('render', 'the five fallback screens say the same sentence Setup does')
} else {
  bad('render', 'the five fallback screens say the same sentence Setup does', `card reads "${cardCopy.replace(/\s+/g, ' ').slice(0, 90)}"`)
}

// --- 9. the row holds its layout at the narrow end ----------------------------
config = { scanRoots: [SCAN_ROOT, '/tmp/second-root-with-a-long-name'], managed: [MANAGED] }
registered = PROJECTS
await page.setViewportSize({ width: 380, height: 800 })
await openSetup()
const overflow = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.ic-entry')]
  return rows.map((r) => ({ over: r.scrollWidth - r.clientWidth, text: r.textContent?.slice(0, 40) ?? '' }))
})
if (overflow.every((r) => r.over <= 1)) ok('render', 'an entry row does not overflow at 380px', `${overflow.length} rows`)
else bad('render', 'an entry row does not overflow at 380px', JSON.stringify(overflow))
// WITH TWO ROOTS the page must not divide a count it does not own.
const twoRoots = await entryRows().locator('.ic-entry-count').allInnerTexts()
if (/does not say which found which/.test(twoRoots[0] ?? '')) {
  ok('render', 'with two scan roots the row says the server does not divide the count')
} else {
  bad('render', 'with two scan roots the row says the server does not divide the count', `read "${twoRoots[0]}"`)
}

await page.screenshot({ path: join(CONSOLE, 'dist', 'setup-unregister-380.png'), fullPage: true })
await page.setViewportSize({ width: 1280, height: 900 })
await openSetup()
await page.screenshot({ path: join(CONSOLE, 'dist', 'setup-unregister.png'), fullPage: true })

// --- 10. THE LOGIN REGISTRY IS THE SERVER'S OWN, NOT A STUB'S -------------------
// THE PAGE OPENS THE REGISTRY AND MAKES A LOGIN IN IT, and both of its requests reach the
// server's own route. The stub this file used to answer them with said `{connectors: []}`
// for every method, so the establish was never really called and the browser's path and
// the HTTP path could not disagree: they never met.
//
// WHAT THE STUB SAID, AND WHAT THE SERVER SAYS. The stub's answer was an empty list,
// forever. The server's route answers the registry it actually holds, which for a fixture
// that has never established a login is ALSO an empty list — so "the list is empty" is not
// an assertion here; it is what the stub said, and it cannot tell the two apart. The
// expectation is THE ROW THE OPERATOR JUST MADE, named by the id the server minted, with
// the secret stored machine-local and in no response at all.
const CONNECTOR_SECRET = 'fixture-secret-not-a-credential'
await page.locator('.ic-nav-item[data-domain="connectors"]').click()
await page.waitForSelector('[data-form="connector-establish"]', { timeout: 5000 }).catch(() => {})
if (await page.locator('.ic-row.ic-connector').count() === 0) {
  ok('world', 'the registry holds no login before the operator makes one')
} else {
  bad('world', 'the registry holds no login before the operator makes one',
    `${await page.locator('.ic-row.ic-connector').count()} row(s) already on the screen`)
}
await page.locator('[data-form="connector-establish"] input[name="platform"]').fill('facebook')
await page.locator('[data-form="connector-establish"] input[name="label"]').fill('work')
await page.locator('[data-form="connector-establish"] input[name="secret"]').fill(CONNECTOR_SECRET)
// THE ANSWER, NOT THE RENDERING: the press is waited on by the RESPONSE it caused.
const establishResponse = await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/connectors') && r.request().method() === 'POST',
    { timeout: 10_000 }).catch(() => null),
  page.locator('[data-form="connector-establish"] button').click(),
]).then(([r]) => r)
await page.waitForSelector('.ic-row.ic-connector', { timeout: 5000 }).catch(() => {})

// THE SERVER'S OWN ANSWER, asked from outside the page.
const registry = await outOfPage('/connectors')
const registryRows = registry.body?.connectors ?? []
const row = registryRows.length === 1 ? registryRows[0] : undefined
if (establishResponse !== null && establishResponse.status() === 200
    && row !== undefined && row.label === 'work' && row.platform === 'facebook'
    && row.state === 'ready' && typeof row.id === 'string' && row.id.length > 0) {
  ok('world', 'the server registered the login the operator just made',
    `${row.platform}/${row.label} is ${row.state}, id ${row.id}`)
} else {
  bad('world', 'the server registered the login the operator just made',
    `establish answered ${establishResponse === null ? 'nothing' : establishResponse.status()}, `
    + `the registry holds ${JSON.stringify(registryRows).slice(0, 160)}`)
}

// THE PAGE SHOWS THE ROW THE SERVER NAMES — the same ID, not a row of the same shape. The
// read is BOUNDED: `getAttribute` waits for the element, and Playwright's default is thirty
// seconds — a read of a row that is not there would spend them silently.
const shownId = await page.locator('.ic-row.ic-connector').first()
  .getAttribute('data-connector', { timeout: 3000 }).catch(() => null)
if (row !== undefined && shownId !== null && shownId === row.id) {
  ok('render', 'the page shows the row the server named, by the id the server minted', shownId)
} else {
  bad('render', 'the page shows the row the server named, by the id the server minted',
    `page shows ${JSON.stringify(shownId)}, server named ${JSON.stringify(row?.id)}`)
}

// THE SECRET IS STORED MACHINE-LOCAL AND IN NO ANSWER AT ALL.
const registryFile = join(SERVER_ROOT, '.iahp-runtime', 'connectors.json')
const stored = existsSync(registryFile) ? readFileSync(registryFile, 'utf8') : ''
const answered = JSON.stringify(registry.body)
const onPage = await page.locator('body').innerText().catch(() => '')
if (stored.includes(CONNECTOR_SECRET) && !answered.includes(CONNECTOR_SECRET) && !onPage.includes(CONNECTOR_SECRET)) {
  ok('world', 'the secret is in the machine-local registry and in no answer and on no page')
} else {
  bad('world', 'the secret is in the machine-local registry and in no answer and on no page',
    `stored ${stored.includes(CONNECTOR_SECRET)}, answered ${answered.includes(CONNECTOR_SECRET)}, `
    + `on the page ${onPage.includes(CONNECTOR_SECRET)}`)
}

await ctx.close()
await browser.close()
server.close()
rmSync(SERVER_ROOT, { recursive: true, force: true })

const errors = noise.filter((n) => !/favicon/.test(n))
if (errors.length > 0) {
  console.log(`  FAIL  the page reported ${errors.length}:`)
  for (const e of errors) console.log(`        ${e}`)
  fail += 1
}

console.log(`\nsetup-unregister: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)