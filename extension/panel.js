/* Classic script. Loaded by sidepanel.html. No module loader.
   The buttons are the entry. list tabs and read page go through chrome,
   then this page posts the result. The pairing token is typed here; the
   server never sends it. */
(function (root) {
  var CLAIM = "panel-" + Math.random().toString(36).slice(2) + Date.now().toString(36)
  var state = { server: "", token: "", session: "", project: "" }
  var held = {}
  var closing = null

  function $(id) {
    return root.document && root.document.getElementById(id)
  }

  function setStatus(text) {
    var el = $("iahp-status")
    if (el) el.textContent = text || ""
  }

  function origin() {
    return String(state.server || "").replace(/\/$/, "")
  }

  function api(method, path, body, keepalive) {
    var headers = { "X-Iahp-Pair": state.token }
    var opts = { method: method, headers: headers }
    if (keepalive) opts.keepalive = true
    if (body) {
      headers["Content-Type"] = "application/json"
      opts.body = JSON.stringify(body)
    }
    return root.fetch(origin() + path, opts).then(function (res) {
      return res.json().then(function (data) {
        return { status: res.status, data: data }
      })
    })
  }

  function fillSelect(id, rows, valueOf, labelOf) {
    var el = $(id)
    if (!el || !root.document || typeof root.document.createElement !== "function") return
    var items = rows || []
    while (el.firstChild) el.removeChild(el.firstChild)
    var first = ""
    for (var i = 0; i < items.length; i++) {
      var opt = root.document.createElement("option")
      opt.value = String(valueOf(items[i]))
      opt.textContent = String(labelOf(items[i]))
      el.appendChild(opt)
      if (i === 0) first = opt.value
    }
    el.value = first
  }

  function queryWindowTabs() {
    var chromeApi = root.chrome
    if (!chromeApi || !chromeApi.tabs || typeof chromeApi.tabs.query !== "function") {
      return Promise.reject(new Error("chrome.tabs is missing"))
    }
    return new Promise(function (resolve) {
      chromeApi.tabs.query({ currentWindow: true }, function (found) {
        resolve(found || [])
      })
    })
  }

  function publicTab(tab) {
    tab = tab || {}
    return { id: tab.id, title: tab.title, url: tab.url }
  }

  function listTabs() {
    return queryWindowTabs().then(function (found) {
      var out = []
      for (var i = 0; i < found.length; i++) out.push(publicTab(found[i]))
      return out
    })
  }

  function readPage(tabId) {
    var chromeApi = root.chrome
    if (!chromeApi || !chromeApi.scripting || typeof chromeApi.scripting.executeScript !== "function") {
      return Promise.reject(new Error("chrome.scripting is missing"))
    }
    return new Promise(function (resolve) {
      chromeApi.scripting.executeScript({
        target: { tabId: tabId },
        func: function () {
          var body = document.body
          return body && typeof body.innerText === "string" ? body.innerText : ""
        },
      }, function (results) {
        var text = ""
        if (results && results[0] && typeof results[0].result === "string") text = results[0].result
        resolve({ text: text })
      })
    })
  }

  function connect() {
    state.server = ($("iahp-server") && $("iahp-server").value) || state.server
    state.token = ($("iahp-token") && $("iahp-token").value) || state.token
    return api("GET", "/browser/choices").then(function (res) {
      var data = res.data || {}
      fillSelect("iahp-sessions", data.sessions || [], function (name) { return name }, function (name) { return name })
      fillSelect("iahp-projects", data.projects || [], function (p) { return p.path }, function (p) { return p.name })
      fillSelect("iahp-connectors", data.connectors || [], function (c) { return c.id }, function (c) {
        return (c.label || "") + " " + (c.state || "")
      })
      var sessions = $("iahp-sessions")
      var projects = $("iahp-projects")
      if (sessions && sessions.value) state.session = sessions.value
      if (projects && projects.value) state.project = projects.value
      setStatus(res.status === 200 ? "connected" : JSON.stringify(data))
      return res
    })
  }

  function refreshScreen() {
    return api("GET", "/browser/screen?session=" + encodeURIComponent(state.session)).then(function (res) {
      var screen = (res.data && res.data.screen) || ""
      var pre = $("iahp-screen")
      if (pre) pre.textContent = screen
      return res
    })
  }

  function hold(session) {
    if (session) held[session] = true
  }

  function detachHeld() {
    if (closing) return closing
    var names = []
    for (var name in held) {
      if (Object.prototype.hasOwnProperty.call(held, name)) names.push(name)
    }
    held = {}
    closing = Promise.all(names.map(function (name) {
      return api("POST", "/browser/detach", { session: name, claim: CLAIM }, true)
    }))
    return closing
  }

  function attach() {
    var sessions = $("iahp-sessions")
    if (sessions && sessions.value) state.session = sessions.value
    return api("POST", "/browser/attach", { session: state.session, claim: CLAIM }).then(function (res) {
      setStatus(res.data && res.data.attached ? "attached" : JSON.stringify(res.data))
      if (!(res.data && res.data.attached)) return res
      hold(state.session)
      return refreshScreen().then(function () { return res })
    })
  }

  function sendKeys() {
    var text = ($("iahp-keys") && $("iahp-keys").value) || ""
    return api("POST", "/browser/keys", { session: state.session, claim: CLAIM, text: text }).then(function (res) {
      setStatus(res.data && res.data.typed ? "typed" : JSON.stringify(res.data))
      return res
    })
  }

  function start() {
    var name = ($("iahp-name") && $("iahp-name").value) || ""
    var command = ($("iahp-command") && $("iahp-command").value) || ""
    var projects = $("iahp-projects")
    var connectors = $("iahp-connectors")
    if (projects && projects.value) state.project = projects.value
    var body = { name: name, project: state.project, command: command, claim: CLAIM }
    if (connectors && connectors.value) body.connector_id = connectors.value
    return api("POST", "/browser/start", body).then(function (res) {
      var data = res.data || {}
      if (data.started) state.session = data.session || name
      var login = typeof data.login === "string" ? data.login : ""
      if (login.indexOf("the login happens in the pane") !== -1) setStatus(login)
      else if (data.started) setStatus("started")
      else setStatus(JSON.stringify(data))
      if (!data.started) return res
      hold(state.session)
      return refreshScreen().then(function () { return res })
    })
  }

  function readBeside() {
    return queryWindowTabs().then(function (found) {
      var beside = null
      for (var i = 0; i < found.length; i++) {
        if (found[i] && found[i].active === true) { beside = found[i]; break }
      }
      var tabs = []
      for (var j = 0; j < found.length; j++) tabs.push(publicTab(found[j]))
      if (!beside || beside.id === undefined || beside.id === null) {
        setStatus("no active tab")
        return { status: 0, data: {}, tabs: tabs, text: "" }
      }
      return readPage(beside.id).then(function (page) {
        return api("POST", "/browser/observe", {
          session: state.session,
          tabs: tabs,
          page: { text: page.text },
        }).then(function (res) {
          setStatus(res.data && res.data.remembered ? "read" : JSON.stringify(res.data))
          res.tabs = tabs
          res.text = page.text
          return res
        })
      })
    })
  }

  function bind(id, type, fn) {
    var el = $(id)
    if (!el || typeof el.addEventListener !== "function") return
    el.addEventListener(type, function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault()
      var pending = fn()
      el._pending = pending
      return pending
    })
  }

  function install(target) {
    target.iahpBridge = {
      connect: connect,
      attach: attach,
      refreshScreen: refreshScreen,
      sendKeys: sendKeys,
      start: start,
      readBeside: readBeside,
      listTabs: listTabs,
      readPage: readPage,
    }
    bind("iahp-connect", "submit", connect)
    bind("iahp-attach", "click", attach)
    bind("iahp-start", "click", start)
    bind("iahp-send", "click", sendKeys)
    bind("iahp-read", "click", readBeside)
    if (target.addEventListener) {
      target.addEventListener("pagehide", function () { return detachHeld() })
    }
    return target.iahpBridge
  }

  root.iahpInstall = install
  install(root)
})(window)
