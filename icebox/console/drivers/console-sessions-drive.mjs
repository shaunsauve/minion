// Drive E15.26's four flows through the PAGE, not through HTTP.
//
// E15.19 already proved the route. What this proves is that an operator can reach it: a
// session selected on screen receives a prompt, a project with no session gets the session the
// operator named and then the payload, a refused target does not receive it, and an empty
// start adds no send row.
//
// WHAT THIS FILE DOES NOT DO: it never asserts a pane's contents. The page cannot see a
// tmux pane and neither can this script honestly — a browser reading its own fetch
// response and calling that delivery is the status-as-effect inversion the whole project
// is written against. The shell wrapper owns `tmux capture-pane` and makes that call; here
// the job is to drive the UI and record what the UI said.
//
// EVERY tmux name this script invents is `e1526-<token>-<what>`, in that order, because
// the wrapper kills by the prefix `^e1526-<token>-` and nothing else. Two names here were
// `e1526-<what>-<token>` and one of them leaked a live session into the operator's list;
// the wrapper's before/after guard caught it, which is the only reason it was noticed.
//
// usage: node iahp-desktop/console/drivers/console-sessions-drive.mjs <base-url> <out-dir> <session> <beta-session> <token>
// exit:  0 every flow driven · 2 the page errored, or a flow could not be driven

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, upSession, newSession, token] = process.argv.slice(2)
if (!base || !out || !upSession || !newSession || !token) {
  console.error('usage: node iahp-desktop/console/drivers/console-sessions-drive.mjs <base-url> <out-dir> <session> <beta-session> <token>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

const record = {}

// THE SETTLEMENT OF EVERY READING THIS DRIVER TAKES, declared once, here.
//   world — the reading was taken from OUTSIDE the console: the server's own answer, a file
//           on disk, the machine, a real process.
//   page  — the reading is the console's own word or its pixels.
//   self  — the driver INVENTED it: a prompt it sent, a name it chose. It is an input to a
//           check, not evidence, and it is neither the world's nor the page's.
//
// This suite's WRAPPER turns these readings into claims, and the wrapper is outside the
// population `iahp-desktop/console/drivers/console-claim-settlement.py` reads — so the check REPORTS these
// readings rather than judging the suite on them. A suite whose wrapper settles its claim
// against tmux, git or the file on disk is NOT a suite that rests on the page's word; it is
// a suite whose DRIVER brings the page's word and whose WRAPPER brings the witness.
const READING_KINDS = {
  afterStartRows: 'page',
  alphaRows: 'page',
  betaEmptyBody: 'page',
  betaLedger: 'page',
  betaPrompt: 'self',
  betaRows: 'page',
  betaSession: 'self',
  betaStatus: 'page',
  confirmButtonsInView: 'page',
  ledgerOnSelection: 'page',
  liveness: 'page',
  refusedLedger: 'page',
  refusedPrompt: 'self',
  refusedSession: 'self',
  refusedStatus: 'page',
  startStatus: 'self',
  startedSession: 'self',
  startedSessionDetail: 'page',
  startedSessionLedger: 'page',
  terminateCancelStatus: 'page',
  terminateConfirm: 'page',
  terminateStatus: 'page',
  terminatedSession: 'self',
  upLedger: 'page',
  upPrompt: 'self',
  upStatus: 'page',
}

async function openProject(name) {
  await page.locator('.ic-switcher-current').click()
  await page.locator('.ic-switcher-row', { hasText: name }).first().click()
  await page.waitForTimeout(400)
}

async function openSessions() {
  await page.locator('.ic-nav-item[data-domain="sessions"]').click()
  await page.waitForTimeout(400)
}

async function ledger() {
  const box = page.locator('.ic-ledger')
  if (await box.count() === 0) return null
  return (await box.innerText()).replace(/\s*\n\s*/g, ' | ')
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')

// ---- 1. a session that was already running ------------------------------------------
await openProject('alpha')
await openSessions()
record.alphaRows = await page.locator('.ic-row[data-session]').allInnerTexts()
await page.locator(`.ic-row[data-session="${upSession}"]`).click()
await page.waitForTimeout(200)
// § Sessions says the detail says WHEN liveness was read. The first pass never pressed
// the control, so the judge could see that liveness is not stored and could not see that
// the page can date it — an unexercised control proves nothing either way.
await page.locator('.ic-liveness button').click()
await page.waitForTimeout(800)
record.liveness = await page.locator('.ic-liveness').innerText()
await page.screenshot({ path: join(out, '10-session-selected.png') })

const prompt = `E1526-UP-${token}`
await page.locator('.ic-detail [data-form="inject"] input[name="text"]').fill(prompt)
await page.locator('.ic-detail [data-form="inject"] button').click()
// THE INJECT'S OWN ANSWER, NOT A FIXED SLEEP. The ledger block and the status line are
// both written by the inject's response handler, so a fixed wait reads whichever of them
// has not arrived yet — and on a loaded machine that is the ledger. Measured 2026-10-20:
// the prompt had reached the tmux session and the check still read "ledger was: None",
// because the block had not been written yet. A check that fails on a machine that is
// busy rather than on a product that is broken is a check that teaches the wrong thing.
await page.waitForSelector('.ic-ledger', { timeout: 30000 }).catch(() => {})
record.upPrompt = prompt
record.upLedger = await ledger()
record.upStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '11-injected.png') })

// ---- 1b. the terminate confirm, opened and cancelled ----------------------------
// § Sessions requires terminate to confirm, name the session, and say work may be lost.
// The first drive never pressed it, so the judge could only record "cannot judge" — an
// unpressed control proves nothing. Cancelled rather than confirmed, because the session is
// still needed; the real terminate happens at the end against a session nothing depends on.
await page.locator('.ic-detail [data-form="terminate"] button').click()
// WAIT FOR THE CONFIRM/CANCEL PAIR, RATHER THAN GUESSING HOW LONG THE PANEL TAKES TO
// PAINT IT. A fixed 300ms is a guess about the browser, and it fails on a loaded
// machine -- the click below timed out and took the suite to exit 2, on a run that
// passed alone. Same treatment as the second terminate further down.
const confirmPairDeadline = Date.now() + 15000
let cancelReady = false
while (Date.now() < confirmPairDeadline) {
  if (await page.locator('.ic-detail [data-form="terminate"] button', { hasText: 'cancel' }).count() > 0) { cancelReady = true; break }
  await page.waitForTimeout(150)
}
if (!cancelReady) throw new Error('the terminate control never offered its cancel')
record.terminateConfirm = await page.locator('.ic-detail [data-form="terminate"]').innerText()
// Whether the buttons are actually ON SCREEN when the confirm opens, measured rather than
// eyeballed: a destructive control whose buttons sit below the fold is a dialog the
// operator has to go looking for.
record.confirmButtonsInView = await page.evaluate(() => {
  const box = document.querySelector('.ic-detail [data-form="terminate"]')
  if (box === null) return null
  const panel = box.closest('.ic-detail')
  if (panel === null) return null
  const pr = panel.getBoundingClientRect()
  return [...box.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect()
    return { label: b.textContent, inView: r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5 }
  })
})
await page.screenshot({ path: join(out, '11b-terminate-confirm.png') })
// WAIT FOR THE CANCEL CONTROL TO BE THERE **AND ON SCREEN**, then scroll it into view
// before pressing it.
//
// Two failures hide in one line, and this drive has now met both. The control APPEARS on a
// state change, and a fixed 300ms is a guess about how long the browser takes to paint it.
// And the confirm pair can sit BELOW THE FOLD of the detail panel -- the daemon-forget suite
// measures exactly that ("whether the buttons are actually ON SCREEN when the confirm opens,
// measured rather than eyeballed") -- and Playwright's click waits for VISIBILITY, so a
// button that is present and scrolled out of the panel is a click that never lands.
//
// So: wait for it to be visible, scroll it into view, and press it.
const cancelBox = page.locator('.ic-detail [data-form="terminate"] button', { hasText: 'cancel' })
const cancelDeadline = Date.now() + 15000
let cancelVisible = false
while (Date.now() < cancelDeadline) {
  if (await cancelBox.count() > 0 && await cancelBox.first().isVisible().catch(() => false)) {
    cancelVisible = true
    break
  }
  await page.waitForTimeout(150)
}
if (!cancelVisible) throw new Error('the terminate control never offered a cancel that was on screen')
await cancelBox.first().scrollIntoViewIfNeeded().catch(() => {})
await cancelBox.first().click()
await page.waitForTimeout(300)
record.terminateCancelStatus = await page.locator('.ic-status').innerText()

// ---- 2. a project with no session --------------------------------------------------
await openProject('beta')
await openSessions()
record.betaEmptyBody = await page.locator('.ic-domain-body').innerText()
await page.screenshot({ path: join(out, '12-no-session.png') })

const betaPrompt = `E1526-NEW-${token}`
const betaForm = page.locator('.ic-domain-body [data-form="inject"]')
await betaForm.locator('input[name="session"]').fill(newSession)
await betaForm.locator('input[name="agent"]').fill('bash')
await betaForm.locator('input[name="text"]').fill(betaPrompt)
await betaForm.locator('button').click()
await page.waitForTimeout(4000)
record.betaPrompt = betaPrompt
record.betaSession = newSession
// Read BEFORE re-opening the domain: opening one clears the status line, which is
// correct behaviour (a sentence from the previous request reads as this one's answer)
// and would otherwise make this record an empty string about a request that succeeded.
record.betaStatus = await page.locator('.ic-status').innerText()
record.betaLedger = await ledger()
await openSessions()
record.betaRows = await page.locator('.ic-row[data-session]').allInnerTexts()
await page.screenshot({ path: join(out, '13-started-and-sent.png') })

// ---- 3. a target that is neither ------------------------------------------------
// beta now HAS a session, so a name that is not it is refused by the server's own rule.
// Typed into the form on screen rather than posted around it: the claim being tested is
// that the refusal reaches the operator, and a fetch the page never shows would prove the
// route and nothing about the screen.
const refusedName = `e1526-${token}-nope`
const refusedPrompt = `E1526-REFUSED-${token}`
await page.locator(`.ic-row[data-session="${newSession}"]`).click()
await page.waitForTimeout(200)
const injectForm = page.locator('.ic-detail [data-form="inject"]')
await injectForm.locator('input[name="session"]').fill(refusedName)
await injectForm.locator('input[name="text"]').fill(refusedPrompt)
await injectForm.locator('button').click()
await page.waitForTimeout(2000)
record.refusedPrompt = refusedPrompt
record.refusedSession = refusedName
record.refusedStatus = await page.locator('.ic-status').innerText()
record.refusedLedger = await ledger()
// The ledger block for a session that received a payload one step earlier, now reached by
// SELECTION rather than by having just injected — which is the half that was page state.
record.ledgerOnSelection = record.refusedLedger
await page.screenshot({ path: join(out, '13b-refused.png') })

// ---- 4. an empty start adds no send row -----------------------------------------
// On GAMMA, which has no session: start() refuses a second live pane in a project that
// already has one, so doing this on alpha or beta would test that refusal instead and
// the "no send row" check would pass for the wrong reason.
await openProject('gamma')
await openSessions()
const startedSession = `e1526-${token}-empty`
await page.locator('[data-form="start"] input[name="start-name"]').first().fill(startedSession)
await page.locator('[data-form="start"] button').first().click()
// WAIT FOR THE SESSION TO BE CREATED, RATHER THAN GUESSING HOW LONG THAT TAKES.
//
// This was a fixed 2500ms, and on a loaded machine 2.5s was not enough for a tmux
// session to start: the row was not in the list, and the click below timed out and took
// the whole suite to exit 2. It passed one run in four, which is a race wearing a
// duration's clothes.
//
// The wait is on the STATUS LINE, and that is deliberate rather than incidental. The
// status line names the session it created, so waiting for it proves the session exists
// WITHOUT making a request -- and a request is what CLEARS the status line, so a wait
// that polled the sessions list would have cleared the very sentence the shot below
// exists to photograph. The shot is taken before the selection for exactly that reason,
// and this keeps that order intact.
let startSaid = ''
const startDeadline = Date.now() + 30000
while (Date.now() < startDeadline) {
  startSaid = await page.locator('.ic-status').innerText()
  if (startSaid.includes(startedSession)) break
  await page.waitForTimeout(250)
}
record.startedSession = startedSession
record.startStatus = startSaid
// Shot taken HERE, before anything else is clicked. The status line clears when the next
// request starts, and selecting the new session to show its empty ledger is a request — so
// the previous capture proved the empty ledger and lost the sentence that said the session
// was created. Two shots, each taken where its own evidence exists.
await page.screenshot({ path: join(out, '14a-start-said.png') })
await openSessions()
record.afterStartRows = await page.locator('.ic-row[data-session]').allInnerTexts()
// SELECT it, so the still shows the started session's own ledger — which should be empty.
// Leaving it unselected made the screenshot silent about the clause it was taken for.
await page.locator(`.ic-row[data-session="${startedSession}"]`).click()
await page.waitForTimeout(600)
record.startedSessionLedger = await ledger()
record.startedSessionDetail = await page.locator('.ic-detail').innerText()
await page.screenshot({ path: join(out, '14-empty-start.png') })

// ---- 5. terminate, for real ------------------------------------------------------
// On a session created here for this and nothing else, in a project nothing else touches.
// The harness asks tmux its questions after the drive finishes, so any session this step
// destroys cannot also be the subject of an "it exists" check — terminating beta's session
// made three earlier assertions fail for a reason unrelated to what they test.
const doomed = `e1526-${token}-doomed`
await openProject('delta')
await openSessions()
await page.locator('[data-form="start"] input[name="start-name"]').first().fill(doomed)
await page.locator('[data-form="start"] button').first().click()
// Same discipline as the first start: wait for the STATUS to name the session, then for
// the ROW to be in the list. The list is re-read on navigation, so a session that started
// after the last re-read is not in it, and a blind click on a row that is not there yet
// times out and takes the suite with it.
let doomedSaid = ''
const doomedDeadline = Date.now() + 30000
while (Date.now() < doomedDeadline) {
  doomedSaid = await page.locator('.ic-status').innerText()
  if (doomedSaid.includes(doomed)) break
  await page.waitForTimeout(250)
}
let doomedRow = false
while (Date.now() < doomedDeadline) {
  await openSessions()
  if (await page.locator(`.ic-row[data-session="${doomed}"]`).count() > 0) { doomedRow = true; break }
  await page.waitForTimeout(400)
}
if (!doomedRow) throw new Error(`the session '${doomed}' started (status: ${doomedSaid}) but its row never appeared in the list`)
await page.locator(`.ic-row[data-session="${doomed}"]`).click()
await page.waitForTimeout(300)
await page.locator('.ic-detail [data-form="terminate"] button').click()
// WAIT FOR THE CONFIRM CONTROL TO APPEAR. It is a state change in the detail panel, and
// a fixed 300ms is a guess about how long the browser takes to paint it -- a guess that
// fails on a loaded machine and passes on a quiet one.
const confirmDeadline = Date.now() + 15000
let confirmReady = false
while (Date.now() < confirmDeadline) {
  if (await page.locator('.ic-detail [data-form="terminate"] button', { hasText: 'confirm terminate' }).count() > 0) { confirmReady = true; break }
  await page.waitForTimeout(150)
}
if (!confirmReady) throw new Error('the terminate control never offered its confirm')
await page.locator('.ic-detail [data-form="terminate"] button', { hasText: 'confirm terminate' }).click()
await page.waitForTimeout(1500)
record.terminatedSession = doomed
record.terminateStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '15a-terminate-said.png') })
await openSessions()
await page.screenshot({ path: join(out, '15-terminated.png') })

await ctx.close()
await browser.close()

writeFileSync(join(out, 'drive.json'), JSON.stringify(record, null, 1) + '\n')
writeFileSync(join(out, 'console-messages.txt'), noise.join('\n') + '\n')

const errors = pageErrors(noise)
if (errors.length > 0) {
  console.error(`the page reported ${errors.length}:`)
  for (const e of errors) console.error(`  ${e}`)
  process.exit(2)
}
console.log('drove four flows; evidence in drive.json')
