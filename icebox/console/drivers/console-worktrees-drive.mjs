// Drive E18.1's Worktrees flow: the deleting surface, in the three states it can be in.
//
// WHY THREE STATES AND NOT ONE. Worktrees is the only screen in the console that fronts a
// deleting verb, and a deleting surface seen only with rows has its empty and refusing states
// unjudged — which are the two a person meets when something has gone wrong. So: a project with
// a reapable branch, a project whose branch is quarantined and must NOT be offered for deletion,
// and a project with nothing to reap at all.
//
// It records what the UI said. Whether the rows match the reaper's own porcelain is the shell
// wrapper's question, asked against `_shared/worktree-reap.sh` directly.
//
// usage: node minion-watch/console/drivers/console-worktrees-drive.mjs <base-url> <out-dir> <reapable> <quarantine> <nothing>

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, reapable, quarantine, nothing] = process.argv.slice(2)
if (!base || !out || !reapable || !quarantine || !nothing) {
  console.error('usage: node minion-watch/console/drivers/console-worktrees-drive.mjs <base-url> <out-dir> <reapable> <quarantine> <nothing>')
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
// population `minion-watch/console/drivers/console-claim-settlement.py` reads — so the check REPORTS these
// readings rather than judging the suite on them. A suite whose wrapper settles its claim
// against tmux, git or the file on disk is NOT a suite that rests on the page's word; it is
// a suite whose DRIVER brings the page's word and whose WRAPPER brings the witness.
const READING_KINDS = {
  // THE THREE STATES, EACH A READING OF ITS OWN. A driver that declares only the
  // top-level keys it happens to think of leaves the rest of its readings undeclared, and
  // an undeclared reading is one nobody can settle a claim on. The wrapper names these
  // three by the tag it wrote them under, so the check can resolve them.
  '90-worktrees-reapable': 'page',
  '92-worktrees-quarantine': 'page',
  '94-worktrees-nothing': 'page',
  detail: 'page',
  navEntries: 'page',
  quarantineDetail: 'page',
}

// WAIT FOR THE LIST TO SETTLE, NOT FOR A DURATION. Opening this domain forks a reap preview per
// repo, which is a subprocess — a fixed sleep reads whatever happened to arrive and reported an
// empty list on a populated project about every other run elsewhere in this suite.
// WAIT FOR THE PREVIEW RESPONSE, because this domain has no loading marker to wait on.
// `.ic-empty` reading "reading" is the GENERIC list body's signal, and Worktrees renders its own
// body — so waiting on that marker returns immediately and the assertion reads the project it
// just navigated away from. Three states captured in a row made that unmistakable: the
// quarantine frames held the reapable project's rows.
//
// The reap preview is a POST per project, so the response IS the arrival of this project's data.
async function withPreview(action) {
  const wait = page.waitForResponse((r) => /\/reap\/.*\/preview/.test(r.url()), { timeout: 20000 })
    .catch(() => null)
  await action()
  await wait
  await page.waitForTimeout(200)   // the render that follows the response
}

async function pick(name) {
  await withPreview(async () => {
    await page.locator('.ic-switcher-current').click()
    await page.locator('.ic-switcher-row', { hasText: name }).first().click()
  })
  // And the switcher itself must say the new name before anything is read off the page.
  await page.locator('.ic-switcher-current', { hasText: name }).waitFor({ timeout: 15000 })
    .catch(() => {})
}

async function openWorktrees() {
  await withPreview(async () => {
    await page.locator('.ic-nav-item[data-domain="worktrees"]').click()
  })
}

// WAIT FOR THE ROW COUNT TO STOP MOVING before reading it. Waiting on the preview response is
// not enough on its own: `pick()` and `openWorktrees()` each trigger one, so the first matching
// response can be the PREVIOUS screen's — the detail below proved it, showing the row's fields
// while the count had read 0 a moment earlier. Two equal consecutive reads is the condition, and
// it settles honestly on 0 for a project with nothing to reap.
async function stableRows() {
  let last = -1
  for (let i = 0; i < 40; i++) {
    const n = await page.locator('.ic-row[data-branch]').count()
    const drawn = await page.locator('[data-form="reap-domain"]').count()
    if (drawn > 0 && n === last) return n
    last = n
    await page.waitForTimeout(250)
  }
  return last
}

async function readState(tag) {
  const rows = page.locator('.ic-row[data-branch]')
  const n = await stableRows()
  const state = {
    rowCount: n,
    rows: n > 0 ? await rows.allInnerTexts() : [],
    // The empty state lives in `.ic-empty`, not in a pane wrapper — reading the wrapper
    // returned '' for all three states, which would have made "says nothing" unfalsifiable.
    // ONLY the LIST's empty statements, never the detail pane's. `.ic-empty` matches both, and
    // the detail always says "no row is selected" — so an unscoped read makes "the list says
    // nothing" unfalsifiable: the check passes on the detail's text for a list that is blank.
    emptyText: await page.evaluate(() => Array.from(document.querySelectorAll('.ic-empty'))
      .filter((e) => e.closest('.ic-detail') === null)
      .map((e) => (e.textContent || '').trim())),
    bodyText: await page.locator('.ic-rows, .ic-empty').allInnerTexts().catch(() => []).then(
      (a) => a.join(' ')),
    // Apply is a DOMAIN action and § Worktrees requires it drawn and INERT, with a label
    // naming which half is missing. Both its presence and its capability are recorded, because
    // a control that is absent and one that looks ready to send are opposite failures.
    // The whole domain-actions region: `unavailableButton()` puts the REASON in a sibling
    // `.ic-field-label`, not inside the button, so reading elements that merely match /apply/
    // returns the word "apply" and nothing about why it is inert.
    applyPresent: await page.locator('[data-form="reap-domain"]').count() > 0,
    applyText: await page.locator('[data-form="reap-domain"]').innerText().catch(() => ''),
    applyCapability: await page.locator('[data-form="reap-domain"] [data-capability]').first()
      .getAttribute('data-capability').catch(() => null),
  }
  record[tag] = state
  await page.screenshot({ path: join(out, `${tag}.png`), fullPage: true })
  return state
}

await page.goto(base, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(600)
record.navEntries = await page.locator('.ic-nav-item').allInnerTexts()

// 1. A project with a reapable branch — rows present, each saying what it is and why.
await pick(reapable)
await openWorktrees()
await readState('90-worktrees-reapable')
const first = page.locator('.ic-row[data-branch]').first()
if (await first.count() > 0) {
  await first.click()
  await page.waitForTimeout(400)
  record.detail = {
    text: await page.locator('.ic-detail').innerText().catch(() => ''),
    // § Worktrees: the raw preview sits behind a disclosure labelled "the reaper's own output".
    rawDisclosure: await page.locator('.ic-raw summary').allInnerTexts().catch(() => []),
    // Recorded, but NOT evidence for a perceptual verdict. A computed fontFamily is a DOM
    // claim; an L0 judge reading these frames rejected it as hearsay and was right to —
    // "monospace and unwrapped" is a statement about pixels. The capture below is what can
    // actually settle it.
    rawFontClaim: await page.locator('.ic-raw-body').first().evaluate(
      (el) => getComputedStyle(el).fontFamily, ).catch(() => ''),
    // Is the disclosure inside the DETAIL, where § Worktrees puts it, or in the list column?
    rawInDetail: await page.locator('.ic-detail .ic-raw').count().catch(() => 0),
  }
  await page.screenshot({ path: join(out, '91-worktrees-detail.png'), fullPage: true })

  // OPEN IT. Every previous frame had the disclosure collapsed, so no pixel of the reaper's
  // output was ever captured and the one thing § Worktrees says about it — monospace, unwrapped
  // — could not be judged at all. A capture that cannot answer the question it was taken for is
  // the gap this frame closes.
  //
  // SET IT OPEN, DO NOT CLICK IT. A click TOGGLES, and this panel re-renders whenever its
  // state changes — a late preview response landing between the click and the read closes the
  // disclosure again, and the read then returns nothing from a frame that shows nothing. That
  // is intermittent by construction: the same harness passed twice and failed once on the same
  // code. Setting `open` is idempotent, and setting it inside the wait means a re-render that
  // closes it is simply re-opened on the next poll.
  const d = page.locator('.ic-detail .ic-raw, .ic-raw').first()
  if (await d.count() > 0) {
    record.detail.rawTextVisible = await page.waitForFunction(() => {
      const box = document.querySelector('.ic-detail .ic-raw') || document.querySelector('.ic-raw')
      if (box !== null) box.open = true
      const body = document.querySelector('.ic-raw-body')
      const text = (body?.textContent || '').trim()
      return text.length > 0 ? text : false
    }, null, { timeout: 8000 }).then((h) => h.jsonValue()).catch(() => '')
    // And the frame is taken with it open, because the clause this capture exists for —
    // monospace and unwrapped — is a statement about pixels, not about textContent.
    await page.screenshot({ path: join(out, '91b-worktrees-raw-open.png'), fullPage: true })
  }
}

// 2. A project whose branch is quarantined. § Worktrees: the row carries "adjudicate" as TEXT,
//    not only a colour, and nothing here may offer to delete it.
await pick(quarantine)
await openWorktrees()
await readState('92-worktrees-quarantine')
const q = page.locator('.ic-row[data-branch]').first()
if (await q.count() > 0) {
  await q.click()
  await page.waitForTimeout(400)
  record.quarantineDetail = await page.locator('.ic-detail').innerText().catch(() => '')
  await page.screenshot({ path: join(out, '93-worktrees-quarantine-detail.png'), fullPage: true })
}

// 3. Nothing to reap — the state that must read as "nothing to do" rather than "not read yet".
await pick(nothing)
await openWorktrees()
await readState('94-worktrees-nothing')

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
console.log('drove the worktrees flow in three states; evidence in drive.json')
