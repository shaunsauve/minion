// JOURNEY: an operator registers a fixture project's `daemon.json` through the console and
// drives its whole lifecycle — register, recipe re-read, entry-point URL, restart, stop,
// follow the URL — with EVERY claim about the world settled by something outside the page.
//
// WHAT SETS THIS APART FROM `minion-watch/console/drivers/console-servers-drive.mjs` (which drove these same six
// steps on 2026-10-17 and passed with three real defects live underneath it): that driver asked
// the PAGE what was true. This one asks the PROCESS TABLE, the SOCKET TABLE and the DAEMON'S OWN
// HTTP BODY, and reads the page for supporting signal only. Every assertion below carries a
// `settledBy` field naming which of the three settled it, so a reader can tell a world claim from
// a rendering claim without reading this file. `run-suites.sh` shows only the ok/FAIL lines;
// they are printed with that field beside them for exactly that reason.
//
// The fixture is a real HTTP server that answers with its own pid, its own argv and its own
// port, because "the daemon is on that port" is only checkable by something the daemon says
// about itself.
//
// See also:
//   minion-watch/server/server_daemons.py   - the record this suite holds to account: intent, port, pid.
//   minion-watch/server/server_routes/daemons.py - the four verbs the page's buttons call.
//   _shared/harness-rung.mjs    - the declared capture rung this driver probes and opens.
//
// usage: node minion-watch/console/tests/daemon-lifecycle.mjs <base-url> <out-dir> <project-dir> <daemon-id> [--mutate=NAME]
// exit:  0 every assertion held
//        1 an assertion failed
//        2 the check could not run (stale bundle, no harness block, no socket-table instrument)
//        3 the pixel rung is absent — an unavailable instrument, not a failed check

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CONSOLE = dirname(HERE)
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is minion-watch/console; the repo root is two up

const argvAll = process.argv.slice(2)
const positional = argvAll.filter((a) => !a.startsWith('--'))
const [base, out, projectArg, daemonId, serverRepoArg] = positional
// `--mutate=` labels this pass only. The mutation is on the SERVER's copy of `_shared/`, applied
// by the wrapper before it started anything; nothing in this driver breaks the product.
const MUTATE = (argvAll.find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
if (!base || !out || !projectArg || !daemonId) {
  console.error('usage: node minion-watch/console/tests/daemon-lifecycle.mjs <base-url> <out-dir> <project-dir> <daemon-id> [server-repo] [--mutate=NAME]')
  process.exit(64)
}
// THE OPERATOR'S PHYSICAL PATH, resolved before anything compares two of them. `TMPDIR` on a
// Mac sits under `/var`, a symlink to `/private/var`, and the server reports every path through
// `os.path.realpath` — a fixture that left the gap would make `managed` look like it had not
// gained the entry when it had.
const projectDir = realpathSync(projectArg)
const recipePath = join(projectDir, 'daemon.json')
const SERVICE = 'e231-fixture-daemon'
// THE CONFIG FILE A HAND-WRITTEN ENTRY LANDS IN IS `.agents.local.json`, IN THE SERVER'S OWN
// REPO — not in the project, and not the committed `.agents.json`. `minion-watch/server/server_config.py`
// states both facts in its own header: "`.agents.json` is never written", and the local file is
// where the hand-written half of `server` lives. A check that polled the committed file would
// burn its whole timeout on a save that had already succeeded, which is the shape of a gate that
// reports the opposite of what happened.
//
// The wrapper passes the server repo as a fifth argument precisely so this path is derived from
// what the server was actually started with, rather than inferred from where the project sits.
const serverRepo = realpathSync(serverRepoArg ?? dirname(projectDir))
const configPath = join(serverRepo, '.agents.local.json')

const results = []
let pass = 0
let fail = 0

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
const note = (line) => console.log(`        · ${line}`)

function writeReport() {
  try {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'daemon-lifecycle.json'),
      JSON.stringify({ pass, fail, mutate: MUTATE || 'clean', results }, null, 1) + '\n')
  } catch { /* a report that cannot be written is not a verdict */ }
}

// --- the two instruments this suite needs before it starts ------------------

let harnessBlock
try {
  harnessBlock = JSON.parse(readFileSync(join(REPO, '.agents.json'), 'utf8')).harness
} catch {
  console.error(`daemon-lifecycle: ${join(REPO, '.agents.json')} is unreadable — the capture rung is undeclared`)
  process.exit(2)
}
if (!existsSync(join(CONSOLE, 'dist', 'main.js'))) {
  console.error(`daemon-lifecycle: ${join(CONSOLE, 'dist')} has no main.js — run \`just console-build\` first`)
  process.exit(2)
}
// THE SOCKET TABLE IS AN INSTRUMENT TOO, and steps 3 and 5 are settled by it, so its absence is
// exit 2 rather than a quietly weaker assertion. `netstat` cannot answer "WHICH pid" and step 3
// asks exactly that, so this one has no fallback.
let LSOF_BIN = null
for (const candidate of ['/usr/sbin/lsof', '/usr/local/bin/lsof', 'lsof']) {
  if (candidate.includes('/')) { if (existsSync(candidate)) { LSOF_BIN = candidate; break } continue }
  try { execFileSync('/bin/sh', ['-c', `command -v ${candidate}`], { stdio: 'ignore' }); LSOF_BIN = candidate; break } catch { /* keep looking */ }
}
if (!LSOF_BIN) {
  console.error("daemon-lifecycle: lsof is not present — the socket table is this suite's instrument and it is absent")
  process.exit(2)
}

const rungProbe = (harnessBlock.engineTiers || []).find((t) => t.id === 'console-l0')
if (!rungProbe?.probe) {
  console.error('daemon-lifecycle: .agents.json → harness.engineTiers declares no console-l0 probe')
  process.exit(3)
}
try {
  execFileSync('/bin/sh', ['-c', rungProbe.probe], { stdio: 'ignore', timeout: 60_000 })
} catch {
  console.error(`daemon-lifecycle: the console-l0 rung failed its own probe: ${rungProbe.probe}`)
  process.exit(3)
}
// Playwright resolves from a node_modules ABOVE this checkout on this machine and ESM ignores
// NODE_PATH, so the import is by ABSOLUTE path — and the default-export shape differs between
// entry points, hence the `??`. Which engine that is, is still the repo's declaration.
let chromium
try {
  const resolved = createRequire(join(REPO, 'daemon-lifecycle.probe.js')).resolve(harnessBlock.runner)
  const pw = await import(pathToFileURL(resolved).href)
  chromium = pw.chromium ?? pw.default?.chromium
} catch {
  chromium = null
}
if (!chromium) {
  console.error(`daemon-lifecycle: ${harnessBlock.runner}/${harnessBlock.browser} is not importable here — the rung is unavailable, not failed`)
  process.exit(3)
}

// --- the instruments -------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// HOW LONG A WAIT FOR THE WORLD MAY TAKE, and why it is 6s and not 30.
// `minion-watch/server/server_daemons.py § stop` bounds its own work: 40 × 0.05s waiting for the process to
// answer `kill -0`, then `child.wait(timeout=2)`. So the SLOWEST a healthy stop can be is about
// four seconds, and a restart is that plus a start. Every observed healthy pass in this file
// settles in well under one second.
//
// THE BOUND IS WHAT A MUTATION PASS PAYS FOR BEING A MUTATION PASS, and it is paid three times
// over if it is set generously. A 12s bound cost this suite 24 seconds of pure waiting across
// the two red-proofs — and run-suites.sh's target is sixty seconds for the WHOLE suite, so
// choosing the bound generously is choosing to spend a third of the budget proving a point that
// six seconds already proves. A wait that is too long does not make a red-proof more honest; it
// only makes the suite too slow to run on a commit, which is its own way of not running.
const SETTLE_MS = 6000

function sh(cmd, args) {
  try {
    return { status: 0, out: execFileSync(cmd, args, { encoding: 'utf8', timeout: 10_000 }) }
  } catch (e) {
    return { status: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/** The PROCESS TABLE asked about one pid. Its argv comes back with it, so a RECYCLED pid
 *  cannot pass for the daemon: the question is not "is this number alive" but "is THIS process,
 *  with THIS command line, still there". */
function processTable(pid) {
  if (!pid) return { alive: false, args: '' }
  const r = sh('ps', ['-o', 'pid=,args=', '-p', String(pid)])
  const line = r.out.trim()
  return { alive: r.status === 0 && line.length > 0, args: line }
}

/** The SOCKET TABLE asked what is LISTENING on one port. `-sTCP:LISTEN` drops the TIME_WAIT
 *  and ESTABLISHED entries a released port leaves behind, so "nothing here" means nothing is
 *  holding the port rather than "nothing is talking to it". */
function socketTable(port) {
  if (!port) return { pids: [], name: '' }
  const r = sh(LSOF_BIN, ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpcn'])
  const pids = []
  let name = ''
  for (const line of r.out.split('\n')) {
    if (line.startsWith('p')) pids.push(Number(line.slice(1)))
    if (line.startsWith('n')) name = line.slice(1)
  }
  return { pids, name }
}

/** One GET, as an instrument. `refused` is a first-class answer here — step 5 requires it. */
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

/** The DAEMON's own account of itself, over its own socket: its pid, its argv, its port and the
 *  generation its own argv carries. Every one of those is a fact about the world reported by
 *  the thing the page is talking about. */
async function daemonSays(port) {
  if (!port) return null
  const r = await get(`http://127.0.0.1:${port}/`, 2000)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

/** The iahp SERVER's own answer — the route's body, read over HTTP by this driver rather than
 *  read off the page that renders it. */
async function serverSays(route) {
  const r = await get(`${base}${route}`)
  if (r.error || r.status !== 200) return null
  try { return JSON.parse(r.body) } catch { return null }
}

/** `server.managed` as it stands ON DISK, resolved through realpath like the server does. An
 *  absent `.agents.local.json` is an empty list rather than an error: a repo nobody has saved
 *  into yet is the state step 1 starts from, and reading it must not be what fails. */
function managedOnDisk() {
  try {
    const body = JSON.parse(readFileSync(configPath, 'utf8'))
    const list = Array.isArray(body?.server?.managed) ? body.server.managed : []
    return list.map((p) => realpathSync(p))
  } catch { return [] }
}

const daemonRow = async () => {
  const body = await serverSays('/daemons')
  if (!body) return null
  return (body.daemons ?? []).find((d) => d.id === daemonId) ?? null
}
const genOf = (row) => {
  const c = row?.command ?? []
  const i = c.indexOf('--gen')
  return i >= 0 ? String(c[i + 1]) : null
}

// --- the page --------------------------------------------------------------

mkdirSync(out, { recursive: true })
const viewport = harnessBlock.viewport ?? { width: 1440, height: 900 }
const browser = await chromium.launch({ headless: harnessBlock.headless ?? true })
const ctx = await browser.newContext({
  viewport: { width: viewport.width, height: viewport.height },
  deviceScaleFactor: viewport.deviceScaleFactor ?? 2,
})
const page = await ctx.newPage()
const noise = []
page.on('console', (m) => noise.push(`${m.type()}: ${m.text()}`))
page.on('pageerror', (e) => noise.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => noise.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`.trim()))

let shotNo = 0
const shot = async (slug) => {
  shotNo += 1
  await page.screenshot({ path: join(out, `${String(shotNo * 10).padStart(2, '0')}-${slug}.png`) })
    .catch(() => {})
}
const row = () => page.locator('.ic-row[data-daemon]').filter({ hasText: daemonId }).first()
const rowState = async () => row().getAttribute('data-state').catch(() => null)
/** The port the PAGE names, read out of the row's own cell — a claim, which steps 3 and 6 hold
 *  against the socket table and against the daemon's own body. */
const pagePort = async () => {
  const t = await row().evaluate((r) => r.children[3]?.textContent ?? '').catch(() => '')
  return /^\d+$/.test(t.trim()) ? Number(t.trim()) : null
}
const act = (verb) =>
  page.locator('[data-form="daemon"] button', { hasText: new RegExp(`^${verb}$`) }).first().click()
const openLink = () => page.locator('[data-form="daemon"] a.ic-button')

const bye = async (code) => {
  writeReport()
  try { await ctx.close(); await browser.close() } catch { /* closing is not the verdict */ }
  process.exit(code)
}

try {
  // =========================================================================
  // STEP 1 — REGISTER. Click Setup, type the project into the `managed` textarea,
  // click save and rescan.
  // =========================================================================
  await page.goto(base, { waitUntil: 'load' })
  await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15_000 })
  await page.locator('.ic-nav-item[data-domain="setup"]').click()
  await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })

  const managedBefore = managedOnDisk()
  const rowBefore = await daemonRow()
  settle('world', 'register/nothing-before',
    'before the save the server itself holds no recipe for this project',
    "the server's own GET /daemons", rowBefore === null,
    `managed held ${managedBefore.length} entr${managedBefore.length === 1 ? 'y' : 'ies'}`,
    `a recipe was already registered before anything was clicked (${rowBefore?.key ?? 'unknown key'})`)

  await page.locator('textarea[name="managed"]').fill(projectDir)
  await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
  const saved = await until(async () => {
    const m = managedOnDisk()
    return m.length === managedBefore.length + 1 ? m : undefined
  }, 8000)

  // THE OBSERVATION IS THE FILE ON DISK, not the page's copy of it: exactly one entry gained,
  // and it is the fixture's directory.
  settle('world', 'register/config-gained-exactly-one',
    'the config file on disk gained exactly the entry',
    "the server repo's .agents.local.json, read from disk", !!saved && saved.includes(projectDir),
    `managed is now [${(saved ?? []).map((p) => p.split('/').pop()).join(', ') || 'unreadable'}]`,
    `on-disk managed read [${JSON.stringify(saved)}]; expected ${managedBefore.length + 1} entries including ${projectDir}`)
  await shot('setup-registered')

  const recipe = await daemonRow()
  settle('world', 'register/server-carries-recipe',
    "the server's own /daemons answer carries the recipe",
    "the server's own GET /daemons", !!recipe && (recipe.command ?? []).includes('echo_server.py')
      && recipe.source === `project:${projectDir.split('/').pop()}`,
    `source=${recipe?.source} state=${recipe?.state} argv=${(recipe?.command ?? []).join(' ')}`,
    `no row for ${daemonId} in /daemons (${JSON.stringify(recipe)})`)

  // Start it, because every step after this one is about a process.
  await page.locator('.ic-nav-item[data-domain="servers"]').click()
  await row().waitFor({ timeout: 10_000 })
  // CLAIM 1 OF FOUR PORTED FROM `_shared/console-e1516.sh` (retired 2026-10-17), read at the
  // one moment in the flow where the row EXISTS and NOTHING HAS BEEN STARTED. No navigation of
  // its own: the row is already on screen, and a second trip through Setup to ask the same
  // question is a second chance to fail for a reason that is not the claim.
  const cellBeforeStart = await pagePort()
  await row().click()
  await act('start')

  const started = await until(async () => {
    const r = await daemonRow()
    if (!r?.port) return undefined
    return (await daemonSays(r.port)) ?? undefined
  }, SETTLE_MS, 200)
  const startPid = started?.pid ?? null
  const inTable = processTable(startPid)
  settle('world', 'register/start-produces-a-real-process',
    'clicking start produced a process the process table can find',
    "the daemon's own HTTP body, then the process table",
    !!started && inTable.alive && inTable.args.includes('echo_server.py'),
    started ? `pid ${startPid} answering on ${started.port}; ps: ${inTable.args}` : 'the daemon never answered on any port the server had allocated',
    started
      ? `the daemon answered as pid ${startPid} but the process table does not show it: "${inTable.args}"`
      : 'after clicking start, nothing answered on the port the server allocated')
  await shot('servers-running-with-link')

  // =========================================================================
  // CLAIM 1 OF THE FOUR PORTED FROM `_shared/console-e1516.sh`: A NEVER-STARTED DAEMON SHOWS
  // NO PORT. `minion-watch/server/server_daemons.py § start` says it in a comment — "a port is allocated at
  // FIRST START rather than at registration, because a recipe nobody has run has no claim on
  // one" — and this is the assertion that makes the comment a claim about the product.
  //
  // IT IS READ TWICE, NOT ONCE, and the second reading is what gives the first its meaning. A
  // record with no port is only interesting if a port arrives at the click; read once, "no port
  // before" is also what a product that never allocates a port would show forever.
  //
  // THE INSTRUMENT IS THE SERVER'S OWN ANSWER on both sides — `recipe` above was read BEFORE
  // the click and carries no port, `startedRow` is read AFTER it. The page's empty cell is
  // supporting signal and is in the predicate so a rendering that fills a cell the record says
  // is empty would be caught, but it settles nothing: the record is what the start reads.
  // =========================================================================
  const startedRow = await daemonRow()
  const noPortYet = recipe?.port === null || recipe?.port === undefined
  settle('world', 'never-started/no-port-assigned',
    'a daemon nobody has started carries no port — the assignment is created by the FIRST START, not by the registration',
    "the server's own GET /daemons, read before the click and again after it",
    noPortYet && cellBeforeStart === null
      && startedRow?.port === started?.port && started?.port > 0,
    `before: record port=${JSON.stringify(recipe?.port ?? null)}, page cell ${JSON.stringify(cellBeforeStart)}`
    + ` · after: record port=${startedRow?.port}, the daemon's own body reports port ${started?.port} bound ${started?.bound_port}`,
    noPortYet
      ? `the server's own record already carried port ${JSON.stringify(recipe.port)} for a daemon that had never been started`
      : cellBeforeStart !== null
        ? `the record carried no port but the page's cell already read ${cellBeforeStart} before anything was started`
        : `after the first start the record reads port ${startedRow?.port} while the daemon's own body reports ${started?.port} — the cell and the process disagree about the assignment`)

  // =========================================================================
  // STEP 2 — RELOAD. Edit the fixture's `daemon.json` ON DISK. Nothing calls it:
  // no server restart, no page action, no route. Then navigate to Servers.
  // =========================================================================
  const edited = JSON.parse(readFileSync(recipePath, 'utf8'))
  const genIndex = (edited.daemons?.[0]?.command ?? []).indexOf('--gen')
  if (genIndex < 0) {
    settle('harness', 'reload/fixture-has-a-generation-marker',
      "the fixture's recipe carries a generation to change",
      'the fixture on disk', false, '', `${recipePath} has no --gen marker, so step 2 has nothing to re-read`)
  } else {
    edited.daemons[0].command[genIndex + 1] = '2'
    writeFileSync(recipePath, `${JSON.stringify(edited, null, 1)}\n`)
    note(`edited ${recipePath} on disk: --gen 1 → 2 (the operator's editor; nothing called it)`)

    await page.goto(base, { waitUntil: 'load' })
    await page.waitForSelector('.ic-health .ic-health-value', { timeout: 15_000 })
    await page.locator('.ic-nav-item[data-domain="servers"]').click()
    await row().waitFor({ timeout: 10_000 })

    const afterEdit = await daemonRow()
    settle('world', 'reload/recipe-is-new',
      'the recipe the server now holds is the new one',
      "the server's own GET /daemons", genOf(afterEdit) === '2',
      `recipe generation ${genOf(afterEdit)}; the running daemon was started as ${started?.generation}`,
      `the server still holds generation ${genOf(afterEdit)} after daemon.json on disk was edited to 2`)

    // THE OBSERVATION THAT SETTLES STEP 2. The daemon answers for ITSELF: the same pid as
    // before the edit, and the generation its own argv still carries is the OLD one. Had the
    // server replaced the process to pick up the new recipe, this pid would be gone and this
    // body would read 2.
    const stillOld = await daemonSays(started?.port)
    const stillAlive = processTable(startPid)
    settle('world', 'reload/process-untouched',
      'the running daemon still reports the OLD generation and the SAME pid — the recipe was re-read without replacing the process',
      "the daemon's own HTTP body, then the process table",
      stillOld?.generation === '1' && stillOld?.pid === startPid && stillAlive.alive,
      `daemon still reports generation ${stillOld?.generation} pid ${stillOld?.pid}; ps: ${stillAlive.args || 'absent'}`,
      `after the edit the daemon reports generation ${stillOld?.generation} pid ${stillOld?.pid}`
      + (stillAlive.alive ? ` (ps: ${stillAlive.args})` : ` and the process table has no pid ${startPid}`))
    await row().click()
    await shot('servers-after-recipe-reload')
  }

  // =========================================================================
  // STEP 3 — ENTRY-POINT URL. The page NAMES a port; the socket table and the daemon's own
  // body decide whether that is where this pid is really listening.
  // =========================================================================
  await row().click()
  await page.waitForTimeout(250)
  const named = await pagePort()
  const listening = socketTable(named)
  settle('world', 'url/socket-table-binds-that-pid',
    "the socket table shows the daemon's pid listening on exactly the port the page names",
    'the socket table (lsof -sTCP:LISTEN)',
    !!named && listening.pids.length === 1 && listening.pids[0] === startPid,
    `127.0.0.1:${named} held by pid ${listening.pids.join(', ') || 'nobody'} (${listening.name || '—'})`,
    `the page names port ${named}; the socket table holds [${listening.pids.join(', ') || 'nothing'}] there`)

  const own = await daemonSays(named)
  settle('world', 'url/daemon-names-the-same-port',
    "the daemon's own body names the same port",
    "the daemon's own HTTP body", own?.port === named && own?.bound_port === named,
    `its body names ${own?.port} and reports it bound ${own?.bound_port}`,
    `the body served on ${named} names port ${own?.port} (bound ${own?.bound_port})`)

  const plan = (await serverSays('/daemons'))?.port_range
  settle('world', 'url/port-inside-the-declared-range',
    "the port the server allocated is inside the range the server declares, and is not the operator's own",
    "the server's own GET /daemons port_range, which it reads from the repo's .agents.json",
    !!named && Array.isArray(plan) && named >= plan[0] && named <= plan[1] && named !== 4247,
    `port ${named}, inside the declared ${plan?.[0]}–${plan?.[1]}`,
    `port ${named} is outside the declared range ${JSON.stringify(plan)}`)
  const href = await openLink().getAttribute('href').catch(() => null)

  // =========================================================================
  // STEP 6 — FOLLOW THE URL from the dashboard's own link.
  //
  // IT IS EXECUTED BEFORE THE STOP, and that is stated rather than left for the reader to
  // wonder about: a URL followed AFTER a stop can only answer "refused", and that is step 5's
  // own observation. The follow is placed where it can prove what it claims — that the link
  // lands on the DAEMON — and step 5's assertions include following the same href again from
  // the other side.
  // =========================================================================
  let followed = { error: 'the link never opened' }
  try {
    const [popup] = await Promise.all([
      page.waitForEvent('popup', { timeout: 8000 }),
      openLink().click(),
    ])
    await popup.waitForLoadState('domcontentloaded', { timeout: 8000 })
    followed = { url: popup.url(), text: await popup.locator('body').innerText().catch(() => '') }
    shotNo += 1
    await popup.screenshot({ path: join(out, `${String(shotNo * 10).padStart(2, '0')}-followed-the-link.png`) })
      .catch(() => {})
    await popup.close().catch(() => {})
  } catch (e) {
    followed = { error: String(e).split('\n')[0] }
  }
  let landed = null
  try { landed = JSON.parse(followed.text ?? '') } catch { landed = null }
  settle('world', 'follow/body-is-the-daemon',
    "following the link returns the DAEMON's own text — its service name, its own pid and its own argv",
    "the daemon's own HTTP body, reached by CLICKING the dashboard's link",
    landed?.service === SERVICE && landed?.pid === startPid && Array.isArray(landed?.argv)
      && landed.argv.includes('echo_server.py'),
    landed ? `service=${landed.service} pid=${landed.pid} argv=${landed.argv.join(' ')}`
      : `no usable body (${followed.error ?? 'not JSON'})`,
    `the link returned ${landed ? `service=${landed.service} pid=${landed.pid}` : `nothing usable (${followed.error ?? 'not JSON'})`}`)

  const health = await serverSays('/health')
  settle('world', 'follow/came-from-the-daemon-port',
    "the answer came from the daemon's port, not the iahp server's",
    "the pid in the daemon's own body against the server's /health pid",
    landed?.pid === startPid && landed?.pid !== health?.pid
      && String(followed.url ?? '').replace(/\/$/, '') === `http://127.0.0.1:${named}`,
    `landed on ${followed.url}, answering pid ${landed?.pid}; the iahp server is pid ${health?.pid}`,
    `the link landed on ${followed.url} answering as pid ${landed?.pid}; the iahp server is pid ${health?.pid}`)

  // =========================================================================
  // STEP 4 — RESTART. Click restart.
  // =========================================================================
  await act('restart')
  // A wait that returns the BODY, not a boolean. An earlier version returned the truth of
  // `b.pid !== startPid`, which is exactly what made `restart/port-unchanged` fail with "the
  // daemon reports undefined" while a new process was plainly holding the port — the predicate
  // was true and the object was discarded.
  const restarted = await until(async () => {
    const b = await daemonSays(named)
    return (b && b.pid !== startPid) ? b : undefined
  }, SETTLE_MS, 200)
  const newPid = restarted?.pid ?? null
  const oldGone = processTable(startPid)
  settle('world', 'restart/new-process',
    "after restart the daemon's own body reports a NEW pid",
    "the daemon's own HTTP body", !!restarted,
    restarted ? `pid ${startPid} → ${newPid}` : `the daemon on ${named} still answers as pid ${startPid}`,
    `restart did not replace the process — the daemon on ${named} still answers as pid ${startPid}, the same pid it had before the click`)
  settle('world', 'restart/old-process-gone',
    'the old pid is absent from the process table',
    'the process table (ps -p)', !oldGone.alive,
    `ps has no pid ${startPid}`,
    `pid ${startPid} is still in the process table after the restart: "${oldGone.args}"`)
  const rebind = socketTable(named)
  settle('world', 'restart/port-unchanged',
    'the port did not move: the socket table shows the NEW pid on the SAME port',
    'the socket table (lsof -sTCP:LISTEN), with the daemon\'s own body for the port',
    !!restarted && restarted.port === named && rebind.pids.length === 1 && rebind.pids[0] === newPid,
    rebind.pids.length === 1 ? `pid ${newPid} on 127.0.0.1:${named}` : `127.0.0.1:${named} now holds [${rebind.pids.join(', ') || 'nobody'}]`,
    restarted
      ? `port moved or was left unbound: the page named ${named}, the daemon reports ${restarted.port}, the socket table holds [${rebind.pids.join(', ')}]`
      : `nothing took over port ${named} after the restart`)
  await shot('servers-restarted')

  // =========================================================================
  // STEP 5 — STOP. Click stop.
  // =========================================================================
  await act('stop')
  const refused = await until(async () => {
    const r = await get(`http://127.0.0.1:${named}/`, 1500)
    return r.error === 'ECONNREFUSED' ? r : undefined
  }, SETTLE_MS, 200)
  const stillRunning = processTable(newPid)
  settle('world', 'stop/process-gone',
    'the pid is absent from the process table',
    'the process table (ps -p)', !!newPid && !stillRunning.alive,
    `ps has no pid ${newPid}`,
    newPid ? `pid ${newPid} is still running after stop: "${stillRunning.args}"`
      : 'no process had ever taken over, so there was nothing for the stop to end')
  const stillBound = socketTable(named)
  settle('world', 'stop/port-free-in-the-socket-table',
    'the socket table shows NOTHING listening on that port',
    'the socket table (lsof -sTCP:LISTEN)', stillBound.pids.length === 0,
    `127.0.0.1:${named} is held by nobody`,
    `the socket table still holds [${stillBound.pids.join(', ')}] on ${named}`)
  settle('world', 'stop/connection-refused',
    'a connection to that port is refused',
    "the kernel's own answer (ECONNREFUSED)", !!refused,
    `connecting to 127.0.0.1:${named} is refused`,
    `connecting to ${named} answered ${JSON.stringify(refused ?? 'still open')}`)
  // THE PAGE'S OWN WORD, which is supporting signal and settles nothing here — the three above
  // are what decide it. It is asserted because it is what a person reads, and because the
  // perceptual flow asks for it.
  const stoppedState = await rowState()
  const deadLinks = await openLink().count().catch(() => 0)
  settle('render', 'stop/page-offers-no-link',
    'and the page shows it stopped and offers no link to a dead port',
    "the page's own rendering — supporting signal only; the three assertions above settle this",
    deadLinks === 0 && stoppedState === 'stopped',
    `row reads "${stoppedState}" with ${deadLinks} link(s)`,
    `the row reads "${stoppedState}" and still offers ${deadLinks} link(s) to a dead port`)
  // THE HREF THE DASHBOARD OFFERED, FOLLOWED AGAIN FROM THE OTHER SIDE.
  settle('world', 'stop/link-now-refused',
    'the href the dashboard offered, followed again after the stop, is refused',
    "the kernel's own answer (ECONNREFUSED)",
    (await get(`http://127.0.0.1:${named}/`, 1500)).error === 'ECONNREFUSED',
    `${href} no longer answers`,
    `${href} still answers after the stop`)
  await shot('servers-stopped-no-link')

  // =========================================================================
  // CLAIMS 2 AND 3 OF THE FOUR PORTED FROM `_shared/console-e1516.sh` (retired 2026-10-17):
  // THE RECIPE OUTLIVES THE PROCESS, and IT KEEPS ITS PORT ASSIGNMENT AFTER A STOP.
  //
  // BOTH ARE THE SAME PAIR OF FACTS READ IN OPPOSITE DIRECTIONS, and that is why they are
  // asserted together rather than as one: what survives a stop is the REGISTRATION — the recipe
  // on disk and the port this daemon was given — while the PROCESS does not. A product that
  // dropped the port on a stop would free the highest port in the range to the next daemon and
  // lose the assignment a restart is supposed to reuse; a product that dropped the recipe would
  // make a stop indistinguishable from a forget, which is the one verb that is supposed to.
  //
  // `stop/process-gone` and `stop/port-free-in-the-socket-table` above already asked whether the
  // process ended and the port came free. Neither asks what was KEPT, which is the other half.
  // =========================================================================
  const stoppedRow = await daemonRow()
  const cellAfterStop = await pagePort()
  settle('world', 'stop/recipe-still-listed',
    'the recipe is still listed after the stop — the registration outlived the process, and that is what separates a stop from a forget',
    "the server's own GET /daemons (the same key is still in the list, carrying no pid)",
    !!stoppedRow && stoppedRow.key === recipe?.key && stoppedRow.pid === null,
    `/daemons still lists ${stoppedRow?.key} as "${stoppedRow?.state}" with pid ${JSON.stringify(stoppedRow?.pid ?? null)}`,
    stoppedRow === null
      ? 'the server no longer lists the recipe at all after the stop — the row was dropped rather than the process ended'
      : stoppedRow.key !== recipe?.key
        ? `/daemons lists ${stoppedRow.key} where ${recipe?.key} was registered`
        : `the recipe is still listed but it carries pid ${stoppedRow.pid}`)

  settle('world', 'stop/assignment-survives',
    'the port assignment survives the stop — the number left on the row is this daemon\'s OWN reserved port, not a listener',
    "the server's own GET /daemons (the assignment, held against the port the daemon's own body reported it was bound to), with the socket table for the contrast that nobody is listening on it",
    stoppedRow?.port === named && own?.bound_port === named && stillBound.pids.length === 0,
    `the record still reads port ${stoppedRow?.port}; the daemon had reported itself bound to ${own?.bound_port};`
    + ` the socket table holds ${named} for ${stillBound.pids.join(', ') || 'nobody'}`
    + `; the page's cell read ${JSON.stringify(cellAfterStop)}`,
    `after the stop the record reads port ${JSON.stringify(stoppedRow?.port)} where the daemon was bound to ${own?.bound_port}`
    + (stillBound.pids.length ? `, and the socket table still holds ${stillBound.pids.join(', ')} on ${named}` : ''))
  // WHY THE PAGE STILL SHOWS A NUMBER WITH NO LINK UNDER IT, said here because it is the reading
  // a later one will get wrong. The stop keeps the assignment and drops the process, so the cell
  // is EMPTY OF A LINK rather than empty of a port, and `minion-watch/console/src/panels/access.ts` gates the
  // link on `state === 'running'` alone. A flow written as "after a stop the port cell is empty"
  // would be wrong about what it saw on the run that landed.
  note(`the port cell after the stop reads ${JSON.stringify(cellAfterStop)} — the assignment is kept, so the cell is empty of a LINK, not of a port`)

  // =========================================================================
  // CLAIM 4 OF THE FOUR: A RECIPE THAT DOES NOT PARSE SAYS WHY IT DOES NOT REGISTER.
  //
  // THE OBSERVATION IS THE SERVER'S OWN ANSWER. `minion-watch/server/server_daemons.py § _read_recipe_file`
  // REFUSES rather than skips — "a registration that silently does not register is
  // indistinguishable from one nobody wrote" — and puts the reason in the row as `invalid`.
  // That sentence is the thing being asserted. The page's rendering of it is SUPPORTING SIGNAL
  // and is named as such in the `settledBy` field: a refusal the operator cannot read is not a
  // refusal they can act on, so the sentence has to reach the screen, but the screen is not
  // where the claim about the recipe comes from.
  //
  // IT IS THE SERVER REPO'S OWN SKILL, discovered with no operator action, so the four steps
  // above are untouched by its presence — see `build_fixture` in
  // `minion-watch/tests/test-console-daemon-lifecycle.sh` for why the managed route was refused.
  // =========================================================================
  const allRows = (await serverSays('/daemons'))?.daemons ?? []
  const bad = allRows.find((d) => d.state === 'invalid')
  if (!bad) {
    settle('world', 'invalid/server-names-why',
      'a recipe that cannot register keeps its row and says why',
      "the server's own GET /daemons — the refusal and its reason; the page's sentence is supporting signal",
      false, '',
      `GET /daemons listed ${allRows.length} row(s) and none of them is \`invalid\` (${allRows.map((d) => `${d.id}:${d.state}`).join(', ')}) — the fixture's unparseable daemon.json never reached the server`)
  } else {
    const why = String(bad.invalid ?? '')
    // The row is found BY ITS OWN ID, read out of the server's answer rather than hardcoded
    // here, and the `[data-state="invalid"]` fallback covers a recipe that failed so early it
    // never got a name to be listed under.
    const badRow = bad.id
      ? page.locator('.ic-row[data-daemon]').filter({ hasText: bad.id }).first()
      : page.locator('.ic-row[data-state="invalid"]').first()
    let rendered = ''
    try {
      await badRow.waitFor({ timeout: 5000 })
      await badRow.click()
      rendered = await until(async () => {
        const t = await page.locator('.ic-inline-refusal').innerText().catch(() => '')
        return t.includes(why) ? t : undefined
      }, 4000, 200) ?? ''
    } catch (e) {
      rendered = ''
      note(`the invalid row was not clickable: ${String(e).split('\n')[0]}`)
    }
    settle('world', 'invalid/server-names-why',
      'a recipe that cannot register keeps its row and says why — and the sentence it cannot register for is named',
      "the server's own GET /daemons — the refusal and the reason it gives; the page's rendering of that reason is supporting signal only",
      why.length > 0 && rendered.includes(why),
      why
        ? `the server refuses ${bad.id} with "${why}"; the page says: ${rendered ? `"${rendered}"` : 'nothing'}`
        : `the server listed ${bad.id} as invalid with no reason at all — a refusal with no sentence is indistinguishable from a row nobody wrote`,
      why.length === 0
        ? `the server lists ${bad.id} as \`invalid\` and carries no \`invalid\` field naming the reason`
        : `the server's reason is "${why}" but the page rendered ${rendered ? `"${rendered}"` : 'no refusal sentence at all'} — the operator is left with a refusal they cannot act on`)
    await shot('servers-invalid-recipe-says-why')
  }

  // =========================================================================
  // CLEANUP, DRIVEN THROUGH THE PAGE: take the project out of Setup and save, then release
  // the daemon itself.
  //
  // E25.1 CHANGED WHAT THE FIRST HALF MEANS, and the change is the point rather than an
  // accommodation. `server_daemons.servable_projects()` is now fed `server.managed` ∪ the
  // server's REGISTRY, so a project a scan found stays on the Servers screen after its
  // declaration is cleared — `rescan` is a union merge, so the row is still there, which is
  // the same lifetime `server_marker` decision 3 gives the `.iahp/` marker and exactly what
  // Setup's own "clear both lists" confirmation already tells the operator ("they stay on the
  // board until each one is forgotten"). So the recipe is released the way a DAEMON is
  // released — its own verb, `POST /daemons/<key>/forget` — and the assertion still ends where
  // it always did: the server no longer lists it.
  // =========================================================================
  await page.locator('.ic-nav-item[data-domain="setup"]').click()
  await page.waitForSelector('textarea[name="managed"]', { timeout: 10_000 })
  await page.locator('textarea[name="managed"]').fill('')
  await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
  const cleared = await until(async () => (managedOnDisk().length === 0 ? true : undefined), 8000, 200)
  const releaseKey = (await daemonRow())?.key
  if (releaseKey) rmSync(join(projectDir, 'daemon.json'), { force: true })
  if (releaseKey) {
    sh('curl', ['-sf', '-m', '10', '-X', 'POST', '-H', 'X-Iahp-Source: harness',
      '-H', 'content-type: application/json', '-d', '{}',
      `${base}/daemons/${encodeURIComponent(releaseKey)}/forget`])
  }
  const unregistered = await until(async () => {
    if (managedOnDisk().length !== 0) return undefined
    return (await daemonRow()) === null
  }, 10_000, 200)
  const managedAfter = managedOnDisk().length
  const rowAfter = await daemonRow()
  settle('world', 'cleanup/unregistered',
    'the fixture project was taken out of the config and its daemon released, and the server no longer lists its recipe',
    "the server repo's .agents.local.json on disk, then POST /daemons/<key>/forget, then the server's own GET /daemons",
    !!cleared && !!unregistered,
    'managed is empty and the recipe is gone from /daemons',
    `after clearing \`managed\` and forgetting the daemon, managed still holds ${managedAfter} entry(ies)`
    + (rowAfter ? ` and /daemons still lists ${rowAfter.key}` : ''))
  await shot('setup-unregistered')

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

console.log(`\n${pass} passed, ${fail} failed${MUTATE ? `  — pass with the ${MUTATE} mutation applied to the server's copy of _shared/` : ''}`)
await bye(fail > 0 ? 1 : 0)