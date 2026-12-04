// Drive E15.27's flow through the PAGE: list the projects, rescan to pick up a repo that
// was created after the server started, open it, open its board, change one card's
// priority.
//
// WHAT THIS FILE DOES NOT DO: it never reads the TODO file. Whether the priority change
// landed is a question about a file on disk, and a page confirming its own write is the
// inversion this project is written against. The shell wrapper reads the file, before and
// after, and makes that call.
//
// usage: node iahp-desktop/console/drivers/console-board-drive.mjs <base-url> <out-dir> <new-project> <card-id>
// exit:  0 the flow was driven · 2 the page errored or a step could not be driven

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, newProject, cardId] = process.argv.slice(2)
if (!base || !out || !newProject || !cardId) {
  console.error('usage: node iahp-desktop/console/drivers/console-board-drive.mjs <base-url> <out-dir> <new-project> <card-id>')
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
  badgeAfter: 'page',
  badgeBefore: 'page',
  boardHead: 'page',
  cardRows: 'page',
  cardRowsAfter: 'page',
  deleteCancelStatus: 'page',
  deleteConfirm: 'page',
  detailBefore: 'page',
  doingRows: 'page',
  heldDetail: 'page',
  idWidths: 'page',
  lanesVisible: 'page',
  listSequence: 'page',
  moveStatus: 'page',
  projectsAfter: 'page',
  projectsBefore: 'page',
  rescanStatus: 'page',
  taskPriorityOnCard: 'page',
  taskPriorityStateWord: 'page',
  taskPriorityStatus: 'page',
}

async function openProject(name) {
  await page.locator('.ic-switcher-current').click()
  await page.locator('.ic-switcher-row', { hasText: name }).first().click()
  await page.waitForTimeout(500)
}

async function openBoard() {
  await page.locator('.ic-nav-item[data-domain="board"]').click()
  await page.waitForTimeout(600)
}

async function switcherNames() {
  await page.locator('.ic-switcher-current').click()
  await page.waitForTimeout(200)
  const names = await page.locator('.ic-switcher-row').allInnerTexts()
  await page.locator('.ic-switcher-current').click()
  await page.waitForTimeout(150)
  return names
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')

// 1. the project list BEFORE the rescan — the new repo must be absent, or the rescan
// below proves nothing.
record.projectsBefore = await switcherNames()
await page.screenshot({ path: join(out, '20-projects-before.png') })

// 2. rescan, from the page
await page.getByRole('button', { name: 'rescan' }).click()
await page.waitForTimeout(2500)
record.rescanStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '21-rescanned.png') })
record.projectsAfter = await switcherNames()

// 3. open the repo that appeared, and its board
await openProject(newProject)
await openBoard()
record.boardHead = await page.locator('.ic-domain-head').innerText()
record.cardRows = await page.locator('.ic-row[data-card]').allInnerTexts()
record.lanesVisible = await page.locator('.ic-rows').count()
await page.screenshot({ path: join(out, '22-board.png') })

// Which lists are reachable, and that only ONE is on screen at a time.
record.listSequence = []
for (let i = 0; i < 3; i++) {
  record.listSequence.push({
    head: await page.locator('.ic-list-nav').innerText(),
    cards: await page.locator('.ic-row[data-card]').allInnerTexts(),
  })
  await page.locator('.ic-list-nav button').click()
  await page.waitForTimeout(300)
  // Shot of a list that is NOT the first one, taken while it is up.
  if (i === 1) await page.screenshot({ path: join(out, '23-third-list.png') })
}
// The loop above already clicked three times, which is one full cycle — backlog, doing,
// done and back. A fourth click would land on `doing`, where the card under test is not.

// 4. change one card's priority — by moving it, which for a task IS its priority
await page.locator(`.ic-row[data-card="${cardId}"]`).click()
await page.waitForTimeout(300)
record.badgeBefore = await page.locator(`.ic-row[data-card="${cardId}"] .ic-badge`).innerText()
record.detailBefore = await page.locator('.ic-detail').innerText()
await page.screenshot({ path: join(out, '24-card-selected.png') })

await page.locator('.ic-detail [data-form="move"] button', { hasText: 'move up' }).click()
await page.waitForTimeout(1500)
record.moveStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '25-moved.png') })
record.cardRowsAfter = await page.locator('.ic-row[data-card]').allInnerTexts()
record.badgeAfter = await page.locator(`.ic-row[data-card="${cardId}"] .ic-badge`).innerText()

// 5. the held card — which is in DOING, not backlog, because that is what holding one
// means: "a card is in doing because something claimed it". The first version of this
// looked for it in the backlog list and reported the held mark missing, which was the
// check being wrong about the product rather than the product being wrong.
await page.locator('.ic-list-nav button').click()   // backlog -> doing
await page.waitForTimeout(400)
record.doingRows = await page.locator('.ic-row[data-card]').allInnerTexts()
const heldRow = page.locator('.ic-row[data-card="T-BOARD-FIRST"]')
if (await heldRow.count() > 0) {
  await heldRow.click()
  await page.waitForTimeout(300)
  record.heldDetail = await page.locator('.ic-detail').innerText()
  await page.screenshot({ path: join(out, '26-held-card.png') })
}
// back to backlog for the refusal checks below, which use a card that lives there
await page.locator('.ic-list-nav button').click()
await page.locator('.ic-list-nav button').click()
await page.waitForTimeout(400)

// 6. the refusals, both of them, because a refusal nobody triggers is a path nobody has
// seen. Setting a priority on a TASK is refused by kb itself, and the page must show the
// server's sentence rather than greying the control out.
await page.locator(`.ic-row[data-card="${cardId}"]`).click()
await page.waitForTimeout(300)
await page.locator('.ic-detail [data-form="priority"] input[name="priority"]').fill('9')
await page.locator('.ic-detail [data-form="priority"] button').click()
await page.waitForTimeout(1200)
record.taskPriorityStatus = await page.locator('.ic-status').innerText()
// AND ON THE CARD, which § Board asks for in its own words — "a refused write stays on the
// card and shows the server's REFUSED sentence". The status line is not on the card and the
// next request clears it, so a check that only read the line would pass on a page that showed
// the operator nothing where they were looking.
record.taskPriorityOnCard = await page.locator('.ic-detail [data-form="priority"] .ic-inline-refusal')
  .innerText().then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => '')
record.taskPriorityStateWord = await page.locator('.ic-detail [data-form="priority"] .ic-state')
  .innerText().then((t) => t.trim()).catch(() => '')
await page.screenshot({ path: join(out, '27-priority-refused.png') })

// Delete confirms by id. Opened and CANCELLED — the question is whether the operator is
// warned, and destroying a card to find out would be answering a different one.
await page.locator('.ic-detail [data-form="delete"] button').click()
await page.waitForTimeout(300)
record.deleteConfirm = await page.locator('.ic-detail [data-form="delete"]').innerText()
await page.screenshot({ path: join(out, '28-delete-confirm.png') })
await page.locator('.ic-detail [data-form="delete"] button', { hasText: 'cancel' }).click()
await page.waitForTimeout(300)
record.deleteCancelStatus = await page.locator('.ic-status').innerText()

// 7. the id is complete — measured, not eyeballed. A row whose rendered id is shorter
// than the id it claims has elided it.
record.idWidths = await page.evaluate(() => {
  return [...document.querySelectorAll('.ic-row[data-card]')].map((row) => {
    const idEl = row.querySelector('.ic-id')
    return {
      claimed: row.dataset.card,
      rendered: idEl?.textContent ?? '',
      overflowing: idEl !== null && idEl.scrollWidth > idEl.clientWidth + 1,
    }
  })
})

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
console.log('drove the board flow; evidence in drive.json')
