// Jobs list (SC19): every schedule, including never-run. A row opens the hidden job topic.
const $ = (id) => document.getElementById(id);
let data = { schedules: [] };

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);

function lastOf(s) {
  if (s.running) return { cls: "chip run", text: "running" };
  const r = s.lastRun;
  if (!r) return { cls: "chip muted", text: "never run" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  const text = r.result || "never run";
  return { cls, text };
}

function summaryOf(s) {
  if (s.running) return (s.progress && String(s.progress).trim()) || "";
  return s.lastRun?.summary ?? "";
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
  const list = data.schedules || [];
  empty.hidden = list.length > 0;
  empty.textContent = "No jobs yet.";
  tbl.hidden = list.length === 0;
  for (const s of list) {
    const tr = el("tr");
    tr.tabIndex = 0;
    tr.className = "go";
    tr.dataset.id = s.id;
    const last = lastOf(s);
    const project = s.projectName ?? "project not found";
    const summary = summaryOf(s);
    const chip = el("span", last.text); chip.className = last.cls;
    const lastTd = el("td"); lastTd.append(chip);
    const nameTd = el("td", s.name + (s.enabled ? "" : " (off)"));
    nameTd.className = "name";
    if (!s.enabled) {
      nameTd.textContent = "";
      nameTd.append(s.name, el("span", " (off)", { className: "muted" }));
    }
    const sumTd = el("td", summary);
    sumTd.className = "sum";
    if (summary) sumTd.title = summary;
    if (s.running) { sumTd.setAttribute("aria-live", "polite"); sumTd.setAttribute("aria-atomic", "true"); }
    tr.append(nameTd, el("td", project), lastTd, sumTd);
    const label = `${s.name}, ${project}, ${last.text}, ${summary || "no summary"}`;
    tr.setAttribute("role", "link");
    tr.setAttribute("aria-label", label);
    const go = () => call("openJob", { topic: "job", id: s.id });
    tr.addEventListener("click", go);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    rows.append(tr);
  }
}

window.minion.on("changed", () => refresh());
refresh().catch((e) => { $("empty").hidden = false; $("empty").textContent = e.message || "the plugin did not answer"; });
