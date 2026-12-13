// The Agents page: a list of the rows the plugin sends, and one agent's details on click. Text only (textContent), so nothing a row holds can become markup.
const $ = (id) => document.getElementById(id);
const hm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const when = (ms) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? `today ${hm(ms)}` : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ${hm(ms)}`; };
const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const stateText = (r) => (r.state === "working" ? "working" : r.idleMs === null ? "idle" : `idle ${span(r.idleMs)}`);

let data = { rows: [], at: 0 };
let open = null; // the pid whose details are shown, or null for the list

function cell(tr, text, cls) { const td = document.createElement("td"); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); }
function line(r, child, at) {
  const tr = document.createElement("tr");
  tr.className = "go" + (child ? " child" : "");
  tr.tabIndex = 0;
  tr.dataset.pid = String(r.pid);
  tr.setAttribute("role", "link");
  tr.setAttribute("aria-label", `${r.harnessName ?? r.provider} in ${r.project}, ${stateText(r)}. Open details`);
  const td = document.createElement("td");
  const ico = window.providerIcon(r.provider, r.state);
  ico.setAttribute("role", "img"); ico.setAttribute("aria-label", r.provider || "provider unknown");
  td.append(child ? "↳ " : "", ico);
  tr.appendChild(td);
  cell(tr, r.harnessName ?? r.provider ?? "");
  cell(tr, r.project + (r.worktree ? ` · ${r.worktree.short}` : ""));
  cell(tr, r.account ?? r.login, r.accountId ? "" : "unk");
  if (r.matched && !r.accountId) tr.lastChild.title = `A login on this Mac that is not one of your Minion accounts (${r.login})`;
  cell(tr, r.model, r.matched ? "" : "unk");
  cell(tr, stateText(r), r.state);
  cell(tr, span(at - r.started));
  cell(tr, "›", "chev");
  const go = () => show(r.pid);
  tr.addEventListener("click", go);
  tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  return tr;
}

function find(pid) {
  for (const r of data.rows) {
    if (r.pid === pid) return { r, parent: null };
    for (const c of r.children) if (c.pid === pid) return { r: c, parent: r };
  }
  return null;
}

function drawList() {
  const d = data, b = $("b");
  b.textContent = "";
  for (const r of d.rows) { b.appendChild(line(r, false, d.at)); for (const c of r.children) b.appendChild(line(c, true, d.at)); }
  $("t").hidden = !d.rows.length;
  $("empty").hidden = d.rows.length > 0 || !d.at;
  $("sub").textContent = !d.at ? (d.stale ? `Could not list agents: ${d.error}` : "Looking…") : `${d.counts.working} working · ${d.counts.idle} idle` + (d.stale ? ` · as of ${hm(d.at)} (${d.error})` : "");
}

function drawDetail() {
  const hit = find(open);
  const dl = $("dl");
  dl.textContent = "";
  $("kb").textContent = "";
  if (!hit) {
    $("dTitle").textContent = "Agent ended";
    $("dSub").textContent = `Process ${open} is no longer running.`;
    $("kids").hidden = $("kidsH").hidden = true;
    return;
  }
  const { r, parent } = hit, at = data.at;
  $("dTitle").textContent = `${r.harnessName ?? r.provider} ·${r.project}${r.worktree ? ` · ${r.worktree.short}` : ""}`;
  $("dSub").textContent = stateText(r) + (data.stale ? ` · as of ${hm(at)}` : "");
  $("dSub").className = r.state;
  const item = (k, v, cls) => { if (v == null || v === "") return; const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; if (cls) dd.className = cls; dl.append(dt, dd); };
  item("Harness", r.harnessName);
  item("Provider", r.provider ?? "unknown", r.provider ? "" : "unk");
  if (r.tmux) item("tmux", `${r.tmux.session}:${r.tmux.window}.${r.tmux.pane}${r.tmux.windowName ? ` · ${r.tmux.windowName}` : ""}`);
  item("Project", r.project);
  item("Folder", r.cwd);
  if (r.worktree) item("Worktree", `${r.worktree.name} (${r.worktree.dir})`);
  item("Account", !r.matched ? "unknown (no AI session log matched)" : r.accountId ? r.account : `Other CLI login (${r.login})`, r.accountId ? "" : "unk");
  item("Model", r.matched ? r.model : "unknown", r.matched ? "" : "unk");
  item("Started", `${when(r.started)} (${span(at - r.started)} ago)`);
  item("Last log write", r.lastActive ? `${when(r.lastActive)} (${span(Math.max(0, at - r.lastActive))} ago)` : "");
  item("CPU", `${r.cpu.toFixed(1)}%`);
  item("AI session", r.aiSession ?? "");
  item("Log folder", r.root ?? "");
  if (parent) item("Parent", `${parent.harnessName ?? parent.provider} · ${parent.project} (process ${parent.pid})`);
  item("Process", String(r.pid));
  item("Command", r.cmd, "mono");
  $("kids").hidden = $("kidsH").hidden = !r.children.length;
  for (const c of r.children) $("kb").appendChild(line(c, false, at));
}

function draw() {
  $("list").hidden = open !== null;
  $("detail").hidden = open === null;
  if (open === null) drawList(); else drawDetail();
}
function show(pid) { open = pid; draw(); window.scrollTo(0, 0); $("back").focus(); }
function back() { const was = open; open = null; if (location.hash) history.replaceState(null, "", location.pathname); draw(); document.querySelector(`#b tr[data-pid="${was}"]`)?.focus(); }

// The popover's row for an agent opens this page at #pid-<pid> (glanceRows in index.mjs).
const fromHash = () => { const m = /^#pid-(\d+)$/.exec(location.hash); if (m) show(Number(m[1])); };
window.addEventListener("hashchange", fromHash);
$("back").addEventListener("click", back);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open !== null) back(); });
let first = true;
const take = (d) => { data = d; if (first) { first = false; fromHash(); } draw(); };
window.minion.on("rows", take);
window.minion.call("refresh").then(take).catch((e) => { $("sub").textContent = String(e.message ?? e); });
