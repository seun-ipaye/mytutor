import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, emptyScene } from "../src/scene/reducer.ts";
import { layout } from "../src/scene/layout.ts";
import { describeScene } from "../src/lesson/describe.ts";
import { tablesDemo } from "../src/lesson/kitsDemo.ts";
import type { Op, Scene } from "../src/scene/types.ts";

globalThis.performance ??= { now: () => 0 } as Performance;
const run = (upTo = tablesDemo.length) => tablesDemo.slice(0, upTo).flat().filter((p): p is Op => typeof p !== "string").reduce(apply, emptyScene);
const elems = (s: Scene, id: string) => s.structs.find((x) => x.id === id)!.elems;

test("queue: enqueue at the back, dequeue from the front", () => {
  const s = run(2);
  assert.deepEqual(elems(s, "Q"), ["q2", "q3", "q4"]);
  const L = layout(s);
  assert.ok(L.boxes.get("q2")!.x < L.boxes.get("q3")!.x && L.boxes.get("q3")!.x < L.boxes.get("q4")!.x);
  assert.match(describeScene(s), /queue "Q" titled "queue" \(front -> back\): q2=3, q3=9, q4=4/);
});

test("hash: entries chain off their bucket; removing one closes the gap", () => {
  let s = run(3);
  let L = layout(s);
  const b2 = L.boxes.get("H:b2")!, cat = L.boxes.get("kcat")!, owl = L.boxes.get("kowl")!;
  assert.equal(cat.y, b2.y);
  assert.equal(owl.y, b2.y);
  assert.ok(b2.x < cat.x && cat.x < owl.x);
  assert.equal(L.boxes.get("kdog")!.y, L.boxes.get("H:b0")!.y);
  s = run(4);
  L = layout(s);
  assert.equal(L.boxes.get("kowl")!.x, cat.x); // owl moved up to the bucket
});

test("grid: fill writes cells, overwrites in place, ignores out-of-range", () => {
  let s = run();
  assert.equal(elems(s, "D").length, 12);
  const corner = s.items.find((i) => i.id === "D[2][3]");
  assert.equal(corner?.kind === "elem" && corner.label, "10");
  s = apply(s, { op: "fill", in: "D", r: 2, c: 3, label: "11" });
  assert.equal(elems(s, "D").length, 12);
  s = apply(s, { op: "fill", in: "D", r: 5, c: 0, label: "x" });
  assert.equal(elems(s, "D").length, 12);
  const L = layout(s);
  assert.ok(L.boxes.get("D[0][0]")!.x < L.boxes.get("D[0][1]")!.x);
  assert.ok(L.boxes.get("D[0][0]")!.y < L.boxes.get("D[1][0]")!.y);
});

test("dequeue on an empty queue does nothing", () => {
  let s = apply(emptyScene, { op: "new", id: "Q", kind: "queue" });
  s = apply(s, { op: "dequeue", in: "Q" });
  assert.deepEqual(elems(s, "Q"), []);
});
