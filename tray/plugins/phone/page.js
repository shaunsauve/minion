// The Phone page (Settings > Phone): on or off, the QR code to pair a phone, the paired phones with Remove. Text only (textContent), so a phone's name can never become markup.
// The pairing secret lives only while the sheet is open (CP5): Cancel, leaving the page and the five minutes all end it on the plugin's side.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const call = (m, ...a) => window.minion.call(m, ...a);
let st = null, sheet = null, tick = null, copyTimer = null;

const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
const day = (t) => new Date(t).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

function drawQr(rows) {
  const n = rows.length, scale = 5, quiet = 4, px = (n + quiet * 2) * scale, c = $("qr");
  c.width = px; c.height = px;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, px, px);
  g.fillStyle = "#000";
  rows.forEach((r, y) => { for (let x = 0; x < n; x++) if (r[x] === "1") g.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale); });
}

function drawStatus() {
  const box = $("status"), note = $("statusNote");
  box.textContent = ""; note.textContent = "";
  $("pairBox").hidden = $("devBox").hidden = !st;
  if (!st) {
    box.append(el("span", null, "Off. Turn Phone on under Plugins to pair a phone."));
    note.textContent = "While it is off, nothing on this Mac listens on the network.";
    return;
  }
  box.append(el("span", "on", "On"), ` · Serving on ${st.addresses.filter((a) => !a.endsWith(".local")).join(", ") || "no network address"} · port ${st.port} `);
  const b = el("button", null, "Change port");
  b.type = "button";
  b.addEventListener("click", changePort);
  box.append(b);
  note.textContent = "A sleeping Mac serves nothing. macOS may ask once whether Minion may accept incoming connections.";
}

async function changePort() {
  const box = $("status");
  box.textContent = "";
  const i = el("input"); i.type = "number"; i.min = "1024"; i.max = "65535"; i.value = String(st.port); i.setAttribute("aria-label", "Port");
  const ok = el("button", null, "Use this port"); ok.type = "button";
  const no = el("button", null, "Cancel"); no.type = "button";
  no.addEventListener("click", () => { drawStatus(); });
  ok.addEventListener("click", async () => {
    try { await call("setPort", Number(i.value)); await load(); $("statusNote").textContent = "Phones paired before this need Scan again in the app."; } catch (e) { drawStatus(); $("statusNote").textContent = e.message; }
  });
  box.append(i, " ", ok, " ", no);
  i.focus();
}

function drawDevices() {
  const box = $("devs");
  box.textContent = "";
  const list = st?.devices ?? [];
  $("noDevs").hidden = list.length > 0;
  for (const d of list) {
    const row = el("div", "dev");
    const nm = el("div", "nm");
    const inp = el("input"); inp.value = d.name; inp.maxLength = 40; inp.setAttribute("aria-label", `Name of ${d.name}`);
    inp.addEventListener("change", () => call("rename", { id: d.id, name: inp.value }).catch(() => {}));
    nm.append(inp);
    const rm = el("button", "danger", "Remove"); rm.type = "button";
    rm.setAttribute("aria-label", `Remove ${d.name}`);
    rm.addEventListener("click", async () => { await call("remove", d.id).catch(() => {}); await load(); });
    row.append(nm, el("span", "meta", `paired ${day(d.pairedAt)} · last seen ${ago(d.lastSeen)}`), rm);
    box.append(row);
  }
}

function drawSheet() {
  $("sheet").hidden = !sheet;
  $("pairBtn").hidden = !!sheet;
  if (!sheet) { clearInterval(tick); tick = null; return; }
  drawQr(sheet.rows);
  const left = () => { const s = Math.max(0, Math.round((sheet.expiresAt - Date.now()) / 1000)); $("count").textContent = s ? `This code works once and expires in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}.` : "This code has expired."; if (!s) { sheet = null; drawSheet(); } };
  left();
  clearInterval(tick); tick = setInterval(left, 1000);
}

async function load() {
  try { st = await call("status"); } catch { st = null; }
  drawStatus(); drawDevices();
  // A phone paired: the plugin closed the secret, so the sheet closes with it.
  if (sheet && !st?.pairing.open) { sheet = null; drawSheet(); }
}

$("pairBtn").addEventListener("click", async () => {
  try { sheet = await call("pairOpen"); } catch { sheet = null; }
  $("copyNote").textContent = "";
  drawSheet();
});
$("cancelBtn").addEventListener("click", async () => { sheet = null; drawSheet(); await call("pairClose").catch(() => {}); });
$("copyBtn").addEventListener("click", async () => {
  if (!sheet) return;
  try { await navigator.clipboard.writeText(sheet.link); $("copyNote").textContent = "Link copied. Paste it in the app if your phone has no camera."; } catch { $("copyNote").textContent = "Could not copy the link."; }
  clearTimeout(copyTimer); copyTimer = setTimeout(() => { $("copyNote").textContent = ""; }, 8000);
});
window.minion.on("devices", () => { load(); });
window.addEventListener("pagehide", () => { call("pairClose").catch(() => {}); });
load();
setInterval(load, 5000);
