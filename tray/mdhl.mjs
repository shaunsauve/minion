// Markdown highlighting for the SKILL.md viewer (operator 2026-12-16: "the preview button should actually open with another simple view, preferably
// syntax highlighted with only a search option, and esc dismisses"). Pure: text in, lines of [class, text] segments out. The page draws segments with
// textContent only, so nothing in a skill can become markup. Classes: fm (front-matter fence), key, h (heading), fence, code, icode, b, i, link, url,
// bullet, quote, cmt, str, num, kw, or "" for plain.
// See also: tray/viewer.html (draws and searches it), tray/main.mjs (opens the window).

const KW = /^(?:const|let|var|function|return|if|else|for|while|import|export|from|async|await|class|new|true|false|null|undefined|def|in|not|and|or|echo|then|fi|do|done)$/;

// One code line: comments, strings, numbers, keywords.
function codeLine(s) {
  const out = [];
  const re = /(#.*$|\/\/.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`[^`]*`?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w-]*)/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push(["code", s.slice(at, m.index)]);
    const cls = m[1] ? "cmt" : m[2] ? "str" : m[3] ? "num" : KW.test(m[4]) ? "kw" : "code";
    out.push([cls, m[0]]);
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push(["code", s.slice(at)]);
  return out;
}

// Inline markdown: `code`, **bold**, *italic*, [text](url), bare https:// links.
function inline(s, base = "") {
  const out = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]*\]\([^)]*\))|(https?:\/\/[^\s)>\]]+)/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push([base, s.slice(at, m.index)]);
    out.push([m[1] ? "icode" : m[2] ? "b" : m[3] ? "i" : m[4] ? "link" : "url", m[0]]);
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push([base, s.slice(at)]);
  return out;
}

export function highlight(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let fm = lines[0] === "---" ? 1 : 0; // 1 inside front matter, 2 after it
  let fence = null;
  lines.forEach((l, n) => {
    if (fm === 1) {
      if (n === 0 || l === "---" || l === "...") { out.push([["fm", l]]); if (n > 0) fm = 2; return; }
      const m = /^(\s*[\w.-]+)(:)(.*)$/.exec(l);
      out.push(m ? [["key", m[1]], ["fm", m[2]], ["str", m[3]]] : [["str", l]]);
      return;
    }
    const f = /^(\s*)(```+|~~~+)(.*)$/.exec(l);
    if (fence) {
      if (f && f[2][0] === fence[0] && f[2].length >= fence.length && !f[3].trim()) { fence = null; out.push([["fence", l]]); }
      else out.push(codeLine(l));
      return;
    }
    if (f) { fence = f[2]; out.push([["fence", l]]); return; }
    let m;
    if ((m = /^(#{1,6}\s)(.*)$/.exec(l))) { out.push([["h", m[1]], ...inline(m[2], "h")]); return; }
    if ((m = /^(\s*>\s?)(.*)$/.exec(l))) { out.push([["quote", m[1]], ...inline(m[2], "quote")]); return; }
    if ((m = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/.exec(l))) { out.push([["", m[1]], ["bullet", m[2]], ["", m[3]], ...inline(m[4])]); return; }
    if (/^\s*<!--.*-->\s*$/.test(l)) { out.push([["cmt", l]]); return; }
    out.push(inline(l));
  });
  return out;
}

// Case-insensitive matches of `q` in each line's plain text -> [{line, from, to}], in reading order.
export function findAll(lines, q) {
  const needle = String(q).toLowerCase();
  if (!needle) return [];
  const hits = [];
  lines.forEach((segs, line) => {
    const t = segs.map((s) => s[1]).join("").toLowerCase();
    for (let i = t.indexOf(needle); i !== -1; i = t.indexOf(needle, i + needle.length)) hits.push({ line, from: i, to: i + needle.length });
  });
  return hits;
}
