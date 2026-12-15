import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// A guard so a Help link never breaks: every topic in tray/app.html's Help page points at https://snowcreeksoftware.com/minion/help.html#<id>,
// and that id exists on website/pages/help.html. The app page is a classic inline script (its CSP allows no module import), so read the source.
const here = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(here, "app.html"), "utf8");
const site = fs.readFileSync(path.join(here, "..", "website", "pages", "help.html"), "utf8");

test("Help topics: the base is the public help page and every anchor exists on the website", () => {
  assert.match(app, /const HELP_BASE = "https:\/\/snowcreeksoftware\.com\/minion\/help\.html#";/);
  const block = app.match(/const HELP_TOPICS = \[([\s\S]*?)\n  \];/)[1];
  const ids = [...block.matchAll(/\{ id: "([a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 5, "five topics");
  for (const id of ids) assert.match(site, new RegExp(`<section[^>]* id="${id}"`), `help.html has #${id}`);
});
