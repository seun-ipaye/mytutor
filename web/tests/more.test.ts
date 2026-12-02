import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, emptyScene } from "../src/scene/reducer.ts";
import { layout } from "../src/scene/layout.ts";
import { moreDemo } from "../src/lesson/kitsDemo.ts";
import type { ElemItem, Op, Scene } from "../src/scene/types.ts";

globalThis.performance ??= { now: () => 0 } as Performance;
const ops = (from: number, to: number) => moreDemo.slice(from, to).flat().filter((p): p is Op => typeof p !== "string");
const run = (from: number, to: number) => ops(from, to).reduce(apply, emptyScene);
const el = (s: Scene, id: string) => s.items.find((i) => i.id === id) as ElemItem;

test("heap: insert then sift up reorders the array; tree and array agree", () => {
  const s = run(0, 2);
  assert.deepEqual(s.structs[0].elems, ["h5", "h1", "h3", "h4", "h2"]);
  assert.equal(s.structs[0].elems[0], "h5"); // 1 is the new root
  const L = layout(s), root = L.boxes.get("h5")!, cell0 = L.boxes.get("P:a0")!;
  assert.ok(root.y < cell0.y, "tree above the array");
  for (let i = 1; i < 5; i++) {
    const kid = L.boxes.get(s.structs[0].elems[i])!, parent = L.boxes.get(s.structs[0].elems[(i - 1) >> 1])!;
    assert.ok(kid.y > parent.y, `slot ${i} sits below its parent`);
  }
});

test("vars: set crosses out the old value", () => {
  const s = run(2, 4);
  assert.equal(el(s, "sum").label, "5");
  assert.equal(el(s, "sum").prev, "4");
  assert.equal(el(s, "best").name, "best");
});

test("doubly list and trie marks", () => {
  assert.equal(run(4, 5).structs[0].doubly, true);
  const t = run(5, 6);
  assert.equal(el(t, "cat").via, "t");
  assert.equal(el(t, "cat").end, true);
  assert.notEqual(el(t, "ca").end, true);
});

test("intervals: bars sit over their span, one row each", () => {
  const s = run(6, 7), L = layout(s), a = L.boxes.get("m1")!, b = L.boxes.get("m2")!, c = L.boxes.get("m3")!;
  assert.ok(a.x < b.x && b.x < c.x);
  assert.ok(a.x + a.w > b.x, "A and B overlap on the line");
  assert.ok(b.x + b.w < c.x, "C is clear of B");
  assert.ok(a.y < b.y && b.y < c.y);
});

test("chart: curves share the plot", () => {
  const s = run(7, 8), L = layout(s);
  assert.deepEqual(L.boxes.get("cn"), L.boxes.get("B:plot"));
});
