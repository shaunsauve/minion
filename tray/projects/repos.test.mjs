import assert from "node:assert/strict";
import test from "node:test";
import { webUrl } from "./repos.mjs";

test("webUrl: remotes become https pages, credentials dropped, junk refused", () => {
  assert.equal(webUrl("git@github.com:acme/widget.git"), "https://github.com/acme/widget");
  assert.equal(webUrl("ssh://git@gitlab.com:2222/acme/sub/widget.git"), "https://gitlab.com/acme/sub/widget");
  assert.equal(webUrl("https://user:secret@github.com/acme/widget.git"), "https://github.com/acme/widget");
  assert.equal(webUrl("https://github.com/acme/widget/"), "https://github.com/acme/widget");
  assert.equal(webUrl("/srv/git/widget.git"), null);
  assert.equal(webUrl("file:///srv/widget"), null);
  assert.equal(webUrl(""), null);
});
