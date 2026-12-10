// png-ink — "is anything actually painted in this box?", answered from PIXELS.
//
// WHY THIS FILE EXISTS, AND WHY IT IS NOT A LIBRARY CALL. E20.2's first assertion is that a
// domain which renders nothing must fail, and the only instrument that can tell a painted
// box from an unpainted one is the frame itself. `.agents.json -> harness.knownTraps` already
// records the lesson this file generalises: a computed style is PRE-COMPOSITE, so it has
// hidden a 25%-darker band in this project once. There is no image library importable here
// (`pngjs`, `sharp`, `jimp`, `upng-js` and `canvas` are all absent from ~/node_modules), so a
// capture could not be measured at all — which would leave the suite asserting on the DOM
// again, silently, and that is the defect the assertion exists to catch.
//
// WHAT IT DOES. Decodes an 8-bit non-interlaced PNG (what Chromium's screenshot produces) and
// reports, for a rectangle, how much of it differs from its own background. "Background" is
// MEASURED as the most common colour in the rectangle rather than read out of the CSS: the
// answer then needs no knowledge of the theme, and a region that is entirely one colour —
// which is what a collapsed, hidden or never-rendered box is — reports zero whatever that
// colour happens to be.
//
// usage:
//   import { decodePng, inkFraction, pngSize } from './png-ink.mjs'
//   const png = decodePng(await locator.screenshot())
//   inkFraction(png, { x, y, w, h })        -> { fraction, pixels, total, background }

import { inflateSync } from 'node:zlib'

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Channels per PNG colour type at bit depth 8. Only these four exist at 8 bits, and
 *  Chromium emits 2 (RGB) and 6 (RGBA); 0 and 4 are here so a greyscale capture does not
 *  fail on a technicality that says nothing about the page. */
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }

/** Decode to `{ width, height, channels, data }`. Throws rather than guessing: a capture this
 *  cannot read is a capture nobody measured, and returning zeros would turn an unreadable
 *  frame into a passing "blank" check. */
export function decodePng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG')
  let off = 8
  let ihdr = null
  const idat = []
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const body = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      ihdr = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        bitDepth: body[8],
        colorType: body[9],
        interlace: body[12],
      }
    } else if (type === 'IDAT') {
      idat.push(body)
    } else if (type === 'IEND') {
      break
    }
    off += 12 + len
  }
  if (ihdr === null) throw new Error('PNG with no IHDR')
  if (ihdr.bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${ihdr.bitDepth}`)
  if (ihdr.interlace !== 0) throw new Error('interlaced PNG is not decoded here')
  const channels = CHANNELS[ihdr.colorType]
  if (channels === undefined) throw new Error(`unsupported PNG colour type ${ihdr.colorType}`)

  const raw = inflateSync(Buffer.concat(idat))
  const { width, height } = ihdr
  const stride = width * channels
  const out = Buffer.alloc(stride * height)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride)
    const cur = out.subarray(y * stride, (y + 1) * stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0
      const b = prev[x]
      const c = x >= channels ? prev[x - channels] : 0
      let v = line[x]
      // The five PNG filters, unfiltered in place. Written out rather than skipped because a
      // capture that decodes to noise measures noise, and the failure would read as a page
      // defect rather than as this file's.
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c)
      } else if (filter !== 0) throw new Error(`unknown PNG filter ${filter} on row ${y}`)
      cur[x] = v & 0xff
    }
    prev = cur
  }
  return { width, height, channels, data: out }
}

/** How much of a rectangle is painted, and in what colour the unpainted part is.
 *
 *  `fraction` counts any pixel whose RGB differs from the rectangle's modal colour, so text
 *  and its antialiasing both count — which is the point: a glyph edge that is 90% background
 *  is still a glyph. Alpha is ignored, because a screenshot is composited and an alpha of 0
 *  never reaches this function from a real capture. */
export function inkFraction(png, rect = null) {
  const { width, height, channels, data } = png
  const x0 = Math.max(0, Math.min(width, Math.floor(rect?.x ?? 0)))
  const y0 = Math.max(0, Math.min(height, Math.floor(rect?.y ?? 0)))
  const x1 = Math.max(x0, Math.min(width, Math.floor((rect?.x ?? 0) + (rect?.w ?? width))))
  const y1 = Math.max(y0, Math.min(height, Math.floor((rect?.y ?? 0) + (rect?.h ?? height))))

  // Modal colour by a Map over a packed key. Two passes so the key packing stays cheap.
  const counts = new Map()
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * channels
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  let bgKey = null
  let bgN = -1
  for (const [k, n] of counts) if (n > bgN) { bgN = n; bgKey = k }
  const bg = { r: (bgKey >> 16) & 0xff, g: (bgKey >> 8) & 0xff, b: bgKey & 0xff }

  let differing = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * channels
      if (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) !== bgKey) differing++
    }
  }
  const total = (x1 - x0) * (y1 - y0)
  return {
    fraction: total === 0 ? 0 : differing / total,
    pixels: differing,
    total,
    background: `rgb(${bg.r},${bg.g},${bg.b})`,
  }
}