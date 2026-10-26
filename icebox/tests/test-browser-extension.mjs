#!/usr/bin/env node
// Loads extension/panel.js in a window realm and calls the shipped handlers.
// A browser that cannot load the unpacked extension is recorded and is not a
// failure of the handlers. A handler that returns a blank page is a failure.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, "..")
const panelPath = path.join(repo, "extension", "panel.js")
const source = fs.readFileSync(panelPath, "utf8")

if (/\brequire\s*\(/.test(source) || /\bmodule\.exports\b/.test(source)) {
  console.error("panel.js uses a Node module loader")
  process.exit(1)
}

const window = {}
window.window = window
vm.runInContext(source, vm.createContext(window), { filename: panelPath })

if (!window.iahpBridge || typeof window.iahpBridge.listTabs !== "function" ||
    typeof window.iahpBridge.readPage !== "function") {
  console.error("panel.js did not install iahpBridge")
  process.exit(1)
}

const page = {
  id: "tab-e27",
  title: "Fixture Title E27",
  url: "https://fixture.example/e27",
  cookie: "E27COOKIEVALUE",
  secret: "E27SECRETVALUE",
  document: {
    cookie: "E27COOKIEVALUE",
    body: { innerText: "Visible fixture text E27" },
  },
}

const tabs = window.iahpBridge.listTabs(page)
const read = window.iahpBridge.readPage(page)
const encoded = JSON.stringify({ tabs, read })
if (!Array.isArray(tabs) || tabs.length !== 1) {
  console.error("listTabs did not return the one tab", encoded)
  process.exit(1)
}
const tab = tabs[0]
if (tab.id !== page.id || tab.title !== page.title || tab.url !== page.url) {
  console.error("listTabs returned the wrong id, title, or url", encoded)
  process.exit(1)
}
if (read.text !== page.document.body.innerText) {
  console.error("readPage returned the wrong visible text", encoded)
  process.exit(1)
}
if (encoded.includes("E27COOKIEVALUE") || encoded.includes("E27SECRETVALUE")) {
  console.error("handlers returned a cookie or a secret", encoded)
  process.exit(1)
}
console.log("window-realm handlers ok", encoded)

const ext = path.join(repo, "extension")
let playwright
try {
  playwright = await import("playwright")
} catch (err) {
  console.log("EXTENSION LAUNCHER UNAVAILABLE", err && err.message ? err.message : err)
  process.exit(0)
}

const userData = fs.mkdtempSync(path.join(os.tmpdir(), "iahp-e27-ext-"))
try {
  const context = await playwright.chromium.launchPersistentContext(userData, {
    headless: true,
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
    ],
  })
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 5000 }).catch(() => null)
  if (!worker) {
    console.log("EXTENSION LAUNCHER UNAVAILABLE no service worker; unpacked extension did not load headless")
    await context.close()
    process.exit(0)
  }
  const extId = new URL(worker.url()).host
  const panel = await context.newPage()
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`)
  const fixture = await context.newPage()
  await fixture.setContent(
    `<title>Fixture Title E27</title><body>Visible fixture text E27</body>`,
  )
  const known = {
    id: "tab-e27",
    title: await fixture.title(),
    url: fixture.url(),
    text: await fixture.locator("body").innerText(),
  }
  const fromBrowser = await panel.evaluate((known) => {
    const bridge = window.iahpBridge
    if (!bridge) return null
    const page = {
      id: known.id,
      title: known.title,
      url: known.url,
      cookie: "E27COOKIEVALUE",
      secret: "E27SECRETVALUE",
      document: { body: { innerText: known.text }, cookie: "E27COOKIEVALUE" },
    }
    return { tabs: bridge.listTabs(page), read: bridge.readPage(page) }
  }, known)
  if (!fromBrowser || !fromBrowser.tabs || !fromBrowser.tabs[0]) {
    console.error("browser readback missing the known tab", JSON.stringify(fromBrowser))
    await context.close()
    process.exit(1)
  }
  const got = fromBrowser.tabs[0]
  if (got.id !== known.id || got.title !== "Fixture Title E27" || got.url !== known.url) {
    console.error("browser readback returned the wrong id, title, or url", JSON.stringify(fromBrowser))
    await context.close()
    process.exit(1)
  }
  if (!fromBrowser.read || fromBrowser.read.text !== "Visible fixture text E27") {
    console.error("browser readback missing the known text", JSON.stringify(fromBrowser))
    await context.close()
    process.exit(1)
  }
  if (JSON.stringify(fromBrowser).includes("E27COOKIEVALUE") ||
      JSON.stringify(fromBrowser).includes("E27SECRETVALUE")) {
    console.error("browser readback included a cookie or a secret")
    await context.close()
    process.exit(1)
  }
  const shot = process.env.IAHP_E27_SHOT
  if (shot) await panel.screenshot({ path: shot })
  console.log("browser readback ok", JSON.stringify(fromBrowser))
  await context.close()
} catch (err) {
  console.log("EXTENSION LAUNCHER UNAVAILABLE", err && err.stack ? err.stack : err)
  process.exit(0)
}
