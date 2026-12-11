// E49 S51-S52 and S54: the pure blocks app.html keeps inline (no imports there), lifted out and run. NO-FOLD: pure grouping logic.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../app.html", import.meta.url), "utf8");
const block = (tag) => html.match(new RegExp(`// <${tag}>([\\s\\S]*?)// </${tag}>`))[1];
const { shownOf, skSplit } = new Function(`${block("sk-groups")}; return { shownOf, skSplit };`)();
const sk = (name, models) => ({ name, models });

test("the model list drives the columns; an inactive model is hidden; a skill of only inactive models lands in the idle group", () => {
  const order = ["claude", "chatgpt", "gemini", "grok", "minimax", "newmodel"]; // a sixth model needs no app.html change
  const active = new Set(["claude", "grok", "newmodel"]);
  assert.deepEqual(shownOf(order, active, false), ["claude", "grok", "newmodel"]);
  assert.equal(shownOf(order, active, true).length, 6);
  const shown = new Set(shownOf(order, active, false));
  const r = skSplit([sk("a", ["claude", "grok"]), sk("b", ["claude", "gemini"]), sk("c", ["gemini", "chatgpt"]), sk("d", ["grok"]), { name: "t", models: [], notFound: true }], shown);
  assert.deepEqual(r.shared.map((s) => s.name), ["a"]);
  assert.deepEqual(r.uniq.get("claude").map((s) => s.name), ["b"]); // shared with an inactive model only: unique to the active one
  assert.deepEqual(r.uniq.get("grok").map((s) => s.name), ["d"]);
  assert.deepEqual(r.idle.map((s) => s.name), ["c"]);
  const all = skSplit([sk("c", ["gemini", "chatgpt"])], new Set(shownOf(order, active, true)));
  assert.equal(all.idle.length, 0); // Show inactive models brings it back as shared
  assert.equal(all.shared.length, 1);
});

test("By model: models that read the same files are one group; partial overlap and a model with no file stay apart", () => {
  const { modelGroups } = new Function(`${block("ij-groups")}; return { modelGroups };`)();
  const t = (id, models) => ({ id, models });
  const targets = [t("c", ["claude", "minimax"]), t("g", ["gemini"]), t("x", ["grok", "claude"])];
  const g = modelGroups(["claude", "chatgpt", "gemini", "grok", "minimax"], targets);
  assert.deepEqual(g.map((x) => x.models), [["claude"], ["chatgpt"], ["gemini"], ["grok"], ["minimax"]], "claude has two files, minimax one: partial overlap, separate");
  const same = modelGroups(["claude", "chatgpt", "minimax", "other"], [t("c", ["claude", "minimax"])]);
  assert.deepEqual(same.map((x) => x.models), [["claude", "minimax"], ["chatgpt"], ["other"]], "identical sets merge; two models with no file do not");
  assert.equal(same[0].targets.length, 1);
});
