// Trigger sources for when.kind === "trigger". The engine never polls: something else calls fireTrigger({source, event, payload}).
// Adding a source is a row here; the schedule record stays {kind:"trigger", source, event, filter?}.
// See also:
//   tray/plugins/scheduler/when.mjs - checkWhen / nextRun (a trigger has no next clock time).
//   tray/plugins/scheduler/engine.mjs - fireTrigger matches enabled schedules and starts a run.

export const SOURCES = [
  // An HTTP POST (or a hub/MCP stand-in) with a JSON body. Minion is local; the adapter that
  // actually receives the POST is independent of this plugin and can grow later.
  { id: "webhook", label: "Webhook", events: [{ id: "post", label: "POST" }] },
];

export function sourceOf(id) {
  return SOURCES.find((s) => s.id === id) ?? null;
}

export function eventOf(src, event) {
  return (src?.events ?? []).find((e) => e.id === event) ?? null;
}

export function sourceTable() {
  return SOURCES.map((s) => ({ id: s.id, label: s.label, events: s.events.map((e) => ({ id: e.id, label: e.label })) }));
}

export function checkTrigger(w) {
  const src = sourceOf(w?.source);
  if (!src) return "pick a trigger source";
  if (!eventOf(src, w.event)) return "pick an event this source fires";
  if (w.filter !== undefined && w.filter !== null && (typeof w.filter !== "object" || Array.isArray(w.filter))) return "filter is a JSON object";
  return null;
}
