// PLUG-3: the Scheduler list page. New/Edit open a child dialog (editor.html); this page stays in #plpSlot.
const $ = (id) => document.getElementById(id);
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
const call = (m, a) => window.minion.call(m, a);
const NS = "http://www.w3.org/2000/svg";
const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
// Lucide pencil / list / play / square / trash-2 (ISC). Row ops are icons; hover title is the name.
function lucide(children) {
  const svg = mk("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  for (const c of children) svg.append(c);
  return svg;
}
const ICONS = {
  edit: () => lucide([mk("path", { d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" }), mk("path", { d: "m15 5 4 4" })]),
  job: () => lucide([
    mk("line", { x1: "8", x2: "21", y1: "6", y2: "6" }), mk("line", { x1: "8", x2: "21", y1: "12", y2: "12" }), mk("line", { x1: "8", x2: "21", y1: "18", y2: "18" }),
    mk("line", { x1: "3", x2: "3.01", y1: "6", y2: "6" }), mk("line", { x1: "3", x2: "3.01", y1: "12", y2: "12" }), mk("line", { x1: "3", x2: "3.01", y1: "18", y2: "18" }),
  ]),
  play: () => lucide([mk("polygon", { points: "6 3 20 12 6 21 6 3" })]),
  square: () => lucide([mk("rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" })]),
  trash: () => lucide([
    mk("path", { d: "M3 6h18" }), mk("path", { d: "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" }), mk("path", { d: "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" }),
    mk("line", { x1: "10", x2: "10", y1: "11", y2: "17" }), mk("line", { x1: "14", x2: "14", y1: "11", y2: "17" }),
  ]),
};
function ibtn(label, icon, fn, extraClass) {
  const b = el("button");
  b.type = "button";
  b.className = extraClass ? `ibtn ${extraClass}` : "ibtn";
  b.setAttribute("aria-label", label);
  b.title = label;
  b.append(icon());
  b.onclick = fn;
  return b;
}

function lastCell(s) {
  if (s.running) return { cls: "chip run", text: (s.progress && String(s.progress).trim()) ? s.progress : "running" };
  const r = s.lastRun;
  if (!r) return { cls: "chip muted", text: "—" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  const text = r.summary || r.result;
  return { cls, text };
}

function edit(s) {
  window.minion.ui.openDialog({
    file: "editor.html",
    title: s ? "Edit schedule" : "New schedule",
    width: 400,
    height: 520,
    minHeight: 400,
    query: s?.id ? { id: s.id } : {},
  });
}

async function refresh() {
  data = await call("list");
  const rows = $("rows"); rows.textContent = "";
  $("empty").hidden = data.schedules.length > 0;
  for (const s of data.schedules) {
    const tr = el("tr");
    tr.dataset.id = s.id;
    const last = lastCell(s);
    const chip = el("span", last.text); chip.className = last.cls;
    const lastTd = el("td"); lastTd.append(chip);
    tr.append(
      el("td", s.name + (s.enabled ? "" : " (off)")),
      el("td", s.whenLabel || ""),
      el("td", s.projectName ?? "project not found"),
      el("td", s.agent.cli + (s.accountName ? ` · ${s.accountName}` : "")),
      el("td", s.running ? "running" : s.when?.kind === "trigger" && s.enabled ? "on trigger" : s.enabled ? fmt(s.nextRun) : ""),
      lastTd,
    );
    const td = el("td");
    td.className = "ops";
    td.append(
      ibtn('Edit', ICONS.edit, () => edit(s)),
      ibtn('Job', ICONS.job, () => call("openJob", { id: s.id })),
      s.running
        ? ibtn('Cancel', ICONS.square, async () => { await call("cancel", { id: s.id }); refresh(); })
        : ibtn('Run now', ICONS.play, async () => { try { await call("runNow", { id: s.id }); } catch (e) { alert_(e.message); } refresh(); }),
      ibtn('Delete', ICONS.trash, async () => { try { await call("remove", { id: s.id }); } catch (e) { alert_(e.message); } refresh(); }, "danger-ico"),
    );
    tr.append(td); rows.append(tr);
  }
  $("sub").textContent = data.schedules.length
    ? `${data.schedules.filter((s) => s.enabled).length} on · ${data.schedules.length} total`
    : "One prompt, one project, one harness. Extra steps belong in the skill the prompt names.";
}
function alert_(t) { $("empty").hidden = false; $("empty").textContent = t; }

$("new").onclick = () => edit(null);

window.minion.on("changed", () => refresh());
refresh();

{
  const cog = $("cog");
  const svg = mk("svg", { viewBox: "0 0 24 24", width: 17, height: 17, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(mk("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), mk("circle", { cx: 12, cy: 12, r: 3 }));
  cog.append(svg);
  cog.addEventListener("click", () => { window.minion.ui.openSettings(); });
  window.minion.prefs.get().then((p) => { cog.hidden = !p.preferences.length; }, () => {});
}
