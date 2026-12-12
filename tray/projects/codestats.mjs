// What a project's code is (docs/specs/minion-projects.md R10-R13): file and line counts, languages, frameworks, git state.
// Plain node, no Electron. It runs in a worker thread (tray/projects/worker.mjs) so a big tree never stalls the window, and it
// reads file contents only to count lines (R10); callers get counts and names, never text or inner paths.
//
// See also:
//   tray/projects/worker.mjs - the worker_threads entry that calls statsFor().
//   tray/projects/registry.mjs - which folders are projects, and the shared skip-folder list.
//   tray/main.mjs - runs the worker, keeps the per-project cache file (R13).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MAX_FILES = 50_000;
export const MAX_BYTES = 2 * 1024 * 1024;
const SNIFF = 8000;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "target", "vendor", ".venv", "venv", "__pycache__"]);
export const skipDir = (name) => SKIP_DIRS.has(name) || name.startsWith(".");

// kind: "code" counts in the languages bar; "data" and "prose" count in files and lines only (R11). Colours follow GitHub linguist.
const L = (name, color, kind, ...exts) => exts.map((e) => [e, { name, color, kind }]);
export const LANGS = new Map([
  ...L("JavaScript", "#f1e05a", "code", "js", "mjs", "cjs", "jsx"),
  ...L("TypeScript", "#3178c6", "code", "ts", "tsx", "mts", "cts"),
  ...L("Python", "#3572a5", "code", "py", "pyw"),
  ...L("Rust", "#dea584", "code", "rs"),
  ...L("Go", "#00add8", "code", "go"),
  ...L("Ruby", "#701516", "code", "rb", "rake"),
  ...L("Java", "#b07219", "code", "java"),
  ...L("Kotlin", "#a97bff", "code", "kt", "kts"),
  ...L("Swift", "#f05138", "code", "swift"),
  ...L("Objective-C", "#438eff", "code", "m", "mm"),
  ...L("C", "#555555", "code", "c", "h"),
  ...L("C++", "#f34b7d", "code", "cc", "cpp", "cxx", "hpp", "hh", "hxx"),
  ...L("C#", "#178600", "code", "cs"),
  ...L("PHP", "#4f5d95", "code", "php"),
  ...L("Shell", "#89e051", "code", "sh", "bash", "zsh"),
  ...L("Dart", "#00b4ab", "code", "dart"),
  ...L("Lua", "#000080", "code", "lua"),
  ...L("Elixir", "#6e4a7e", "code", "ex", "exs"),
  ...L("Scala", "#c22d40", "code", "scala"),
  ...L("Zig", "#ec915c", "code", "zig"),
  ...L("SQL", "#e38c00", "code", "sql"),
  ...L("HTML", "#e34c26", "code", "html", "htm"),
  ...L("CSS", "#563d7c", "code", "css", "scss", "sass", "less"),
  ...L("Vue", "#41b883", "code", "vue"),
  ...L("Svelte", "#ff3e00", "code", "svelte"),
  ...L("JSON", "#292929", "data", "json", "jsonl"),
  ...L("YAML", "#cb171e", "data", "yml", "yaml"),
  ...L("TOML", "#9c4221", "data", "toml"),
  ...L("Markdown", "#083fa1", "prose", "md", "markdown"),
  ...L("Text", "#888888", "prose", "txt"),
]);
export const OTHER_COLOR = "#8e8e93";
const BINARY_EXT = new Set("png jpg jpeg gif webp ico icns bmp tiff pdf zip gz tgz bz2 xz 7z rar jar war class o a so dylib dll exe bin wasm woff woff2 ttf otf eot mp3 mp4 mov wav ogg webm avi psd sketch fig db sqlite sqlite3 pyc node lockb dmg pkg car".split(" "));
const LOCKS = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "Cargo.lock", "Gemfile.lock", "poetry.lock", "composer.lock", "go.sum", "bun.lockb"]);

const extOf = (file) => { const b = path.basename(file); const i = b.lastIndexOf("."); return i > 0 ? b.slice(i + 1).toLowerCase() : ""; };
export const languageOf = (file) => LANGS.get(extOf(file)) ?? null;
export const isLock = (file) => LOCKS.has(path.basename(file)) || /\.min\.(js|css)$/i.test(file);
export const isBinaryExt = (file) => BINARY_EXT.has(extOf(file));

// Lines are counted on bytes (no decoding). binary: a NUL in the first 8 KB. A line is non-blank when it holds a byte above space.
export function countLines(buf) {
  const n = Math.min(buf.length, SNIFF);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return { binary: true, lines: 0, blank: 0 };
  let lines = 0, blank = 0, ink = false, any = false;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 10) { if (ink) lines++; else blank++; ink = false; any = false; }
    else { any = true; if (c > 32) ink = true; }
  }
  if (any) { if (ink) lines++; else blank++; }
  return { binary: false, lines, blank };
}

// Bar: top `top` code languages by lines plus Other (R11). Shares are of code lines.
export function languageBar(byLang, top = 6) {
  const code = [...byLang.values()].filter((l) => l.kind === "code" && l.lines > 0).sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name));
  const total = code.reduce((n, l) => n + l.lines, 0);
  const rows = code.slice(0, top).map((l) => ({ name: l.name, color: l.color, lines: l.lines, files: l.files, share: l.lines / total }));
  const rest = code.slice(top);
  if (rest.length) {
    const lines = rest.reduce((n, l) => n + l.lines, 0);
    rows.push({ name: "Other", color: OTHER_COLOR, lines, files: rest.reduce((n, l) => n + l.files, 0), share: lines / total });
  }
  return { langs: rows, major: code[0]?.name ?? null };
}

// ---- frameworks and tools (R12): data, not code ----
const NPM = {
  react: "React", "react-native": "React Native", next: "Next.js", vue: "Vue", nuxt: "Nuxt", svelte: "Svelte", "@sveltejs/kit": "SvelteKit",
  "@angular/core": "Angular", electron: "Electron", express: "Express", fastify: "Fastify", koa: "Koa", "@nestjs/core": "NestJS", hono: "Hono",
  astro: "Astro", "solid-js": "Solid", vite: "Vite", webpack: "webpack", tailwindcss: "Tailwind CSS", "@remix-run/react": "Remix", gatsby: "Gatsby",
  "@tauri-apps/api": "Tauri", "electron-builder": "electron-builder", jest: "Jest", vitest: "Vitest", playwright: "Playwright", "@playwright/test": "Playwright",
  three: "three.js", d3: "D3", prisma: "Prisma", "@prisma/client": "Prisma", mongoose: "Mongoose",
};
const PY = { django: "Django", fastapi: "FastAPI", flask: "Flask", torch: "PyTorch", tensorflow: "TensorFlow", numpy: "NumPy", pandas: "pandas", pytest: "pytest", sqlalchemy: "SQLAlchemy", scrapy: "Scrapy", streamlit: "Streamlit", "scikit-learn": "scikit-learn", celery: "Celery", pydantic: "Pydantic", transformers: "Transformers" };
const CARGO = { tauri: "Tauri", "actix-web": "Actix", axum: "Axum", rocket: "Rocket", bevy: "Bevy", tokio: "Tokio", leptos: "Leptos", yew: "Yew", clap: "clap", serde: "serde" };
const GOMOD = { "gin-gonic/gin": "Gin", "labstack/echo": "Echo", "gofiber/fiber": "Fiber", "spf13/cobra": "Cobra", "gorm.io/gorm": "GORM", "go-chi/chi": "chi" };
const GEM = { rails: "Rails", sinatra: "Sinatra", rspec: "RSpec", hanami: "Hanami" };
const COMPOSER = { "laravel/framework": "Laravel", "symfony/framework-bundle": "Symfony", "slim/slim": "Slim" };
const JVM = { "spring-boot": "Spring", "org.springframework": "Spring", "io.micronaut": "Micronaut", "io.quarkus": "Quarkus", "com.android.application": "Android", "ktor": "Ktor" };
const TOOLS = [
  [/^(.*\/)?Dockerfile(\..+)?$/, "Docker"], [/(^|\/)docker-compose\.ya?ml$|(^|\/)compose\.ya?ml$/, "Docker Compose"], [/^\.github\/workflows\/[^/]+\.ya?ml$/, "GitHub Actions"],
  [/^(.*\/)?Makefile$/, "Make"], [/^(.*\/)?justfile$/i, "just"], [/\.tf$/, "Terraform"],
];
const MAX_MANIFEST = 256 * 1024;
const MAX_MANIFESTS = 20;

const has = (text, name) => new RegExp(`(^|[\\s"'\\[,=])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s"'<>=~!\\[;,\\]]|$)`, "im").test(text);

// files: relative paths (forward slashes). read(rel) returns the text or null. Returns [{name, kind, via}].
export function detectFrameworks(files, read) {
  const out = [], seen = new Set();
  const add = (name, kind, via) => { if (!seen.has(name) && out.length < 12) { seen.add(name); out.push({ name, kind, via }); } };
  const depth = (f) => f.split("/").length - 1;
  let manifests = 0;
  const near = files.filter((f) => depth(f) <= 2).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  for (const f of near) {
    const base = path.posix.basename(f);
    const kinds = base === "package.json" ? "npm" : base === "pyproject.toml" || /^requirements.*\.txt$/.test(base) || base === "Pipfile" ? "py" : base === "Cargo.toml" ? "cargo" : base === "go.mod" ? "go"
      : base === "Gemfile" ? "gem" : base === "composer.json" ? "composer" : base === "pom.xml" || /^build\.gradle(\.kts)?$/.test(base) ? "jvm" : base === "pubspec.yaml" ? "flutter"
      : base === "mix.exs" ? "mix" : base === "Package.swift" ? "swift" : /\.csproj$/.test(base) ? "dotnet" : null;
    if (!kinds || manifests >= MAX_MANIFESTS) continue;
    manifests++;
    const text = read(f);
    if (text == null || text.length > MAX_MANIFEST) continue;
    if (kinds === "npm") {
      let j = null; try { j = JSON.parse(text); } catch { /* not JSON: nothing detected */ }
      const deps = { ...j?.dependencies, ...j?.devDependencies, ...j?.peerDependencies };
      for (const [dep, label] of Object.entries(NPM)) if (dep in deps) add(label, "framework", base);
    } else if (kinds === "py") for (const [dep, label] of Object.entries(PY)) { if (has(text, dep)) add(label, "framework", base); }
    else if (kinds === "cargo") { const deps = text.split(/^\[(?:dev-|build-)?dependencies\]/m).slice(1).map((s) => s.split(/^\[/m)[0]).join("\n") + (text.match(/^\s*[a-z0-9_-]+\s*=\s*\{[^}]*\}/gim) ?? []).join("\n"); for (const [c, label] of Object.entries(CARGO)) if (has(deps, c)) add(label, "framework", base); }
    else if (kinds === "go") for (const [m, label] of Object.entries(GOMOD)) { if (text.includes(m)) add(label, "framework", base); }
    else if (kinds === "gem") for (const [g, label] of Object.entries(GEM)) { if (new RegExp(`^\\s*gem\\s+["']${g}["']`, "m").test(text)) add(label, "framework", base); }
    else if (kinds === "composer") { let j = null; try { j = JSON.parse(text); } catch { /* skip */ } const deps = { ...j?.require, ...j?.["require-dev"] }; for (const [d, label] of Object.entries(COMPOSER)) if (d in deps) add(label, "framework", base); }
    else if (kinds === "jvm") for (const [k, label] of Object.entries(JVM)) { if (text.includes(k)) add(label, "framework", base); }
    else if (kinds === "flutter") { if (/^\s*flutter:/m.test(text)) add("Flutter", "framework", base); }
    else if (kinds === "mix") { if (/:phoenix\b/.test(text)) add("Phoenix", "framework", base); }
    else if (kinds === "swift") add("Swift Package", "framework", base);
    else if (kinds === "dotnet") add(".NET", "framework", base);
  }
  for (const f of files) for (const [re, label] of TOOLS) if (re.test(f)) add(label, "tool", path.posix.basename(f));
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "framework" ? -1 : 1));
}

// ---- git and the cache key (R13) ----
const git = (root, args, max = 64 * 1024 * 1024) => {
  try { return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: max, stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 }); } catch { return null; }
};
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");

// Pure: the same HEAD and the same dirty files (path, mtime, size) give the same key; a non-git folder is keyed on root and subfolder mtimes.
export function cacheKey({ head, dirty = [], dirs = [] }) {
  if (head !== undefined && head !== null) return "git:" + sha(`${head}\0` + dirty.map((d) => `${d.path}:${d.mtimeMs}:${d.size}`).sort().join("\n"));
  return "dir:" + sha(dirs.map((d) => `${d.path}:${d.mtimeMs}`).sort().join("\n"));
}

export function keyOf(root) {
  const head = git(root, ["rev-parse", "HEAD"])?.trim();
  if (git(root, ["rev-parse", "--is-inside-work-tree"])?.trim() === "true") {
    const porcelain = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]) ?? "";
    const dirty = [];
    for (const rec of porcelain.split("\0")) {
      if (rec.length < 4) continue;
      const rel = rec.slice(3);
      try { const st = fs.lstatSync(path.join(root, rel)); dirty.push({ path: rel, mtimeMs: st.mtimeMs, size: st.size }); } catch { dirty.push({ path: rel, mtimeMs: 0, size: -1 }); }
      if (dirty.length >= 5000) break;
    }
    return { key: cacheKey({ head: head || "none", dirty }), git: true };
  }
  const dirs = [];
  try {
    dirs.push({ path: ".", mtimeMs: fs.statSync(root).mtimeMs });
    for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && !skipDir(e.name)) dirs.push({ path: e.name, mtimeMs: fs.statSync(path.join(root, e.name)).mtimeMs });
  } catch { /* an unreadable folder keys as empty */ }
  return { key: cacheKey({ dirs }), git: false };
}

function listFiles(root, isGit, maxFiles) {
  if (isGit) {
    const out = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    if (out !== null) return [...new Set(out.split("\0").filter(Boolean))];
  }
  const files = [];
  const walk = (rel) => {
    let ents = [];
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (files.length > maxFiles) return;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!skipDir(e.name)) walk(r); } else if (e.isFile()) files.push(r);
    }
  };
  walk("");
  return files;
}

// The scan itself. knownKey equal to the current key answers {unchanged:true} with no scan unless force (R13).
export function statsFor(root, { knownKey = null, force = false, now = Date.now(), maxFiles = MAX_FILES } = {}) {
  const { key, git: isGit } = keyOf(root);
  if (!force && knownKey && knownKey === key) return { key, unchanged: true };
  const all = listFiles(root, isGit, maxFiles);
  const partial = all.length > maxFiles;
  const files = all.slice(0, maxFiles);
  const byLang = new Map();
  let nFiles = 0, lines = 0, binary = 0, large = 0, other = 0;
  for (const rel of files) {
    if (isLock(rel)) continue;
    if (isBinaryExt(rel)) { binary++; continue; }
    const abs = path.join(root, rel);
    let st;
    try { st = fs.lstatSync(abs); } catch { continue; }
    if (!st.isFile()) continue;
    if (st.size > MAX_BYTES) { large++; continue; }
    let buf;
    try { buf = fs.readFileSync(abs); } catch { continue; }
    const c = countLines(buf);
    if (c.binary) { binary++; continue; }
    nFiles++; lines += c.lines;
    const lang = languageOf(rel);
    if (!lang) { other++; continue; }
    const cur = byLang.get(lang.name) ?? { ...lang, lines: 0, files: 0 };
    cur.lines += c.lines; cur.files++;
    byLang.set(lang.name, cur);
  }
  const { langs, major } = languageBar(byLang);
  const frameworks = detectFrameworks(files, (rel) => { try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return null; } });
  let gitInfo = { isRepo: false };
  if (isGit) {
    const count = Number(git(root, ["rev-list", "--count", "HEAD"])?.trim());
    const last = Number(git(root, ["log", "-1", "--format=%ct"])?.trim());
    gitInfo = { isRepo: true, commits: Number.isFinite(count) ? count : 0, lastCommit: Number.isFinite(last) && last ? last * 1000 : null };
  }
  return { key, at: now, files: nFiles, lines, skipped: { binary, large }, unrecognised: other, partial, langs, major, frameworks, git: gitInfo };
}
