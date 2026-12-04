// operator-journey — THE OPERATOR'S PATH, END TO END, IN ONE DRIVE.
//
// WHY THIS FILE EXISTS. Every other console suite covers a SLICE: the picker, the
// launch, the forget, the request, the unregister. Each builds its own fixture and
// drives its own domain. **No suite ever drove the whole path a person actually
// takes**, in order, against a real server, with the state carrying from one step to
// the next: register a project, and THEN that same project appears on the board AND
// on the Servers screen AND can be driven and forgotten AND can be unregistered.
//
// That sequence is the product. A suite that proves six slices separately has not
// proved that the sixth slice's project is the same project the first slice made --
// and the failure mode that hides behind is a console that shows a fresh fixture every
// time, which is exactly what a per-domain suite would look like.
//
// THE ASSERTION RULE, AND IT IS NOT NEGOTIABLE. **Every step is settled OUT OF PAGE:**
// the server's own answer, the server's own state on disk, and the machine. The page's
// own word is supporting signal, and the page is never what decides a step. The
// exceptions are named as such in the record.
//
// THE TWO SIDES. A journey that only ever runs the happy path is a demo. Two steps
// here are REFUSALS, and both are steps the operator must be able to meet:
//
//   - FORGET ON A LISTED ROW IS REFUSED. The daemon is registered, so forget() refuses
//     it by design, and the refusal is the operator being told the truth rather than
//     being handed a control that does nothing. The journey therefore DELETES THE
//     RECIPE (which is the step the refusal names) and then forgets -- and the row
//     that survives a forget whose recipe is gone is the other half of that contract.
//
//   - AN AGENT MAY NOT FORGET. The agent's request file asks for a restart and is
//     honoured; the same file asking for a forget is REFUSED, and the daemon keeps its
//     port. An agent acting on its own initiative is a different risk from an operator
//     deciding.
//
// usage: node iahp-desktop/console/tests/operator-journey.mjs <base-url> <out-dir> <project-dir> <daemon-id> <server-repo>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CONSOLE = dirname(HERE)
const REPO = dirname(dirname(CONSOLE))   // CONSOLE is iahp-desktop/console; the repo root is two up
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const argvAll = process.argv.slice(2)
const MUTATE = (argvAll.find((a) => a.startsWith('--mutate=')) ?? '').slice(9)
// THE MUTATION, AND WHY IT IS MATCHED RATHER THAN REPLACED BLIND.
//
// A journey that only ever runs the happy path is a demo, so this one can be broken. The
// mutation takes the request block OUT of the Servers screen, and the journey's step that
// the OPERATOR SEES THE AGENT'S REQUEST must go red.
//
// It is MATCHED by a regex and it REFUSES if the product is not in the shape it expects --
// because a mutation that silently does nothing is a red-proof that proves nothing while
// reporting that it proved something.
const MUTATIONS = {
  'requests-not-shown': {
    kind: 'js',
    url: '/app/panels/access.js',
    applies: 'the request block on the Servers screen',
    // THE COMPILED BUNDLE, NOT THE SOURCE, and a ONE-TOKEN change rather than a rewrite.
    // The served file is `box.setAttribute('data-form', 'daemon-requests')` -- the types
    // are gone -- so a regex written against the TypeScript would never match and the
    // mutation would refuse, correctly, rather than silently doing nothing.
    //
    // It renames the attribute rather than removing the block, because the earlier version
    // of this mutation took the WHOLE request block out and the journey then could not
    // render the Servers screen AT ALL -- which is a crash, not a defect this journey grades.
    // A mutation that breaks more than it means to be read as a broken mutation.
    from: /setAttribute\('data-form', 'daemon-requests'\)/,
    to: "setAttribute('data-form', 'daemon-requests-not-shown')",
  },
}
const [base, out, projectArg, daemonId, serverRepoArg] = argvAll.filter((a) => !a.startsWith('--'))
if (!base || !out || !projectArg || !daemonId || !serverRepoArg) {
  console.error('usage: node iahp-desktop/console/tests/operator-journey.mjs <base-url> <out-dir> <project-dir> <daemon-id> <server-repo>')
  process.exit(64)
}
const projectDir = realpathSync(projectArg)
const serverRepo = realpathSync(serverRepoArg)
const runtimeDir = join(serverRepo, '.git', 'iahp-server')

mkdirSync(out, { recursive: true })
const results = []
let pass = 0
let fail = 0
const record = (kind, id, ok, why, extra = {}) => {
  results.push({ id, kind, ok: !!ok, why, ...extra })
  if (ok) { pass += 1; console.log(`  ok    ${id} — ${why}`) } else { fail += 1; console.log(`  FAIL  ${id} — ${why}`) }
}

async function until(fn, ms = 15000, every = 200) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try { if (await fn()) return true } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, every))
  }
  return false
}

/** THE OUT-OF-PAGE CHANNEL: this file's own request to the SAME server the page talks to.
 *  The server's answer, not the page's rendering and not the page's request. */
async function outOfPage(path, options = {}) {
  const res = await fetch(`${base}${path}`, options)
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { body = { raw: text } }
  return { status: res.status, body }
}
const serverState = () => {
  try { return JSON.parse(readFileSync(join(runtimeDir, 'daemons.json'), 'utf8')) } catch { return {} }
}
const pidAlive = (pid) => { try { process.kill(Number(pid), 0); return true } catch { return false } }
const portBound = (port) => {
  try { execFileSync('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t'], { stdio: 'pipe' }); return true } catch { return false }
}

const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const noise = []
page.on('pageerror', (e) => noise.push('pageerror: ' + e.message))
page.on('requestfailed', (r) => noise.push('requestfailed: ' + r.url()))

let shotNo = 0
const shot = async (slug) => {
  shotNo += 1
  await page.screenshot({ path: join(out, `${String(shotNo * 10).padStart(2, '0')}-${slug}.png`) }).catch(() => {})
}
const daemonRow = (id) => page.locator('.ic-row[data-daemon]').filter({ hasText: id }).first()
const detailButtons = () => page.locator('.ic-detail [data-form="daemon"] button')
// FORGET IS IN ITS OWN BOX. `[data-form="daemon"]` holds start, stop and restart; the
// forget control is `[data-form="daemon-forget"]`, and it is the only DESTRUCTIVE verb, so
// it is deliberately on its own with a confirm of its own.
const forgetButtons = () => page.locator('.ic-detail [data-form="daemon-forget"] button')
const openServers = async () => {
  await page.locator('.ic-nav-item[data-domain="servers"]').click()
  await page.locator('.ic-row[data-daemon]').first().waitFor({ timeout: 15000 })
}
const openSetup = async () => {
  await page.locator('.ic-nav-item[data-domain="setup"]').click()
  await page.locator('[data-form="setup-save"] button').first().waitFor({ timeout: 15000 })
}
/** One daemon verb, BY CLICKING, and the page's own word is only supporting signal. */
const clickVerb = async (verb) => {
  await detailButtons().filter({ hasText: new RegExp(`^${verb}$`) }).first().click()
}

try {
  // THE MUTATION RIDES IN ON THE NETWORK, so the page loads it like any other bytes and the
  // WORKING TREE IS NEVER TOUCHED. The bundle is intercepted, mutated in memory, and served
  // back -- which is why a console red-proof can run against the real page without leaving
  // a mutation behind when the run is interrupted.
  if (MUTATE) {
    const m = MUTATIONS[MUTATE]
    if (!m) {
      console.error(`operator-journey: unknown mutation ${MUTATE} — ${Object.keys(MUTATIONS).join(', ')}`)
      process.exit(2)
    }
    let applied = false
    await page.route('**' + m.url, async (route) => {
      const res = await route.fetch()
      const body = await res.text()
      if (!m.from.test(body)) {
        console.error(`operator-journey: the mutation ${MUTATE} could not be applied -- the product is\n` +
          `  not in the shape it expects (${m.applies}). A mutation that silently does nothing is a\n` +
          `  red-proof that proves nothing while reporting that it proved something.`)
        process.exit(2)
      }
      applied = true
      await route.fulfill({ response: res, body: body.replace(m.from, m.to) })
    })
    await page.goto(base, { waitUntil: 'load' })
    if (!applied) {
      console.error(`operator-journey: the mutation ${MUTATE} was never applied — the page loaded no ${m.url} through this route`)
      process.exit(2)
    }
    await writeFileSync(join(out, 'mutation.txt'), m.from.source + '  ==>  ' + m.to + '\n')
  } else {
    await page.goto(base, { waitUntil: 'load' })
  }
  await page.waitForSelector('.ic-health .ic-health-value', { timeout: 20000 })

  // ---------------------------------------------------------------------------
  // 1. REGISTER. The operator names a directory, the picker finds what is in it, and
  //    the operator ticks one. Out of page: the server's own project list.
  // ---------------------------------------------------------------------------
  await openSetup()
  // THE PICKER'S REAL CONTROLS, read off the panel's own source rather than guessed.
  // `setup-picker` holds the scan field and the candidate rows (`.ic-pick`, each with a
  // box); `setup-roots` holds the textareas the staged paths land in.
  const dirField = () => page.locator('[data-form="setup-picker"] input[name="scanDir"]')
  const pickRows = () => page.locator('[data-form="setup-picker"] .ic-pick')
  const managedBox = () => page.locator('[data-form="setup-roots"] textarea[name="managed"]')
  await dirField().fill(dirname(projectDir))
  await page.getByRole('button', { name: 'find projects in it' }).click()
  const picked = await until(async () => (await pickRows().count()) > 0, 25000)
  record('render', 'J2/picker-lists-the-candidates', picked,
    picked ? 'the directory was scanned and the picker listed what is in it'
      : 'the picker never listed a candidate for the directory the operator named')
  await shot('picker')

  if (picked) {
    // The operator TICKED one. The box is inside the row, and the row is keyed by the
    // candidate the SERVER named -- so the tick is against the server's own key, not a
    // name the page invented.
    const serverAnswer = await outOfPage(`/candidates?path=${encodeURIComponent(dirname(projectDir))}`)
    const candidates = serverAnswer.body?.candidates ?? []
    const wanted = candidates.find((c) => String(c.path ?? '').includes('operator-journey')) ?? candidates[0]
    if (wanted) {
      const box = page.locator(`.ic-pick[data-candidate="${wanted.key}"] input`).first()
      if (await box.count()) await box.check()
    }
    const addTicked = page.getByRole('button', { name: /add the ticked/ })
    if (await addTicked.count()) await addTicked.first().click()
    const staged = (await managedBox().inputValue().catch(() => '')).split('\n').filter(Boolean)
    record('render', 'J2/the-tick-stages-as-a-managed-path', staged.length > 0,
      staged.length > 0 ? `the ticked candidate is staged in the managed list (${staged.length} path(s))`
        : 'the ticked candidate never reached the managed list')
    await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).first().click()
    const saved = await until(async () => {
      const r = await outOfPage('/projects')
      const ps = Array.isArray(r.body) ? r.body : (r.body?.projects ?? [])
      return ps.some((p) => String(p.key ?? '').includes('operator-journey'))
    }, 30000)
    record('world', 'J2/the-ticked-project-is-registered', saved,
      saved ? "the server's own project list carries the project the operator ticked"
        : 'the server does not list the project the operator ticked')
    await shot('registered')
  }

  // ---------------------------------------------------------------------------
  // 2. THE SAME PROJECT, ON THE SERVERS SCREEN. The state carries: this is the SAME
  //    project the operator just registered, not a fresh fixture.
  // ---------------------------------------------------------------------------
  await openServers()
  const rowThere = await until(async () => (await daemonRow(daemonId).count()) > 0, 20000)
  record('render', 'J6/the-registered-project-has-a-daemon-row', rowThere,
    rowThere ? 'the daemon of the project the operator just registered is on the Servers screen'
      : 'the project the operator registered has no row on the Servers screen')

  const listed = await outOfPage('/daemons')
  const daemons = listed.body?.daemons ?? []
  const mine = daemons.find((d) => String(d.id ?? '').includes(daemonId))
  record('world', 'J6/the-server-lists-it-too', !!mine,
    mine ? `the server's own daemon list carries it (port ${mine.port ?? '?'})`
      : "the server's own daemon list does not carry it")

  // ---------------------------------------------------------------------------
  // 3. START. Out of page: the process is alive and the port is bound.
  // ---------------------------------------------------------------------------
  if (rowThere) {
    await daemonRow(daemonId).click()
    await page.waitForTimeout(250)
    await clickVerb('start')
  }
  const started = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    const row = d.find((x) => String(x.id ?? '').includes(daemonId))
    return row && row.pid && pidAlive(row.pid)
  }, 25000)
  let startedRow = (await outOfPage('/daemons')).body?.daemons?.find((x) => String(x.id ?? '').includes(daemonId))
  record('world', 'J6/start-brings-the-process-up', started,
    started ? `the daemon's own process is alive (pid ${startedRow?.pid})`
      : 'the daemon has no live process after a start')
  record('world', 'J6/the-port-is-bound', started && portBound(startedRow?.port),
    started && portBound(startedRow?.port) ? 'the port the server allocated is bound by that process'
      : 'the port the server allocated is not bound')
  await shot('started')

  // ---------------------------------------------------------------------------
  // 4. RESTART. The pid MUST change and the port MUST NOT. A restart that changed
  //    the port would be a different daemon wearing the same name.
  // ---------------------------------------------------------------------------
  const pidBefore = startedRow?.pid
  const portBefore = startedRow?.port
  if (rowThere) {
    await daemonRow(daemonId).click()
    await page.waitForTimeout(250)
    await clickVerb('restart')
  }
  const restarted = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    const row = d.find((x) => String(x.id ?? '').includes(daemonId))
    return row && row.pid && row.pid !== pidBefore && pidAlive(row.pid)
  }, 30000)
  const afterRestart = (await outOfPage('/daemons')).body?.daemons?.find((x) => String(x.id ?? '').includes(daemonId))
  record('world', 'J6/restart-brings-a-different-process', restarted,
    restarted ? `the process changed (pid ${pidBefore} -> ${afterRestart?.pid})`
      : `the process did not change across a restart (pid ${pidBefore})`)
  record('world', 'J6/restart-keeps-the-port', restarted && afterRestart?.port === portBefore,
    restarted && afterRestart?.port === portBefore ? 'the port the daemon holds survived the restart'
      : `the port changed across a restart (${portBefore} -> ${afterRestart?.port})`)

  // ---------------------------------------------------------------------------
  // 5. AN AGENT ASKS. The agent writes ONE FILE into its own project and knows
  //    nothing: no port, no key, no route, no credential. Out of page: the receipt
  //    the server wrote, and the process that actually changed.
  // ---------------------------------------------------------------------------
  const reqDir = join(projectDir, '.iahp', 'requests')
  mkdirSync(reqDir, { recursive: true })
  const reqPath = join(reqDir, `20261020T000000-restart-${daemonId}-journey.json`)
  writeFileSync(reqPath, JSON.stringify({ id: daemonId, verb: 'restart' }, null, 2))
  const settled = await until(async () => {
    try {
      const d = JSON.parse(readFileSync(reqPath, 'utf8'))
      return d.settled && typeof d.settled === 'object'
    } catch { return false }
  }, 30000)
  let receipt = null
  try { receipt = JSON.parse(readFileSync(reqPath, 'utf8')).settled ?? null } catch { receipt = null }
  record('world', 'J8/the-server-settles-the-request', settled,
    settled ? `the server wrote a receipt into the agent's own file (${receipt?.status ?? 'settled'})`
      : 'the server never settled the request the agent wrote')
  const agentRestarted = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    const row = d.find((x) => String(x.id ?? '').includes(daemonId))
    return row && row.pid && row.pid !== afterRestart?.pid && pidAlive(row.pid)
  }, 30000)
  record('world', 'J8/the-agents-request-actually-happened', agentRestarted,
    agentRestarted ? "the daemon the agent asked about really did change process"
      : "the agent's request was settled but the daemon did not change")
  record('render', 'J8/the-operator-sees-the-request', (await page.locator('[data-form="daemon-requests"]').count()) > 0,
    (await page.locator('[data-form="daemon-requests"]').count()) > 0
      ? 'the Servers screen carries a block for the requests the agent made'
      : 'the Servers screen shows no block for the agent requests')
  await shot('agent-request')

  // ---------------------------------------------------------------------------
  // 6. AN AGENT MAY NOT FORGET. The same file, a different verb. The server decides.
  // ---------------------------------------------------------------------------
  const forgetReq = join(reqDir, `20261020T000001-forget-${daemonId}-journey.json`)
  writeFileSync(forgetReq, JSON.stringify({ id: daemonId, verb: 'forget' }, null, 2))
  const refused = await until(async () => {
    try {
      const d = JSON.parse(readFileSync(forgetReq, 'utf8'))
      return d.settled && typeof d.settled === 'object'
    } catch { return false }
  }, 30000)
  let forgetReceipt = null
  try { forgetReceipt = JSON.parse(readFileSync(forgetReq, 'utf8')).settled ?? null } catch { forgetReceipt = null }
  const listNow = (await outOfPage('/daemons')).body?.daemons ?? []
  const stillThere = listNow.some((x) => String(x.id ?? '').includes(daemonId)
    || String(x.key ?? '').includes(daemonId))
  // The file's OWN contents, because 'not settled' and 'refused' are different answers and
  // only the file can say which. A request the server could not read is NEVER WRITTEN TO --
  // 'a bad request leaves nothing behind' is literally true -- so an untouched file means
  // the server never understood the request, which is a DIFFERENT defect from a refused one.
  let forgetFile = ''
  try { forgetFile = readFileSync(forgetReq, 'utf8').slice(0, 400) } catch { forgetFile = '(unreadable)' }
  const untouched = forgetFile.indexOf('settled') === -1
  // THE ASSERTION, CORRECT THIS TIME. The daemon being GONE is the FAILURE -- an agent
  // asked to forget, and the daemon it named was forgotten. The daemon being THERE, with
  // the refusal written into the agent's own file, is the PASS.
  record('world', 'J8/an-agent-may-not-forget', stillThere && (refused || untouched),
    stillThere
      ? (refused
          ? "the server refused the agent's forget, wrote the refusal into the agent's own file, and the daemon kept its row and its port"
          : 'the server left the request untouched and the daemon kept its row and its port')
      : `the agent's forget WAS HONOURED — the daemon is gone. The file said: ${forgetFile} | the list: ${JSON.stringify(listNow).slice(0, 260)}`)

  // ---------------------------------------------------------------------------
  // 7. STOP. Out of page: the process is gone and the port is free.
  // ---------------------------------------------------------------------------
  if (rowThere) {
    await daemonRow(daemonId).click()
    await page.waitForTimeout(250)
    await clickVerb('stop')
  }
  const stopped = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    const row = d.find((x) => String(x.id ?? '').includes(daemonId))
    return !row || !row.pid || !pidAlive(row.pid)
  }, 25000)
  record('world', 'J6/stop-ends-the-process', stopped,
    stopped ? 'the daemon has no live process after a stop' : 'the process is still alive after a stop')
  await shot('stopped')

  // ---------------------------------------------------------------------------
  // 8. FORGET, AND THE REFUSAL THAT COMES FIRST. A LISTED row is a REGISTERED recipe,
  //    so forget() refuses it -- and the refusal NAMES the step: delete the recipe.
  //    The journey follows that named step, and then forgets for real.
  // ---------------------------------------------------------------------------
  let refusal = ''
  if (rowThere) {
    await daemonRow(daemonId).click()
    await page.waitForTimeout(250)
    await forgetButtons().filter({ hasText: /^forget$/ }).first().click()
    const confirm = page.locator('[data-form="daemon-forget"] button', { hasText: 'confirm forget' })
    if (await confirm.count()) {
      await confirm.click()
      await until(async () => {
        refusal = await page.locator('.ic-detail').innerText().catch(() => '')
        return /recipe|delete|registered/i.test(refusal)
      }, 10000)
    }
  }
  // THE SERVER'S OWN ANSWER TO THE SAME VERB. The page's detail text is the console's
  // rendering of the refusal; the REFUSAL is a fact about the server, and the server's
  // own answer to a forget on a still-registered daemon is the witness for it. One line
  // of out-of-page reading, and the claim stops resting on the page.
  const forgetKey = mine?.key ?? daemonId
  const outOfPageForget = await outOfPage(`/daemons/${encodeURIComponent(forgetKey)}/forget`,
    { method: 'POST' })
  const forgetAnswer = JSON.stringify(outOfPageForget.body ?? {})
  const serverRefused = outOfPageForget.status >= 400
    || /still registered|remove its daemon\.json|recipe/i.test(forgetAnswer)
  const refusedWhileListed = serverRefused && /recipe|delete|registered/i.test(refusal)
  record('world', 'J6/forget-on-a-listed-row-is-refused', refusedWhileListed,
    refusedWhileListed
      ? "the server refused a forget on a listed row — its own answer says so — and the page named the step that would make it work"
      : `the server did not refuse a forget on a listed row (its own answer: ${forgetAnswer.slice(0, 200)})`)

  // The step the refusal names: the recipe goes.
  const recipePath = join(projectDir, 'daemon.json')
  const hadRecipe = existsSync(recipePath)
  if (hadRecipe) rmSync(recipePath)
  const rowSurvives = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    return d.some((x) => String(x.id ?? '').includes(daemonId))
  }, 10000)
  record('world', 'J6/a-row-whose-recipe-is-gone-keeps-its-row', rowSurvives,
    rowSurvives ? 'the row survives its recipe, holding the port until the operator frees it'
      : 'the row vanished with its recipe, and the port it held is now unreclaimable')

  if (rowSurvives) {
    await openServers()
    await daemonRow(daemonId).click()
    await page.waitForTimeout(250)
    await forgetButtons().filter({ hasText: /^forget$/ }).first().click()
    const confirm = page.locator('[data-form="daemon-forget"] button', { hasText: 'confirm forget' })
    if (await confirm.count()) await confirm.click()
  }
  const forgotten = await until(async () => {
    const d = (await outOfPage('/daemons')).body?.daemons ?? []
    return !d.some((x) => String(x.id ?? '').includes(daemonId))
  }, 25000)
  const record_gone = !Object.values(serverState()).some((r) => JSON.stringify(r).includes(daemonId))
  record('world', 'J6/forget-frees-the-port-and-the-record', forgotten && record_gone,
    forgotten && record_gone ? 'the row is gone and the server\'s own record no longer names the daemon'
      : `forget left the row (${forgotten ? 'gone from the list' : 'still listed'}) and the record (${record_gone ? 'gone' : 'present'})`)
  await shot('forgotten')

  // ---------------------------------------------------------------------------
  // 9. UNREGISTER. The operator removes the project, and it leaves the board.
  // ---------------------------------------------------------------------------
  await openSetup()
  // THE PER-ENTRY REMOVE CONTROL, FOUND BY THE ENTRY IT NAMES. The button's accessible name
  // carries the path it removes ("remove <path> from managed projects"), so targeting it by
  // the path is both exact and independent of the wording -- and it picks the MANAGED entry
  // rather than the scan-root one, which is a different list with the same word on it.
  const remove = page.locator(`[aria-label*="${projectDir}"]`).first()
  const removed = await remove.count() > 0
  if (removed) await remove.click()
  record('render', 'J4/the-entry-carries-its-own-remove', removed,
    removed ? 'the managed list carries a remove control that names the entry it removes'
      : 'the managed list carries no remove control naming the entry')
  await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).first().click()
  // WHAT "UNREGISTERED" ACTUALLY MEANS, AND IT IS NOT "gone from the list".
  //
  // docs/DESIGN.md § Unregistering: "THE UNIT THAT CAN BE UNREGISTERED IS A DIRECTORY
  // ENTRY, NOT A PROJECT", and the clear-all confirmation is "honest that a rescan is a
  // union merge so clearing unregisters nothing". The project is still under a scan root,
  // so a rescan REDISCOVERS it -- and the declaration the operator removed is gone, while
  // the project remains as a DISCOVERED one. The operator's act was to stop DECLARING it,
  // and that is what the server's own `origin` says: "declared" before, and not after.
  //
  // Asserting "gone from the list" would be asserting something the product has explicitly
  // promised it does NOT do, and the journey would be wrong in the direction that hides a
  // real defect.
  const undeclared = await until(async () => {
    const r = await outOfPage('/projects')
    const ps = Array.isArray(r.body) ? r.body : (r.body?.projects ?? [])
    const mine = ps.find((p) => String(p.key ?? '').includes('operator-journey'))
    return mine && mine.origin !== 'declared'
  }, 30000)
  const r2 = await outOfPage('/projects')
  const ps2 = Array.isArray(r2.body) ? r2.body : (r2.body?.projects ?? [])
  const mine2 = ps2.find((p) => String(p.key ?? '').includes('operator-journey'))
  record('world', 'J4/the-declaration-is-gone', undeclared,
    undeclared
      ? `the project is no longer DECLARED (origin: ${mine2?.origin ?? 'gone'}) — a rescan still discovers it, which is the union merge and what the page says`
      : `the project is still declared (origin: ${mine2?.origin ?? 'gone'}) after the operator removed it`)
  await shot('unregistered')
} catch (err) {
  record('harness', 'J0/the-journey-ran-to-the-end', false, `the journey threw: ${err?.message ?? err}`)
} finally {
  await ctx.close().catch(() => {})
  await browser.close().catch(() => {})
}

writeFileSync(join(out, 'journey.json'), JSON.stringify({ pass, fail, results, noise }, null, 2))
console.log(`operator-journey: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
