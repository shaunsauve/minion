// Jobs list (SC19): every schedule, including never-run. A row opens the hidden job topic.
const $ = (id) => document.getElementById(id);
let data = { jobs: [], schedules: [] };

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
const relAgo = (ms) => {
  if (!ms) return "never";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : d < 60 ? `${d} d ago` : d < 700 ? `${Math.round(d / 30)} mo ago` : `${Math.round(d / 365)} y ago`;
};

// Popup lines for a lastRun: full local date-time, result, summary; only those with a value.
function popLines(r) {
  if (!r) return [];
  return [r.at && fmt(r.at), r.result, r.summary].filter((x) => typeof x === "string" && x.trim());
}

// One in-page popup, shown on hover/focus of a Last run cell; kept inside the viewport (flips left/up near an edge).
let pop = null;
function hidePop() { if (pop) pop.hidden = true; }
function showPop(cell, lines) {
  if (!lines.length) return;
  if (!pop) { pop = el("div", undefined, { className: "lr-pop" }); pop.setAttribute("role", "tooltip"); document.body.append(pop); }
  pop.textContent = "";
  for (const l of lines) pop.append(el("div", l));
  pop.hidden = false;
  const c = cell.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  let x = c.left, y = c.bottom + 4;
  if (x + w > vw - 8) x = Math.max(8, c.right - w);
  if (y + h > vh - 8) y = Math.max(8, c.top - h - 4);
  pop.style.left = x + "px"; pop.style.top = y + "px";
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") hidePop(); });

function lastOf(s) {
  if (s.running) return { cls: "chip run", text: "running" };
  const r = s.lastRun;
  if (!r) return { cls: "chip muted", text: "never run" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  const text = r.result || "never run";
  return { cls, text };
}

async function refresh() {
  try {
    data = await call("list");
  } catch (e) {
    $("empty").hidden = false;
    $("empty").textContent = e.message || "the plugin did not answer";
    return;
  }
  const rows = $("rows"); rows.textContent = "";
  const empty = $("empty");
  const tbl = $("tbl");
  const list = data.jobs || [];
  empty.hidden = list.length > 0;
  empty.textContent = "No jobs yet.";
  tbl.hidden = list.length === 0;
  for (const s of list) {
    const tr = el("tr");
    tr.tabIndex = 0;
    tr.className = "go";
    tr.dataset.id = s.id;
    const last = lastOf(s);
    const at = s.lastRun?.at;
    const lines = popLines(s.lastRun);
    const atText = at ? relAgo(Date.parse(at)) : "—";
    const atTd = el("td", atText);
    atTd.className = "at";
    if (at) {
      atTd.tabIndex = 0;
      atTd.addEventListener("mouseenter", () => showPop(atTd, lines));
      atTd.addEventListener("focus", () => showPop(atTd, lines));
      atTd.addEventListener("mouseleave", hidePop);
      atTd.addEventListener("blur", hidePop);
    }
    const chip = el("span", last.text); chip.className = last.cls;
    const lastTd = el("td"); lastTd.className = "status"; lastTd.append(chip);
    const nameTd = el("td", s.name);
    nameTd.className = "name";
    nameTd.title = s.name;
    tr.append(nameTd, atTd, lastTd);
    const whenLabel = at ? atText : "never run";
    const label = `${s.name}, ${whenLabel}, ${last.text}`;
    tr.setAttribute("role", "link");
    tr.setAttribute("aria-label", label);
    const go = () => call("openJob", { topic: "job", id: s.id });
    tr.addEventListener("click", go);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    rows.append(tr);
  }
}

function openNew() {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: "New job",
    width: 400,
    height: 640,
    minHeight: 400,
    query: { mode: "job" },
  });
}
$("new").onclick = openNew;
window.minion.on("changed", () => refresh());
refresh().catch((e) => { $("empty").hidden = false; $("empty").textContent = e.message || "the plugin did not answer"; });
