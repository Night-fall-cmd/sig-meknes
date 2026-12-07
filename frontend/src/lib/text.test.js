import test from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, parseInline } from "./text.js";
import { clusterPoints } from "./cluster.js";

test("inline markdown never produces HTML, only tokens", () => {
  assert.deepEqual(parseInline("a **gras** et *italique* `code` <b>x</b>"), [
    { t: "text", v: "a " },
    { t: "b", v: "gras" },
    { t: "text", v: " et " },
    { t: "i", v: "italique" },
    { t: "text", v: " " },
    { t: "code", v: "code" },
    { t: "text", v: " <b>x</b>" },
  ]);
  assert.deepEqual(parseInline("3 * 4 = 12"), [{ t: "text", v: "3 * 4 = 12" }]);
});
test("blocks: paragraphs, bullet and numbered lists, headings", () => {
  const blocks = parseBlocks("Intro\nsuite\n\n- un\n- **deux**\n\n1. a\n2) b\n\n## Titre");
  assert.deepEqual(blocks.map((b) => b.type), ["p", "ul", "ol", "h"]);
  assert.equal(blocks[0].items.length, 2);
  assert.equal(blocks[1].items.length, 2);
  assert.deepEqual(blocks[1].items[1], [{ t: "b", v: "deux" }]);
  assert.deepEqual(parseBlocks(""), []);
});
test("clustering merges items sharing a screen cell and keeps far ones apart", () => {
  const items = [{ x: 1, y: 1 }, { x: 20, y: 30 }, { x: 300, y: 300 }];
  const groups = clusterPoints(items, (p) => p, 56);
  assert.deepEqual(groups.map((g) => g.length).sort(), [1, 2]);
  assert.deepEqual(clusterPoints([], (p) => p), []);
  // 5 px apart but on either side of a cell border: still one bubble
  const across = clusterPoints([{ x: 70, y: 10 }, { x: 75, y: 10 }], (p) => p, 72);
  assert.equal(across.length, 1);
  assert.equal(across[0].length, 2);
  // a chain of close points collapses, a far one stays alone
  const chain = clusterPoints([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 60, y: 0 }, { x: 400, y: 0 }], (p) => p, 72);
  assert.deepEqual(chain.map((g) => g.length).sort(), [1, 3]);
});
