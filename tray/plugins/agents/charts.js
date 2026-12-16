// Shared by the Activity and Agents pages: the colours, small formatters, and one stacked column chart. Text only (textContent / createElementNS).
// An unsampled bucket (Minion was not running, or nothing sampled the agent) is drawn as a faint hatched column: a gap, never an empty bar.
// See also: tray/plugins/agents/activity.js (overview), tray/plugins/agents/page.js (agent page), tray/plugins/agents/history.mjs (what the values mean).
window.PALETTE = ["#34c759", "#0a84ff", "#ff9f0a", "#bf5af2", "#ff375f", "#64d2ff", "#a2845e"]; // 7: the chart shows at most 7 groups, so no two share a colour
window.OTHER_COLOR = "#8e8e93";
window.colorOf = (g, i) => (g.key === "other" ? window.OTHER_COLOR : window.PALETTE[i % window.PALETTE.length]);
window.mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
window.clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
window.fmtHours = (h) => (h == null ? "–" : h >= 10 ? String(Math.round(h)) + " h" : h >= 1 ? h.toFixed(1) + " h" : h > 0 ? `${Math.max(1, Math.round(h * 60))} min` : "0 min");
window.fmtSpan = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "<1 min" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`; };

// A segmented 2 h / 24 h / 7 d control; calls onPick(range). `cur` is the current range.
// Redraws replace the DOM every round (10 s); keep keyboard focus on the same control by its data-fk (operator's pages must stay usable
// from the keyboard). fn draws; whatever had focus and carries a data-fk gets it back.
window.keepFocus = (fn) => {
  const fk = document.activeElement?.dataset?.fk;
  fn();
  if (fk) document.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
};
window.RANGE_WORDS = { "2h": ["2 h", "2 hours"], "24h": ["24 h", "24 hours"], "7d": ["7 d", "7 days"] };
window.rangeControl = (cur, onPick) => {
  const box = window.mkEl("div", "mp-seg");
  box.setAttribute("role", "group"); box.setAttribute("aria-label", "Range");
  for (const [id, label] of [["2h", "2 h"], ["24h", "24 h"], ["7d", "7 d"]]) {
    const b = window.mkEl("button", null, label);
    b.type = "button"; b.setAttribute("aria-pressed", String(cur === id)); b.dataset.fk = "range:" + id;
    b.addEventListener("click", () => onPick(id));
    box.append(b);
  }
  return box;
};

// A section's footnote as a "?" beside its heading, the note as the hover hint (Usage's .qbtn, operator 2026-12-15). Empty text hides it.
window.setNote = (h2, text) => {
  let q = h2.querySelector(".qbtn");
  if (!q) { q = document.createElement("button"); q.type = "button"; q.className = "qbtn"; q.textContent = "?"; h2.append(q); }
  const t = (text || "").replace(/\s+/g, " ").trim();
  q.title = t; q.setAttribute("aria-label", t); q.hidden = !t;
};

// Text cut short with an ellipsis shows its whole text on hover (operator 2026-12-15: "whenever anything has been concatenated with ... hover should show full value").
// On pointer entry, an element whose text overflows its box and has no hint of its own gets its full text as the native hint; it is cleared once it fits again.
document.addEventListener("mouseover", (ev) => {
  for (let n = ev.target; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
    const cut = n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow === "ellipsis";
    if (cut && !n.title) { n.title = (n.textContent || "").replace(/\s+/g, " ").trim(); n.dataset.cutTip = "1"; return; }
    if (!cut && n.dataset.cutTip) { n.removeAttribute("title"); delete n.dataset.cutTip; }
  }
}, { passive: true });

// o: {groups: [{key, name, values}], sampled: [bool] | null (every bucket sampled), from, bucketMs, max (top of the axis), unit (word for the tooltip)}
window.stackChart = (o) => {
  const NS = "http://www.w3.org/2000/svg", W = 600, H = 110, n = (o.sampled ?? o.groups[0]?.values ?? []).length;
  const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
  const wrap = window.mkEl("div", "chartbox");
  const s = mk("svg", { class: "stack", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": o.label ?? "Chart" });
  const bw = W / Math.max(1, n), y = (v) => H - (v / o.max) * (H - 2);
  for (let k = 1; k < o.max; k++) s.append(mk("line", { x1: 0, x2: W, y1: y(k), y2: y(k), class: "grid" }));
  s.append(mk("line", { x1: 0, x2: W, y1: H - 0.5, y2: H - 0.5, class: "base" }));
  const when = (i) => { const d = new Date(o.from + i * o.bucketMs); return o.bucketMs >= 3_600_000 ? d.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : window.clock(d); };
  for (let i = 0; i < n; i++) {
    const known = o.sampled ? o.sampled[i] : o.groups.some((g) => g.values[i] != null);
    if (!known) { s.append(mk("rect", { x: i * bw, width: bw, y: 0, height: H - 1, class: "gap" })); continue; }
    let acc = 0;
    const parts = [];
    o.groups.forEach((g, j) => {
      const v = g.values[i];
      if (!v) return;
      s.append(mk("rect", { x: i * bw + (n > 150 ? 0.2 : 0.6), width: Math.max(0.5, bw - (n > 150 ? 0.4 : 1.2)), y: y(acc + v), height: y(acc) - y(acc + v), fill: window.colorOf(g, j) }));
      acc += v; parts.push(`${g.name} ${Math.round(v * 100) / 100}`);
    });
    // DELEG (operator, 2026-12-15): o.overlay {name, values} draws a slim muted bar over the column's foot: the share of the bucket the work was delegated.
    const ov = o.overlay?.values[i];
    if (ov) { s.append(mk("rect", { x: i * bw + bw * 0.3, width: Math.max(0.4, bw * 0.4), y: y(ov * (o.max || 1)), height: y(0) - y(ov * (o.max || 1)), class: "deleg" })); parts.push(`${o.overlay.name} ${Math.round(ov * 100)}%`); }
    const tip = mk("rect", { x: i * bw, width: bw, y: 0, height: H, class: "hit" });
    const t = mk("title", {}); t.textContent = `${when(i)} · ${parts.length ? parts.join(", ") : "none " + (o.unit ?? "working")}`;
    tip.append(t); s.append(tip);
  }
  wrap.append(s);
  const top = window.mkEl("span", "ytop", o.max === 1 && o.percent ? "100%" : String(o.max));
  wrap.append(top);
  const ax = window.mkEl("div", "ax");
  const ticks = o.bucketMs >= 3_600_000 ? 7 : 4;
  for (let k = 0; k < ticks; k++) {
    const d = new Date(o.from + (k / ticks) * n * o.bucketMs);
    ax.append(window.mkEl("span", null, o.bucketMs >= 3_600_000 ? d.toLocaleDateString([], { weekday: "short" }) : window.clock(d)));
  }
  ax.append(window.mkEl("span", null, "now"));
  wrap.append(ax);
  return wrap;
};
