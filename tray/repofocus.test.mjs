// Repo-focus logic from the account page's "Repos using this login" box (lifted from the inline script in app.html).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("./app.html", import.meta.url), "utf8");
const block = html.match(/\/\/ <repo-focus>([\s\S]*?)\/\/ <\/repo-focus>/)[1];
const { repoGroups, pruneFocus, toggleFocus } = new Function(`${block}; return { repoGroups, pruneFocus, toggleFocus };`)();
// assign is assignColors' answer; here a plain pair: the top two by rank get c1, c2, the rest are Other (no pins).
const A = { colorOf: new Map([["a", "c1"], ["b", "c2"]]), shown: new Set(["a", "b"]) };
const repos = [{ name: "a", series: [4, 0, 2] }, { name: "b", series: [1, 1, 1] }, { name: "c", series: [10, 0, 0] }, { name: "d", series: [0, 5, 0] }];

test("no focus: top by rank, rest grouped as Other", () => {
  const { groups, max } = repoGroups(repos, new Set(), A, "o", 3);
  assert.deepEqual(groups.map((g) => g.name), ["a", "b", "Other"]);
  assert.deepEqual(groups[2].vals, [10, 5, 0]);
  assert.equal(max, 15);
});
test("one focused repo rescales to its own max and keeps its colour", () => {
  const { groups, max } = repoGroups(repos, new Set(["b"]), A, "o", 3);
  assert.deepEqual(groups.map((g) => [g.name, g.color]), [["b", "c2"]]);
  assert.equal(max, 1);
});
test("a repo inside Other is its own series in Other's colour, not the group", () => {
  const { groups, max } = repoGroups(repos, new Set(["c"]), A, "o", 3);
  assert.deepEqual(groups.map((g) => [g.name, g.color, g.vals[0]]), [["c", "o", 10]]);
  assert.equal(max, 10);
});
test("several focused repos stack and rescale to their stacked max", () => {
  const { groups, max } = repoGroups(repos, new Set(["a", "b"]), A, "o", 3);
  assert.deepEqual(groups.map((g) => g.name), ["a", "b"]);
  assert.equal(max, 5);
});
test("an all-zero focus keeps a floor of 1", () => assert.equal(repoGroups(repos, new Set(["d"]), A, "o", 1).max, 1));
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

test("a pinned repo past the top ranks is its own series in its pinned colour and never joins Other", () => {
  const pin = { colorOf: new Map([["a", "c1"], ["b", "c2"], ["d", "#ff0000"]]), shown: new Set(["a", "b", "d"]) };
  const { groups, max } = repoGroups(repos, new Set(), pin, "o", 3);
  assert.deepEqual(groups.map((g) => [g.name, g.color]), [["a", "c1"], ["b", "c2"], ["d", "#ff0000"], ["Other", "o"]]);
  assert.deepEqual(groups[3].vals, [10, 0, 0], "Other holds only c");
  assert.equal(max, 15);
});
test("a focused pinned repo keeps its pinned colour even past the top ranks", () => {
  const pin = { colorOf: new Map([["d", "#ff0000"]]), shown: new Set(["d"]) };
  assert.deepEqual(repoGroups(repos, new Set(["d"]), pin, "o", 3).groups.map((g) => g.color), ["#ff0000"]);
});
