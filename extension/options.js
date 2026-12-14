/* The one setting: "Show names" for this browser profile (storage.local showNames; background.js reads it per sign-in check). */
"use strict";
var api = globalThis.browser || globalThis.chrome;
var box = document.getElementById("names");
var status = document.getElementById("status");
api.storage.local.get("showNames").then(function (got) { box.checked = Boolean(got && got.showNames === true); });
box.addEventListener("change", function () {
  api.storage.local.set({ showNames: box.checked }).then(function () { status.textContent = "Saved."; });
});
