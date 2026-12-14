// PLUG-5 (docs/specs/minion-plugins.md CT11): a plugin's README is remote text, so it is never HTML. This reads a small markdown subset into a
// tree of plain data, and app.html draws that tree with createElement and textContent only. A node is a string or {tag, children?, href?};
// `tag` is always one of ALLOWED, so raw HTML in the source can only ever become a string, and an image becomes the string "[image: alt]".
// See also:
//   tray/plugins/catalog.mjs - fetches the README text this reads.
//   tray/app.html - the Plugins topic's detail view, which draws the tree (and re-checks tags against the same list).
export const ALLOWED = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "li", "pre", "code", "em", "strong", "a"];
const MAX_NODES = 5000;

// Order matters: an image before a link (same brackets), a code span before emphasis (so `*` inside code stays literal).
const INLINE = /!\[([^\]]*)\]\(([^)\s]*)[^)]*\)|\[([^\]]+)\]\(([^)\s]*)[^)]*\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|\b_([^_\s][^_]*)_\b/g;

function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) out.push(`[image: ${m[1]}]`);
    else if (m[3] !== undefined) {
      const https = /^https:\/\//i.test(m[4]);
      // The URL is always shown, so the operator sees where a link goes; only an https one is clickable (CT11).
      out.push(https ? { tag: "a", href: m[4], children: [`${m[3]} (${m[4]})`] } : `${m[3]} (${m[4]})`);
    } else if (m[5] !== undefined) out.push({ tag: "code", children: [m[5]] });
    else if (m[6] !== undefined || m[7] !== undefined) out.push({ tag: "strong", children: [m[6] ?? m[7]] });
    else out.push({ tag: "em", children: [m[8] ?? m[9]] });
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function parseReadme(md) {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let para = [], list = null, count = 0;
  const flushPara = () => { if (para.length) { out.push({ tag: "p", children: inline(para.join(" ")) }); para = []; } };
  const flushList = () => { if (list) { out.push(list); list = null; } };
  for (let i = 0; i < lines.length && count < MAX_NODES; i++, count++) {
    const line = lines[i];
    const fence = /^\s*```/.exec(line);
    if (fence) {
      flushPara(); flushList();
      const body = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      out.push({ tag: "pre", children: [body.join("\n")] });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { flushPara(); flushList(); out.push({ tag: `h${h[1].length}`, children: inline(h[2]) }); continue; }
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const tag = li[1] ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      list ??= { tag, children: [] };
      list.children.push({ tag: "li", children: inline(li[3]) });
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return out;
}
