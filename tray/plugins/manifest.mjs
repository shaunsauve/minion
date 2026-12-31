// PLUG-1 (docs/specs/minion-plugins.md P1, P3, P7): reading and checking a plugin's manifest. Reads JSON and file names only; it never imports a plugin's code.
// See also:
//   tray/plugins/host.mjs - discovers folders with this, keeps consent state and supervises the processes.
//   tray/plugins/shim.mjs - the process a validated plugin actually runs in.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dataDir } from "../places.mjs";
import { tilde } from "../projects/registry.mjs";

export const API_VERSIONS = [1];
export const ID = /^[a-z][a-z0-9-]{1,31}$/;
export const ACTIVATION = /^(onStartup|onPageOpen|onGlanceOpen|onCommand:[a-z0-9._-]+|onHubRecord:[a-z0-9._-]+)$/;
const TOPIC_ID = /^[a-z][a-z0-9-]{0,23}$/;
export const CONTRIBUTIONS = new Set(["topic", "topics", "glance", "menu", "commands", "preferences", "hubKinds", "hubOps", "fills", "services"]);
// Slots another module draws and a plugin may fill (docs/specs/minion-modules.md). Owners add theirs here.
export const SLOTS = new Set(["account.card", "project.page"]);
export const PERMISSIONS = new Set(["exec", "projects", "accounts", "notify", "processes", "files", "tabs", "usage", "serve", "services"]);
// docs/specs/minion-modules.md "Service": a name another plugin may ask for, e.g. activity.now. The provider declares it with its own timeout.
export const SERVICE_NAME = /^[a-z][a-z0-9]{0,15}\.[a-z][a-z0-9]{0,23}$/;
export const SERVICE_TIMEOUT = { min: 100, max: 10_000, default: 2_000 };
const HUB_OP = /^[a-z][a-z0-9_]{0,31}$/;
export const PREF_TYPES = new Set(["string", "number", "boolean", "choice", "time"]);

// PLUG-TOOLS: the helper programs a plugin works better with. Text only (P11); nothing here runs anything.
const TOOL_ID = /^[a-z0-9-]{1,32}$/;
const TOOL_CHECK = /^[A-Za-z0-9._+][A-Za-z0-9._+-]*$/;
const FORMULA = /^[a-z0-9][a-z0-9@._+-]*$/;
export const MAX_TOOLS = 6;
export const TOOL_FIELDS = ["id", "name", "why", "check", "install"];

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const fail = (reason) => ({ ok: false, reason });

// A path named by a manifest stays inside the plugin's folder.
function inside(dir, rel) {
  if (typeof rel !== "string" || !rel || path.isAbsolute(rel)) return null;
  const full = path.resolve(dir, rel);
  return full === dir || full.startsWith(dir + path.sep) ? full : null;
}

function checkPermissions(perms) {
  if (perms === undefined) return null;
  if (!isObj(perms)) return "permissions is an object";
  for (const [k, v] of Object.entries(perms)) {
    if (!PERMISSIONS.has(k)) return `unknown permission "${k}"`;
    if (k === "exec" && !(Array.isArray(v) && v.every((x) => typeof x === "string" && /^[A-Za-z0-9._+-]+$/.test(x)))) return "exec lists bare program names";
    if (k === "projects" && v !== "read" && v !== "write") return 'projects is "read" or "write"';
    if ((k === "accounts" || k === "processes" || k === "usage") && v !== "read") return `${k} is "read"`;
    if (k === "serve" && v !== "lan") return 'serve is "lan"';
    if (k === "services" && !(Array.isArray(v) && v.length <= 8 && v.every((x, i) => typeof x === "string" && SERVICE_NAME.test(x) && v.indexOf(x) === i))) return "services lists at most 8 distinct service names, like activity.now";
    if (k === "notify" && v !== true) return "notify is true";
    if (k === "tabs" && v !== "open" && v !== "drive") return 'tabs is "open" or "drive"';
    if (k === "files" && !(isObj(v) && Array.isArray(v.read) && v.read.every((x) => typeof x === "string"))) return "files is {read: [paths]}";
  }
  return null;
}

function checkTools(tools) {
  if (tools === undefined) return null;
  if (!Array.isArray(tools) || tools.length > MAX_TOOLS) return `tools is a list of at most ${MAX_TOOLS}`;
  const seen = new Set();
  for (const t of tools) {
    if (!isObj(t) || typeof t.id !== "string" || !TOOL_ID.test(t.id) || seen.has(t.id)) return "a tool needs a unique id (a-z, 0-9, dashes, 32 characters at most)";
    seen.add(t.id);
    for (const k of Object.keys(t)) if (!TOOL_FIELDS.includes(k)) return `tool ${t.id}: unknown field "${k}"`;
    if (typeof t.name !== "string" || !t.name.trim() || t.name.length > 40) return `tool ${t.id}: name is 1 to 40 characters`;
    if (typeof t.why !== "string" || !t.why.trim() || t.why.length > 120) return `tool ${t.id}: why is one sentence of at most 120 characters`;
    if (t.check !== undefined && !(typeof t.check === "string" && TOOL_CHECK.test(t.check) && t.check.length <= 64)) return `tool ${t.id}: check is a bare program name`;
    if (t.install !== undefined) {
      const kinds = isObj(t.install) ? Object.keys(t.install) : [];
      if (kinds.length !== 1 || !["brew", "url", "reveal"].includes(kinds[0])) return `tool ${t.id}: install is exactly one of brew, url or reveal`;
      const v = t.install[kinds[0]];
      if (kinds[0] === "brew" && !(typeof v === "string" && FORMULA.test(v) && v.length <= 64)) return `tool ${t.id}: brew is a formula name, with no tap or flag`;
      if (kinds[0] === "url") {
        let u = null;
        try { u = typeof v === "string" && v.length <= 300 ? new URL(v) : null; } catch { /* not a URL */ }
        if (!u || u.protocol !== "https:" || u.username || u.password) return `tool ${t.id}: url is an https address`;
      }
      if (kinds[0] === "reveal" && !(typeof v === "string" && v && v.length <= 200 && !path.isAbsolute(v))) return `tool ${t.id}: reveal is a path relative to the plugin folder`;
    }
  }
  return null;
}

function checkContributes(c, id, dir) {
  if (c === undefined) return null;
  if (!isObj(c)) return "contributes is an object";
  for (const k of Object.keys(c)) if (!CONTRIBUTIONS.has(k)) return `unknown contribution "${k}"`;
  const commands = new Set();
  for (const x of c.commands ?? []) {
    if (!isObj(x) || typeof x.id !== "string" || typeof x.title !== "string") return "a command needs id and title";
    commands.add(x.id);
  }
  if (c.topic !== undefined && c.topics !== undefined) return "use topic or topics, not both";
  if (c.topic !== undefined || c.topics !== undefined) {
    const list = c.topics !== undefined ? c.topics : [c.topic];
    if (!Array.isArray(list) || list.length < 1) return "topics is a list of 1 to 3";
    // A topic with `sidebar: false` is reached only by a link (ui.openTopic); it does not count toward the 3 the sidebar lists, so 4 topics are allowed when one is hidden.
    const hidden = list.filter((t) => t?.sidebar === false).length;
    if (list.length - hidden > 3 || list.length > 4) return "topics is a list of 1 to 3 (a hidden topic, sidebar false, is one more)";
    const seen = new Set();
    for (const t of list) {
      if (!isObj(t) || typeof t.label !== "string") return "topic needs a label";
      if (c.topics !== undefined) {
        if (typeof t.id !== "string" || !TOPIC_ID.test(t.id) || seen.has(t.id)) return "a topic needs a unique id (a-z, 0-9, dashes)";
        seen.add(t.id);
      }
      if (t.header !== undefined && t.header !== "own") return 'a topic\'s header is "own" or absent';
      if (t.prefs !== undefined && t.prefs !== true && t.prefs !== false && t.prefs !== "page") return 'a topic\'s prefs is true, false or "page"';
      if (t.sidebar !== undefined && typeof t.sidebar !== "boolean") return "a topic's sidebar is true or false";
      if (t.parent !== undefined) {
        const p = list.find((x) => x?.id === t.parent);
        if (typeof t.parent !== "string" || !p || p === t || p.sidebar === false) return "a topic's parent is another topic of this plugin that is in the sidebar";
      }
      if (t.sidebar === false && list.length === 1) return "a plugin needs one topic in the sidebar";
      if (t.page !== undefined) {
        const f = inside(dir, t.page);
        if (!f || !fs.existsSync(f)) return `topic page "${t.page}" is not in the folder`;
      }
    }
  }
  if (c.glance !== undefined && !(isObj(c.glance) && typeof c.glance.title === "string")) return "glance needs a title";
  if (c.glance?.topic !== undefined) {
    const ids = (c.topics !== undefined ? c.topics : c.topic ? [{ id: "main" }] : []).map((t) => t?.id);
    if (!ids.includes(c.glance.topic)) return "glance.topic names no topic of this plugin";
  }
  if (c.menu !== undefined) {
    if (!Array.isArray(c.menu) || c.menu.length > 6) return "menu is a list of at most 6 items";
    for (const m of c.menu) if (!isObj(m) || typeof m.title !== "string" || !commands.has(m.command)) return "a menu item names a declared command and a title";
  }
  if (c.hubKinds !== undefined) {
    if (!Array.isArray(c.hubKinds) || !c.hubKinds.every((k) => typeof k === "string" && new RegExp(`^${id}\\.[a-z0-9]+$`).test(k))) return `hubKinds are named ${id}.<word>`;
  }
  if (c.fills !== undefined && !(Array.isArray(c.fills) && c.fills.every((f) => SLOTS.has(f)))) return `fills lists known slots: ${[...SLOTS].join(", ")}`;
  if (c.services !== undefined) {
    const list = c.services;
    const names = Array.isArray(list) ? list.map((x) => x?.name) : [];
    const okEntry = (x) => isObj(x) && SERVICE_NAME.test(x.name) && (x.timeout === undefined || (Number.isInteger(x.timeout) && x.timeout >= SERVICE_TIMEOUT.min && x.timeout <= SERVICE_TIMEOUT.max));
    if (!Array.isArray(list) || list.length > 8 || !list.every(okEntry) || new Set(names).size !== names.length) return `services is a list of at most 8 {name, timeout} (names like activity.now; timeout ${SERVICE_TIMEOUT.min} to ${SERVICE_TIMEOUT.max} ms)`;
  }
  if (c.hubOps !== undefined) {
    if (!Array.isArray(c.hubOps) || c.hubOps.length > 8 || !c.hubOps.every((o, i) => typeof o === "string" && HUB_OP.test(o) && c.hubOps.indexOf(o) === i)) return "hubOps is a list of at most 8 distinct names, a-z, 0-9 and underscores, starting with a letter (32 characters at most)";
  }
  if (c.preferences !== undefined) {
    if (!Array.isArray(c.preferences)) return "preferences is a list";
    const seen = new Set();
    for (const p of c.preferences) {
      if (!isObj(p) || typeof p.id !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(p.id) || seen.has(p.id)) return "a preference needs a unique id";
      seen.add(p.id);
      if (!PREF_TYPES.has(p.type)) return `preference ${p.id}: unknown type "${p.type}"`;
      if (typeof p.title !== "string") return `preference ${p.id}: needs a title`;
      if (p.type === "choice" && !(Array.isArray(p.options) && p.options.length && p.options.every((o) => typeof o === "string"))) return `preference ${p.id}: choice needs options`;
    }
  }
  return null;
}

// Returns {ok:true, manifest} or {ok:false, reason}. `folder` is the directory name, which must equal minion.id (P1).
export function validateManifest(pkg, folder, dir) {
  if (!isObj(pkg) || !isObj(pkg.minion)) return fail('package.json has no "minion" key');
  const m = pkg.minion;
  if (typeof m.id !== "string" || !ID.test(m.id)) return fail(`id "${String(m.id).slice(0, 40)}" is not a-z, 0-9 and dashes (2 to 32 characters)`);
  if (m.id !== folder) return fail(`id "${m.id}" is not the folder name "${folder}"`);
  if (!API_VERSIONS.includes(m.apiVersion)) return fail(`apiVersion ${JSON.stringify(m.apiVersion)} is not supported (this Minion speaks ${API_VERSIONS.join(", ")})`);
  if (typeof pkg.version !== "string") return fail("package.json has no version");
  if (typeof m.title !== "string" || !m.title.trim()) return fail("minion.title is missing");
  const main = inside(dir, pkg.main);
  if (!main || !fs.existsSync(main)) return fail(`main "${String(pkg.main).slice(0, 60)}" is not a file in the folder`);
  const act = m.activation ?? ["onStartup"];
  if (!Array.isArray(act) || !act.every((a) => typeof a === "string" && ACTIVATION.test(a))) return fail("activation lists onStartup, onPageOpen, onGlanceOpen, onCommand:<id> or onHubRecord:<kind>");
  const bad = checkPermissions(m.permissions) ?? checkTools(m.tools) ?? checkContributes(m.contributes, m.id, dir);
  if (bad) return fail(bad);
  return {
    ok: true,
    manifest: {
      id: m.id, title: m.title, description: typeof m.description === "string" ? m.description : "", version: pkg.version, main,
      defaultEnabled: m.defaultEnabled === true, activation: act, permissions: m.permissions ?? {}, contributes: m.contributes ?? {},
      tools: (m.tools ?? []).map((t) => ({ id: t.id, name: t.name, why: t.why, ...(t.check ? { check: t.check } : {}), ...(t.install ? { install: { ...t.install } } : {}) })),
    },
  };
}

// A plugin's topics, in order: `topics`, or the singular `topic` as one topic with id "main". `prefs` marks the one that carries the preferences form (else the first).
// `prefs: "page"` (2026-12-15) marks it too, but the form is the page's own (minion.prefs), so the host draws none: the result is true (host form) or "page".
export function topicsOf(contributes) {
  const c = contributes ?? {};
  const list = Array.isArray(c.topics) ? c.topics : c.topic ? [{ ...c.topic, id: "main" }] : [];
  const at = Math.max(0, list.findIndex((t) => (t.prefs === true || t.prefs === "page") && t.sidebar !== false));
  return list.map((t, i) => ({ ...t, prefs: i === at ? (t.prefs === "page" ? "page" : true) : false }));
}

// P7: consent is for a permission set, so the hash is of a canonical form (keys and program lists sorted).
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  if (isObj(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
}
export const permsHash = (perms) => crypto.createHash("sha256").update(JSON.stringify(canonical(perms ?? {}))).digest("hex").slice(0, 16);

const SERVICE_WORDS = { "activity.now": "Ask Activity which agents are running" };
// The consent sheet's words (P7). One line per grant, so a diff of two sets is a diff of lines.
export function describePermissions(perms = {}) {
  const out = [];
  if (perms.exec?.length) out.push(`Run these programs if installed: ${perms.exec.join(", ")}`);
  if (perms.processes === "read") out.push("See which programs are running (ps and lsof)");
  if (perms.projects === "write") out.push("Read and add to your projects list");
  else if (perms.projects === "read") out.push("Read your projects list");
  if (perms.accounts === "read") out.push("Read your logins (names and folders, never keys)");
  if (perms.usage === "read") out.push("Read your plan usage");
  for (const n of perms.services ?? []) out.push(SERVICE_WORDS[n] ?? `Ask another plugin: ${n}`);
  if (perms.serve === "lan") out.push("Serve to phones you pair, on your network");
  if (perms.notify === true) out.push("Show notifications");
  if (perms.tabs === "open" || perms.tabs === "drive") out.push("Open web pages in your browsers when an agent asks");
  if (perms.tabs === "drive") out.push("Let agents you hand a browser window to read and act in that window's tabs");
  if (perms.files?.read?.length) out.push(`Read these folders: ${perms.files.read.map(readPath).join(", ")}`);
  return out;
}

// A plugin manifest names a folder Minion owns by a token, because the development path depends on the checkout and a fixed literal would name a
// folder that does not exist there (spec § tray/places.mjs, § The folders, by kind).
const DATA_TOKEN = "<minion data>";
export function readPath(p) {
  if (typeof p !== "string" || !p.startsWith(DATA_TOKEN)) return p;
  return tilde(path.join(dataDir(), p.slice(DATA_TOKEN.length)), os.homedir());
}

// The sidebar icon is drawn from the plugin's svg, but only its shapes and a few attributes survive: no script, style or link can reach the app window.
const SHAPES = /<(path|circle|rect|line|polyline|polygon|ellipse)\b([^>]*?)\/?>/gi;
const ATTRS = new Set(["d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points", "fill", "stroke-linecap", "stroke-linejoin", "stroke-width"]);
export function safeIconShapes(svg) {
  if (typeof svg !== "string" || svg.length > 8192) return "";
  let out = "";
  for (const [, tag, attrs] of svg.matchAll(SHAPES)) {
    const kept = [...attrs.matchAll(/([a-z-]+)="([^"<>]*)"/gi)].filter(([, k, v]) => ATTRS.has(k.toLowerCase()) && !/url\(|javascript/i.test(v)).map(([, k, v]) => `${k.toLowerCase()}="${v}"`);
    out += `<${tag.toLowerCase()} ${kept.join(" ")}/>`;
  }
  return out;
}

export function readPlugin(dir, folder) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")); } catch (e) { return { id: folder, dir, ...fail(`package.json is not readable JSON (${e.code ?? "parse error"})`) }; }
  const v = validateManifest(pkg, folder, dir);
  return { id: folder, dir, ...v };
}
