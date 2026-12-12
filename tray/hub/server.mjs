// E39 slice B (docs/specs/minion-hub.md H2, H3): what the app does with one request line from the socket.
// Reads are hub/ops.mjs with the refresher's held answers (live:true); the one write op goes through records.mjs.
// See also:
//   tray/hub/socket.mjs - the unix socket and NDJSON framing that calls handle().
//   tray/hub/records.mjs - validation, rate limits and the append.
import { call } from "./ops.mjs";

const SRC = /^(mcp|ext):[a-z0-9._-]{1,40}$/;
const READS = new Set(["usage", "history", "repos", "whoami", "records"]);
// The relay may lend its own login hints for whoami and nothing else from its environment.
const ENV_HINTS = ["CLAUDE_CONFIG_DIR", "CODEX_HOME"];

export function createHub({ records, live, env = {}, now = Date.now, levels }) {
  async function dispatch({ op, args, src, env: relayEnv }) {
    if (op === "ping") return { pong: true };
    if (typeof src !== "string" || !SRC.test(src)) throw Object.assign(new Error("Refused: unknown source."), { refusal: true });
    if (op === "write") return records.write(src, args);
    if (!READS.has(op)) throw Object.assign(new Error(`unknown op: ${String(op).slice(0, 40)}`), { refusal: true });
    const ctx = { live, now: now(), levels: levels?.(), answer: records.answer };
    if (op === "whoami") {
      const hints = Object.fromEntries(ENV_HINTS.filter((k) => typeof relayEnv?.[k] === "string").map((k) => [k, relayEnv[k]]));
      ctx.env = { ...env, ...hints };
    }
    return call(op, args, ctx);
  }

  // Refusals and bad arguments carry sentences meant for the caller; anything else is logged here and answered plainly.
  async function handle(req) {
    const id = req.id ?? null;
    try {
      return { id, ok: true, result: await dispatch(req) };
    } catch (e) {
      if (e?.refusal || e?.badArgs) return { id, ok: false, error: e.message };
      console.error("minion hub:", e?.stack ?? e);
      return { id, ok: false, error: "Minion could not do that." };
    }
  }

  return { handle };
}
