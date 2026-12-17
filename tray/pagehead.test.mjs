// S21: Skills/Projects title row is title | (rescan+cog), not three space-between columns.
// NO-FOLD: DOM parentage of pageCog plus declared CSS sizes. Parse app.html; no Electron.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "app.html"), "utf8");

function extractFn(name) {
  const start = html.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  const open = html.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < html.length; i++) {
    if (html[i] === "{") depth++;
    else if (html[i] === "}") {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

function extractDiv(id) {
  const start = html.search(new RegExp(`<div\\b[^>]*\\bid="${id}"`));
  if (start < 0) throw new Error(`missing #${id}`);
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith("</")) depth--;
    else depth++;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  throw new Error(`unclosed #${id}`);
}

function parseAttrs(s) {
  const attrs = {};
  const re = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1]] = m[2] ?? "";
  return attrs;
}

function el(tag, attrs = {}) {
  const node = {
    tag: tag.toLowerCase(),
    attrs: { ...attrs },
    parent: null,
    children: [],
    classList: {
      add(c) {
        const set = new Set(String(node.attrs.class || "").split(/\s+/).filter(Boolean));
        set.add(c);
        node.attrs.class = [...set].join(" ");
      },
    },
    append(child) {
      child.parent = node;
      node.children.push(child);
      return child;
    },
    closest(sel) {
      for (let n = node; n; n = n.parent) if (matches(n, sel)) return n;
      return null;
    },
    querySelector(sel) {
      const walk = (n) => {
        for (const c of n.children) {
          if (matches(c, sel)) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(node);
    },
  };
  return node;
}

function matches(n, sel) {
  if (sel.startsWith("#")) return n.attrs.id === sel.slice(1);
  if (sel.startsWith(".")) return classOf(n).includes(sel.slice(1));
  return n.tag === sel.toLowerCase();
}

function classOf(n) {
  return String(n.attrs.class || "").split(/\s+/).filter(Boolean);
}

function parseFragment(fragment) {
  const root = el("root");
  const stack = [root];
  const tok = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)>|<([a-zA-Z0-9:-]+)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tok.exec(fragment))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      stack.pop();
      continue;
    }
    const node = el(m[2], parseAttrs(m[3]));
    stack[stack.length - 1].append(node);
    const voidish = /^(br|img|input|meta|link|hr)$/i.test(m[2]) || m[4] === "/";
    if (!voidish) stack.push(node);
  }
  return root.children[0];
}

function byId(root, id) {
  if (root.attrs.id === id) return root;
  for (const c of root.children) {
    const hit = byId(c, id);
    if (hit) return hit;
  }
  return null;
}

function pageCogFromSource() {
  const src = extractFn("pageCog");
  const iconButton = (_kind, _label) => {
    const b = el("button", { class: "ibtn" });
    b.append(el("svg"));
    return b;
  };
  const attachMenu = (b) => b;
  return { src, pageCog: new Function("iconButton", "attachMenu", `${src}; return pageCog;`)(iconButton, attachMenu) };
}

function applyPageCog(view, rescanId, label) {
  const { pageCog } = pageCogFromSource();
  const rescan = byId(view, rescanId);
  pageCog(rescan.parent, label, []);
  return view.querySelector(".pagehead") || (classOf(view).includes("pagehead") ? view : view.children.find((c) => classOf(c).includes("pagehead")));
}

function styleBlock() {
  const m = html.match(/<style>([\s\S]*?)<\/style>/);
  if (!m) throw new Error("missing style");
  return m[1].replace(/\/\*[\s\S]*?\*\//g, "");
}

function cssRules() {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const css = styleBlock();
  let m;
  while ((m = re.exec(css))) {
    const sels = m[1].split(",").map((s) => s.trim()).filter(Boolean);
    const decls = {};
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i < 0) continue;
      decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    rules.push({ sels, decls });
  }
  return rules;
}

function declsExact(rules, selector) {
  const out = {};
  for (const r of rules) if (r.sels.includes(selector)) Object.assign(out, r.decls);
  return out;
}

function declsSubject(rules, needle, svg) {
  const out = {};
  for (const r of rules) {
    for (const s of r.sels) {
      const t = s.trim();
      if (/\bsvg\s*$/.test(t) !== svg) continue;
      if (t === needle || t.split(/[\s>]+/).includes(needle)) Object.assign(out, r.decls);
    }
  }
  return out;
}

test("A227: after pageCog, Skills and Projects pageheads are two columns (h1 | headbtns with rescan then cog)", () => {
  const cases = [
    { view: extractDiv("skillsView"), rescan: "skRescan", hidden: ["skInject", "skFolders"] },
    { view: extractDiv("projectsView"), rescan: "pjRescan", hidden: ["pjFolders"] },
  ];
  for (const c of cases) {
    const tree = parseFragment(c.view);
    const head = applyPageCog(tree, c.rescan, "settings");
    const kids = head.children;
    assert.equal(kids.length, 2, `${c.rescan}: two element children, not three`);
    assert.equal(kids[0].tag, "h1");
    assert.ok(classOf(kids[1]).includes("headbtns"));
    const cluster = kids[1].children;
    const rescanAt = cluster.findIndex((n) => n.attrs.id === c.rescan);
    const cogAt = cluster.findIndex((n) => classOf(n).includes("plcog"));
    assert.ok(rescanAt >= 0 && cogAt === rescanAt + 1, `${c.rescan} then .plcog inside .headbtns`);
    assert.equal(head.querySelector(".plcog").parent, kids[1], "cog is not a third pagehead column");
    for (const id of c.hidden) {
      const n = byId(tree, id);
      assert.ok(n && "hidden" in n.attrs && n.parent === kids[1], `${id} stays hidden in .headbtns`);
    }
  }
  assert.match(styleBlock(), /\.pagehead\s*\{[^}]*justify-content:\s*space-between/);
  assert.match(styleBlock(), /\.pagehead\s*\{[^}]*align-items:\s*center/);
  const { src } = pageCogFromSource();
  assert.match(src, /headbtns\.append\(b\)/);
  assert.doesNotMatch(src, /closest\("\.pagehead"\)\.append\(b\)/);
});

test("A228: #skRescan and #pjRescan declared 28×28 / svg 17, matching .pagehead .plcog; global .ibtn stays 22 / 15", () => {
  const rules = cssRules();
  const cog = declsExact(rules, ".pagehead .plcog");
  const cogSvg = declsExact(rules, ".pagehead .plcog svg");
  assert.equal(cog.width, "28px");
  assert.equal(cog.height, "28px");
  assert.equal(cogSvg.width, "17px");
  assert.equal(cogSvg.height, "17px");
  for (const id of ["#skRescan", "#pjRescan"]) {
    const box = declsSubject(rules, id, false);
    const svg = declsSubject(rules, id, true);
    assert.equal(box.width, "28px", `${id} box`);
    assert.equal(box.height, "28px", `${id} box`);
    assert.equal(svg.width, "17px", `${id} svg`);
    assert.equal(svg.height, "17px", `${id} svg`);
  }
  const ibtn = declsExact(rules, ".ibtn");
  const ibtnSvg = declsExact(rules, ".ibtn svg");
  assert.equal(ibtn.width, "22px");
  assert.equal(ibtn.height, "22px");
  assert.equal(ibtnSvg.width, "15px");
  assert.equal(ibtnSvg.height, "15px");
  const root = declsExact(rules, ".pj-root .ibtn");
  const sub = declsExact(rules, ".pj-sub .ibtn");
  assert.equal(root.width, "16px");
  assert.equal(sub.width, "20px");
});

test("A229: plugin pagehead has no .headbtns; paintPluginCog still appends onto #plpTitle's .pagehead; Top skills markup stays", () => {
  const plugin = parseFragment(extractDiv("pluginView"));
  const phead = plugin.children.find((c) => classOf(c).includes("pagehead"));
  assert.ok(phead);
  assert.equal(phead.attrs.id, undefined);
  assert.ok(!phead.children.some((c) => classOf(c).includes("headbtns")));
  assert.equal(phead.querySelector("h1").attrs.id, "plpTitle");
  const paint = extractFn("paintPluginCog");
  assert.match(paint, /\$\("plpTitle"\)\.closest\("\.pagehead"\)\.append\(b\)/);
  assert.doesNotMatch(paint, /pageCog\s*\(/);
  assert.match(html, /id="skSeg"/);
  assert.match(html, /id="skTiles"/);
  assert.match(html, /id="skList"/);
});
