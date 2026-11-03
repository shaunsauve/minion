#!/usr/bin/env node
// Drives extension/panel.js through the buttons sidepanel.html binds.
// list tabs and read page go through chrome.tabs and chrome.scripting.
// When IAHP_E27_BASE is set, those calls hit the fixture server.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, "..")
const panelPath = path.join(repo, "extension", "panel.js")
const source = fs.readFileSync(panelPath, "utf8")
const html = fs.readFileSync(path.join(repo, "extension", "sidepanel.html"), "utf8")
const manifest = JSON.parse(fs.readFileSync(path.join(repo, "extension", "manifest.json"), "utf8"))
const manifestPerms = manifest.permissions || []
const manifestHosts = manifest.host_permissions || []
if (!manifestPerms.includes("activeTab") || !manifestHosts.some((host) => String(host).includes("127.0.0.1"))) {
  console.error("manifest does not grant the tab beside the panel and the fixture host", manifestPerms, manifestHosts)
  process.exit(1)
}

if (/\brequire\s*\(/.test(source) || /\bmodule\.exports\b/.test(source)) {
  console.error("panel.js uses a Node module loader")
  process.exit(1)
}
for (const id of ["iahp-connect", "iahp-server", "iahp-token", "iahp-sessions", "iahp-attach", "iahp-projects", "iahp-connectors", "iahp-name", "iahp-command", "iahp-start", "iahp-screen", "iahp-keys", "iahp-send", "iahp-read"]) {
  if (!html.includes(`id="${id}"`)) {
    console.error("sidepanel.html is missing", id)
    process.exit(1)
  }
}

const FIXTURE_TITLE = "Fixture Title E27"
const FIXTURE_URL = "https://fixture.example/e27"
const FIXTURE_TEXT = "Visible fixture text E27"
const FIXTURE_COOKIE = "E27COOKIEVALUE"
const FIXTURE_SECRET = "E27SECRETVALUE"

const SELECTS = new Set(["iahp-sessions", "iahp-projects", "iahp-connectors"])

function inputElement(id) {
  return {
    id,
    value: "",
    textContent: "",
    _pending: null,
    listeners: {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn)
    },
    dispatch(type) {
      const ev = { type, preventDefault() {} }
      let pending
      for (const fn of this.listeners[type] || []) pending = fn(ev)
      return pending
    },
  }
}

// A value that is not one of the options does not stick, same as HTMLSelectElement.
function selectElement(id) {
  const options = []
  let selectedIndex = -1
  return {
    id,
    options,
    _pending: null,
    listeners: {},
    get firstChild() {
      return options[0] || null
    },
    get value() {
      return selectedIndex >= 0 && options[selectedIndex] ? options[selectedIndex].value : ""
    },
    set value(next) {
      const wanted = next == null ? "" : String(next)
      selectedIndex = options.findIndex((opt) => opt.value === wanted)
    },
    appendChild(node) {
      options.push(node)
      if (selectedIndex < 0) selectedIndex = 0
      return node
    },
    removeChild(node) {
      const idx = options.indexOf(node)
      if (idx >= 0) {
        options.splice(idx, 1)
        if (!options.length) selectedIndex = -1
        else if (selectedIndex === idx) selectedIndex = 0
        else if (selectedIndex > idx) selectedIndex -= 1
      }
      return node
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn)
    },
    dispatch(type) {
      const ev = { type, preventDefault() {} }
      let pending
      for (const fn of this.listeners[type] || []) pending = fn(ev)
      return pending
    },
  }
}

function makeDocument() {
  const ids = ["iahp-connect", "iahp-server", "iahp-token", "iahp-sessions", "iahp-attach", "iahp-projects", "iahp-connectors", "iahp-name", "iahp-command", "iahp-start", "iahp-screen", "iahp-keys", "iahp-send", "iahp-read", "iahp-status"]
  const els = {}
  for (const id of ids) els[id] = SELECTS.has(id) ? selectElement(id) : inputElement(id)
  return {
    getElementById(id) { return els[id] || null },
    createElement(tag) {
      return { tagName: String(tag).toUpperCase(), value: "", textContent: "" }
    },
    els,
  }
}

function chromeStub() {
  return {
    tabs: {
      query(_query, cb) {
        cb([
          { id: 1, title: "Other", url: "https://fixture.example/other", active: false, cookie: FIXTURE_COOKIE },
          { id: "tab-e27", title: FIXTURE_TITLE, url: FIXTURE_URL, active: true, cookie: FIXTURE_COOKIE },
        ])
      },
    },
    scripting: {
      executeScript(details, cb) {
        const tabId = details.target && details.target.tabId
        const text = tabId === "tab-e27" ? FIXTURE_TEXT : "Other page text"
        const sandbox = {
          document: {
            body: { innerText: text },
            cookie: FIXTURE_COOKIE,
          },
        }
        const result = vm.runInContext(`(${details.func})()`, vm.createContext(sandbox))
        cb([{ result }])
      },
    },
  }
}

function loadPanel(document, fetchImpl, chromeImpl) {
  const listeners = {}
  let discarded = false
  // A side-panel document unload aborts a fetch that did not set keepalive.
  const fetch = (url, opts) => {
    const call = Promise.resolve(fetchImpl(url, opts))
    if (opts && opts.keepalive) return call
    return call.then((value) => {
      if (discarded) throw new Error("aborted by document unload")
      return value
    })
  }
  const window = {
    document,
    fetch,
    chrome: chromeImpl,
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      ;(listeners[type] ||= []).push(fn)
    },
    dispatchEvent(type) {
      const ev = { type, preventDefault() {} }
      let pending
      for (const fn of listeners[type] || []) pending = fn(ev)
      if (type === "pagehide") discarded = true
      return pending
    },
  }
  window.window = window
  vm.runInContext(source, vm.createContext(window), { filename: panelPath })
  if (!window.iahpBridge || typeof window.iahpBridge.readBeside !== "function") {
    throw new Error("panel.js did not install iahpBridge")
  }
  return window
}

async function drive(window, session, project, startName) {
  const els = window.document.els
  els["iahp-server"].value = window._server
  els["iahp-token"].value = window._token
  const connected = await els["iahp-connect"].dispatch("submit")
  if (!connected || connected.status !== 200) {
    throw new Error("connect failed " + JSON.stringify(connected))
  }
  const sessionOptions = (els["iahp-sessions"].options || []).map((opt) => opt.value)
  if (!sessionOptions.includes(session)) {
    throw new Error("choices omitted the session " + JSON.stringify(sessionOptions))
  }
  const projectOptions = (els["iahp-projects"].options || []).map((opt) => opt.value)
  if (!projectOptions.includes(project)) {
    throw new Error("choices omitted the project " + JSON.stringify(projectOptions))
  }
  els["iahp-sessions"].value = "not-an-option"
  if (els["iahp-sessions"].value === "not-an-option") {
    throw new Error("session select kept a value that is not an option")
  }
  els["iahp-sessions"].value = session
  if (els["iahp-sessions"].value !== session) {
    throw new Error("session select value is " + JSON.stringify(els["iahp-sessions"].value))
  }
  const attached = await els["iahp-attach"].dispatch("click")
  if (!attached || !attached.data || attached.data.attached !== true) {
    throw new Error("attach failed " + JSON.stringify(attached && attached.data))
  }
  const screen = els["iahp-screen"].textContent || ""
  if (!screen.includes("browser tools are on")) {
    throw new Error("attach left the pane blank " + screen)
  }
  if (screen.includes(window._token)) {
    throw new Error("screen contained the pairing token")
  }
  els["iahp-keys"].value = "E27KEY"
  const typed = await els["iahp-send"].dispatch("click")
  if (!typed || !typed.data || typed.data.via !== "pty" || typed.data.row_id) {
    throw new Error("keys were not the pty channel " + JSON.stringify(typed && typed.data))
  }
  const read = await els["iahp-read"].dispatch("click")
  if (!read || !read.data || read.data.remembered !== true) {
    throw new Error("read tab was not remembered " + JSON.stringify(read && read.data))
  }
  if (JSON.stringify(read.tabs).includes(FIXTURE_COOKIE) || read.text.includes(FIXTURE_COOKIE)) {
    throw new Error("read tab returned a cookie")
  }
  if (!read.tabs || read.tabs.length < 2 || read.tabs[0].title === FIXTURE_TITLE) {
    throw new Error("read kept the first tab " + JSON.stringify(read && read.tabs))
  }
  if (read.text !== FIXTURE_TEXT || !read.tabs.some((tab) => tab.title === FIXTURE_TITLE && tab.id === "tab-e27")) {
    throw new Error("read tab did not match the active page beside the panel " + JSON.stringify(read))
  }
  els["iahp-projects"].value = "not-a-project"
  if (els["iahp-projects"].value === "not-a-project") {
    throw new Error("project select kept a value that is not an option")
  }
  els["iahp-projects"].value = project
  if (els["iahp-projects"].value !== project) {
    throw new Error("project select value is " + JSON.stringify(els["iahp-projects"].value))
  }
  els["iahp-connectors"].value = ""
  for (const typed of ["echo hi", "-bash"]) {
    els["iahp-name"].value = startName
    els["iahp-command"].value = typed
    const refused = await els["iahp-start"].dispatch("click")
    const data = refused && refused.data
    if (!data || data.started !== false || !JSON.stringify(data).includes("agent must be a single command token")) {
      throw new Error("rejected token did not keep the server sentence " + JSON.stringify(data))
    }
    if (els["iahp-command"].value !== typed) {
      throw new Error("rejected command left the field " + JSON.stringify(els["iahp-command"].value))
    }
  }
  els["iahp-name"].value = startName
  els["iahp-command"].value = ""
  const started = await els["iahp-start"].dispatch("click")
  if (!started || !started.data || started.data.started !== true) {
    throw new Error("start failed " + JSON.stringify(started && started.data))
  }
  const login = started.data.login
  if (typeof login === "string" && login.includes("the login happens in the pane")) {
    const shown = els["iahp-status"].textContent
    if (shown !== login) {
      throw new Error("status did not show the response login " + JSON.stringify(shown))
    }
  }
  const painted = els["iahp-screen"].textContent || ""
  if (!painted.includes("browser tools are on")) {
    throw new Error("start left the pane blank " + painted)
  }
  return { attached: attached.data, screen, read, started: started.data, sessionValue: els["iahp-sessions"].value, projectValue: els["iahp-projects"].value }
}

const calls = []
let holderClaim = null
async function mockFetch(url, opts) {
  calls.push({ url: String(url), opts })
  const pathOnly = String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0]
  const json = (data, status = 200) => ({
    status,
    json: async () => data,
  })
  if (pathOnly === "/browser/choices") {
    return json({
      sessions: ["e27test-att"],
      projects: [{ path: "/proj/attach", name: "attach" }],
      connectors: [{ id: "c1", label: "ready-one", state: "ready" }],
    })
  }
  if (pathOnly === "/browser/attach") {
    const body = JSON.parse((opts && opts.body) || "{}")
    if (holderClaim && body.claim !== holderClaim) {
      return json({ attached: false, reason: "this session is already held by another panel", holder: holderClaim })
    }
    holderClaim = body.claim
    return json({ attached: true, client_tty: "/dev/ttys0", session: body.session || "e27test-att" })
  }
  if (pathOnly === "/browser/detach") {
    const body = JSON.parse((opts && opts.body) || "{}")
    if (holderClaim && body.claim !== holderClaim) {
      return json({ closed: false, reason: "this session is already held by another panel" })
    }
    holderClaim = null
    return json({ closed: true, grant_absent_before_loss: true, session: body.session })
  }
  if (pathOnly.startsWith("/browser/screen")) return json({ screen: "browser tools are on: list tabs" })
  if (pathOnly === "/browser/keys") return json({ typed: true, via: "pty", session: "e27test-att" })
  if (pathOnly === "/browser/observe") return json({ remembered: true, session: "e27test-att", tabs: 2 })
  if (pathOnly === "/browser/start") {
    const body = JSON.parse((opts && opts.body) || "{}")
    const command = typeof body.command === "string" ? body.command : ""
    if (command.includes(" ") || command.startsWith("-")) {
      return json({ started: false, session: body.name, reason: "agent must be a single command token" })
    }
    const login = body.connector_id ? "already on disk" : "the login happens in the pane"
    return json({ started: true, session: body.name || "e27test-from-panel", login })
  }
  return json({ error: "not_found" }, 404)
}
const mock = loadPanel(makeDocument(), mockFetch, chromeStub())
mock._server = "http://127.0.0.1:9"
mock._token = "operator-pasted-token"
const mockResult = await drive(mock, "e27test-att", "/proj/attach", "e27test-from-panel")
const paths = calls.map((c) => c.url.replace(/^https?:\/\/[^/]+/, "").split("?")[0])
for (const needed of ["/browser/choices", "/browser/attach", "/browser/screen", "/browser/keys", "/browser/observe", "/browser/start"]) {
  if (!paths.includes(needed)) {
    console.error("panel never called", needed, paths)
    process.exit(1)
  }
}
const attachBody = JSON.parse(calls.find((c) => String(c.url).includes("/browser/attach")).opts.body)
if (attachBody.session !== mockResult.sessionValue || attachBody.session !== "e27test-att") {
  console.error("attach did not post the session select value", attachBody, mockResult.sessionValue)
  process.exit(1)
}
const startCalls = calls.filter((c) => String(c.url).includes("/browser/start")).map((c) => JSON.parse(c.opts.body))
const startBody = startCalls.find((body) => body.command === "")
const refusedBodies = startCalls.filter((body) => body.command === "echo hi" || body.command === "-bash")
if (!startBody || startBody.project !== mockResult.projectValue || startBody.project !== "/proj/attach") {
  console.error("start did not post the project select value", startCalls, mockResult.projectValue)
  process.exit(1)
}
if (refusedBodies.length !== 2 || refusedBodies.some((body) => body.project !== "/proj/attach")) {
  console.error("rejected commands were not posted from the field", refusedBodies)
  process.exit(1)
}
if (startBody.connector_id) {
  console.error("the empty connector select was posted", startBody)
  process.exit(1)
}
const shownLogin = mock.document.els["iahp-status"].textContent
if (shownLogin !== "the login happens in the pane") {
  console.error("panel hid the pane login sentence", shownLogin)
  process.exit(1)
}
mock.document.els["iahp-connectors"].value = "c1"
if (mock.document.els["iahp-connectors"].value !== "c1") {
  console.error("connector select did not take its option")
  process.exit(1)
}
const readyStart = await mock.document.els["iahp-start"].dispatch("click")
if (!readyStart || !readyStart.data || readyStart.data.login !== "already on disk") {
  console.error("ready start did not return already on disk", readyStart && readyStart.data)
  process.exit(1)
}
const readyStatus = mock.document.els["iahp-status"].textContent
if (readyStatus !== "started" || readyStatus.includes("the login happens in the pane")) {
  console.error("ready start showed the pane login sentence", readyStatus)
  process.exit(1)
}
const observe = calls.find((c) => String(c.url).includes("/browser/observe"))
const observeBody = JSON.parse(observe.opts.body)
const observeTitles = (observeBody.tabs || []).map((tab) => tab.title)
if (observeTitles[0] === FIXTURE_TITLE || !observeTitles.includes(FIXTURE_TITLE) || observeBody.page.text !== FIXTURE_TEXT) {
  console.error("observe body was not the active tab", observe.opts.body)
  process.exit(1)
}
if (observe.opts.body.includes(FIXTURE_COOKIE) || observe.opts.body.includes(FIXTURE_SECRET)) {
  console.error("observe body included a cookie or a secret")
  process.exit(1)
}
const header = calls[0].opts.headers["X-Iahp-Pair"]
if (header !== "operator-pasted-token") {
  console.error("panel did not send the token the operator typed")
  process.exit(1)
}
const firstClaim = attachBody.claim
const other = loadPanel(makeDocument(), mockFetch, chromeStub())
other._server = mock._server
other._token = mock._token
other.document.els["iahp-server"].value = other._server
other.document.els["iahp-token"].value = other._token
const otherConnected = await other.document.els["iahp-connect"].dispatch("submit")
if (!otherConnected || otherConnected.status !== 200) {
  console.error("second panel did not connect", otherConnected)
  process.exit(1)
}
other.document.els["iahp-sessions"].value = "e27test-att"
const otherAttach = await other.document.els["iahp-attach"].dispatch("click")
const otherBody = JSON.parse(calls.filter((c) => String(c.url).includes("/browser/attach")).at(-1).opts.body)
if (!otherAttach || !otherAttach.data || otherAttach.data.attached !== false || otherBody.claim === firstClaim) {
  console.error("second panel load was not a new claim", otherAttach && otherAttach.data, otherBody.claim, firstClaim)
  process.exit(1)
}
if (!String(otherAttach.data.reason || "").includes("already held")) {
  console.error("second panel was not refused", otherAttach.data)
  process.exit(1)
}
if ((mock.document.els["iahp-screen"].textContent || "").includes("browser tools are refused")) {
  console.error("second claim wrote a loss sentence into the holder's pane")
  process.exit(1)
}
const closed = await mock.dispatchEvent("pagehide")
const detachCalls = calls.filter((c) => String(c.url).includes("/browser/detach"))
const detachBodies = detachCalls.map((c) => JSON.parse(c.opts.body))
if (!detachBodies.length || detachBodies.some((body) => body.claim !== firstClaim)) {
  console.error("closing the panel did not drop its own claim", detachBodies, firstClaim)
  process.exit(1)
}
if (detachBodies.some((body) => Object.prototype.hasOwnProperty.call(body, "project"))) {
  console.error("detach posted a project path", detachBodies)
  process.exit(1)
}
if (detachCalls.some((c) => !c.opts || c.opts.keepalive !== true)) {
  console.error("detach fetch does not outlive pagehide", detachCalls.map((c) => c.opts && c.opts.keepalive))
  process.exit(1)
}
if (!closed || !closed.every((row) => row.data && row.data.grant_absent_before_loss === true)) {
  console.error("close did not clear the grant before the loss", closed)
  process.exit(1)
}
console.log("window-realm panel ok", JSON.stringify({ paths, tabs: mockResult.read.tabs, text: mockResult.read.text }))

function say(line) {
  fs.writeSync(1, line + "\n")
}

const base = process.env.IAHP_E27_BASE
if (base) {
  const token = process.env.IAHP_E27_TOKEN
  const live = loadPanel(makeDocument(), (url, opts) => fetch(url, opts), chromeStub())
  live._server = base
  live._token = token
  const session = process.env.IAHP_E27_SESSION
  const project = process.env.IAHP_E27_PROJECT
  const startName = process.env.IAHP_E27_START_NAME
  const result = await drive(live, session, project, startName)
  const again = loadPanel(makeDocument(), (url, opts) => fetch(url, opts), chromeStub())
  again._server = base
  again._token = token
  again.document.els["iahp-server"].value = base
  again.document.els["iahp-token"].value = token
  const againConnected = await again.document.els["iahp-connect"].dispatch("submit")
  if (!againConnected || againConnected.status !== 200) {
    throw new Error("second panel did not connect " + JSON.stringify(againConnected))
  }
  again.document.els["iahp-sessions"].value = session
  const againAttach = await again.document.els["iahp-attach"].dispatch("click")
  if (!againAttach || !againAttach.data || againAttach.data.attached !== false) {
    throw new Error("second panel load attached " + JSON.stringify(againAttach && againAttach.data))
  }
  if (!String(againAttach.data.reason || "").includes("already held")) {
    throw new Error("second panel was not refused " + JSON.stringify(againAttach.data))
  }
  const screenNow = await fetch(base.replace(/\/$/, "") + "/browser/screen?session=" + encodeURIComponent(session), {
    headers: { "X-Iahp-Pair": token },
  })
  const screenBody = await screenNow.json()
  if (String(screenBody.screen || "").includes("browser tools are refused")) {
    throw new Error("second claim wrote a loss sentence")
  }
  say("SECOND_REFUSED")
  say("PANEL_TTY " + result.attached.client_tty)
  say("PANEL_STARTED " + (result.started.session || startName))
  say("OBSERVED " + JSON.stringify({ tabs: result.read.tabs, text: result.read.text }))
  say("PANEL_OK")
  const flag = process.env.IAHP_E27_CLOSE
  if (flag) {
    while (!fs.existsSync(flag)) await new Promise((r) => setTimeout(r, 50))
  }
  let settled = false
  const closedP = Promise.resolve(live.dispatchEvent("pagehide")).then((value) => {
    settled = true
    return value
  })
  let clearedFirst = false
  for (let i = 0; i < 50 && !settled; i++) {
    const grant = await fetch(base.replace(/\/$/, "") + "/browser/grant?session=" + encodeURIComponent(session), {
      headers: { "X-Iahp-Pair": token },
    })
    const body = await grant.json()
    if (body.holder == null) {
      clearedFirst = true
      break
    }
    await new Promise((r) => setTimeout(r, 30))
  }
  const closed = await closedP
  if (!clearedFirst) {
    throw new Error("grant was still held when the panel's detach returned " + JSON.stringify(closed))
  }
  say("GRANT_CLEARED_FIRST 1")
  say("DETACH_OK")
}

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
  const present = await panel.evaluate(() => ({
    attach: !!document.getElementById("iahp-attach"),
    read: !!document.getElementById("iahp-read"),
    bridge: !!(window.iahpBridge && window.iahpBridge.readBeside),
  }))
  if (!present.attach || !present.read || !present.bridge) {
    console.error("side panel loaded without its controls", JSON.stringify(present))
    await context.close()
    process.exit(1)
  }
  const shot = process.env.IAHP_E27_SHOT
  if (shot) await panel.screenshot({ path: shot })
  console.log("browser panel ok", JSON.stringify(present))
  await context.close()
} catch (err) {
  console.log("EXTENSION LAUNCHER UNAVAILABLE", err && err.stack ? err.stack : err)
  process.exit(0)
}
