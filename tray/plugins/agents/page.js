// The Agents list: one row per agent (harness + place, operator 2026-12-14), running now, and "Recently ended" (agents with no live run, last run ended in
// the last 24 h). A row opens that agent's own page, the hidden `agent` topic (agent.html), through the plugin's `openAgent`. A glance, project or account row
// opens THIS topic with a hash (`#a-<hex>`, or the old `#pid-<pid>` / `#agent-<pid>-<started>`); the page forwards it to the agent's page at once.
// Text only (textContent), so nothing a row holds can become markup.
const $ = (id) => document.getElementById(id);
const el = window.mkEl;
const hm = window.clock;
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const stateText = (g) => (g.state === "working" ? "working" : g.idleMs === null ? "idle" : `idle ${span(g.idleMs)}`);

let data = { agents: [], ended: [], at: 0 };
const call = (m, a) => window.minion.call(m, a).catch(() => {});
const openAgent = (aid) => call("openAgent", aid);

function line(g) {
  const r = g.runs[0];
  const tr = document.createElement("tr");
  tr.className = "go";
  tr.tabIndex = 0;
  tr.dataset.fk = "row:" + g.aid;
  tr.setAttribute("role", "link");
  tr.setAttribute("aria-label", `${r.harnessName ?? r.provider} in ${r.project}, ${stateText(g)}${g.running > 1 ? `, ${g.running} running` : ""}. Open its page`);
  const td = document.createElement("td");
  const ico = window.providerIcon(r.provider, g.state);
  ico.setAttribute("role", "img"); ico.setAttribute("aria-label", r.provider || "provider unknown");
  td.append(ico);
  td.title = r.harnessName ?? r.provider ?? "";
  tr.appendChild(td);
  const cell = (text, cls) => { const c = document.createElement("td"); c.textContent = text; if (cls) c.className = cls; tr.appendChild(c); };
  // Compact (operator, 2026-12-14): icon, project and state only; everything else is on the agent's page.
  cell(r.project + (r.worktree ? ` · ${r.worktree.short}` : "") + (g.running > 1 ? ` · ${g.running} running` : ""), "pn");
  cell(stateText(g), g.state + " st");
  cell("›", "chev");
  const go = () => openAgent(g.aid);
  tr.addEventListener("click", go);
  tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  return tr;
}

const ago = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`; };

function endedRow(e, at) {
  const r = el("div", "end");
  r.append(window.providerIcon(e.provider, "ended"), el("span", "en", e.project));
  if (e.worktree) r.lastChild.append(el("small", null, e.worktree));
  r.append(el("span", "ec" + (e.class === "cut short" ? " cut" : ""), e.class), el("span", "ew", ago(at - e.endedAt)));
  r.tabIndex = 0;
  r.setAttribute("role", "link");
  r.setAttribute("aria-label", `${e.project}${e.worktree ? ", worktree " + e.worktree : ""}, ended ${ago(at - e.endedAt)}. Open its page`);
  r.dataset.fk = "end:" + e.aid;
  const go = () => openAgent(e.aid);
  r.addEventListener("click", (ev) => { if (!ev.target.closest("button")) go(); });
  r.addEventListener("keydown", (ev) => { if (ev.target === r && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); go(); } });
  if (e.resume) {
    const b = el("button", null, "Copy resume command");
    b.type = "button";
    b.addEventListener("click", () => navigator.clipboard.writeText(e.resume).then(() => { b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy resume command"; }, 1500); }, () => { b.textContent = "Copy failed"; }));
    r.append(b);
  }
  return r;
}

// Recently ended: agents with no live run whose last run ended in the last 24 h, newest first; finished ones (a Claude Code log ended its turn) behind "N finished".
function drawEnded(d) {
  const box = $("ended");
  const open = box.querySelector("details")?.open ?? false;
  box.textContent = "";
  const all = d.ended ?? [];
  box.hidden = !all.length;
  if (!all.length) return;
  const bh = el("div", "mp-bh"); bh.append(el("h2", null, "Recently ended")); box.append(bh);
  const done = all.filter((e) => e.class === "finished");
  for (const e of all) if (e.class !== "finished") box.append(endedRow(e, d.at));
  if (done.length) {
    const det = el("details");
    det.open = open;
    det.append(el("summary", null, `${done.length} finished`));
    for (const e of done) det.append(endedRow(e, d.at));
    box.append(det);
  }
}

function draw() {
  window.keepFocus(() => {
    const d = data, b = $("b");
    b.textContent = "";
    for (const g of d.agents) b.appendChild(line(g));
    $("t").hidden = !d.agents.length;
    $("empty").hidden = d.agents.length > 0 || !d.at;
    drawEnded(d);
    $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : `${d.counts.working} working · ${d.counts.idle} idle` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
  });
}

// Settings: the plugin's own preferences, drawn here at the foot of the page (manifest `prefs: "page"`), so they scroll with it. Saved on change.
let prefs = null; // {values, preferences}
function drawSettings() {
  const box = $("settings");
  if (!prefs || !prefs.preferences.length) { box.hidden = true; return; }
  const focus = document.activeElement?.dataset?.pref;
  box.textContent = "";
  box.hidden = false;
  const bh = el("div", "mp-bh"); bh.append(el("h2", null, "Settings")); box.append(bh);
  for (const d of prefs.preferences) {
    const row = el("div", "srow");
    const lab = el("label", null, d.title);
    let input;
    if (d.type === "boolean") { input = el("input"); input.type = "checkbox"; input.checked = prefs.values[d.id] === true; }
    else if (d.type === "choice") { input = el("select"); for (const o of d.options) { const op = el("option", null, o); op.value = o; input.append(op); } input.value = prefs.values[d.id] ?? d.options[0]; }
    else { input = el("input"); input.type = d.type === "number" ? "number" : d.type === "time" ? "time" : "text"; if (d.type === "number") { if (d.min !== undefined) input.min = d.min; if (d.max !== undefined) input.max = d.max; } input.value = prefs.values[d.id] ?? ""; }
    input.dataset.pref = d.id;
    input.id = "pref-" + d.id;
    lab.htmlFor = input.id;
    input.addEventListener("change", () => {
      const v = d.type === "boolean" ? input.checked : d.type === "number" ? Number(input.value) : input.value;
      window.minion.prefs.set(d.id, v).then((values) => { prefs.values = values; drawSettings(); }, () => drawSettings());
    });
    row.append(lab, input);
    if (d.unit) row.append(el("small", null, d.unit));
    box.append(row);
    if (focus === d.id) requestAnimationFrame(() => input.focus());
  }
}
window.minion.prefs.get().then((p) => { prefs = p; drawSettings(); }, () => {});
window.minion.prefs.onChange((values) => { if (prefs) { prefs.values = values; drawSettings(); } });

// A glance row opens this topic at #a-<hex>; the old rows opened #pid-<pid> or #agent-<pid>-<started>, which the plugin resolves to the agent that process is a
// live run of (resolveHash in index.mjs). Either way the page forwards to the agent's own page, and the list stays hidden meanwhile (no flash).
const OLD = /^#(a-[0-9a-f]{12}|pid-\d+|agent-\d+-\d+)$/;
let forwarding = false;
const showList = () => { forwarding = false; $("list").hidden = false; draw(); };
function fromHash() {
  forwarding = OLD.test(location.hash);
  $("list").hidden = forwarding;
  if (!forwarding) return;
  window.minion.call("resolve", { hash: location.hash }).then((aid) => (aid ? openAgent(aid) : showList()), showList); // no such agent any more: the list
  setTimeout(() => { if (forwarding) showList(); }, 3000); // a forward that did not land leaves the list, not a blank page
}
window.addEventListener("hashchange", fromHash);
fromHash();
window.minion.on("rows", (d) => { data = d; if (!forwarding) draw(); });
window.minion.call("refresh").then((d) => { data = d; if (!forwarding) draw(); }).catch((e) => { $("sub").textContent = String(e.message ?? e); });
