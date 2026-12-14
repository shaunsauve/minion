// The built-in Usage tab of the glance popover. It registers through the same tab contract a plugin's tab uses
// (glance/tabs.mjs) but stays in the main process: it reads credentials and calls vendor APIs, which a plugin
// process must never touch. It owns every push of the "glance-rows" channel so those sends are not scattered.
//
// See also:
//   glance/tabs.mjs - the registry this registers into, and the "usage" kind.
//   refresh.mjs - glanceRows, the row builder main.mjs passes in as buildRows.
//   glance.html - the "usage" renderer (bars, levels, hover card) that consumes these rows.

import { USAGE_TAB } from "../glance/tabs.mjs";

// `send(channel, payload)` is main's guarded send: a no-op unless the popover exists and is visible.
export function createUsageTab({ tabs, refresher, buildRows, send }) {
  const dispose = tabs.register({ id: USAGE_TAB, title: "Usage", order: 0, kind: "usage", source: () => rows() });

  // null until the first round has finished, as the popover expects ("Checking usage…").
  function rows() {
    const held = refresher.rows();
    return held && buildRows(held);
  }

  // Redraw the popover with `held` (a round's fresh rows) or whatever the refresher holds now.
  function push(held = refresher.rows()) {
    if (held) send("glance-rows", buildRows(held));
  }

  // The popover opening: answer with what is held and queue a round behind it.
  function click() {
    const held = refresher.click();
    return held && buildRows(held);
  }

  return { rows, push, click, dispose };
}
