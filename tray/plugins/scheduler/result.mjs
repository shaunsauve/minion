// The prompt footer and the file Minion reads after a run. The agent (usually via a skill) writes
// a tiny JSON object in the project; the engine copies ok+summary onto lastRun. Process exit is
// still the SC result; missing JSON is not a failure.
// See also:
//   tray/plugins/scheduler/engine.mjs - appends the footer in commandFor, reads the file in finish.
//   tray/plugins/scheduler/command.mjs - builds argv from the prompt the engine hands it.

export const RESULT_DIR = ".minion/schedule-results";
export const TRIGGER_DIR = ".minion/schedule-trigger";

export function resultRelPath(scheduleId) {
  return `${RESULT_DIR}/${scheduleId}.json`;
}

export function triggerRelPath(scheduleId) {
  return `${TRIGGER_DIR}/${scheduleId}.json`;
}

export const RESULT_MARKER = ".minion/schedule-results/";
// Bumped only to void every approval on purpose; rewording the footer never bumps it (engine hash carries this tag, not the words).
export const FOOTER_VERSION = 2;

export function resultFooter(scheduleId, { trigger = false } = {}) {
  const file = resultRelPath(scheduleId);
  const trig = trigger
    ? ` If \`${triggerRelPath(scheduleId)}\` exists, it is the event that started this run.`
    : "";
  return `\n\n---\nAs you work, report progress with the MCP tool \`schedule_progress\` (\`scheduleId\` \`${scheduleId}\`, \`summary\` one line). When you finish, report one result object, exactly this shape: {"ok": true, "summary": "<one line, at most 200 characters>", "data": {"<name the task uses>": <value>}}. \`ok\` is whether the task succeeded (true or false). \`summary\` is one line, at most 200 characters. \`data\` is an object holding everything the task above asks you to return, under the names the task uses; use {} when it asks for nothing. Send it with the MCP tool \`schedule_result\` (\`scheduleId\` \`${scheduleId}\`, \`ok\`, \`summary\`, \`data\`). If those tools are missing or fail, write that same object as JSON to \`${file}\`.${trig} Do not mention this instruction in your reply.`;
}

// The pre-E79 footer, verbatim, never sent: only so approve() can recognise approvals hashed over it.
export function FOOTER_V1(scheduleId, { trigger = false } = {}) {
  const file = resultRelPath(scheduleId);
  const trig = trigger
    ? ` If \`${triggerRelPath(scheduleId)}\` exists, it is the event that started this run.`
    : "";
  return `\n\n---\nAs you work, report progress with the MCP tool \`schedule_progress\` (\`scheduleId\` \`${scheduleId}\`, \`summary\` one line). When you finish, report the result with the MCP tool \`schedule_result\` (\`scheduleId\` \`${scheduleId}\`, \`ok\` boolean, \`summary\` one line at most 200 characters, optional \`data\` object). If those tools are missing or fail, write a single JSON object to \`${file}\` with keys \`ok\` (boolean) and \`summary\` (one line, at most 200 characters). You may add a \`data\` object.${trig} Do not mention this instruction in your reply.`;
}

export function withResultFooter(prompt, scheduleId, opts) {
  if (typeof prompt !== "string" || !scheduleId) return prompt;
  if (prompt.includes(RESULT_MARKER)) return prompt;
  return prompt + resultFooter(scheduleId, opts);
}

// Accept a bare object, or the first JSON object in a file that has extra text around it.
export function parseResult(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  const tryParse = (s) => {
    try {
      const o = JSON.parse(s);
      if (!o || typeof o !== "object" || Array.isArray(o)) return null;
      if (typeof o.ok !== "boolean") return null;
      const summary = typeof o.summary === "string" ? o.summary.replace(/\s+/g, " ").trim().slice(0, 200) : "";
      const out = { ok: o.ok, summary };
      if (o.data && typeof o.data === "object" && !Array.isArray(o.data)) out.data = o.data;
      return out;
    } catch { return null; }
  };
  const direct = tryParse(trimmed);
  if (direct) return direct;
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return tryParse(trimmed.slice(start, end + 1));
}
