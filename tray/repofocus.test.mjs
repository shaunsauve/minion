// Repo-focus logic from the account page's "Repos using this login" box (lifted from the inline script in app.html).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("./app.html", import.meta.url), "utf8");
const block = html.match(/\/\/ <repo-focus>([\s\S]*?)\/\/ <\/repo-focus>/)[1];
const { repoGroups, pruneFocus, toggleFocus } = new Function(`${block}; return { repoGroups, pruneFocus, toggleFocus };`)();
const C = ["c1", "c2"];
const repos = [{ name: "a", series: [4, 0, 2] }, { name: "b", series: [1, 1, 1] }, { name: "c", series: [10, 0, 0] }, { name: "d", series: [0, 5, 0] }];

test("no focus: top by rank, rest grouped as Other", () => {
  const { groups, max } = repoGroups(repos, new Set(), C, "o", 3);
  assert.deepEqual(groups.map((g) => g.name), ["a", "b", "Other"]);
  assert.deepEqual(groups[2].vals, [10, 5, 0]);
  assert.equal(max, 15);
});
test("one focused repo rescales to its own max and keeps its colour", () => {
  const { groups, max } = repoGroups(repos, new Set(["b"]), C, "o", 3);
  assert.deepEqual(groups.map((g) => [g.name, g.color]), [["b", "c2"]]);
  assert.equal(max, 1);
});
test("a repo inside Other is its own series in Other's colour, not the group", () => {
  const { groups, max } = repoGroups(repos, new Set(["c"]), C, "o", 3);
  assert.deepEqual(groups.map((g) => [g.name, g.color, g.vals[0]]), [["c", "o", 10]]);
  assert.equal(max, 10);
});
test("several focused repos stack and rescale to their stacked max", () => {
  const { groups, max } = repoGroups(repos, new Set(["a", "b"]), C, "o", 3);
  assert.deepEqual(groups.map((g) => g.name), ["a", "b"]);
  assert.equal(max, 5);
});
test("an all-zero focus keeps a floor of 1", () => assert.equal(repoGroups(repos, new Set(["d"]), C, "o", 1).max, 1));
test("a focused repo absent from the new range is dropped", () => assert.deepEqual([...pruneFocus(new Set(["a", "gone"]), repos)], ["a"]));
test("toggle: plain click focuses one, again clears, modifier adds and removes", () => {
  let f = toggleFocus(new Set(), "a", false);
  assert.deepEqual([...f], ["a"]);
  assert.equal(toggleFocus(f, "a", false).size, 0);
  assert.deepEqual([...toggleFocus(f, "b", false)], ["b"]);
  f = toggleFocus(f, "b", true);
  assert.deepEqual([...f], ["a", "b"]);
  assert.deepEqual([...toggleFocus(f, "a", true)], ["b"]);
});
