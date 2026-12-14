// Which accounts are in use right now: an account is active when an AI session log attributed to it was written in the
// last 60 s (the popover's Usage rows turn the provider icon green). Core only; it reads nothing from any plugin.
// Cost: thousands of log files can exist, so a full listing (at most every 5 min) keeps a hot set (files written in
// the last 24 h) and every tick stats only those, plus the names new to their parent folder. Only stat/readdir
// run per tick; a log's content is read (the last 32 KB) only for a file already active, to see a MiniMax model.
//
// See also:
//   tray/history/logs.mjs - defaultRoots (where the logs are) and attribution (the account rules scan() uses).
//   tray/usage/glance-tab.mjs / tray/main.mjs - the timer and the push of the rows when the set changes.
import nodeFs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attribution, defaultRoots } from "../history/logs.mjs";
import { identityOf as realIdentityOf } from "./sources.mjs";

// 30 s, the same as the Activity plugin's "working" (its workingSeconds default), so the green icon and the Activity tab agree
// (operator, 2026-12-14: "the usage icon is not staying in sync with the real activity status").
export const ACTIVE_MS = 30_000;
export const FULL_MS = 5 * 60_000;
export const HOT_MS = 24 * 3_600_000;
const TAIL = 32 * 1024;

const LOG = /^[^/]+\/[^/]+\.jsonl$|^[^/]+\/[^/]+\/subagents\/[^/]+\.jsonl$/;

// accounts() / logins() are called at each full listing only. Returns { tick() -> Set of active account ids }.
export function createActivity({ accounts, logins, roots, identityOf = realIdentityOf, fs = nodeFs, now = Date.now, home = os.homedir() }) {
  let hot = new Map();    // file -> { dir (parent folder), base (config root), mt }
  let folders = new Map(); // parent folder -> { base, names: Set of file names seen there, hot or cold }
  let attr = null;
  let fullAt = -Infinity;
  const owner = new Map(); // file -> account id, for a file already attributed

  const mtime = (file) => { try { const s = fs.statSync(file); return s.isFile() ? s.mtimeMs : null; } catch { return null; } };

  function list(base) {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(path.join(base, "projects"), { recursive: true }); } catch { return out; }
    for (const n of names) {
      const rel = String(n).split(path.sep).join("/");
      if (LOG.test(rel)) out.push(path.join(base, "projects", rel));
    }
    return out;
  }

  async function full() {
    const accts = (await accounts()) ?? [];
    const ids = await Promise.all(accts.map((a) => Promise.resolve(identityOf(a)).catch(() => "")));
    attr = attribution(accts, ids, (await logins()) ?? []);
    const bases = (roots ?? defaultRoots(home)).claude ?? [];
    const nextHot = new Map();
    const nextFolders = new Map();
    const t = now();
    for (const base of bases) {
      for (const file of list(base)) {
        const dir = path.dirname(file);
        let f = nextFolders.get(dir);
        if (!f) nextFolders.set(dir, (f = { base, names: new Set() }));
        f.names.add(path.basename(file));
        const mt = mtime(file);
        if (mt !== null && t - mt <= HOT_MS) nextHot.set(file, { dir, base, mt });
      }
    }
    hot = nextHot;
    folders = nextFolders;
    owner.clear();
    fullAt = t;
  }

  // MiniMax rides a Claude config folder's logs; scan() decides by the model on each record.
  function accountOf(file, base) {
    let a = owner.get(file);
    if (a) return a;
    a = attr.claudeDir(base);
    try {
      const fd = fs.openSync(file, "r");
      try {
        const size = fs.fstatSync(fd).size;
        const len = Math.min(size, TAIL);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        if (buf.toString("utf8").includes('"model":"MiniMax-')) a = attr.minimaxAccount();
      } finally { fs.closeSync(fd); }
    } catch { /* gone or unreadable: the folder's account stands */ }
    return a;
  }

  async function tick() {
    if (now() - fullAt >= FULL_MS) await full();
    const t = now();
    // A new AI session in a known project folder: only folders holding a hot file are listed again.
    for (const dir of new Set([...hot.values()].map((h) => h.dir))) {
      const f = folders.get(dir);
      let names;
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (f.names.has(n) || !n.endsWith(".jsonl")) continue;
        f.names.add(n);
        hot.set(path.join(dir, n), { dir, base: f.base, mt: 0 });
      }
    }
    const active = new Set();
    for (const [file, h] of hot) {
      const mt = mtime(file);
      if (mt === null) continue;
      h.mt = mt;
      if (t - mt > ACTIVE_MS) continue;
      const a = accountOf(file, h.base);
      owner.set(file, a);
      active.add(a);
    }
    return active;
  }

  return { tick };
}
