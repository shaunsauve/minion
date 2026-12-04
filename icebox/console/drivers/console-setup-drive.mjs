// Drive E18.1's Setup flow: the state five domains fall back to when the server has nothing
// registered, and the Setup domain itself.
//
// WHY ALL FIVE AND NOT ONE. `showsSetup()` covers board, sessions, worktrees, apocrypha and
// schedule — `docs/DESIGN.md` § Shell's own set, with servers deliberately excluded because a
// daemon a skill registered needs no project. E15.25's L0 verdict captured two of the five and
// recorded the other three as unjudged. Five domains sharing one fallback either say the same
// thing or they do not, and that is only answerable by looking at all five.
//
// usage: node iahp-desktop/console/drivers/console-setup-drive.mjs <base-url> <out-dir> <directory-to-add>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, addRoot] = process.argv.slice(2)
if (!base || !out || !addRoot) {
  console.error('usage: node iahp-desktop/console/drivers/console-setup-drive.mjs <base-url> <out-dir> <directory-to-add>')
  process.exit(64)
}

// THE CAPTURE RUNG IS DECLARED, NOT TYPED HERE: engine, headless, viewport and the page's
// own complaint log all come from `.agents.json` -> harness, and the rung is probed on every
// run (`_shared/harness-rung.mjs`). A missing engine exits 3 from there — unavailable, not
// failed.
mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

const record = { fallback: {}, card: {}, headMeta: {} }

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
  afterSave: 'page',
  afterStale: 'page',
  beforeSave: 'page',
  genericFallback: 'page',
  navEntries: 'page',
  outOfBand: 'page',
  sessionsDiffersFromGeneric: 'page',
  sessionsText: 'page',
  setupFields: 'page',
  setupLabels: 'page',
  setupText: 'page',
}

// The setup fallback is rendered synchronously from state the shell already holds — there is no
// per-domain read to wait on, which is why this waits for the body to carry text rather than for
// a response. A fixed sleep would be a guess about a render that has already happened.
async function bodyText() {
  await page.waitForFunction(
    () => (document.querySelector('.ic-pane, .ic-domain, main')?.textContent || '').trim().length > 0,
    null, { timeout: 15000 }).catch(() => {})
  return await page.evaluate(() => {
    const el = document.querySelector('.ic-domain') || document.querySelector('main') || document.body
    return (el.textContent || '').replace(/\s+/g, ' ').trim()
  })
}

await page.goto(base, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(700)
record.navEntries = await page.locator('.ic-nav-item').allInnerTexts()

// 1. The Setup domain itself: the explanation, the roots field, and managed as its OWN list.
await page.locator('.ic-nav-item[data-domain="setup"]').click()
record.setupText = await bodyText()
record.setupFields = await page.locator('input, textarea').evaluateAll(
  (els) => els.map((e) => ({ name: e.getAttribute('name'), placeholder: e.getAttribute('placeholder') })))
record.setupLabels = await page.locator('.ic-pane-head, .ic-field-label').allInnerTexts()
await page.screenshot({ path: join(out, '95-setup.png'), fullPage: true })

// 2. All five domains that fall back to it. Captured in § Shell's own order so the frames can be
//    compared against each other: five screens claiming one condition must claim it identically.
for (const d of ['board', 'sessions', 'worktrees', 'apocrypha', 'schedule']) {
  await page.locator(`.ic-nav-item[data-domain="${d}"]`).click()
  const text = await bodyText()
  record.fallback[d] = text
  // THE CARD ALONE, WITHOUT THE DOMAIN HEADING. Comparing whole-body text makes any two
  // domains differ on the heading word, so "Sessions says something Board does not" passed
  // while the two screens were identical below the title — the third vacuous pass in this
  // harness, and the same mistake each time: asserting on a string that carries the answer.
  record.card[d] = await page.locator('.ic-unavailable').first().innerText()
    .then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '')
  record.headMeta[d] = await page.locator('.ic-counts, .ic-pane-head').first().innerText()
    .then((t) => t.trim()).catch(() => '')
  await page.screenshot({ path: join(out, `96-fallback-${d}.png`), fullPage: true })
}

// 3. Sessions specifically: § Setup says an empty managed list is named ON the Sessions screen
//    as the reason its list is empty. That is a DIFFERENT sentence from the generic fallback,
//    so it is recorded beside the generic one and compared — not screenshotted again.
//
//    NO SECOND FRAME. This used to re-capture Sessions under a second filename, and the two
//    files came out byte-identical: one observation filed twice, which an L0 judge caught by
//    hashing them. A capture set that contains the same frame under two names invites a reader
//    to count it as two pieces of evidence.
record.sessionsText = record.fallback.sessions
record.genericFallback = record.fallback.board
record.sessionsDiffersFromGeneric = record.card.sessions !== record.card.board

// 4. THE SAVE, which is the half of this screen that was missing. The operator types a real
//    directory and presses save; § Setup makes the rescan part of that press.
await page.locator('.ic-nav-item[data-domain="setup"]').click()
await bodyText()
await page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]').fill(addRoot)
await page.locator('[data-form="setup-roots"] textarea[name="managed"]').fill(addRoot)
record.beforeSave = {
  stateWord: await page.locator('[data-form="setup-save"]').innerText().catch(() => ''),
}
await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
// The rescan is a real registry walk, so this waits for the page to say something rather than
// for a fixed interval — but it is bounded, because a save that never answers is a finding.
await page.waitForFunction(() => (document.querySelector('.ic-status')?.textContent || '').trim().length > 0,
  null, { timeout: 20000 }).catch(() => {})
await page.waitForTimeout(1500)
record.afterSave = {
  status: await page.locator('.ic-status').innerText().then((t) => t.trim()).catch(() => ''),
  stateWord: await page.locator('[data-form="setup-save"]').innerText().then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => ''),
  rootsText: await page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]').inputValue().catch(() => ''),
}
await page.screenshot({ path: join(out, '97-setup-saved.png'), fullPage: true })

// 5. ANOTHER WRITER MOVES THE FILE UNDERNEATH, and the page's next save must be refused.
//
//    The second writer is a real `PATCH /config` from this origin, not a stub: the digest gate
//    exists for a concurrent write or a human's editor save between the page's read and its
//    write, and the only way to prove the gate is to be that second writer. § Setup is explicit
//    about what must then happen — the page re-reads and asks again, and does not merge.
record.outOfBand = await page.evaluate(async () => {
  const cur = await (await fetch('/config')).json()
  const res = await fetch('/config', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ digest: cur.digest, set: { managed: [] } }),
  })
  return { status: res.status, digestBefore: cur.digest }
})
// The page still holds the digest from ITS last read, which is now stale. Type something and
// save: the refusal is the subject, and so is what happens to the typing.
await page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]').fill(addRoot + '\n')
await page.locator('[data-form="setup-save"] button', { hasText: 'save and rescan' }).click()
await page.waitForTimeout(2000)
record.afterStale = {
  status: await page.locator('.ic-status').innerText().then((t) => t.trim()).catch(() => ''),
  inlineRefusal: await page.locator('[data-form="setup-save"] .ic-inline-refusal').innerText()
    .then((t) => t.trim()).catch(() => ''),
  stateWord: await page.locator('[data-form="setup-save"]').innerText().then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => ''),
  rootsText: await page.locator('[data-form="setup-roots"] textarea[name="scanRoots"]').inputValue().catch(() => ''),
}
await page.screenshot({ path: join(out, '98-setup-stale.png'), fullPage: true })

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
console.log('drove the setup flow across all five fallback domains; evidence in drive.json')
