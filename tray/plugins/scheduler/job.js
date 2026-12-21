// Hidden job page (SC19): operator prompt from schedules.json, history from runs.json / *.log.
const $ = (id) => document.getElementById(id);
const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; Object.assign(e, attrs); return e; };
const call = (m, a) => window.minion.call(m, a);
const fmt = (iso) => (iso ? iso.replace("T", " ").slice(0, 16) : "");
const dur = (ms, live) => {
  if (live) return "—";
  if (!ms) return "";
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  return `${Math.round(ms / 60_000)} min`;
};

function jobId() {
  return (location.hash || "").replace(/^#/, "");
}

function lastOf(s) {
  if (s?.running) return { cls: "chip run", text: "running" };
  const r = s?.lastRun;
  if (!r) return { cls: "chip muted", text: "never run" };
  const failed = /^(failed|missed|timed out|cancelled)/.test(r.result);
  const cls = r.ok === true ? "chip ok" : r.ok === false || failed ? "chip down" : r.result === "ok" ? "chip ok" : "chip down";
  return { cls, text: r.result || "never run" };
}

function goJobs() {
  call("openJobs");
}

function paint(s, runs) {
  $("title").textContent = s.name;
  $("title").title = s.name;
  const last = lastOf(s);
  const st = $("state");
  st.textContent = "";
  const chip = el("span", last.text); chip.className = last.cls;
  st.append(chip);
  const bits = [s.projectName ?? "project not found", s.agent?.cli].filter(Boolean);
  if (s.accountName) bits.push(s.accountName);
  $("sub").textContent = bits.join(" · ");
  const prompt = (s.prompt && String(s.prompt)) || "";
  $("prompt").textContent = prompt.trim() ? prompt : "No prompt.";
  const body = $("runs"); body.textContent = "";
  $("log").hidden = true;
  $("log").textContent = "";
  let rows = Array.isArray(runs) ? [...runs] : [];
  if (s.running) {
    const live = rows.find((r) => r.result === "running") || {
      start: "", durationMs: 0, result: "running", progress: s.progress, live: true,
    };
    live.progress = s.progress || live.progress;
    live.live = true;
    rows = [live, ...rows.filter((r) => r !== live && r.result !== "running")];
  }
  const empty = !rows.length;
  $("histEmpty").hidden = !empty;
  $("histTable").hidden = empty;
  for (const r of rows) {
    const tr = el("tr");
    const live = r.live || r.result === "running";
    const resultText = r.detail && r.result !== "ok" ? `${r.result}: ${r.detail}` : (live ? "running" : r.result);
    const result = el("td");
    const rchip = el("span", resultText); rchip.className = live ? "chip run" : /^(failed|missed|timed out|cancelled)/.test(r.result) ? "chip down" : r.result === "ok" ? "chip ok" : "chip muted";
    result.append(rchip);
    const sum = el("td");
    const summary = r.outcome?.summary ?? "";
    if (summary) sum.append(el("span", summary));
    if (r.outcomeFrom === "mcp" || r.outcomeFrom === "file") {
      if (summary) sum.append(" ");
      const mark = el("span", r.outcomeFrom === "mcp" ? "MCP" : "file");
      mark.className = "muted";
      sum.append(mark);
    }
    const prog = el("td", live ? (s.progress || r.progress || "") : (r.progress || ""));
    if (live) { prog.setAttribute("aria-live", "polite"); prog.setAttribute("aria-atomic", "true"); }
    const logTd = el("td");
    if (r.log && r.id) {
      const b = el("button", "Log");
      b.type = "button";
      b.setAttribute("aria-label", `Log for run started ${fmt(r.start)}`);
      b.onclick = async () => {
        $("log").hidden = false;
        $("log").textContent = await call("log", { id: s.id, run: r.id });
      };
      logTd.append(b);
    }
    tr.append(el("td", fmt(r.start)), el("td", dur(r.durationMs, live)), result, sum, prog, logTd);
    body.append(tr);
  }
}

async function load() {
  const id = jobId();
  if (!id) { goJobs(); return; }
  $("sub").textContent = $("sub").textContent || "Looking…";
  let data;
  try { data = await call("list"); } catch (e) {
    $("sub").textContent = e.message || "the plugin did not answer";
    return;
  }
  const s = (data.schedules || []).find((x) => x.id === id);
  if (!s) { goJobs(); return; }
  let runs = [];
  try { runs = await call("runs", { id }); } catch { runs = []; }
  paint(s, runs);
}

$("back").addEventListener("click", goJobs);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") goJobs(); });
window.addEventListener("hashchange", () => load());
window.minion.on("changed", () => load());
load();
$("back").focus();
