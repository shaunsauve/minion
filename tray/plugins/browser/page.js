// Draws the Browsers topic. Everything from the plugin is set with textContent, never as HTML (P11).
const root = document.getElementById("root");
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "never");

function profile(pr, browser) {
  const box = el("div", "profile");
  const head = el("div", "head");
  const name = el("span", "label", pr.label);
  const rename = el("button", "", "Rename");
  rename.onclick = () => {
    const input = el("input");
    input.value = pr.custom ? pr.label : "";
    input.placeholder = pr.label;
    input.maxLength = 40;
    const save = el("button", "", "Save");
    const go = () => window.minion.call("rename", { browser, id: pr.id, label: input.value }).then(draw, (e) => { name.textContent = String(e.message || e); });
    save.onclick = go;
    input.onkeydown = (ev) => { if (ev.key === "Enter") go(); };
    head.replaceChildren(input, save);
    input.focus();
  };
  head.append(name, rename);
  head.append(el("span", pr.stale ? "muted stale" : "muted", pr.stale ? `last report ${clock(pr.tabsAt)} (not reporting now)` : `as of ${clock(pr.tabsAt)}`));
  if (pr.removable) {
    const del = el("button", "", "Remove (not heard from in 30 days)");
    del.onclick = () => window.minion.call("forget", { browser, id: pr.id }).then(draw);
    head.append(del);
  }
  box.append(head);

  // BR10: off until the operator turns it on, per profile.
  const allow = el("label", "allow");
  const check = el("input");
  check.type = "checkbox";
  check.checked = pr.allowOpen === true;
  check.onchange = () => window.minion.call("allowOpen", { browser, id: pr.id, allow: check.checked }).then(draw, (e) => { name.textContent = String(e.message || e); });
  allow.append(check, document.createTextNode(" Let agents open tabs here"));
  box.append(allow);

  const tabs = el("ul");
  for (const t of pr.tabs) tabs.append(el("li", t.active ? "active" : "", `${t.host}${t.path}${t.title ? ` - ${t.title}` : ""}`));
  if (pr.more) tabs.append(el("li", "muted", `and ${pr.more} more`));
  box.append(el("div", "muted", pr.tabs.length || pr.more ? "Open AI tabs" : "No AI tabs open"), tabs);

  if (pr.signin.length) {
    const s = el("ul");
    for (const x of pr.signin) s.append(el("li", "", `${x.host}: ${x.signedIn ? `signed in${x.name ? ` as ${x.name}` : ""}` : "signed out"} (as of ${clock(x.t)})`));
    box.append(el("div", "muted", "Signed in"), s);
  }
  return box;
}

function draw(v) {
  root.replaceChildren();
  if (!v.browsers.length) { root.append(el("p", "muted", "No browser has reported yet. Install the Minion extension (version 0.4 or later) and reload it.")); return; }
  for (const b of v.browsers) {
    root.append(el("h2", "", b.name));
    for (const pr of b.profiles) root.append(profile(pr, b.browser));
  }
  if (v.opens?.length) {
    root.append(el("h2", "", "Tabs agents opened"));
    const list = el("ul");
    for (const o of v.opens) list.append(el("li", "", `${o.who} opened ${o.host}${o.path} in ${o.label}, ${clock(o.t)}`));
    root.append(list);
  }
}

const load = () => window.minion.call("view").then(draw, (e) => { root.replaceChildren(el("p", "muted", String(e.message || e))); });
window.minion.on("changed", load);
setInterval(load, 30_000);
load();
