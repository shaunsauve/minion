// PHONE-QR: the encoder's matrix is read back the way a scanner would (format bits, unmask, zigzag, de-interleave), every block's Reed-Solomon syndromes are
// checked with an independent GF(256) implementation, and the payload must come out byte for byte. Not a camera test: scanning a real phone's camera is unverified.
import assert from "node:assert/strict";
import test from "node:test";
import { encode, formatBits } from "./qr.mjs";

// A second GF(256) and syndrome check, written separately from the encoder so a shared mistake would have to be made twice.
const exp = [], log = [];
for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const gmul = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
const syndromesZero = (block, n) => { for (let s = 0; s < n; s++) { let acc = 0; for (const c of block) acc = gmul(acc, exp[s]) ^ c; if (acc) return false; } return true; };

const BLOCKS = [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0], [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44], [30, 1, 50, 4, 51], [22, 6, 36, 2, 37]];
const MASK = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

function decode(q) {
  const { size, modules: m, version: v } = q;
  // format information, first copy: along the top-left finder's row and column
  const f = [0, 1, 2, 3, 4, 5].map((i) => [8, i]).concat([[8, 7], [8, 8], [7, 8]], [9, 10, 11, 12, 13, 14].map((i) => [14 - i, 8]));
  let bits = 0;
  f.forEach(([x, y], i) => { if (m[y][x]) bits |= 1 << i; });
  const mask = [...Array(8).keys()].find((k) => formatBits(k) === bits);
  assert.notEqual(mask, undefined, "format bits are a valid code word");
  const raw = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!q.isFunction[y][x]) raw.push(m[y][x] !== MASK[mask](x, y));
    }
  }
  const [ec, a, da, b, db] = BLOCKS[v];
  const total = a * (da + ec) + b * (db + ec);
  assert.equal(raw.length - total * 8, v >= 2 && v <= 6 ? 7 : 0, "free modules = codewords * 8 + remainder bits (validates every pattern's geometry)");
  const cw = [];
  for (let i = 0; i < total; i++) cw.push(parseInt(raw.slice(i * 8, i * 8 + 8).map(Number).join(""), 2));
  const blocks = Array.from({ length: a + b }, (_, i) => ({ n: i < a ? da : db, d: [], e: [] }));
  let at = 0;
  for (let i = 0; i < Math.max(da, db); i++) for (const k of blocks) if (i < k.n) k.d.push(cw[at++]);
  for (let i = 0; i < ec; i++) for (const k of blocks) k.e.push(cw[at++]);
  for (const k of blocks) assert.ok(syndromesZero([...k.d, ...k.e], ec), "block is a valid Reed-Solomon word");
  const data = blocks.flatMap((k) => k.d);
  const bitsOf = data.map((x) => x.toString(2).padStart(8, "0")).join("");
  assert.equal(bitsOf.slice(0, 4), "0100", "byte mode");
  const cc = v < 10 ? 8 : 16, n = parseInt(bitsOf.slice(4, 4 + cc), 2);
  return Buffer.from(Array.from({ length: n }, (_, i) => parseInt(bitsOf.slice(4 + cc + i * 8, 12 + cc + i * 8), 2))).toString("utf8");
}

test("format information matches the standard's published code words (level M)", () => {
  assert.equal(formatBits(0).toString(2).padStart(15, "0"), "101010000010010");
  assert.equal(formatBits(1).toString(2).padStart(15, "0"), "101000100100101");
  assert.equal(formatBits(4).toString(2).padStart(15, "0"), "100010111111001");
});

test("the matrix reads back to the text, on every version the pairing link can need", () => {
  const link = "minion-pair:1?n=Studio&a=192.168.1.20,100.101.7.3,studio.local&p=51823&fp=" + "ab".repeat(32) + "&s=ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const seen = new Set();
  for (const len of [1, 14, 30, 60, 100, 130, link.length, 200, 213, 240, 287]) {
    const text = (link + "x".repeat(300)).slice(0, len);
    const q = encode(text);
    seen.add(q.version);
    assert.equal(q.size, 17 + 4 * q.version);
    assert.equal(decode(q), text, `${len} bytes`);
  }
  assert.ok(seen.size >= 9, `versions exercised: ${[...seen]}`);
  assert.equal(decode(encode("héllo ✓")), "héllo ✓", "utf-8 bytes");
  assert.throws(() => encode("x".repeat(300)), /too long/);
});

test("the finder patterns sit in three corners and the dark module is set", () => {
  const q = encode("hi");
  const finder = (x0, y0) => [...Array(7).keys()].every((i) => [...Array(7).keys()].every((j) => q.modules[y0 + j][x0 + i] === (Math.max(Math.abs(i - 3), Math.abs(j - 3)) !== 2)));
  assert.ok(finder(0, 0) && finder(q.size - 7, 0) && finder(0, q.size - 7));
  assert.equal(q.modules[q.size - 8][8], true, "the dark module");
});
