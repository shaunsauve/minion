import assert from "node:assert/strict";
import test from "node:test";
import { pluginIdOfSender } from "./sender.mjs";

test("the plugin is the sender's page, and any other sender is refused", () => {
  const views = new Map([[7, "agents"]]);
  assert.equal(pluginIdOfSender(views, 7), "agents");
  assert.throws(() => pluginIdOfSender(views, 8), /not a plugin page/);
  assert.throws(() => pluginIdOfSender(new Map(), 7), /not a plugin page/);
});
