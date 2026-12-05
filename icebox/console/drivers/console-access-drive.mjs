// Drive E15.28's three flows through the page: open and save a private file, read the
// worktree preview, and try to record a decision whose decider is laya.
//
// It records what the UI said. Whether the save reached disk, whether the rows match the
// reaper, and whether anything was appended to the decision log are the shell wrapper's
// questions — each has a subject outside the browser.
//
// usage: node minion-watch/console/drivers/console-access-drive.mjs <base-url> <out-dir> <project> <file>
// exit:  0 driven · 2 the page errored or a step could not be driven

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const [base, out, project, file, staleFile] = process.argv.slice(2)
if (!base || !out || !project || !file || !staleFile) {
  console.error('usage: node minion-watch/console/drivers/console-access-drive.mjs <base-url> <out-dir> <project> <file> <stale-file>')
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
  apocryphaFiles: 'page',
  applyControl: 'page',
  applyDisabled: 'page',
  deleteControls: 'page',
  dirtyState: 'page',
  headingShown: 'page',
  layaBody: 'page',
  layaDecisionForm: 'page',
  layaDecisionRows: 'page',
  layaRegions: 'page',
  openedContent: 'page',
  openedDigest: 'page',
  quarantineDeleteControls: 'page',
  quarantineDetail: 'page',
  quarantineRows: 'page',
  rawBody: 'page',
  rawDisclosure: 'page',
  reapBranches: 'page',
  reapDetail: 'page',
  reapRows: 'page',
  saveStatus: 'page',
  savedText: 'page',
  staleDraftKept: 'page',
  staleStatus: 'page',
}

const open = async (domain) => {
  await page.locator(`.ic-nav-item[data-domain="${domain}"]`).click()
  await page.waitForTimeout(600)
}

await page.goto(base, { waitUntil: 'load' })
await page.waitForSelector('.ic-health .ic-health-value')
await page.locator('.ic-switcher-current').click()
await page.locator('.ic-switcher-row', { hasText: project }).first().click()
await page.waitForTimeout(500)

// ---- 1. apocrypha: open a file, read it, save a change --------------------------
await open('apocrypha')
// The list now spans every reachable project (E15.21), and each project's headings are
// read one file at a time after its own listing — wait for BOTH fixture files by name
// rather than a fixed delay, since the number of reachable projects (and hence the
// number of sequential reads ahead of this one) is not fixed either.
await page.waitForSelector('.ic-row[data-file$="::notes.md"]')
await page.waitForSelector('.ic-row[data-file$="::stale.md"]')
record.apocryphaFiles = await page.locator('.ic-row[data-file]').allInnerTexts()
record.headingShown = await page.locator('.ic-row[data-file$="::notes.md"] .ic-row-rest').innerText()
await page.locator(`.ic-row[data-file$="::${file}"]`).click()
await page.waitForTimeout(800)
record.openedContent = await page.locator('.ic-detail textarea[name="content"]').inputValue()
record.openedDigest = await page.locator('.ic-detail').innerText()
await page.screenshot({ path: join(out, '30-apocrypha-open.png') })

const saved = `the original line\nedited from the console at ${new Date().toISOString()}`
await page.locator('.ic-detail textarea[name="content"]').fill(saved)
await page.waitForTimeout(200)
record.dirtyState = await page.locator('.ic-detail').innerText()
await page.locator('.ic-detail [data-form="apocrypha"] button', { hasText: 'save' }).first().click()
await page.waitForTimeout(1200)
record.savedText = 'edited from the console at'
record.saveStatus = await page.locator('.ic-status').innerText()
await page.screenshot({ path: join(out, '31-apocrypha-saved.png') })

// The stale case: the file changes underneath the open editor, and the next save must be
// refused rather than silently winning. Written through the SERVER so nothing in this
// script needs to know where apocrypha lives on disk.
// On a SECOND file, so the stale case cannot destroy the evidence for the save above.
await page.locator(`.ic-row[data-file$="::${staleFile}"]`).click()
await page.waitForTimeout(800)
await page.evaluate(async ([proj, rel]) => {
  const list = await (await fetch('/projects')).json()
  const p = (list.projects ?? []).find((x) => x.name === proj)
  const read = await (await fetch(`/apocrypha/${encodeURIComponent(p.path)}/files/${encodeURIComponent(rel)}`)).json()
  await fetch(`/apocrypha/${encodeURIComponent(p.path)}/files/${encodeURIComponent(rel)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'changed underneath the editor\n', expect_digest: read.digest }),
  })
}, [project, staleFile])
await page.locator('.ic-detail textarea[name="content"]').fill('a save made against a digest that is now stale\n')
await page.locator('.ic-detail [data-form="apocrypha"] button', { hasText: 'save' }).first().click()
await page.waitForTimeout(1200)
record.staleStatus = await page.locator('.ic-status').innerText()
record.staleDraftKept = await page.locator('.ic-detail textarea[name="content"]').inputValue()
await page.screenshot({ path: join(out, '32-apocrypha-stale.png') })

// ---- 2. worktrees: the preview, the quarantine rule, apply ----------------------
await open('worktrees')
await page.waitForTimeout(1500)
record.reapBranches = await page.locator('.ic-row[data-branch]').evaluateAll(
  (rows) => rows.map((r) => r.dataset.branch))
record.reapRows = await page.locator('.ic-row[data-branch]').allInnerTexts()
await page.screenshot({ path: join(out, '33-worktrees.png') })

if (record.reapBranches.length > 0) {
  await page.locator('.ic-row[data-branch]').first().click()
  await page.waitForTimeout(400)
  record.reapDetail = await page.locator('.ic-detail').innerText()
  record.deleteControls = await page.locator('.ic-detail button', { hasText: 'delete' }).count()
  await page.screenshot({ path: join(out, '34-worktree-row.png') })
}

// The quarantine row specifically — selected, so the no-delete rule is exercised on the
// row it is about rather than asserted about a preview that happened to produce none.
record.quarantineRows = await page.locator('.ic-row[data-quarantine="true"]').evaluateAll(
  (rows) => rows.map((r) => r.dataset.branch))
if (record.quarantineRows.length > 0) {
  await page.locator('.ic-row[data-quarantine="true"]').first().click()
  await page.waitForTimeout(400)
  record.quarantineDetail = await page.locator('.ic-detail').innerText()
  record.quarantineDeleteControls = await page.locator('.ic-detail button', { hasText: 'delete' }).count()
  await page.screenshot({ path: join(out, '34b-quarantine-row.png') })
} else {
  record.quarantineDeleteControls = null
}

// The apply control lives on the DOMAIN now, so it is read there.
const applyCtl = page.locator('.ic-domain-body .ic-unavailable-control')
record.applyControl = await applyCtl.count() > 0 ? await applyCtl.innerText() : ''
record.applyDisabled = await applyCtl.count() > 0 ? await applyCtl.locator('button').isDisabled() : null
record.rawDisclosure = await page.locator('.ic-raw summary').count() > 0
  ? await page.locator('.ic-raw summary').innerText() : ''
// OPEN it. A disclosure nobody opens is a summary line with an unknown behind it, and the
// judge said so: its existence was all the evidence showed.
if (await page.locator('.ic-raw summary').count() > 0) {
  await page.locator('.ic-raw summary').click()
  await page.waitForTimeout(300)
  record.rawBody = await page.locator('.ic-raw-body').innerText()
  await page.screenshot({ path: join(out, '33b-reaper-raw.png') })
}

// ---- 3. Laya, which has no decision form and must not grow one ------------------
//
// THE SUBJECT HERE CHANGED AND THIS SECTION FOLLOWED IT. E15.22 replaced the decision-recording
// form with § Laya's three hug regions — activity, config, behavior — and that section declares
// **no list and no detail region**. This driver went on filling `[data-form="decision"]` for
// weeks afterwards, and nothing noticed because console harnesses are run by hand: the harness
// died on a thirty-second wait for an input the design had removed.
//
// So what is recorded is the shape, and the absence. The laya-decides refusal it used to drive
// from the page is proven where it belongs — `minion-watch/tests/test-server-routes-decisions.sh` asserts
// `POST /decisions` with `decided_by=laya` answers 400 `laya_may_not_decide`, which is a claim
// about what the server answers and needs no browser (`.agents.json` -> harness.escalationRule).
// Laya's own three regions are driven by `minion-watch/tests/test-console-e1522.sh`.
await open('laya')
record.layaBody = await page.locator('.ic-domain-body').innerText()
record.layaRegions = await page.locator('[data-form^="laya-"]').evaluateAll(
  (els) => els.map((e) => e.getAttribute('data-form')))
// The two surfaces § Laya does not have. Recorded as counts so a page that grows either one
// fails here rather than in whoever reads the screenshot.
record.layaDecisionForm = await page.locator('[data-form="decision"]').count()
record.layaDecisionRows = await page.locator('.ic-row[data-decision]').count()
await page.screenshot({ path: join(out, '35-laya-regions.png'), fullPage: true })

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
console.log('drove three flows; evidence in drive.json')
