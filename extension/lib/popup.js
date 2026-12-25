/* Toolbar card: read last glance; send is the button. Never getAll / usage fetch / attach. */
"use strict";

var api = globalThis.browser || globalThis.chrome;

function setText(id, text, known) {
  var el = document.getElementById(id);
  el.textContent = text;
  el.classList.toggle("unk", !known);
}

function renderUnknown() {
  setText("jar", "unknown", false);
  setText("signed", "unknown", false);
  setText("usage", "unknown", false);
  var occ = document.getElementById("occupancy");
  occ.hidden = true;
  occ.textContent = "";
}

function windowRow(name, w) {
  if (!Array.isArray(w) || typeof w[0] !== "number") return name + " unknown";
  return name + " " + w[0] + "%";
}

function windowsLine(windows) {
  /* Always 5h and week. No 5h quota point unless reset is set. Unknown, not 0%. */
  var w = windows && typeof windows === "object" ? windows : {};
  return windowRow("5h", w["5h"]) + "\n" + windowRow("week", w["week"]);
}

function render(g) {
  if (!g || typeof g !== "object" || !g.at) {
    renderUnknown();
    return;
  }
  if (g.jarUnknown === true) setText("jar", "unknown", false);
  else if (typeof g.jarCount === "number") setText("jar", String(g.jarCount), true);
  else setText("jar", "unknown", false);

  var signed = Array.isArray(g.signedIn) ? g.signedIn.filter(function (s) {
    return s && s.host && typeof s.signedIn === "boolean";
  }) : [];
  if (!signed.length) setText("signed", "unknown", false);
  else {
    setText("signed", signed.map(function (s) {
      return s.host + (s.signedIn ? " signed in" : " not signed in");
    }).join("\n"), true);
  }

  var usage = Array.isArray(g.usage) ? g.usage.filter(function (u) {
    return u && u.host && u.windows;
  }) : [];
  var usageBits = [];
  usage.forEach(function (u) {
    var line = windowsLine(u.windows);
    if (line) usageBits.push(u.host + " " + line);
  });
  if (!usageBits.length) setText("usage", "unknown", false);
  else setText("usage", usageBits.join("\n"), true);

  var occ = document.getElementById("occupancy");
  if (typeof g.attachedCount === "number") {
    occ.hidden = false;
    occ.textContent = g.attachedCount + " attached";
  } else {
    occ.hidden = true;
    occ.textContent = "";
  }
}

api.runtime.sendMessage({ op: "glance" }, function (g) {
  if (api.runtime.lastError) {
    renderUnknown();
    return;
  }
  render(g);
});

document.getElementById("send").addEventListener("click", function () {
  var status = document.getElementById("status");
  api.runtime.sendMessage({ op: "sendPage" }, function (r) {
    if (api.runtime.lastError) {
      status.textContent = api.runtime.lastError.message || "Not sent.";
      return;
    }
    status.textContent = r && r.ok ? "Sent." : (r && r.error) || "Not sent.";
  });
});

/* E80 S1: the click is the user gesture sidePanel.open needs. Firefox has no sidePanel: its sidebar opens with sidebarAction.open(), called straight in the handler because Firefox only honours it inside the user gesture (no await before it). */
if (api.sidePanel && api.sidePanel.open) {
  var panelBtn = document.getElementById("panel");
  panelBtn.hidden = false;
  panelBtn.addEventListener("click", function () {
    api.windows.getCurrent(function (w) {
      api.sidePanel.open({ windowId: w.id }).then(function () { window.close(); }, function (e) {
        document.getElementById("status").textContent = (e && e.message) || "Could not open the side panel.";
      });
    });
  });
}
else if (api.sidebarAction && api.sidebarAction.open) {
  var sideBtn = document.getElementById("panel");
  sideBtn.hidden = false;
  sideBtn.addEventListener("click", function () {
    try {
      Promise.resolve(api.sidebarAction.open()).then(function () { window.close(); }, function (e) {
        document.getElementById("status").textContent = (e && e.message) || "Could not open the sidebar.";
      });
    } catch (e) { document.getElementById("status").textContent = (e && e.message) || "Could not open the sidebar."; }
  });
}
