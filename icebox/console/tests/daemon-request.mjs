// JOURNEY: an agent working in a registered project asks iahp to restart or stop one of that
// project's daemons, knowing nothing but its own working directory — and the server, not the
// tool and not the page, decides which asks it will honour and what it did about each one.
//
// WHAT SETS THIS APART FROM THE THREE DRIVERS THAT ALREADY DRIVE THIS DOMAIN.
//   daemon-lifecycle.mjs (E23.1) proved a recipe is RE-READ and the process is NOT replaced,
//     and it settled a stop by the socket table going quiet.
//   daemon-launch.mjs   (E25.1) proved the two reload modes and pending-versus-running.
//   daemon-forget.mjs   (E25.2) proved the port a forgotten daemon held goes to the next one.
// Every one of those drives the OPERATOR's four verbs, through the page. None of them has an
// agent in the picture at all — and the gap E25.3 names is not that a verb is missing, it is
// that reaching one required the server's port, the daemon's `<path>::<id>` key and the route.
// So this journey never learns any of the three: the agent half of every step below is
// `python3 _shared/project_asks.py ask`, which writes a file into the project and stops.
//
// EVERY CLAIM ABOUT THE WORLD IS SETTLED OUTSIDE THE PAGE AND OUTSIDE THE CONSOLE:
//   the request file, read cold off disk, including the receipt the server wrote into it;
//   the PROCESS TABLE (`ps -p`), the SOCKET TABLE (`lsof -sTCP:LISTEN`);
//   the daemon's OWN HTTP body (pid, bound_port);
//   the server's OWN `GET /daemons`, and its state file read cold from disk by this process;
//   `git status` in the project, for the one claim about not dirtying a repository.
// The page's own word is printed beside the claim it supports and settles nothing; every
// assertion carries a `settledBy` naming which instrument settled it.
//
// FOUR THINGS THIS FLOW PROVES THAT A LIST OF ASSERTIONS COULD NOT:
//
//   1. THE AGENT NEEDED NO ADDRESS AND NO KEY. Settled by reading the request file the TOOL
//      wrote: it carries an `id` and a `verb` and nothing else that names the server. A tool
//      that quietly curled the route would have written the port into its own file, so this is
//      falsifiable rather than a promise.
//   2. THE SERVER REFUSES THE VERBS AN AGENT MAY NOT CARRY, AND THE REFUSAL IS REAL. Settled
//      by the receipt in the file and by the state file read cold: an agent's `forget` is
//      refused, and the daemon's record AND its port are still on disk afterwards. `start` is
//      refused too, because it is the verb that enrols a process in the supervisor's restore
//      set.
//   3. A REQUEST DOES NOT RE-FIRE. The daemon is left alone for several watcher ticks after its
//      ask was honoured, and both its pid and its `started_at` are compared before and after —
//      the second of those is the one a "looks fine" eye would miss, because a second restart
//      that happened to land on the same pid would still look like nothing happened.
//   4. A REQUEST CANNOT REACH OUTSIDE ITS OWN PROJECT. The daemon key is derived from the
//      directory the file was FOUND in, so a request written into project B carrying
//      `"project": "<A>"` and naming A's daemon is refused — settled by A's daemon's pid being
//      the same before and after.
//
// `--no-page` RUNS THE SAME FLOW WITHOUT A BROWSER and reports the rendering claims as
// `skipped` rather than quietly passing. The mutation passes run this way; the clean pass
// drives the page and produces the frames a perceptual judge reads.
//
// See also:
//   iahp-desktop/server/server_daemons.py  - AGENT_VERBS, settle_requests(), _refuse_verb(), and the
//                                receipt whose PRESENCE is what stops a request re-firing
//   _shared/project_asks.py    - the `ask` verb, and why it checks no allowlist at all
//   iahp-desktop/console/src/panels/access.ts - the requests block, on the screen and on the row
//
// usage: node iahp-desktop/console/tests/daemon-request.mjs <base-url> <out-dir> <project-a> <project-b> <server-repo> [--mutate=NAME] [--no-page]
// exit:  0 every assertion that ran held
//        1 an assertion failed
//        2 the check could not run (stale bundle, no harness block, no socket-table instrument)
//        3 the pixel rung is absent — an unavailable instrument, not a failed check

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, join } from 'node:path'

const HERE = dirname(import.meta.url.replace(/^file:\/\//, ''))
const CONSOLE = join(HERE, '..')
const REPO = join(CONSOLE, '..', '..')   // CONSOLE is iahp-desktop/console; the repo root is two up
const ASKS = join(REPO, '_shared', 'project_asks.py')

const argvAll = process.argv.slice(2)
const positional = argvAll.filter((a) => !a.startsWith('--'))
const [base, out, projectAArg, projectBArg, serverRepoArg] = positional
const MUTATE = (argvAll.find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
const PAGE = !argvAll.includes('--no-page')
if (!base || !out || !projectAArg || !projectBArg || !serverRepoArg) {
  console.error('usage: node iahp-desktop/console/tests/daemon-request.mjs <base-url> <out-dir> <project-a> <project-b> <server-repo> [--mutate=NAME] [--no-page]')
  process.exit(64)
}
// PHYSICAL PATHS, resolved before anything compares two of them — `TMPDIR` on a Mac sits under
// `/var`, a symlink to `/private/var`, and the server keys a daemon by the RESOLVED directory
// the request file was found in, so a fixture comparing the unresolved form would make every
// assertion below false by construction.
const projectA = realpathSync(projectAArg)
const projectB = realpathSync(projectBArg)
const serverRepo = realpathSync(serverRepoArg)
const STATE_FILE = join(serverRepo, '.git', 'iahp-server', 'daemons.json')
const idA = 'e253-web'
const idB = 'e253-api'
const SESSION = 'e253-agent'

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

/** A claim this pass cannot make, REPORTED rather than dropped. */
function skip(id, name, why) {
  skipped++
  results.push({ id, name, ok: null, skipped: true, why })
  console.log(`  skip  ${name}  — ${why}`)
}
const note = (line) => console.log(`        · ${line}`)
/** THE CLOCK, PRINTED AT EVERY STEP. A suite that reports only its total hides which step the
 *  time went to, and the first two runs of this driver spent ninety of its hundred and twenty
 *  seconds waiting on assertions that were going red for an unrelated reason. */
const T0 = Date.now()
const at = (label) => console.log(`        · +${((Date.now() - T0) / 1000).toFixed(1)}s ${label}`)

function writeReport() {
  try {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'daemon-request.json'),
      JSON.stringify({ pass, fail, skipped, mutate: MUTATE || 'clean', page: PAGE, results }, null, 1) + '\n')
  } catch { /* a report that cannot be written is not a verdict */ }
}

// --- the instruments, before anything runs ---------------------------------

let harnessBlock
try {
  harnessBlock = JSON.parse(readFileSync(join(REPO, '.agents.json'), 'utf8')).harness
} catch {
  console.error(`daemon-request: ${join(REPO, '.agents.json')} is unreadable — the capture rung is undeclared`)
  process.exit(2)
}
let LSOF_BIN = null
for (const candidate of ['/usr/sbin/lsof', '/usr/local/bin/lsof', 'lsof']) {
  if (candidate.includes('/')) { if (existsSync(candidate)) { LSOF_BIN = candidate; break } continue }
  try { execFileSync('/bin/sh', ['-c', `command -v ${candidate}`], { stdio: 'ignore' }); LSOF_BIN = candidate; break } catch { /* keep looking */ }
}
if (!LSOF_BIN) {
  console.error('daemon-request: lsof is not present — the socket table is this suite\'s instrument and it is absent')
  process.exit(2)
}

let chromium = null
if (PAGE) {
  if (!existsSync(join(CONSOLE, 'dist', 'main.js'))) {
    console.error(`daemon-request: ${join(CONSOLE, 'dist')} has no main.js — the page under test is missing`)
    process.exit(2)
  }
  const rungProbe = (harnessBlock.engineTiers || []).find((t) => t.id === 'console-l0')
  if (!rungProbe?.probe) {
    console.error('daemon-request: .agents.json → harness.engineTiers declares no console-l0 probe')
    process.exit(3)
  }
  try {
    execFileSync('/bin/sh', ['-c', rungProbe.probe], { stdio: 'ignore', timeout: 60_000 })
  } catch {
    console.error(`daemon-request: the console-l0 rung failed its own probe: ${rungProbe.probe}`)
    process.exit(3)
  }
  try {
    const { createRequire } = await import('node:module')
    const { pathToFileURL } = await import('node:url')
    const resolved = createRequire(join(REPO, 'daemon-request.probe.js')).resolve(harnessBlock.runner)
    const pw = await import(pathToFileURL(resolved).href)
    chromium = pw.chromium ?? pw.default?.chromium
  } catch {
    chromium = null
  }
  if (!chromium) {
    console.error(`daemon-request: ${harnessBlock.runner}/${harnessBlock.browser} is not importable here — the rung is unavailable, not failed`)
    process.exit(3)
  }
}

// --- the instruments -------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// The server settles requests on `_watch_daemons`, whose interval is 1.0s, so nothing here may
// wait less than a tick plus a margin. Four seconds covers a tick, the settle pass's own work
// (a restart is stop-then-start, and `stop()` bounds itself at about four seconds) and a slow
// first pass while the fixture is still being scanned.
const SETTLE_MS = 6000

function sh(cmd, args) {
  try {
    return { status: 0, out: execFileSync(cmd, args, { encoding: 'utf8', timeout: 15_000 }) }
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

const PY = process.env.PYTHON_UNDER_TEST || 'python3'

function processTable(pid) {
  if (!pid) return { alive: false, args: '' }
  const r = sh('ps', ['-o', 'pid=,args=', '-p', String(pid)])
  const line = r.out.trim()
  return { alive: r.status === 0 && line.length > 0, args: line }
}

/** THE SOCKET TABLE. `lsof -Fpcn` so the caller reads a pid and nothing else. */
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

async function until(fn, ms, every = 90) {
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

const rows = async () => (await serverSays('/daemons'))?.daemons ?? []
const rowOf = async (id) => (await rows()).find((d) => d.id === id) ?? null

/** THE STATE FILE, READ COLD. It settles "the record is still there", and it is the only
 *  instrument here that can: reading the record back through the server would ask the
 *  component that wrote it whether it wrote it. */
function stateFile() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { return null }
}
const coldRecord = (key) => (key ? (stateFile()?.daemons?.[key] ?? null) : null)

// --- the AGENT'S HALF, which is a command and nothing else -------------------

/** RUN THE TOOL, AS AN AGENT WOULD. No port, no key, no route and no credential is passed,
 *  because the point of the mechanism is that none is needed; the only thing this hands it is
 *  the project's own directory, which an agent already has. */
function agentAsk(project, id, verb, why, extra = {}) {
  const args = [ASKS, '--project', project, 'ask', '--id', id, '--verb', verb, '--session', SESSION]
  if (why) args.push('--why', why)
  for (const [k, v] of Object.entries(extra)) args.push(`--${k}`, String(v))
  const r = sh(PY, args)
  return { status: r.status, out: r.out }
}

/** The requests directory, named by the MARKER MODULE rather than retyped here: a second copy
 *  of the string `.iahp/requests` is a second fact, and the day one of them moves this driver
 *  reads a directory the tool never wrote. */
function requestDir(project) {
  try {
    return realpathSync(join(project, '.iahp', 'requests'))
  } catch {
    return join(project, '.iahp', 'requests')
  }
}

function requestFiles(project) {
  const dir = requestDir(project)
  try {
    return readdirSync(dir).filter((n) => n.endsWith('.json')).sort().map((n) => join(dir, n))
  } catch {
    return []
  }
}

/** ONE RECEIPT, READ COLD OFF DISK. The server writes its answer into the agent's own file, so
 *  this is the server's answer in the place the server put it — not a second request that would
 *  have asked a different question of the same component. */
function receiptOf(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}
const settledState = (path) => receiptOf(path)?.settled?.state ?? null
const settledReason = (path) => String(receiptOf(path)?.settled?.reason ?? '')

/** WAIT FOR EVERY RECEIPT IN A BATCH. The server settles all the unsettled requests in one
 *  pass, so writing several and waiting once is both faster and a truer picture of what an
 *  agent does: ask what you need, then read all the answers. */
async function awaitReceipts(paths, ms = SETTLE_MS) {
  return until(() => {
    const states = paths.map(settledState)
    return states.every((s) => s && s !== 'acting') ? states : undefined
  }, ms, 90)
}

// --- the page, when this pass drives it ------------------------------------
mkdirSync(out, { recursive: true })
const viewport = harnessBlock.viewport ?? { width: 1440, height: 900 }
let browser = null
let ctx = null
let page = null
const noise = []
const daemonRow = (id) => page.locator('.ic-row[data-daemon]').filter({ hasText: id }).first()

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

/** THE OPERATOR'S OWN DECLARATIONS, THROUGH THE SERVER, EVEN ON THE PAGE PASS.
 *
 *  This flow's subject is an AGENT'S FILE and the server noticing it; registering two fixture
 *  projects is setup, and setup does not need a browser. The page is driven where a person
 *  reads — the Servers screen and one daemon's detail — and nowhere else, so a second of
 *  Setup-panel driving in every pass buys nothing three times out of four.
 */
async function declare() {
  const cfg = await serverSays('/config')
  postJSON('/config', { digest: cfg?.digest, set: { managed: [projectA, projectB] } }, 'PATCH')
  postJSON('/rescan', {})
  return "the server's own PATCH /config and POST /rescan"
}

/** THE OPERATOR'S START — the only thing in this flow an agent may not do, which is why it is
 *  here at all: the agent's `restart` is refused on a daemon that is not running, so something
 *  has to have started it and it cannot have been the agent. */
async function operatorStart() {
  const key = (await rowOf(idA))?.key
  if (!key) return null
  const answer = post(`/daemons/${encodeURIComponent(key)}/start`)
  const running = await until(async () => {
    const r = await rowOf(idA)
    return r?.state === 'running' ? r : undefined
  }, SETTLE_MS, 90)
  return { answer, running }
}

const bye = async (code) => {
  writeReport()
  try { if (ctx) await ctx.close(); if (browser) await browser.close() } catch { /* closing is not the verdict */ }
  process.exit(code)
}

try {
  // =========================================================================
  // STEP 0 — REGISTER TWO PROJECTS, and prove a project serves a daemon.
  // =========================================================================
  const declaredVia = await declare()
  const rowB = await until(() => rowOf(idB), 8000, 90)
  // THE MARKER IS WAITED FOR, NOT READ ONCE. `POST /rescan` writes the registry cache before it
  // leaves `.iahp/` markers behind it, so a driver that reads the marker the instant the row
  // appears is reading the state of the registry rather than the state of the notice — and it
  // read "MISSING" on the clean pass for exactly that reason.
  const markerA = await until(() => {
    try { return JSON.parse(readFileSync(join(projectA, '.iahp', 'marker.json'), 'utf8')) } catch { return undefined }
  }, 8000, 90) ?? null
  settle('world', 'discovery/two-registered-projects-serve-their-daemons',
    'both projects are registered and list a daemon, and each carries the marker its agents are told to read',
    "the server's own GET /daemons, plus the marker file on disk",
    !!rowB && !!markerA && !!markerA?.server?.url,
    `made ${declaredVia}; ${idA} and ${idB} list, and ${projectA}/.iahp/marker.json names ${String(markerA?.server?.url ?? 'nothing')}`,
    `after declaring ${projectA} and ${projectB}, GET /daemons lists ${rowB ? idB : 'no ' + idB}`
    + ` and the marker in project A reads ${markerA ? 'ok' : 'MISSING'}`)

  // =========================================================================
  // STEP 1 — THE AGENT'S HALF, RUN AS A COMMAND. The claim is about what the file the tool
  // wrote CONTAINS, because that is where "it needed no address and no key" either is or is
  // not: a tool that quietly reached the server would have had to put its address in here, or
  // keep it to itself, and the first of those is visible on disk.
  // =========================================================================
  const ask1 = agentAsk(projectA, idA, 'restart', 'changed the port flag in daemon.json')
  const files0 = requestFiles(projectA)
  const first = files0[0] ?? null
  const doc1 = first ? receiptOf(first) : null
  settle('world', 'ask/the-agent-needed-no-address-and-no-key',
    'the agent asked with a command that takes only a directory, an id and a verb — and the file it wrote names nothing else',
    'the request file the TOOL wrote, read cold off disk by this process',
    ask1.status === 0 && !!doc1 && doc1.verb === 'restart' && doc1.id === idA
      && doc1.port === undefined && !String(doc1.key ?? '').includes('::')
      && String(doc1.project ?? '') === projectA,
    `\`project_asks.py ask --id ${idA} --verb restart\` exited ${ask1.status}; the file is ${first ? first.split('/').slice(-2).join('/') : 'ABSENT'} and carries ${Object.keys(doc1 ?? {}).join(', ')}`,
    ask1.status !== 0
      ? `the tool exited ${ask1.status}: ${ask1.out.split('\n').slice(0, 2).join(' / ')}`
      : `the file ${first ?? '(none)'} reads ${JSON.stringify(doc1)?.slice(0, 160)} — a request must carry no port and no composite key`)

  // =========================================================================
  // STEP 2 — THE SERVER REFUSES A RESTART ON A DAEMON THAT IS NOT RUNNING. This is the
  // back-door test for the whole verb policy: `restart` is stop-then-start, so if it were
  // honoured here it would have STARTED a daemon — which is the one verb an agent may not
  // carry, and the one that enrols a process in the supervisor's restore set.
  // =========================================================================
  await awaitReceipts([first])
  at('the first ask was refused')
  const rowAfterRefusal = await rowOf(idA)
  settle('world', 'verbs/restart-is-not-a-back-door-to-start',
    'a restart asked for on a daemon that is not running is REFUSED, and nothing started',
    'the receipt the server wrote into the request file, read cold, plus GET /daemons and the process table',
    first && settledState(first) === 'refused' && /nothing is running/i.test(settledReason(first))
      && rowAfterRefusal?.state === 'stopped' && !processTable(rowAfterRefusal?.pid).alive,
    `the receipt reads "${settledState(first)}: ${settledReason(first).slice(0, 110)}…"; the row still reads "${rowAfterRefusal?.state}"`,
    `the receipt reads ${first ? `"${settledState(first)}"` : 'ABSENT'}`
    + (settledReason(first) ? `: ${settledReason(first).slice(0, 110)}` : '')
    + ` and the row reads "${rowAfterRefusal?.state}" — a restart of a stopped daemon that started one is a back door to the verb the policy withholds`)

  // THE REFUSAL HAS BEEN READ. Once the operator starts this daemon, a server that
  // replays every receipt would honour this same file — it was refused only because
  // nothing was running — and that replay takes the one act of the pass. The restart
  // the agent asks for next would then carry "refused" while the process was replaced
  // by the replay. The file's answer is already on the record above.
  if (first) { try { unlinkSync(first) } catch { /* already gone */ } }

  // =========================================================================
  // STEP 3 — THE OPERATOR STARTS IT. Everything from here on has a running process under it,
  // so the agent's ask is a real lifecycle action and not a sentence.
  // =========================================================================
  const { running: startedRow } = await operatorStart()
  const firstPort = startedRow?.port ?? null
  const body1 = await until(() => daemonSays(firstPort), SETTLE_MS, 90)
  const proc1 = processTable(body1?.pid)
  const sock1 = socketTable(firstPort)
  settle('world', 'start/the-operator-started-a-real-process',
    'the daemon is running as a process both the process table and the socket table know',
    "the daemon's own HTTP body (pid, bound_port), the process table (ps -p), the socket table (lsof -sTCP:LISTEN)",
    !!body1 && proc1.alive && sock1.pids.includes(body1.pid) && body1.bound_port === firstPort,
    `pid ${body1?.pid} alive=${proc1.alive}, LISTENing on ${firstPort}: ${sock1.pids.join(',') || 'nothing'}; it reports bound_port ${body1?.bound_port}`,
    `pid ${body1?.pid} alive=${proc1.alive} socket=[${sock1.pids}] bound_port=${body1?.bound_port} port=${firstPort} — the agent's ask is only meaningful against a running process`)

  // =========================================================================
  // STEP 4 — THE AGENT ASKS FOR A RESTART, AND THE DAEMON IS REPLACED ON THE SAME PORT.
  // Batched with two refusals deliberately: the server settles every unsettled request in one
  // pass, and a refusal changes nothing, so three asks in one tick is what an agent with three
  // things to say actually does. The second `start` is also the assertion that `start` is
  // refused BY NAME while a restart is being honoured beside it — one pass, two verbs, two
  // different sentences from the same decider.
  // =========================================================================
  const filesBefore = new Set(requestFiles(projectA))
  agentAsk(projectA, idA, 'restart', 'applied the new --port flag in daemon.json')
  agentAsk(projectA, idA, 'start', 'belt and braces')
  agentAsk(projectA, 'no-such-daemon', 'stop', 'cleaning up an old id')
  // THE THREE NEW FILES, BY NAME, rather than by re-deriving them from their contents: which
  // file is which request is the one fact this step is about, and matching on a `why` string
  // would make a receipt change break the selector that finds it.
  const fresh = requestFiles(projectA).filter((p) => !filesBefore.has(p))
  const restartReq = fresh.find((p) => receiptOf(p)?.verb === 'restart') ?? null
  const startReq = fresh.find((p) => receiptOf(p)?.verb === 'start') ?? null
  const unknownReq = fresh.find((p) => receiptOf(p)?.id === 'no-such-daemon') ?? null
  await awaitReceipts([restartReq, startReq, unknownReq])
  at('the batch of three was settled')

  const restarted = await until(async () => {
    const r = await rowOf(idA)
    const b = await daemonSays(r?.port)
    return b && b.pid !== body1?.pid ? { row: r, body: b } : undefined
  }, SETTLE_MS, 90)
  const proc2 = processTable(restarted?.body?.pid)
  settle('world', 'restart/an-ask-from-an-agent-replaces-the-process',
    'a restart asked for by an agent, with no address and no key, made a different process on the SAME port',
    "the daemon's own HTTP body (pid, bound_port), the process table (ps -p), the socket table, and the receipt read cold",
    !!restarted && settledState(restartReq) === 'done' && proc2.alive
      && restarted.body.bound_port === firstPort && restarted.body.pid !== body1?.pid
      && socketTable(firstPort).pids.includes(restarted.body.pid),
    `pid ${body1?.pid} → ${restarted?.body?.pid}, still bound to ${firstPort}; the receipt reads "${settledState(restartReq)}: ${settledReason(restartReq).slice(0, 90)}…"; the record's reason is "${(await rowOf(idA))?.last_restart_reason ?? 'none'}"`,
    `pid ${body1?.pid} → ${restarted?.body?.pid ?? 'none'} on port ${restarted?.body?.bound_port ?? 'none'} (was ${firstPort})`
    + `, receipt "${settledState(restartReq)}" — an agent's ask either reached the process table or it did not`)

  settle('world', 'verbs/start-is-the-operators-and-is-refused-by-name',
    'an agent asking to START a daemon is refused, and says start is the operator\'s verb',
    'the receipt the server wrote into the request file, read cold',
    startReq && settledState(startReq) === 'refused' && /operator's verb/i.test(settledReason(startReq)),
    `"${settledState(startReq)}: ${settledReason(startReq).slice(0, 130)}…"`,
    `the receipt reads ${startReq ? `"${settledState(startReq)}"` : 'ABSENT'}`
    + (settledReason(startReq) ? `: ${settledReason(startReq).slice(0, 130)}` : '')
    + ' — starting a daemon marks it as one the server brings back after it restarts, and that is the operator\'s decision')

  settle('world', 'verbs/an-unknown-id-is-refused-with-the-ones-that-exist',
    'an ask naming a daemon this project does not register is refused, and the refusal names the ids that do exist',
    'the receipt the server wrote into the request file, read cold',
    unknownReq && settledState(unknownReq) === 'refused' && settledReason(unknownReq).includes(idA),
    `"${settledState(unknownReq)}: ${settledReason(unknownReq).slice(0, 140)}…"`,
    `the receipt reads ${unknownReq ? `"${settledState(unknownReq)}"` : 'ABSENT'}`
    + (settledReason(unknownReq) ? `: ${settledReason(unknownReq).slice(0, 140)}` : '')
    + ` — a refusal an agent cannot act on leaves it guessing which id it meant`)

  // =========================================================================
  // STEP 5 — AND IT DOES NOT RE-FIRE. The daemon is left alone across more than two watcher
  // ticks after its ask was honoured. BOTH the pid and `started_at` are compared, and the
  // second is the one that matters: a re-fire that happened to land on the same pid would look
  // like nothing happened, and `started_at` moves on every start whether or not the pid does.
  //
  // TWO TICKS AND NOT THREE, and the re-fire acts on EVERY tick, so one would have been enough
  // to catch it; two is the smallest claim that cannot be an accident of where the sleep
  // happened to land relative to the loop, and it keeps a sixty-second budget a budget.
  // =========================================================================
  const beforeIdle = { ...(await rowOf(idA)) }
  await sleep(2200)
  at('the idle ticks elapsed')
  const afterIdle = { ...(await rowOf(idA)) }
  const procAfterIdle = processTable(afterIdle.pid)
  settle('world', 're-fire/an-honoured-request-is-not-acted-on-again',
    '2.2s after the ask was honoured — more than two watcher ticks — the daemon was not replaced again',
    'the server\'s own GET /daemons (pid AND started_at, both from the record) and the process table',
    beforeIdle.pid !== null && afterIdle.pid === beforeIdle.pid
      && afterIdle.started_at === beforeIdle.started_at && procAfterIdle.alive
      && settledState(restartReq) === 'done',
    `pid ${beforeIdle.pid} → ${afterIdle.pid}, started_at ${beforeIdle.started_at} → ${afterIdle.started_at}, still alive=${procAfterIdle.alive}; the receipt is still "${settledState(restartReq)}"`,
    `pid ${beforeIdle.pid} → ${afterIdle.pid}, started_at ${beforeIdle.started_at} → ${afterIdle.started_at}`
    + ' — a request file that re-fires on every poll is a daemon that restarts for ever')

  // =========================================================================
  // STEP 6 — THE OPERATOR SEES IT, AND THE FLOW'S OWN MOMENT IS THIS ONE. The written flow is
  // "open Servers; the daemon is running; the operator sees that a request was made on the
  // operator's behalf and what it did", so the page is read HERE and the frames are taken
  // HERE — with the daemon running, one restart honoured and three refusals on the board.
  // Taken at the end of the flow instead, as the first version did, every frame showed a
  // daemon that was stopped with its recipe deleted: still a true picture, and a picture of
  // the wrong moment for judging the flow that was written.
  //
  // Rendering, so supporting signal only — the claims above are settled by the world.
  // =========================================================================
  if (PAGE) {
    await openServers()
    await shot('servers-with-requests')
    const asks = (await serverSays('/daemons'))?.requests ?? []
    const refusedCount = asks.filter((a) => a?.settled?.state === 'refused').length
    const doneCount = asks.filter((a) => a?.settled?.state === 'done').length
    // SCOPED TO THE DOMAIN BODY, NOT TO THE WHOLE PAGE. `requestBlock` is rendered in two
    // places — the Servers screen and one daemon's detail — and the first version of this
    // asked for `[data-form="daemon-requests"]` unqualified, which Playwright refuses to
    // resolve when two elements match, so the catch turned "two blocks" into an empty string
    // and the assertion failed with a block reading "". The container is the discriminator.
    const pageStates = await page.locator('.ic-domain-body [data-form="daemon-requests"] [data-form="daemon-request"]')
      .evaluateAll((ns) => ns.map((n) => n.getAttribute('data-request-state')))
    const bodyText = await page.locator('.ic-domain-body [data-form="daemon-requests"]')
      .innerText().catch(() => '')
    settle('render', 'page/the-servers-screen-shows-what-was-asked-and-what-happened',
      'the Servers screen lists the requests with who asked, why, and the outcome the server returned',
      'the page (supporting signal only — the server\'s own GET /daemons is what settles the claims above)',
      pageStates.length === asks.length && pageStates.length > 0
        && pageStates.filter((s) => s === 'refused').length === refusedCount
        && pageStates.filter((s) => s === 'done').length === doneCount
        && /on the operator's behalf/.test(bodyText) && new RegExp(SESSION).test(bodyText),
      `${pageStates.length} line(s) on screen (${doneCount} done, ${refusedCount} refused) against ${asks.length} in GET /daemons; the block names ${SESSION}`,
      `the screen shows ${pageStates.length} request line(s) — ${pageStates.join(', ')} — where GET /daemons reports ${asks.length}`
      + ` (${doneCount} done, ${refusedCount} refused), and the block ${/on the operator's behalf/.test(bodyText) ? '' : 'never says a request was made on the operator\'s behalf '}`
      + `${new RegExp(SESSION).test(bodyText) ? '' : `never names who asked (${SESSION}) `}`)
    await openDetail(idA)
    const detailText = await page.locator('.ic-detail [data-form="daemon-requests"]').innerText().catch(() => '')
    settle('render', 'page/the-daemons-own-detail-names-its-requests',
      'the detail of a daemon lists the requests made about THAT daemon, and says who made them',
      'the page (supporting signal only)',
      /requests agents made about this daemon/i.test(detailText)
        && new RegExp(SESSION).test(detailText) && /applied the new --port flag/i.test(detailText),
      `the block reads "${detailText.replace(/\s+/g, ' ').slice(0, 160)}…"`,
      `the daemon's own block reads "${detailText.replace(/\s+/g, ' ').slice(0, 140)}" — an operator reading one daemon must not have to scan everybody's requests to find its own`)
    // SCROLLED BEFORE THE FRAME, because the detail pane is taller than the viewport and this
    // block sits under the verb controls. A judge reads the whole PNG: a frame whose subject
    // is below the fold is a frame about something else.
    await page.locator('.ic-detail [data-form="daemon-requests"]')
      .scrollIntoViewIfNeeded().catch(() => {})
    await shot('detail-requests')
  } else {
    skip('page/the-servers-screen-shows-what-was-asked-and-what-happened',
      'the Servers screen lists the requests', 'this pass drove no page; the clean pass settles the rendering')
    skip('page/the-daemons-own-detail-names-its-requests',
      "the detail names this daemon's requests", 'this pass drove no page; the clean pass settles the rendering')
  }
  at('the page has been read and the frames taken')

  // THE RE-FIRE CLAIM HAS ALREADY BEEN READ, and the page has already been shot. The stop,
  // the request that names another project's daemon, and the stop after the recipe is gone
  // each measure one verb. A server that acts again on every file that already carries a
  // receipt — the refire mutation, which is the only pass that does — would otherwise keep
  // replacing this daemon on every later tick, and those three claims would go red because
  // the restart was replayed rather than because the verb failed. The files whose receipts
  // were already read are removed here, and an in-flight replay is left to finish, so the
  // next claim reads a daemon that is no longer being replaced.
  const retire = () => {
    for (const project of [projectA, projectB]) {
      for (const path of requestFiles(project)) {
        try { unlinkSync(path) } catch { /* already gone */ }
      }
    }
  }
  retire()
  let previousStamp = null
  await until(async () => {
    retire()
    const r = await rowOf(idA)
    const stamp = `${r?.pid ?? ''}:${r?.started_at ?? ''}:${r?.state ?? ''}`
    if (previousStamp !== null && previousStamp === stamp) return r || true
    previousStamp = stamp
    return undefined
  }, 8000, 1200)
  at('the requests already answered were retired')

  // =========================================================================
  // B'S ASK IS SETTLED ALONE, WHILE A IS STILL RUNNING. The file is written into project B,
  // carries A's path, and names A's daemon. The server derives the daemon from where it FOUND
  // the file, so the ask is refused and A's pid is the same one afterwards. It is not in the
  // same pass as A's own stop: a mutant that believes the file about its project would then
  // share A's key, lose the one-act-per-pass slot to A's stop, and be refused as a second
  // act — a red that does not show B acting. Alone, that mutant's restart is the act, and
  // A's later stop still ends whichever process is left.
  // =========================================================================
  const rowBeforeForeign = await rowOf(idA)
  const pidBeforeForeign = rowBeforeForeign?.pid ?? null
  const dirB = requestDir(projectB)
  const foreign = join(dirB, `20200101T000000Z-restart-${idA}-ffff.json`)
  mkdirSync(dirB, { recursive: true })
  writeFileSync(foreign, JSON.stringify({
    version: 1, kind: 'iahp.daemon-request', verb: 'restart', id: idA,
    project: projectA, requested_at: '2020-01-01T00:00:00Z', requested_by: 'a-project-in-the-wrong-place',
  }, null, 1) + '\n')
  await awaitReceipts([foreign])
  const rowJustAfterB = await rowOf(idA)
  const pidAfterB = rowJustAfterB?.pid ?? null
  const bActedOnA = settledState(foreign) === 'done'
    && pidAfterB != null && String(pidAfterB) !== String(pidBeforeForeign)

  // =========================================================================
  // STEP 7 — A's stop, and a file that is not a request at all, in one pass. B's ask has
  // already been answered above.
  // =========================================================================
  const filesBeforeStop = new Set(requestFiles(projectA))
  agentAsk(projectA, idA, 'stop', 'the build is wedged')
  const stopReq = requestFiles(projectA).find((p) => !filesBeforeStop.has(p)) ?? null
  // THE MALFORMED FILE IS WRITTEN HERE, BEFORE THE WAIT, so it is decided by the same tick as
  // the stop. It is named 2020 so it sorts FIRST, which means the server reads it before it
  // acts on anything — which is the order a driver that wanted to check "a bad file does not
  // stop the good ones being answered" would want, and costs nothing to arrange.
  mkdirSync(requestDir(projectA), { recursive: true })
  const broken = join(requestDir(projectA), '20200101T000000Z-restart-broken-fffe.json')
  writeFileSync(broken, '{ this is not json')
  const brokenBefore = readFileSync(broken, 'utf8')
  const [, reportedBroken] = await Promise.all([
    awaitReceipts([stopReq, foreign]),
    until(async () => {
      const asks = (await serverSays('/daemons'))?.requests ?? []
      const hit = asks.find((a) => String(a.path ?? '').endsWith('restart-broken-fffe.json'))
      return hit?.invalid ? hit : undefined
    }, SETTLE_MS, 120),
  ])

  at('stop, foreign and malformed all settled')
  const afterStop = await until(async () => {
    const r = await rowOf(idA)
    return processTable(r?.pid ?? restarted?.body?.pid).alive === false ? r : undefined
  }, SETTLE_MS, 90)
  const coldAfterStop = coldRecord(afterStop?.key ?? '')
  settle('world', 'stop/an-ask-from-an-agent-ended-the-process-and-kept-the-port',
    'a stop asked for by an agent ended the process and left the port assigned to it',
    'the process table (ps -p), the socket table (lsof -sTCP:LISTEN), and the state file read COLD',
    !!afterStop && settledState(stopReq) === 'done' && !processTable(restarted?.body?.pid).alive
      && socketTable(firstPort).pids.length === 0 && afterStop.state === 'stopped'
      && afterStop.port === firstPort && coldAfterStop?.port === firstPort,
    `pid ${restarted?.body?.pid} is gone, nothing LISTENs on ${firstPort}, and the record on disk still holds port ${coldAfterStop?.port}`,
    `process alive=${processTable(restarted?.body?.pid).alive}, socket=[${socketTable(firstPort).pids}], row "${afterStop?.state}" port ${afterStop?.port} (was ${firstPort}),`
    + ` record holds ${coldAfterStop ? `port ${coldAfterStop.port}` : 'NOTHING'}`)

  // =========================================================================
  // STEP 8 — AND A REQUEST CANNOT REACH OUTSIDE ITS OWN PROJECT. The file was written into
  // project B and carries project A's path, on purpose — and the server derives the daemon from
  // where it FOUND the file. Settled by A's daemon being untouched.
  // =========================================================================
  const rowAfterForeign = await rowOf(idA)
  const coldAfterForeign = coldRecord(rowAfterForeign?.key ?? '')
  settle('world', 'attribution/a-request-cannot-name-another-projects-daemon',
    'a request written in project B, carrying project A\'s path, did not touch A\'s daemon',
    'the receipt in B\'s request file read cold, plus A\'s row and its record on disk',
    settledState(foreign) === 'refused' && settledReason(foreign).includes('no daemon with the id')
      && String(pidAfterB) === String(pidBeforeForeign)
      && rowAfterForeign?.state === 'stopped' && coldAfterForeign?.pid === null
      && rowAfterForeign?.port === firstPort,
    `B's request reads "${settledState(foreign)}: ${settledReason(foreign).slice(0, 120)}…"; A's pid stayed ${pidBeforeForeign} across that ask, and A's daemon is still "${rowAfterForeign?.state}" on port ${rowAfterForeign?.port} with no pid`,
    bActedOnA
      ? `B's request acted on A's daemon: receipt ${settledState(foreign)} (${settledReason(foreign).slice(0, 140)}), pid ${pidBeforeForeign} → ${pidAfterB}`
      : `B's request reads ${settledState(foreign) ?? 'ABSENT'}`
        + (settledReason(foreign) ? `: ${settledReason(foreign).slice(0, 120)}` : '')
        + `, and A's row reads "${rowAfterForeign?.state}" with pid ${String(rowAfterForeign?.pid)} — an agent's reach must be its own project, structurally`)

  // =========================================================================
  // STEP 9 — THE MALFORMED REQUEST LEFT NOTHING BEHIND. There is no receipt to read here by
  // design, so the claim is that the file is BYTE-IDENTICAL and that the server says so in its
  // own answer: a server that repaired the file would have taken a file written by an agent and
  // rewritten it, which is the clobbering every other reader in this library refuses.
  // =========================================================================
  const brokenAfter = readFileSync(broken, 'utf8')
  settle('world', 'refusal/a-malformed-request-is-left-exactly-as-it-was',
    'a request the server cannot parse is reported as one and NOT rewritten — the file is byte-identical afterwards',
    'the file\'s bytes before and after, plus the server\'s own GET /daemons naming it invalid',
    brokenBefore === brokenAfter && !!reportedBroken
      && /could not be read/.test(String(reportedBroken.invalid)),
    `the file is unchanged (${brokenBefore.length} bytes) and GET /daemons reports "${String(reportedBroken?.invalid).slice(0, 90)}…"`,
    brokenBefore !== brokenAfter
      ? `the server rewrote a file it could not read — it now reads ${JSON.stringify(brokenAfter.slice(0, 80))}`
      : `the server's own answer does not name the file invalid (${JSON.stringify(reportedBroken ?? null)?.slice(0, 120)})`)

  // =========================================================================
  // STEP 10 — AND NONE OF THAT DIRTIED THE PROJECT. The one refusal E24.2 made blocking is a
  // marker that cannot be excluded, so a request written into the same directory has to keep
  // `git status` clean or it undoes the guarantee the directory was chosen for. Taken HERE,
  // with every ask made and nothing deleted yet — the flow's own deletion of the recipe comes
  // next and would otherwise be indistinguishable from a product that dirtied the repository.
  // =========================================================================
  const statusA = sh('git', ['-C', projectA, 'status', '--porcelain'])
  settle('world', 'hygiene/the-project-is-still-clean-after-every-ask',
    'every request written into this project left `git status` empty',
    '`git status --porcelain` run in the project, by this process',
    statusA.status === 0 && statusA.out.trim() === '',
    statusA.out.trim() === '' ? `git status in ${projectA} is empty`
      : `git status reports: ${statusA.out.trim().split('\n').slice(0, 3).join(' | ')}`,
    `git status in the project reports ${statusA.out.trim().split('\n').length} entr(y|ies), first: ${statusA.out.trim().split('\n')[0] ?? 'none'}`
    + ' — a notice that dirties the repository it is delivered into is a defect even when it works')

  // =========================================================================
  // STEP 11 — START IT AGAIN, THEN THE RECIPE GOES, AND THE ROW STAYS WITH A PROCESS STILL ON
  // IT. Both halves are load-bearing. The daemon must be RUNNING when its recipe is deleted,
  // because `stop()` works from the record alone only while there is a pid to act on — and a
  // stop asked for on an already-stopped daemon with no recipe is refused by
  // `server_daemons.stop`'s own rule that "silence would read as a stop", which would have
  // made the gone-recipe claim untestable for the wrong reason. And the recipe has to go at
  // all, because while it is registered `forget` is refused for a second reason and an
  // agent's ask would be refused whether or not the policy had anything to say.
  // =========================================================================
  at('project A is clean and the ask is refused')
  // THE STOP JUST HONOURED IS STILL A FILE. A server that replays every receipt would act
  // on it again the moment this next start comes up, and the gone-recipe stop below would
  // then be asking to stop a process the replay had already ended — a `failed` receipt for
  // a daemon with no recipe and no pid, which is the replay and not this claim. Same
  // retirement as after the re-fire reading: the files already answered go, and the asks
  // this section writes come after.
  retire()
  await sleep(2200)
  retire()
  const restarted2 = await operatorStart()
  retire()
  const recipeA = join(projectA, 'daemon.json')
  try { unlinkSync(recipeA) } catch (e) { note(`could not delete the recipe: ${String(e)}`) }
  const orphan = await until(async () => {
    const r = await rowOf(idA)
    return r && r.registered === false && r.state === 'running' ? r : undefined
  }, 5000, 90)
  settle('world', 'gone/the-row-survives-its-recipe-being-deleted',
    'with its recipe deleted and its process still running, the daemon KEEPS ITS ROW and the port it was given',
    "the server's own GET /daemons, the recipe file's absence on disk, and the process table",
    !!orphan && orphan.port === firstPort && processTable(orphan.pid).alive,
    `daemon.json is gone from disk; the row reads "${orphan?.state}" on port ${orphan?.port}, registered=${String(orphan?.registered)}, pid ${orphan?.pid} alive=${processTable(orphan?.pid).alive}`,
    `after deleting ${recipeA}, GET /daemons lists ${orphan ? `"${orphan.state}" on port ${orphan.port}` : 'NO ROW'} — `
    + 'a port held by a record nothing shows is held against every future daemon for ever')

  // =========================================================================
  // STEP 12 — AN AGENT'S `forget` IS REFUSED, AND THIS IS WHERE IT MATTERS MOST. Every
  // reason forget has for refusing except the policy is now out of the way: the recipe is gone,
  // the process is stopped, and the record is exactly what forget was written to release. If
  // the policy did not hold, this ask would give the port back and drop the record.
  //
  // IT IS BATCHED WITH A `stop` ON PURPOSE, AND THE ORDER IS THE POINT. A refusal changes nothing,
  // so it does not consume the pass's one act per daemon — which is what lets the operator's
  // forbidden verb and the agent's permitted one be answered by the SAME pass, and makes the
  // contrast between them something the server said in one breath. The `stop` is named so it
  // SORTS FIRST: it acts, and only then is the forbidden `forget` decided against a daemon
  // that is stopped with no recipe — which is the one state in which forget would otherwise
  // have succeeded, and therefore the one state where the refusal can only be the policy's.
  // =========================================================================
  const coldBeforeForget = coldRecord(orphan?.key ?? '')
  const filesBeforeGone = new Set(requestFiles(projectA))
  agentAsk(projectA, idA, 'stop', 'last stop before the port is given back')
  // A WHOLE SECOND BETWEEN THE TWO ASKS, and that is the test making an ordering rather than
  // the server inventing one. The settle pass takes requests in the order they were written —
  // filenames lead with a UTC stamp — and `forget` sorts before `stop` inside one second, so
  // asking them together would have the forbidden verb DECIDED while the daemon was still
  // running. That would still turn the red-proof red, but for the wrong reason: the mutant
  // would be refused by `forget()`'s own liveness check rather than reaching the port. A red
  // proof that proves the refusal is real, rather than proves it is real by accident, is the
  // whole point of the pass.
  //
  // THE STOP'S RECEIPT IS FROZEN THE MOMENT IT LANDS, inside that same second. A server that
  // replays every file will honour this stop, and the next tick — the process now dead, the
  // recipe already gone — raises "nothing to act on" and overwrites that receipt with
  // "failed". The state captured here is the settle that actually stopped the process.
  const stop2Freeze = (async () => {
    const appeared = await until(() => {
      const files = requestFiles(projectA).filter((p) => !filesBeforeGone.has(p))
      return files.find((p) => receiptOf(p)?.verb === 'stop') || undefined
    }, 2000, 40)
    if (!appeared) return { path: null, state: null }
    const state = await until(() => {
      const s = settledState(appeared)
      return s && s !== 'acting' ? s : undefined
    }, SETTLE_MS, 40)
    if (state === 'done') {
      try { unlinkSync(appeared) } catch { /* already gone */ }
    }
    return { path: appeared, state }
  })()
  await sleep(1100)
  agentAsk(projectA, idA, 'forget', 'freeing the port for the next one')
  const goneFresh = requestFiles(projectA).filter((p) => !filesBeforeGone.has(p))
  const frozenStop = await stop2Freeze
  const stopReq2 = frozenStop.path
  const stop2State = frozenStop.state
  const forgetReq = goneFresh.find((p) => receiptOf(p)?.verb === 'forget') ?? null
  await awaitReceipts([forgetReq])
  at('the gone-recipe stop and the refused forget are settled')
  const coldAfterForget = coldRecord(orphan?.key ?? '')
  const rowAfterForget = await rowOf(idA)
  settle('world', 'verbs/an-agents-forget-is-refused-and-the-port-stays',
    'an agent asking to forget its own daemon is REFUSED — and the record and the port it holds are still there afterwards',
    'the receipt the server wrote into the request file, and the state file read COLD by this process',
    forgetReq && settledState(forgetReq) === 'refused' && /operator's verb/i.test(settledReason(forgetReq))
      && !!coldAfterForget && coldAfterForget.port === coldBeforeForget?.port && firstPort
      && rowAfterForget?.port === firstPort,
    `"${settledState(forgetReq)}: ${settledReason(forgetReq).slice(0, 130)}…"; the record on disk still holds port ${coldAfterForget?.port} (it held ${coldBeforeForget?.port})`,
    `the receipt reads ${forgetReq ? `"${settledState(forgetReq)}"` : 'ABSENT'}`
    + (settledReason(forgetReq) ? `: ${settledReason(forgetReq).slice(0, 130)}` : '')
    + `, and the record on disk ${coldAfterForget ? `still holds port ${coldAfterForget.port}` : 'IS GONE'}`
    + ' — an agent naming its own daemon does not get to decide what the NEXT one binds to')

  settle('world', 'gone/a-stop-request-honours-a-daemon-with-no-recipe',
    'a stop asked for by an agent still works on a daemon whose recipe is gone, and the row stays gone',
    'the receipt read cold, the process table, and the server\'s own GET /daemons',
    stopReq2 && stop2State === 'done' && !processTable(orphan?.pid).alive
      && rowAfterForget?.registered === false
      && rowAfterForget?.state === 'stopped' && rowAfterForget?.port === firstPort,
    `"${stop2State}"; pid ${orphan?.pid} alive=${processTable(orphan?.pid).alive}; the row still reads "${rowAfterForget?.state}", registered=${String(rowAfterForget?.registered)}, port ${rowAfterForget?.port}`,
    `the receipt reads ${stopReq2 ? `"${stop2State}"` : 'ABSENT'} and the row reads "${rowAfterForget?.state}" registered=${String(rowAfterForget?.registered)}`)

  // =========================================================================
  // STEP 13 — AND THE REQUESTS ARE STILL NOT IN GIT, AFTER THE FLOW DELETED A FILE ITSELF.
  // Scoped to `.iahp/`, because the flow's own `rm daemon.json` is a deliberate step the
  // operator would take by hand, while nothing iahp wrote has any business being reported.
  // =========================================================================
  const statusEnd = sh('git', ['-C', projectA, 'status', '--porcelain'])
  const dirtyIahp = statusEnd.out.split('\n').map((l) => l.trim()).filter((l) => l.includes('.iahp'))
  settle('world', 'hygiene/nothing-under-iahp-is-in-git-after-the-flow-deleted-a-file',
    'after the flow deleted the recipe itself, `git status` reports nothing under `.iahp/`',
    '`git status --porcelain` run in the project, by this process',
    statusEnd.status === 0 && dirtyIahp.length === 0,
    dirtyIahp.length === 0
      ? `the whole status reads ${JSON.stringify(statusEnd.out.trim())}`
      : `git status reports under .iahp: ${dirtyIahp.join(' | ')}`,
    `git status reports ${dirtyIahp.length} entr(y|ies) under .iahp: ${dirtyIahp.join(' | ')}`
    + ' — the marker directory is excluded for exactly this reason and a request must not undo it')

  // =========================================================================
  // CLEANUP: both declarations, through the server rather than the page. This is the ONE place
  // the flow leaves the surface it measures, and it says so rather than pretending otherwise:
  // nothing below is under test, it exists so the next pass inherits no registry row.
  // =========================================================================
  const digest = (await serverSays('/config'))?.digest
  postJSON('/config', { digest, set: { managed: [] } }, 'PATCH')

  const errors = noise.filter((n) => n.startsWith('pageerror') || n.startsWith('requestfailed'))
  if (errors.length > 0) {
    settle('render', 'page/no-console-errors', 'the page reported no errors of its own',
      "the page's own console", false, '', errors.slice(0, 3).join(' | '))
  }} catch (e) {
  settle('harness', 'driver/completed', 'the driver ran the whole flow', 'the driver itself', false, '',
    `threw: ${String(e).split('\n').slice(0, 3).join(' / ')}`)
} finally {
  try { writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n') } catch { /* the flow is the verdict */ }
}

console.log(`\n${pass} passed, ${fail} failed${skipped ? `, ${skipped} skipped (no page in this pass)` : ''}`
  + `${MUTATE ? `  — pass with the ${MUTATE} mutation applied to the server's copy of _shared/` : ''}`)
await bye(fail > 0 ? 1 : 0)