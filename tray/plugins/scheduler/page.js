// PLUG-3: the Scheduler list page. New/Edit open a child dialog (editor.html); this page stays in #plpSlot.
const $ = (id) => document.getElementById(id);
let data = { schedules: [], projects: [], accounts: [], clis: [], sources: [] };
let viewing = null;

const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
const call = (m, a) => window.minion.call(m, a);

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
    const btn = (t, fn) => { const b = el("button", t); b.onclick = fn; td.append(b); };
    btn("Edit", () => edit(s));
    btn("Runs", () => showRuns(s));
    if (s.running) btn("Cancel", async () => { await call("cancel", { id: s.id }); refresh(); });
    else btn("Run now", async () => { try { await call("runNow", { id: s.id }); } catch (e) { alert_(e.message); } refresh(); });
    btn("Delete", async () => { try { await call("remove", { id: s.id }); } catch (e) { alert_(e.message); } refresh(); });
    tr.append(td); rows.append(tr);
  }
  $("sub").textContent = data.schedules.length
    ? `${data.schedules.filter((s) => s.enabled).length} on · ${data.schedules.length} total`
    : "One prompt, one project, one harness. Extra steps belong in the skill the prompt names.";
  if (viewing) showRuns(data.schedules.find((s) => s.id === viewing.id) ?? null, true);
}
function alert_(t) { $("empty").hidden = false; $("empty").textContent = t; }

$("new").onclick = () => edit(null);

async function showRuns(s, quiet = false) {
  if (!s) { $("history").hidden = true; viewing = null; return; }
  viewing = s; $("history").hidden = false; $("hTitle").textContent = `Runs of ${s.name}`;
  const runs = await call("runs", { id: s.id });
  const body = $("runs"); body.textContent = "";
  for (const r of runs) {
    const tr = el("tr");
    const result = r.detail && r.result !== "ok" ? `${r.result}: ${r.detail}` : r.result;
    tr.append(
      el("td", fmt(r.start)),
      el("td", r.durationMs ? `${Math.max(1, Math.round(r.durationMs / 1000))} s` : ""),
      el("td", result),
      el("td", r.outcome?.summary ?? ""),
    );
    const td = el("td");
    if (r.log) { const b = el("button", "Log"); b.onclick = async () => { $("log").hidden = false; $("log").textContent = await call("log", { id: s.id, run: r.id }); }; td.append(b); }
    tr.append(td); body.append(tr);
  }
  if (!quiet) $("log").hidden = true;
}

window.minion.on("changed", () => refresh());
refresh();

{
  const cog = $("cog");
  const NS = "http://www.w3.org/2000/svg", mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = mk("svg", { viewBox: "0 0 24 24", width: 17, height: 17, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(mk("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), mk("circle", { cx: 12, cy: 12, r: 3 }));
  cog.append(svg);
  cog.addEventListener("click", () => { window.minion.ui.openSettings(); });
  window.minion.prefs.get().then((p) => { cog.hidden = !p.preferences.length; }, () => {});
}
