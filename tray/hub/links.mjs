// E39 slice C (docs/specs/minion-watch-hub.md "How reported usage joins an account", H10): which account a browser's
// usage report belongs to. One account of the site's provider: that one. Several: the operator picks once, kept in
// hub/links.json as {"<subj>|<acct>": accountId}. A linked report becomes a plan line with src "web"; an unlinked one
// stays only in records- and is shown nowhere.
// See also:
//   minion-watch/tray/hub/records.mjs - calls report() with each accepted usage record (onUsage).
//   minion-watch/tray/history/store.mjs - record(), which writes the plan line, and its src field.
//   minion-watch/tray/main.mjs - wires report() into the hub and pending()/link() to the dashboard's prompt.
import fs from "node:fs";
import path from "node:path";
import { hubDir, record } from "../history/store.mjs";
import { queryRecords } from "./records.mjs";

// The provider each usage site's plan belongs to (usage/sources.mjs PROVIDERS ids).
export const PROVIDER_OF_SITE = { "grok.com": "grok", "claude.ai": "claude", "chatgpt.com": "chatgpt" };

const keyOf = (subj, acct) => `${subj}|${acct ?? ""}`;

// accounts(): the current [{id, provider, name}], read when needed so an added or removed account counts at once.
export function createLinks({ dir = hubDir(), accounts }) {
  const file = path.join(dir, "links.json");
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return v && typeof v === "object" ? v : {}; } catch { return {}; } };

  function candidates(subj) {
    const provider = PROVIDER_OF_SITE[subj.startsWith("web:") ? subj.slice(4) : ""];
    return provider ? accounts().filter((a) => a.provider === provider) : [];
  }

  // The account a report goes to, or null. A saved link to an account since removed counts as no link.
  function resolve(subj, acct, links = read()) {
    const list = candidates(subj);
    const saved = links[keyOf(subj, acct)];
    if (saved && list.some((a) => a.id === saved)) return saved;
    return list.length === 1 ? list[0].id : null;
  }

  return {
    report(stored) {
      const id = resolve(stored.subj, stored.p.acct);
      if (id) record(id, stored.t, stored.p.windows, { src: "web" });
      return id;
    },

    // One question per site and site user that has reported lately and has several accounts to choose from.
    pending() {
      const links = read();
      const seen = new Set();
      const out = [];
      for (const r of queryRecords(dir, { kind: "usage", limit: 200 })) {
        const acct = r.p?.acct ?? null;
        const k = keyOf(r.subj, acct);
        if (seen.has(k)) continue;
        seen.add(k);
        const list = candidates(r.subj);
        if (list.length < 2 || resolve(r.subj, acct, links)) continue;
        out.push({ subj: r.subj, ...(acct ? { acct } : { acct: null }), site: r.subj.slice(4), browser: r.src.slice(4), candidates: list.map(({ id, name }) => ({ id, name })) });
      }
      return out;
    },

    link(subj, acct, accountId) {
      if (typeof subj !== "string" || !(subj in Object.fromEntries(Object.keys(PROVIDER_OF_SITE).map((h) => [`web:${h}`, 1])))) throw new Error("Unknown site.");
      if (acct !== null && acct !== undefined && !/^[0-9a-f]{12}$/.test(acct)) throw new Error("Unknown site user.");
      if (!candidates(subj).some((a) => a.id === accountId)) throw new Error("That account is not one of this site's provider.");
      const links = read();
      links[keyOf(subj, acct)] = accountId;
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(links), { mode: 0o600 });
      fs.renameSync(tmp, file);
    },
  };
}
