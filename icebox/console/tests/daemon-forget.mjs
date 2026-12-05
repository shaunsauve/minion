// JOURNEY: an operator owns a daemon's whole lifecycle — start, stop, restart, and the one
// verb that frees its port — without being asked for the command, the port, the key or the
// recipe file, with every claim about the world settled by something outside the page.
//
// WHAT SETS THIS APART FROM THE TWO DRIVERS THAT ALREADY DRIVE THIS DOMAIN.
//   daemon-lifecycle.mjs (E23.1) proved a recipe is RE-READ and the process is NOT replaced,
//   and it settled a stop by the socket table going quiet.
//   daemon-launch.mjs (E25.1) proved the two reload modes and the pending-versus-running
//   comparison.
// Neither drove `forget`, and `forget` is the verb whose whole reason to exist is a claim
// about a PORT THAT MUST BE GIVEN BACK — which no stop can demonstrate, because a stop
// deliberately keeps the assignment. So the assertion that settles this journey is one no
// earlier suite could state: **a second daemon, started after the forget, is handed the same
// port the first one held.** A stop produces a quiet socket too, and a suite that asked only
// "is the port free?" would pass on a stop and pass again on a forget that freed nothing.
//
// THREE THINGS THIS FLOW NEEDS THAT A LIST OF BUTTONS DOES NOT, and each is a defect this
// suite exists to have caught:
//
//   1. A `forget` control on a LISTED row is refused by the server, because a listed row is
//      by definition a registered recipe and `forget()` refuses a registered daemon. The step
//      that refusal names — delete the recipe — made `discover()` stop yielding the key, so
//      before E25.2 the row DISAPPEARED and the operator was left holding a port they could
//      see nowhere. That is step 7 (`the-row-survives-until-it-is-forgotten`).
//   2. Forgetting a RUNNING daemon must refuse, or the record is deleted under a live
//      process and nothing on this machine can ever stop it again. That is step 8.
//   3. Freeing the port and dropping the record are the SAME event, and the observable that
//      proves it is the port going to the NEXT daemon. That is step 10.
//
// EVERY ASSERTION CARRIES A `settledBy` NAMING WHICH INSTRUMENT SETTLED IT, so a reader can
// tell a world claim from a rendering claim without reading this file. The page's own word is
// asserted where a person reads it and settles nothing.
//
// `--no-page` RUNS THE SAME FLOW WITHOUT A BROWSER, and every assertion that can only be
// settled by the RENDERING is then reported `skipped` rather than quietly passing — the same
// rule `daemon-launch.mjs` follows. The mutation passes run this way; the clean pass drives
// the page and produces the frames a perceptual judge reads.
//
// THE ONE STEP THIS FLOW TAKES OUTSIDE THE PAGE, STATED RATHER THAN HIDDEN: the operator
// DELETES THE RECIPE FILE. Nothing on the server un-registers a daemon, so that is the only
// way to reach the state `forget` acts on, and the page names the file in its confirmation so
// the operator never has to know it.
//
// See also:
//   minion-watch/server/server_daemons.py   - forget()'s two refusals, view()'s gone-recipe rows,
//                                 project_fact()'s answer on a project's own lifetime
//   minion-watch/server/server_registry.py  - `forget()`, which refuses a DECLARED project for ever
//   minion-watch/console/src/panels/access.ts - the four verbs, and the two lifetimes stated side by side
//
// usage: node minion-watch/console/tests/daemon-forget.mjs <base-url> <out-dir> <first-project> <second-project> <scan-only-project> <server-repo> [--mutate=NAME] [--no-page]
// exit:  0 every assertion that ran held
//        1 an assertion failed
//        2 the check could not run (stale bundle, no harness block, no socket-table instrument)
//        3 the pixel rung is absent — an unavailable instrument, not a failed check

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, join } from 'node:path'

const HERE = dirname(import.meta.url.replace(/^file:\/\//, ''))
const CONSOLE = join(HERE, '..')
const REPO = join(CONSOLE, '..', '..')   // CONSOLE is minion-watch/console; the repo root is two up

const argvAll = process.argv.slice(2)
const positional = argvAll.filter((a) => !a.startsWith('--'))
const [base, out, firstArg, secondArg, scanOnlyArg, serverRepoArg] = positional
const MUTATE = (argvAll.find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const PAGE = !argvAll.includes('--no-page')
if (!base || !out || !firstArg || !secondArg || !scanOnlyArg || !serverRepoArg) {
  console.error('usage: node minion-watch/console/tests/daemon-forget.mjs <base-url> <out-dir> <first-project> <second-project> <scan-only-project> <server-repo> [--mutate=NAME] [--no-page]')
  process.exit(64)
}
// PHYSICAL PATHS, resolved before anything compares two of them: `TMPDIR` on a Mac sits under
// `/var`, a symlink to `/private/var`, and `server_daemons.servable_projects()` resolves what
// it is handed — so a fixture that compared the unresolved form against a resolved one would
// make every assertion below false by construction.
const firstDir = realpathSync(firstArg)
const secondDir = realpathSync(secondArg)
const scanOnlyDir = realpathSync(scanOnlyArg)
const serverRepo = realpathSync(serverRepoArg)
// THE STATE FILE, COLD. `iahp-server.sh` takes the runtime directory from
// `git rev-parse --git-common-dir`, so this is where the server that answered these requests
// wrote them. Read by this process, off disk, with no server involved.
const STATE_FILE = join(serverRepo, '.git', 'iahp-server', 'daemons.json')
const firstId = 'e252-first'
const secondId = 'e252-second'
const scanId = 'e252-scan-only'

const results = []
let pass = 0
let fail = 0
let skipped = 0

function settle(kind, id, name, settledBy, passed, detail = '', why = '') {
  results.push({ id, name, kind, settledBy, ok: !!passed, detail, why })
  if (passed) {
    pass++
    console.log(`  ok    ${name}  [${settledBy}]${detail ? '  — ' + detail : ''}`)
  } else {
    fail++
    console.log(`  FAIL  ${name}  [${settledBy}] — ${why}`)
  }
}

/** A claim this pass cannot make, REPORTED rather than dropped. A silently absent assertion is
 *  a guard with a hole in it that nobody is told about. */
function skip(id, name, why) {
  skipped++
  results.push({ id, name, ok: null, skipped: true, why })
  console.log(`  skip  ${name}  — ${why}`)
}
const note = (line) => console.log(`        · ${line}`)

function writeReport() {
  try {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'daemon-forget.json'),
      JSON.stringify({ pass, fail, skipped, mutate: MUTATE || 'clean', page: PAGE, results }, null, 1) + '\n')
  } catch { /* a report that cannot be written is not a verdict */ }
}

// --- the instruments, before anything runs ---------------------------------

let harnessBlock
try {
  harnessBlock = JSON.parse(readFileSync(join(REPO, '.agents.json'), 'utf8')).harness
} catch {
  console.error(`daemon-forget: ${join(REPO, '.agents.json')} is unreadable — the capture rung is undeclared`)
  process.exit(2)
}
let LSOF_BIN = null
for (const candidate of ['/usr/sbin/lsof', '/usr/local/bin/lsof', 'lsof']) {
  if (candidate.includes('/')) { if (existsSync(candidate)) { LSOF_BIN = candidate; break } continue }
  try { execFileSync('/bin/sh', ['-c', `command -v ${candidate}`], { stdio: 'ignore' }); LSOF_BIN = candidate; break } catch { /* keep looking */ }
}
if (!LSOF_BIN) {
  console.error("daemon-forget: lsof is not present — the socket table is this suite's instrument and it is absent")
  process.exit(2)
}

// THE PAGE IS THE ONLY THING THAT NEEDS PIXELS, so the pixel rung is probed only when there
// is a page to drive. Probing it in a `--no-page` pass would make a machine without a browser
// read as a product with a broken forget.
let chromium = null
if (PAGE) {
  if (!existsSync(join(CONSOLE, 'dist', 'main.js'))) {
    console.error(`daemon-forget: ${join(CONSOLE, 'dist')} has no main.js — the page under test is missing`)
    process.exit(2)
  }
  const rungProbe = (harnessBlock.engineTiers || []).find((t) => t.id === 'console-l0')
  if (!rungProbe?.probe) {
    console.error('daemon-forget: .agents.json → harness.engineTiers declares no console-l0 probe')
    process.exit(3)
  }
  try {
    execFileSync('/bin/sh', ['-c', rungProbe.probe], { stdio: 'ignore', timeout: 60_000 })
  } catch {
    console.error(`daemon-forget: the console-l0 rung failed its own probe: ${rungProbe.probe}`)
    process.exit(3)
  }
  try {
    const { createRequire } = await import('node:module')
    const { pathToFileURL } = await import('node:url')
    const resolved = createRequire(join(REPO, 'daemon-forget.probe.js')).resolve(harnessBlock.runner)
    const pw = await import(pathToFileURL(resolved).href)
    chromium = pw.chromium ?? pw.default?.chromium
  } catch {
    chromium = null
  }
  if (!chromium) {
    console.error(`daemon-forget: ${harnessBlock.runner}/${harnessBlock.browser} is not importable here — the rung is unavailable, not failed`)
    process.exit(3)
  }
}

// --- the instruments -------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// HOW LONG A WAIT FOR THE WORLD MAY TAKE. `server_daemons.stop` bounds itself at about four
// seconds — a 2s SIGTERM grace loop plus a 2s reap — so anything shorter is waiting for a
// stop that has not had time to happen. Five is the number with a second of slack, not the
// six that read better: this suite is inside a sixty-second budget and the extra second is
// paid in full by every one of the four passes that never waits at all.
const SETTLE_MS = 5000

function sh(cmd, args) {
  try {
    return { status: 0, out: execFileSync(cmd, args, { encoding: 'utf8', timeout: 10_000 }) }
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function processTable(pid) {
  if (!pid) return { alive: false, args: '' }
  const r = sh('ps', ['-o', 'pid=,args=', '-p', String(pid)])
  const line = r.out.trim()
  return { alive: r.status === 0 && line.length > 0, args: line }
}

/** THE SOCKET TABLE. `lsof -Fpcn` rather than a human-readable table so the caller reads a
 *  pid and a command, and nothing else. */
function socketTable(port) {
  if (!port) return { pids: [] }
  const r = sh(LSOF_BIN, ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpcn'])
  const pids = []
  for (const line of r.out.split('\n')) {
    if (line.startsWith('p')) pids.push(Number(line.slice(1)))
  }
  return { pids }
}

function get(url, timeoutMs = 2500) {
  return new Promise((done) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { body += c })
      res.on('end', () => done({ status: res.statusCode, body }))
    })
    req.on('timeout', () => { req.destroy(); done({ error: 'timeout' }) })
    req.on('error', (e) => done({ error: e.code || e.message }))
  })
}

async function until(fn, ms, every = 150) {
  const t0 = Date.now()
  for (;;) {
    let v
    try { v = await fn() } catch { v = undefined }
    if (v) return v
    if (Date.now() - t0 > ms) return undefined
    await sleep(every)
  }
}

async function daemonSays(port) {
  if (!port) return null
  const r = await get(`http://127.0.0.1:${port}/`, 2000)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

async function serverSays(route) {
  const r = await get(`${base}${route}`)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

/** A POST as an instrument. `null` is a real answer — a refusal and a transport failure look
 *  the same to `curl -f` — so every caller says which one it expected. The status code is
 *  returned separately because every claim below is about WHICH answer arrived, not about
 *  whether one did. */
function post(route, body = {}) {
  try {
    const out = execFileSync('curl', ['-s', '-m', '15', '-w', '\n%{http_code}', '-X', 'POST',
      '-H', 'X-Iahp-Source: harness', '-H', 'content-type: application/json',
      '-d', JSON.stringify(body), `${base}${route}`], { encoding: 'utf8', timeout: 20_000 })
    const cut = out.lastIndexOf('\n')
    const status = Number(out.slice(cut + 1).trim())
    let parsed = null
    try { parsed = JSON.parse(out.slice(0, cut)) } catch { parsed = null }
    return { status, body: parsed, text: out.slice(0, cut) }
  } catch {
    return null
  }
}

const daemonRoute = (key, verb) => `/daemons/${encodeURIComponent(key)}/${verb}`
const rows = async () => (await serverSays('/daemons'))?.daemons ?? []
const rowOf = async (id) => (await rows()).find((d) => d.id === id) ?? null

/** THE STATE FILE, READ COLD BY THIS PROCESS.
 *
 *  It is the only instrument here that is neither the socket table nor the process table, and
 *  it is the one that settles "the record is gone". Reading it back through the server would
 *  ask the component that wrote it whether it wrote it, which is how a record nobody can
 *  delete reads as deleted to the only reader whose answer matters.
 */
function stateFile() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { return null }
}
const coldRecord = (key) => (key ? (stateFile()?.daemons?.[key] ?? null) : null)
/** WHAT THE SERVER ANSWERED, whether it arrived through the page or through `curl`. A page
 *  press and a direct POST are the same request; only the instrument differs, and the page is
 *  the operator's way, so the clean pass takes it that way. */
const answerOf = (r) => (r?.status === 400
  ? String(r.body?.error ?? r.body?.detail ?? r.body?.message ?? r.text ?? '').trim()
  : '')

/** The operator's declaration, whichever way this pass made it. The page is the operator's
 *  way and the clean pass uses it; `--no-page` sends the same PATCH the Setup panel sends,
 *  which is why the claim under test is the server's answer either way. */
async function declare() {
  const managed = [firstDir, secondDir].join('\n')
  if (PAGE) {
    await page.locator('.ic-nav-item[data-domain="setup"]').click()
    await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })
    await page.locator('textarea[name="managed"]').fill(managed)
    await page.locator('textarea[name="scanRoots"]').fill(dirname(scanOnlyDir))
    await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
    return 'the page (Setup → managed and scan roots → save and rescan)'
  }
  const cfg = await serverSays('/config')
  postJSON('/config', { digest: cfg?.digest, set: { managed: [firstDir, secondDir], scanRoots: [dirname(scanOnlyDir)] } }, 'PATCH')
  postJSON('/rescan', {})
  return "the server's own PATCH /config and POST /rescan"
}

function postJSON(route, body, method = 'POST') {
  try {
    const out = execFileSync('curl', ['-sf', '-m', '15', '-X', method, '-H', 'X-Iahp-Source: harness',
      '-H', 'content-type: application/json', '-d', JSON.stringify(body), `${base}${route}`],
    { encoding: 'utf8', timeout: 20_000 })
    try { return JSON.parse(out) } catch { return { raw: out } }
  } catch {
    return null
  }
}

// --- the page, when this pass drives it ------------------------------------
mkdirSync(out, { recursive: true })
const viewport = harnessBlock.viewport ?? { width: 1440, height: 900 }
let browser = null
let ctx = null
let page = null
const noise = []
const daemonRow = (id) => page.locator('.ic-row[data-daemon]').filter({ hasText: id }).first()
/** EVERY daemon verb's control, wherever it is rendered. `forget` lives in its own block
 *  below the output — it is the only destructive verb on the screen — so a locator scoped to
 *  the action row alone would report three verbs where there are four, and would then hang for
 *  thirty seconds trying to click a button that is on screen. */
const detailButtons = () => page.locator('[data-form="daemon"] button, [data-form="daemon-forget"] button')

/** THE LAST `/daemons/…` ANSWER THE PAGE SAW, taken off the browser's own network record.
 *
 *  This is the instrument that makes the page's press and the server's refusal the same
 *  event. Reading the status line instead would be asking the page what the server said,
 *  which is the one reading E23.1's standard exists to rule out — and reading it with a
 *  second `curl` beside the click would be measuring a request the operator never made.
 *
 *  DECLARED BEFORE THE BROWSER IS LAUNCHED, which is a JavaScript fact rather than a style
 *  one: `const` is hoisted and not initialised, so a listener attached from a block above
 *  its own declaration dies on the first run with `Cannot access before initialization` —
 *  and it did, on the first run of this driver, only on the page pass. */
let lastAnswer = null
const catchAnswers = (p) => p.on('response', async (res) => {
  const url = res.url()
  if (!url.includes('/daemons/')) return
  if (!/\/(start|stop|restart|forget)$/.test(url)) return
  let body = null
  try { body = await res.json() } catch { /* a refusal body this driver cannot parse is still a status */ }
  lastAnswer = { status: res.status(), body, text: JSON.stringify(body ?? null) }
})

if (PAGE) {
  browser = await chromium.launch({ headless: harnessBlock.headless ?? true })
  ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor ?? 2,
  })
  page = await ctx.newPage()
  page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`.trim()))
  await catchAnswers(page)
  await page.goto(base, { waitUntil: 'load' })
  await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15_000 })
}
let shotNo = 0
const shot = async (slug) => {
  if (!PAGE) return
  shotNo += 1
  await page.screenshot({ path: join(out, `${String(shotNo * 10).padStart(2, '0')}-${slug}.png`) })
    .catch(() => {})
}
const openServers = async () => {
  if (!PAGE) return
  await page.locator('.ic-nav-item[data-domain="servers"]').click()
  await page.locator('.ic-row[data-daemon]').first().waitFor({ timeout: 10_000 })
}
const openDetail = async (id) => {
  if (!PAGE) return
  await openServers()
  await daemonRow(id).click()
  await page.waitForTimeout(200)
}
/** One daemon verb. BY CLICKING when this pass drives the page — including `forget`, which
 *  takes its confirm first, because a driver that skipped the ask would be testing a flow
 *  the operator never gets. `--no-page` sends the same POST, so the claim under test is the
 *  server's answer either way. */
const act = async (id, verb) => {
  if (PAGE) {
    lastAnswer = null
    await openDetail(id)
    await detailButtons().filter({ hasText: new RegExp(`^${verb}$`) }).first().click()
    if (verb === 'forget') {
      await page.locator('[data-form="daemon-forget"] button', { hasText: 'confirm forget' }).click()
    }
    // What has to settle here is the SERVER'S ANSWER, so this waits for the response the
    // browser saw rather than for a pixel that might land first — and a press that produced
    // no request at all has to read as no answer rather than as success.
    await until(() => lastAnswer, 6000, 100)
    return lastAnswer ?? { status: 0, body: null, text: 'the page sent no request' }
  }
  // THE KEY, NOT THE ID: every daemon route is addressed by `<the project's path>::<id>`,
  // and the row is the only place that composite exists — a route built from the bare id
  // 404s.
  const key = (await rowOf(id))?.key
  if (!key) return { status: 0, body: null, text: 'no such row' }
  return post(daemonRoute(key, verb))
}
const detailText = async () => (await page.locator('[data-form="daemon-project"]').innerText().catch(() => ''))
const statusText = async () => (await page.locator('.ic-status').innerText().catch(() => ''))

const bye = async (code) => {
  writeReport()
  try { if (ctx) await ctx.close(); if (browser) await browser.close() } catch { /* closing is not the verdict */ }
  process.exit(code)
}

try {
  // =========================================================================
  // STEP 0 — REGISTER THREE PROJECTS: two the operator declares, and one reached only by a
  // scan root. The second is not decoration — it is the ONLY half of the two-lifetime claim
  // that can be positive, because a DECLARED project's registry row can never be forgotten
  // and therefore both declared rows carry the same refusal.
  // =========================================================================
  const declaredVia = await declare()
  const scanRow = await until(() => rowOf(scanId), 8000, 200)
  settle('world', 'discovery/the-scan-only-project-serves-its-daemon',
    'a project reached only by a scan root lists its daemon, and the page is never asked for a path',
    "the server's own GET /daemons, after the operator's own declaration or rescan",
    !!scanRow,
    `made ${declaredVia}; ${scanId} lists as "${scanRow?.state}" from ${scanRow?.source}`,
    `after declaring ${firstDir} and ${secondDir} (and scanning ${dirname(scanOnlyDir)}), `
    + `GET /daemons lists no ${scanId}`)

  // =========================================================================
  // STEP 1 — THE FOUR VERBS, AND WHAT THE OPERATOR IS NEVER ASKED FOR. Both are rendering
  // claims: what a person reads. Neither settles anything about the world.
  // =========================================================================
  if (PAGE) {
    await openDetail(firstId)
    const labels = (await detailButtons().allInnerTexts()).map((t) => t.trim())
    const hasAll = ['start', 'stop', 'restart', 'forget'].every((v) => labels.includes(v))
    settle('render', 'verbs/the-four-are-on-the-page',
      'the detail offers start, stop, restart AND forget',
      'the page (supporting signal only — no world claim rests on it)',
      hasAll,
      `buttons: [${labels.join(', ')}]`,
      `the detail offers [${labels.join(', ')}] and forget is ${labels.includes('forget') ? 'missing' : 'present'}`)
    await shot('four-verbs')

    // THE PORT IS SHOWN, NOT ASKED FOR. One assertion for the whole of it: there is no input
    // anywhere in the DETAIL, so there is nothing the operator could be expected to type, and
    // the port itself is printed. A field that merely defaults to the right value would still
    // be an input, and this is the difference E25.2's second done-mean is about. The count is
    // over `.ic-detail input, .ic-detail textarea` and NOT over the action block — the first
    // version of this asked a union that included the block itself, and counted the block.
    const inputs = await page.locator('.ic-detail input, .ic-detail textarea').count()
    const portText = await page.locator('.ic-field', { has: page.locator('.ic-field-label', { hasText: /^port$/ }) })
      .locator('.ic-field-value').innerText().catch(() => '')
    settle('render', 'verbs/the-port-is-shown-not-asked-for',
      'nothing on the detail is an input, and the port is printed rather than typed',
      'the page (supporting signal only)',
      inputs === 0 && portText.trim() !== '',
      `${inputs} input(s) on the detail; port cell reads "${portText.trim()}"`,
      inputs > 0
        ? `the detail carries ${inputs} input(s), so something on this screen expects the operator to type`
        : `the port cell reads "${portText.trim()}" — nothing on the screen shows which port this daemon holds`)
  } else {
    skip('verbs/the-four-are-on-the-page', 'the detail offers start, stop, restart AND forget',
      'this pass drove no page; the clean pass settles the rendering')
    skip('verbs/the-port-is-shown-not-asked-for', 'nothing on the detail is an input, and the port is printed',
      'this pass drove no page; the clean pass settles the rendering')
  }

  // =========================================================================
  // STEP 2 — START, SETTLED THREE WAYS AT ONCE: the process table, the socket table, and the
  // daemon's OWN body. The page's own word is printed beside it and settles nothing.
  // =========================================================================
  await act(firstId, 'start')
  const started = await until(async () => {
    const r = await rowOf(firstId)
    if (!r?.port) return undefined
    return (await daemonSays(r.port)) ?? undefined
  }, SETTLE_MS, 200)
  const firstPort = started ? (await rowOf(firstId))?.port : null
  const proc1 = processTable(started?.pid)
  const sock1 = socketTable(firstPort)
  settle('world', 'start/a-real-process-on-that-port',
    'starting it produced a process the process table and the socket table both know',
    "the daemon's own HTTP body, then the process table (ps -p) and the socket table (lsof -sTCP:LISTEN)",
    !!started && proc1.alive && sock1.pids.includes(started.pid) && started.bound_port === firstPort,
    `pid ${started?.pid} alive=${proc1.alive}, LISTENing on ${firstPort}: ${sock1.pids.join(',') || 'nothing'}, the daemon reports bound_port ${started?.bound_port}`,
    `started=${!!started} pid=${started?.pid} procTable=${proc1.alive} socketTable=[${sock1.pids}] bound_port=${started?.bound_port} port=${firstPort}`)
  note(`the page said: "${await statusText().catch(() => '')}" — supporting signal only`)

  // =========================================================================
  // STEP 3 — RESTART. The claim is a NEW PROCESS ON THE SAME PORT, which is two facts and
  // only one of them is interesting: a restart that moved the port would look identical on
  // this screen, and would break every URL anybody bookmarked.
  // =========================================================================
  const pidBefore = started?.pid ?? null
  await act(firstId, 'restart')
  const restarted = await until(async () => {
    const r = await rowOf(firstId)
    const body = await daemonSays(r?.port)
    return body && body.pid !== pidBefore ? body : undefined
  }, SETTLE_MS, 200)
  const proc2 = processTable(restarted?.pid)
  settle('world', 'restart/a-new-process-on-the-same-port',
    'restarting it made a different process, and it came back on the same port',
    "the daemon's own HTTP body (pid, bound_port) and the process table (ps -p)",
    !!restarted && proc2.alive && restarted.bound_port === firstPort && restarted.pid !== pidBefore,
    `pid ${pidBefore} → ${restarted?.pid}, still on ${firstPort} (bound_port ${restarted?.bound_port}), process table says alive=${proc2.alive}`,
    `restart never produced a second process: still pid ${restarted?.pid ?? 'none'} on port ${restarted?.bound_port ?? 'none'}`)

  // =========================================================================
  // STEP 4 — STOP. The socket going quiet is NOT the claim; a stop keeps the port assignment
  // on purpose, so the row still shows it. The claim is that the PROCESS is gone while the
  // assignment survives, which is what makes `forget` — and only `forget` — the verb that
  // gives the port back.
  // =========================================================================
  await act(firstId, 'stop')
  await until(async () => (processTable(pidBefore).alive === false ? true : undefined), SETTLE_MS, 150)
  const afterStop = await rowOf(firstId)
  const sockAfterStop = socketTable(firstPort)
  settle('world', 'stop/the-process-is-gone-and-the-row-still-owns-the-port',
    'stopping it ended the process and left the port assigned — a stop is not a forget',
    'the process table (ps -p) and the socket table (lsof -sTCP:LISTEN), against the row the server itself returns',
    !processTable(pidBefore).alive && sockAfterStop.pids.length === 0
      && afterStop?.state === 'stopped' && afterStop?.port === firstPort,
    `ps says pid ${pidBefore} is gone, nothing LISTENs on ${firstPort}, and the row still reads `
    + `"${afterStop?.state}" on port ${afterStop?.port}`,
    `pid alive=${processTable(pidBefore).alive}, socket=[${sockAfterStop.pids}], row="${afterStop?.state}" port=${afterStop?.port} (was ${firstPort})`)

  // =========================================================================
  // STEP 5 — START IT AGAIN, so the daemon can be RUNNING with no recipe in step 7. A stop
  // that could not be undone would make the running-forget refusal untestable, and an
  // untestable refusal is a refusal nobody has.
  // =========================================================================
  await act(firstId, 'start')
  const runningAgain = await until(async () => {
    const r = await rowOf(firstId)
    return r?.state === 'running' ? r : undefined
  }, SETTLE_MS, 200)
  note(`restarted as pid ${runningAgain?.pid} on port ${runningAgain?.port}`)

  // =========================================================================
  // STEP 6 — FORGET ON A REGISTERED, RUNNING ROW. Both refusals are in force here and the
  // page names them; the SERVER decides. This step is the one that proves the page holds no
  // copy of the server's rules: the button is never disabled, and what comes back is the
  // server's own sentence, which is what the assertion settles on.
  // =========================================================================
  if (PAGE) {
    await openDetail(firstId)
    await detailButtons().filter({ hasText: /^forget$/ }).first().click()
    const confirm = (await page.locator('[data-form="daemon-forget"]').innerText().catch(() => ''))
    const confirmFlat = confirm.replace(/\s+/g, ' ')
    const portCell = (await page.locator('.ic-detail .ic-field', { has: page.locator('.ic-field-label', { hasText: /^port$/ }) })
      .locator('.ic-field-value').innerText().catch(() => '')).trim()
    settle('render', 'verbs/the-confirm-names-what-forget-refuses',
      'the confirm names the two refusals BEFORE the press, rather than letting the operator find out',
      'the page (supporting signal only — the server decides, and the assertion below is what settles it)',
      /is still registered — remove its daemon\.json \(or take the project out of server\.managed\) before forgetting it, or a future daemon will be handed the port this one is holding(?! \(port)/.test(confirmFlat)
        && /running on pid/i.test(confirmFlat)
        && portCell === String(firstPort),
      `the confirm reads: ${confirmFlat.slice(0, 190)}… and the port cell reads "${portCell}"`,
      `the confirm is not the server's registered sentence, adds a page port suffix, does not say the daemon is running, or the port cell is not ${firstPort} — confirm: ${confirmFlat.slice(0, 190)} port cell: "${portCell}"`)
    await shot('forget-confirm-refuses')
    // `lastAnswer` IS CLEARED HERE, and the first version of this step did not — so the
    // assertion below read the 200 from the START press three steps earlier and called it the
    // forget's answer. A stale instrument is worse than a missing one: it reported a number.
    lastAnswer = null
    await page.locator('[data-form="daemon-forget"] button', { hasText: 'confirm forget' }).click()
    await until(() => lastAnswer, 6000, 100)
  }
  const registeredAnswer = PAGE ? lastAnswer : post(daemonRoute((await rowOf(firstId))?.key ?? '', 'forget'))
  const registeredKey = (await rowOf(firstId))?.key ?? ''
  const stillHeld = coldRecord(registeredKey)
  settle('world', 'forget/refuses-while-the-recipe-is-registered',
    'forgetting a daemon whose recipe still registers it is REFUSED, and the record and its port survive',
    "the server's own HTTP answer, then the state file on disk read COLD by this process",
    registeredAnswer?.status === 400 && !!stillHeld?.port,
    `the server answered ${registeredAnswer?.status}: "${answerOf(registeredAnswer).slice(0, 120)}"; `
    + `the record on disk still holds port ${stillHeld?.port}`,
    `the forget was answered ${registeredAnswer?.status} (expected 400) and the state file holds `
    + `${stillHeld ? `port ${stillHeld.port}` : 'NOTHING for this key'} — a registered daemon must not be forgetable`)

  // =========================================================================
  // STEP 7 — THE OPERATOR DELETES THE RECIPE, and the row STAYS. This is the step the whole
  // part turns on: before E25.2 the row vanished here, taking the last place the port was
  // visible with it, and the port stayed reserved against every future daemon for ever
  // because `start()` counts every recorded port as taken. The one thing this flow takes
  // outside the page, and it is a `rm` of a file the page has just named.
  // =========================================================================
  const recipePath = join(firstDir, 'daemon.json')
  try { unlinkSync(recipePath) } catch (e) { note(`could not delete the recipe: ${String(e)}`) }
  const orphan = await until(async () => {
    const r = await rowOf(firstId)
    return r && r.registered === false ? r : undefined
  }, 4000, 200)
  settle('world', 'forget/the-row-survives-until-it-is-forgotten',
    'with its recipe deleted the daemon KEEPS ITS ROW, still holding the port — and says the recipe is gone',
    "the server's own GET /daemons, and the recipe file's absence on disk",
    !!orphan && orphan.port === firstPort && orphan.state === 'running',
    `daemon.json is gone from disk and the row still reads "${orphan?.state}" on port ${orphan?.port}, registered=${String(orphan?.registered)}`,
    `after deleting ${recipePath}, GET /daemons lists `
    + `${orphan ? `the row as "${orphan.state}" on port ${orphan.port}` : 'NO ROW AT ALL'} — `
    + `a port held by a record nothing on this screen shows is held against every future daemon for ever`)
  // AND THE PAGE CATCHES UP. The server's answer and the page's own render are two different
  // facts and E25.2 separates them for the first time: the operator un-registers a daemon by
  // deleting a file, and nothing the page sent tells it that happened. So the page has to
  // re-read while the operator watches, and this is where a driver that only polled the
  // server would have scored the page green on a row still offering `start` for a daemon the
  // server cannot start.
  if (PAGE) {
    // WAITED FOR THE VALUE, NOT FOR A TRUTHY ONE. `until` returns the first truthy answer,
    // and `data-registered="yes"` is truthy — so the first version of this returned
    // immediately with the answer it was waiting AGAINST and called it a capture.
    const caught = await until(async () => {
      const v = await daemonRow(firstId).getAttribute('data-registered').catch(() => null)
      return v === 'gone' ? v : undefined
    }, 20_000, 400)
    settle('render', 'page/the-row-says-its-recipe-is-gone',
      'the PAGE itself notices the row\'s recipe is gone — it does not wait for a navigation',
      'the page (supporting signal only — the server\'s own GET /daemons is what settles the claim above)',
      caught === 'gone',
      `the row carries data-registered="${String(caught)}"`,
      `the row still carries data-registered="yes" 20s after the recipe was deleted — the page is showing a daemon the server can no longer start`)
  } else {
    skip('page/the-row-says-its-recipe-is-gone', "the page itself notices the row's recipe is gone",
      'this pass drove no page; the clean pass settles the rendering')
  }
  await shot('recipe-gone-row-remains')

  // =========================================================================
  // STEP 8 — FORGET ON A RUNNING DAEMON WHOSE RECIPE IS GONE. Both refusals are gone except
  // one, so this is the refusal that stands alone: the process is alive, the record is the
  // only handle this server has on a pid it started, and deleting it orphans a process
  // nothing here can reach again. Settled by the process table — the process is what must
  // still be there — and by the state file read cold.
  // =========================================================================
  const orphanPid = orphan?.pid ?? null
  const runningAnswer = await act(firstId, 'forget')
  const heldRunning = coldRecord(orphan?.key ?? '')
  const procStillThere = processTable(orphanPid)
  settle('world', 'forget/refuses-a-running-daemon',
    'forgetting a daemon that is still RUNNING is refused, and the process is still reachable afterwards',
    "the server's own HTTP answer, the process table (ps -p), and the state file read COLD",
    runningAnswer?.status === 400 && procStillThere.alive && !!heldRunning?.pid,
    `the server answered ${runningAnswer?.status}: "${answerOf(runningAnswer).slice(0, 100)}"; `
    + `pid ${orphanPid} is still alive=${procStillThere.alive} and the record still holds pid ${heldRunning?.pid} on port ${heldRunning?.port}`,
    `the forget was answered ${runningAnswer?.status} (expected 400); the process is alive=${procStillThere.alive}; the record holds `
    + `${heldRunning ? `pid ${heldRunning.pid}` : 'NOTHING'} — forgetting a live daemon orphans a process nothing here can stop`)
  await shot('running-orphan-refused')

  // =========================================================================
  // STEP 9 — STOP, THEN FORGET. The stop works from the record alone, which is the only reason
  // this flow can reach a successful forget at all: a daemon with no recipe has no `start` to
  // fall back on and no `_recipe_for()` to name it by.
  // =========================================================================
  await act(firstId, 'stop')
  await until(async () => (processTable(orphanPid).alive === false ? true : undefined), SETTLE_MS, 150)
  await act(firstId, 'forget')
  const forgotten = await until(async () => ((await rowOf(firstId)) ? undefined : true), SETTLE_MS, 200)
  const coldAfterForget = stateFile()
  const keyGoneCold = !!orphan?.key && coldAfterForget ? !(orphan.key in (coldAfterForget.daemons ?? {})) : false
  settle('world', 'forget/the-record-is-gone-from-the-state-file',
    'forgetting it deleted the server\'s record — read cold from disk, not through the server that wrote it',
    'the state file on disk, read COLD by this process, plus the server\'s own GET /daemons',
    !!forgotten && keyGoneCold,
    `GET /daemons no longer lists ${firstId}; the state file on disk holds `
    + `${Object.keys(coldAfterForget?.daemons ?? {}).length} key(s), and ${orphan?.key} is ${keyGoneCold ? 'absent' : 'STILL THERE'}`,
    !orphan?.key
      // A VACAUOUS PASS IS THE FAILURE THIS GUARD EXISTS TO AVOID, so it is refused by name:
      // `'undefined' in daemons` is false, and an assertion that reads "absent" when it never
      // had a key to look for has reported a pass for a check that did not happen.
      ? 'this pass never saw the row it was meant to forget, so there was no key to look for'
      : `the list ${forgotten ? 'dropped the row' : 'still shows it'}, and the state file on disk ${keyGoneCold ? 'has no such key' : `STILL holds ${orphan.key}`} — a forgotten daemon that is still on disk holds its port for ever`)

  // =========================================================================
  // STEP 10 — THE PORT REALLY WENT BACK. This is the assertion the whole part exists for and
  // the one no earlier suite could state: a SECOND daemon, started after the forget, is handed
  // the SAME port. A stop produces a quiet socket too, so "is the port free" would pass on
  // both verbs; only a later allocator's choice distinguishes them.
  // =========================================================================
  await act(secondId, 'start')
  const second = await until(async () => {
    const r = await rowOf(secondId)
    const body = await daemonSays(r?.port)
    return body ? { row: r, body } : undefined
  }, SETTLE_MS, 200)
  const secondSock = socketTable(second?.row?.port)
  settle('world', 'forget/the-freed-port-goes-to-the-next-daemon',
    'the port the forgotten daemon held is the port the NEXT daemon was given',
    "the daemon's own HTTP body (bound_port), the socket table (lsof -sTCP:LISTEN), and the row the server itself returns",
    !!second && second.row?.port === firstPort && second.body?.bound_port === firstPort
      && secondSock.pids.includes(second.body.pid),
    `${firstId} held ${firstPort}; ${secondId} was allocated ${second?.row?.port} and is LISTENing on it as pid ${second?.body?.pid}`,
    `the forgotten daemon held port ${firstPort} and the next daemon was allocated `
    + `${second?.row?.port ?? 'nothing'} — a released port that nobody can be given is a port nobody can prove was released`)
  await shot('port-reused')

  // =========================================================================
  // STEP 11 — THE TWO LIFETIMES. `POST /projects/<key>/forget` is refused for a DECLARED row,
  // for ever, and it is a DIFFERENT verb: it moves the project, not the daemon, and it frees no
  // port. Both halves are read from the registry's own answer, and the page is asked to name
  // both — because an operator who reads "my project cannot be forgotten" as "my daemon cannot
  // be released" is the one who leaves the port held.
  // =========================================================================
  const firstKey = (await serverSays('/projects'))?.projects?.find((p) => p.path === firstDir)?.key
  const projectForget = firstKey ? post(`/projects/${encodeURIComponent(firstKey)}/forget`) : null
  const projectStillThere = (await serverSays('/projects'))?.projects?.some((p) => p.key === firstKey)
  const firstRowNow = await rowOf(firstId)
  settle('world', 'project/a-declared-rows-registry-row-cannot-be-forgotten',
    'the PROJECT row of a declared project cannot be forgotten — and forgetting the daemon did not unregister it',
    "the server's own POST /projects/<key>/forget and GET /projects, after the daemon was forgotten",
    projectForget !== null && projectForget.status === 400 && projectStillThere === true
      && firstRowNow === null,
    `POST /projects/…/forget answered ${projectForget?.status}; the project is still registered=${projectStillThere}; the daemon row is gone=${firstRowNow === null}`,
    `the project forget was answered ${projectForget?.status} (expected a refusal for a declared row); the project is still registered=${projectStillThere}`)
  if (PAGE) {
    // The DECLARED row read here is the SECOND project's, not the first: the first one's
    // daemon was just forgotten and its row is gone, which is correct and is why a locator
    // for it sat there for thirty seconds on the first run of this step.
    //
    // And the scan-only project's row is the POSITIVE half: its registry row is not declared,
    // so it CAN be forgotten. A block that only ever renders the refusal teaches the operator
    // that nothing can be, which is its own lie in the other direction.
    await openDetail(secondId)
    const declaredText = await detailText()
    await openDetail(scanId)
    const scannedText = await detailText()
    settle('render', 'project/the-page-names-both-lifetimes',
      'the row names BOTH lifetimes, on a row that can be forgotten and on one that cannot',
      'the page (supporting signal only)',
      /cannot be forgotten/i.test(declaredText) && /can be forgotten/i.test(scannedText)
        && /port/i.test(declaredText) && /port/i.test(scannedText),
      `the declared project reads "${declaredText.replace(/\s+/g, ' ').slice(0, 150)}…"; `
      + `the scanned one reads "${scannedText.replace(/\s+/g, ' ').slice(0, 110)}…"`,
      `the declared row's block reads "${declaredText.replace(/\s+/g, ' ').slice(0, 130)}" and the scanned one "${scannedText.replace(/\s+/g, ' ').slice(0, 90)}" — `
      + 'a page that only shows one of the two lifetimes teaches the wrong half of the claim')
    await shot('two-lifetimes')
  } else {
    skip('project/the-page-names-both-lifetimes', 'the row names both lifetimes',
      'this pass drove no page; the clean pass settles the rendering')
  }

  // =========================================================================
  // CLEANUP: the second daemon, and both declarations. Left running, the next pass inherits
  // a record and a port it did not create.
  // =========================================================================
  await act(secondId, 'stop')
  if (PAGE) {
    await page.locator('.ic-nav-item[data-domain="setup"]').click()
    await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })
    await page.locator('textarea[name="managed"]').fill('')
    await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
  } else {
    const digest = (await serverSays('/config'))?.digest
    postJSON('/config', { digest, set: { managed: [] } }, 'PATCH')
  }

  const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
  if (errors.length > 0) {
    settle('render', 'page/no-console-errors', 'the page reported no errors of its own',
      "the page's own console", false, '', errors.slice(0, 3).join(' | '))
  }
} catch (e) {
  settle('harness', 'driver/completed', 'the driver ran the whole flow', 'the driver itself', false, '',
    `threw: ${String(e).split('\n').slice(0, 3).join(' / ')}`)
} finally {
  try { writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n') } catch { /* the flow is the verdict */ }
}

console.log(`\n${pass} passed, ${fail} failed${skipped ? `, ${skipped} skipped (no page in this pass)` : ''}`
  + `${MUTATE ? `  — pass with the ${MUTATE} mutation applied to the server's copy of _shared/` : ''}`)
await bye(fail > 0 ? 1 : 0)
