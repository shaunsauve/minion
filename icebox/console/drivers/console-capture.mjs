// console-capture — ONE capture contract, driven by a declaration.
//
// WHY THIS FILE EXISTS, and what it replaced.
//
// Fourteen scripts drove this page: thirteen `console-*-drive.mjs`, each re-deriving the
// same launch → wait → click → shoot → check-errors shape, plus `console-capture.mjs`
// which was a fourteenth shape unified with none of them. Every one imported `openPage`
// from `harness-rung.mjs` — the rung guard was extracted correctly and then the
// abstraction was never finished, so the launch preamble, the viewport, the error capture
// and the screenshot discipline stayed copy-pasted thirteen times.
//
// Two defects came out of that, and both are structural rather than local:
//
//   1. A capture ENCODED ITS ASSUMPTION ABOUT THE SERVER. The old `console-capture.mjs`
//      did `await page.waitForSelector('.ic-unavailable')` on Servers, Schedule, Connectors
//      and Usage, because it had been written against an empty operator server. Pointed at
//      `test-console-fixture.sh` — which SUPPLIES those domains — it waited 30s and died, twice,
//      after its first two shots had already landed. The directory looked populated and the
//      run was a lie. **A bespoke script has nowhere to put the server's state, so the
//      state becomes an assumption, and an assumption is not checkable.** Here it is data:
//      `waitFor` is a SET and a capture is satisfied by any member.
//
//   2. THE COMPLETENESS ASSERTION DID NOT BIND TO THE EXECUTION. `console-fixture.sh:157`
//      refused to photograph a state the fixture had not reached — correct — but the
//      assertion lived in the wrapper and the execution in the script, so a script that
//      threw still produced exit 0. That is `baseline § A Mechanism That Reports Success
//      and Does Nothing`, in the one instrument a pixel verdict depends on.
//
// WHAT THIS FILE IS. The launch contract and the exit contract, in one place, shared by
// every capture. The bespoke ASSERTIONS each domain needs stay in its own driver — those
// are E15/E18 evidence and nothing here changes what any of them claims.
//
// WHAT IT DELIBERATELY DOES NOT DO. It does not decide what is true about the page. It
// decides whether a capture HAPPENED: every declared frame exists, the page reported no
// error, and the runner exits with a code that cannot be mistaken for a pass.
//
// usage:
//   node minion-watch/console/drivers/console-capture.mjs <base-url> <out-dir> <manifest.mjs>
//   node minion-watch/console/drivers/console-capture.mjs <base-url> <out-dir> --domains     (capture every nav domain)
//
// EXIT CODES — three-valued on purpose, and never collapsed:
//   0  every declared frame captured, no page error
//   1  the page was wrong: a frame is missing, a wait timed out, or the page errored
//   2  the CAPTURE RUNG is unavailable — no engine, or a probe that will not launch.
//      Not a failure of the page and not a pass. This is `harness-rung.mjs`'s exit 3
//      surfaced unchanged, because a missing instrument that reads as a defect sends an
//      operator to debug the product, and one that reads as a pass is a lie.
//  64  usage error

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openPage, pageErrors } from '../../../_shared/harness-rung.mjs'

const argv = process.argv.slice(2)
const base = argv[0]
const out = argv[1]
const spec = argv[2]

if (!base || !out) {
  console.error('usage: node minion-watch/console/drivers/console-capture.mjs <base-url> <out-dir> [manifest.mjs | --domains]')
  process.exit(64)
}

/** The shell, once. Every capture in a run shares this page — launching per domain is
 *  13 × the fixed cost for a difference no verdict can see. */
const missing = []
const shots = []
const digests = new Map()   // sha1 -> the frame that first showed this exact image
const notes = []

async function settle(page, entry) {
  // `waitFor` is a SET, and this is the whole point. The old capture waited for one
  // literal and died when the server supplied what it expected to be missing. A capture
  // now states what it is satisfied by, in either direction, and the state of the server
  // is data rather than an assumption baked into a script.
  const wants = Array.isArray(entry.waitFor) ? entry.waitFor : [entry.waitFor].filter(Boolean)
  for (const sel of wants) {
    try {
      await page.waitForSelector(sel, { timeout: entry.timeout ?? 10000 })
      return sel
    } catch {
      /* try the next — a state that is present is not the only way to be ready */
    }
  }
  const waited = wants.length ? wants.join(' OR ') : '(nothing)'
  missing.push(`${entry.domain ?? 'shell'}: none of [${waited}] appeared within ${entry.timeout ?? 10000}ms`)
  return null
}

async function shoot(page, entry, name, prefix) {
  const file = `${prefix}-${name}.png`
  try {
    await page.screenshot({ path: join(out, file), fullPage: entry.fullPage !== false })
    shots.push(file)
    return file
  } catch (e) {
    missing.push(`${entry.domain ?? 'shell'}: screenshot ${file} failed — ${e.message.split('\n')[0]}`)
    return null
  }
}

/** Every domain the nav actually offers. Read from the page rather than hardcoded, so a
 *  tenth domain cannot be silently uncaptured. */
async function navDomains(page) {
  return page.locator('.ic-nav-item').evaluateAll((els) =>
    els.map((e) => e.getAttribute('data-domain')).filter(Boolean))
}


/** What a judge reads, as a string: the domain body plus the detail column, whitespace
 *  collapsed. Deliberately EXCLUDES the top bar, the nav and the status line — the liveness
 *  clock, uptime and pid live there and change between two shots of an identical page, so
 *  including them makes every fingerprint unique and the comparison worthless. */
async function contentFingerprint(page, selector) {
  const scope = selector || '.ic-domain-body'
  const el = page.locator(scope).first()
  const body = (await el.count()) ? (await el.innerText().catch(() => '')) : ''
  const detail = (await page.locator('.ic-detail, .ic-detail-pane').count())
    ? await page.locator('.ic-detail, .ic-detail-pane').first().innerText().catch(() => '')
    : ''
  return `${body}\n--detail--\n${detail}`.replace(/\s+/g, ' ').trim()
}

let manifest
if (spec === '--domains') {
  manifest = null                      // discovered from the page below
} else if (spec) {
  if (!existsSync(spec)) {
    console.error(`console-capture: no manifest at ${spec}`)
    process.exit(64)
  }
  manifest = (await import(pathToFileURL(spec).href)).default
} else {
  manifest = null
}

mkdirSync(out, { recursive: true })
const { browser, ctx, page, noise } = await openPage()

try {
  await page.goto(base, { waitUntil: 'load' })
  await settle(page, { domain: 'shell', waitFor: ['.ic-health .ic-health-value', '.ic-topbar'] })

  let entries = manifest
  if (!entries) {
    const domains = await navDomains(page)
    entries = domains.map((d) => ({ domain: d, name: d, waitFor: ['.ic-domain-body', '.ic-unavailable'] }))
    notes.push(`discovered ${domains.length} domains from the nav: ${domains.join(', ')}`)
  }

  // 0 — the shell as it lands, before any navigation. A per-domain series that misses the
  // opening frame cannot answer "does this page load into something coherent", which is
  // the first question a pixel verdict asks.
  await shoot(page, { fullPage: true }, '00-shell', 'frame')

  for (const [i, entry] of entries.entries()) {
    const id = String(i + 1).padStart(2, '0')
    const domain = entry.domain ?? entry.name
    try {
      if (entry.goto) {
        await page.goto(entry.goto, { waitUntil: 'load' })
      } else if (domain) {
        const nav = page.locator(`.ic-nav-item[data-domain="${domain}"]`)
        if (await nav.count()) await nav.click()
        else { missing.push(`${domain}: no nav item with data-domain="${domain}"`); continue }
      }
      const satisfied = await settle(page, entry)
      if (entry.states) {
        // A domain may be captured more than once — an empty server and a populated one are
        // different evidence, and E19.1 needs both.
        //
        // A STATE MUST CHANGE THE PAGE, AND THE RUNNER PROVES IT. Measured 2026-10-12:
        // `frame-03-board-empty.png` and `frame-03-board-list.png` were BYTE-IDENTICAL
        // (md5 330cffc9…) and this runner reported MATCHED, because it counted files
        // written rather than states captured. A capture that photographs the same DOM twice
        // under two names is worse than one that photographs it once: it reads as two
        // independent pieces of evidence, and a judge reasoning from it reasons from a copy.
        // So each state records a fingerprint of its own CONTENT and a state that matches
        // its predecessor is reported MISSING, whatever the DOM did.
        //
        // HASHING THE PNG IS NOT ENOUGH, and that is the second lesson of the same incident.
        // The first attempt digested the written file and reported MATCHED on a state known
        // to be a duplicate: the top bar's liveness clock ticks every 10s, so two shots of an
        // unchanged page differ in a handful of pixels and every digest is unique. **A
        // fingerprint of bytes measures the clock.** What has to be compared is the page's
        // own content — text and geometry — which is what a judge actually reads.
        for (const st of entry.states) {
          if (st.apply) await st.apply(page)
          await settle(page, { domain, waitFor: st.waitFor ?? ['.ic-domain-body'], timeout: st.timeout })
          const file = await shoot(page, entry, `${id}-${domain}-${st.name}`, 'frame')
          if (file) {
            const fingerprint = await contentFingerprint(page, entry.fingerprint)
            const digest = createHash('sha1').update(fingerprint).digest('hex')
            if (digests.has(digest)) {
              missing.push(`${domain}/${st.name}: this frame renders the SAME CONTENT as ` +
                `${digests.get(digest)} — the state did not change the page, so this is one piece ` +
                `of evidence named twice`)
            } else {
              digests.set(digest, `${domain}/${st.name}`)
            }
          }
        }
      } else {
        await shoot(page, entry, `${id}-${domain}`, 'frame')
      }
      if (entry.record) {
        const text = await page.locator(entry.record).innerText().catch(() => null)
        if (text !== null) notes.push(`--- ${domain} (${satisfied}) ---\n${text}`)
      }
    } catch (e) {
      missing.push(`${domain}: ${e.message.split('\n')[0]}`)
    }
  }

  const errs = pageErrors(noise)
  const report = {
    base, out, rung: 'console-l0',
    domains: entries.map((e) => e.domain ?? e.name),
    frames: shots, missing, pageErrors: errs, notes,
    verdict: missing.length || errs.length ? 'DIVERGE' : 'MATCHED',
  }
  writeFileSync(join(out, 'capture-report.json'), JSON.stringify(report, null, 2))
  if (notes.length) writeFileSync(join(out, 'capture-notes.txt'), notes.join('\n\n'))

  // THE COMPLETENESS ASSERTION, AND IT LIVES HERE. The wrapper used to be able to print a
  // receipt for a run whose capture had died; the only place that can decide whether a
  // capture happened is the thing that did it.
  for (const m of missing) console.error(`console-capture: MISSING ${m}`)
  for (const e of errs) console.error(`console-capture: PAGE ERROR ${e}`)
  console.log(
    `console-capture: ${shots.length} frame(s) across ${report.domains.length} domain(s); ` +
    `${missing.length} missing, ${errs.length} page error(s) — ${report.verdict}`)

  process.exit(missing.length || errs.length ? 1 : 0)
} finally {
  await ctx?.close?.().catch(() => {})
  await browser?.close?.().catch(() => {})
}