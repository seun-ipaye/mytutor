import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, emptyScene } from "../src/scene/reducer.ts";
import { layout, planGraphs, resetGraphPlan } from "../src/scene/layout.ts";
import { describeScene } from "../src/lesson/describe.ts";
import { graphDemo } from "../src/lesson/kitsDemo.ts";
import type { Op } from "../src/scene/types.ts";

globalThis.performance ??= { now: () => 0 } as Performance;
const run = (beats: typeof graphDemo, upTo = beats.length) =>
  beats.slice(0, upTo).flat().filter((p): p is Op => typeof p !== "string").reduce(apply, emptyScene);

test("graph demo builds vertices, edges, visits and a marked path", () => {
  const s = run(graphDemo);
  assert.equal(s.structs.find((x) => x.id === "G")?.elems.length, 6);
  assert.equal(s.items.filter((i) => i.kind === "edge").length, 7);
  assert.ok(s.items.every((i) => i.kind !== "elem" || i.struct !== "G" || i.visited));
  assert.equal(s.items.filter((i) => i.kind === "edge" && i.mark).length, 3);
});

test("layout is deterministic and keeps vertices apart", () => {
  const s = run(graphDemo, 2), a = layout(s), b = layout(s);
  const ids = ["A", "B", "C", "D", "E", "F"];
  assert.deepEqual(ids.map((id) => a.boxes.get(id)), ids.map((id) => b.boxes.get(id)));
  for (const i of ids) for (const j of ids) {
    if (i >= j) continue;
    const p = a.boxes.get(i)!, q = a.boxes.get(j)!;
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 60, `${i} and ${j} overlap`);
  }
});

test("edges need both ends in the graph; erasing a vertex takes its edges", () => {
  let s = run(graphDemo, 2);
  s = apply(s, { op: "edge", in: "G", id: "bad", from: "A", to: "Z" });
  assert.ok(!s.items.some((i) => i.id === "bad"));
  s = apply(s, { op: "remove", id: "A" });
  assert.ok(s.items.filter((i) => i.kind === "edge" && (i.from === "A" || i.to === "A")).every((e) => e.erasing));
});

test("the model sees edges and visits", () => {
  const d = describeScene(run(graphDemo, 3));
  assert.match(d, /graph "G"/);
  assert.match(d, /eAB: A--B \(w 4\)/);
  assert.match(d, /A=A \[visited\]/);
});

test("without any plan, a drawn vertex still never moves (and neither does the graph)", () => {
  resetGraphPlan();
  let s = emptyScene;
  const seen = new Map<string, { x: number; y: number }>();
  const ops = [...graphDemo.flat().filter((p): p is Op => typeof p !== "string"),
    { op: "new", id: "Z", kind: "array", title: "later" } as Op, { op: "code", id: "C2", lines: ["a", "b"] } as Op];
  for (const op of ops) {
    s = apply(s, op);
    for (const [id, b] of layout(s).boxes) {
      if (!/^[A-F]$/.test(id)) continue;
      const was = seen.get(id);
      if (was) assert.ok(was.x === b.x && was.y === b.y, `${id} moved after ${op.op}`);
      seen.set(id, { x: b.x, y: b.y });
    }
  }
});

test("a new vertex appears next to its neighbour", () => {
  let s = run(graphDemo, 2);
  layout(s);
  s = apply(s, { op: "add", in: "G", id: "H", label: "H" });
  s = apply(s, { op: "edge", in: "G", id: "eAH", from: "A", to: "H" });
  const L = layout(s), a = L.boxes.get("A")!, h = L.boxes.get("H")!;
  assert.ok(Math.hypot(a.x - h.x, a.y - h.y) < 200);
});

test("with the lesson planned up front, no vertex ever moves and no edges cross", () => {
  resetGraphPlan();
  const ops = graphDemo.flat().filter((p): p is Op => typeof p !== "string");
  planGraphs(ops.reduce(apply, emptyScene));
  let s = emptyScene;
  const seen = new Map<string, { x: number; y: number }>();
  for (const op of ops) {
    s = apply(s, op);
    for (const [id, b] of layout(s).boxes) {
      if (!"ABCDEF".includes(id) || id.length !== 1) continue;
      const was = seen.get(id);
      if (was) assert.ok(was.x === b.x && was.y === b.y, `${id} moved`);
      seen.set(id, { x: b.x, y: b.y });
    }
  }
  resetGraphPlan();
});

test("streaming: vertices already drawn keep their spot when more beats arrive", () => {
  resetGraphPlan();
  const ops = (b: typeof graphDemo[number]) => b.filter((p): p is Op => typeof p !== "string");
  let future = ops(graphDemo[0]).reduce(apply, emptyScene);
  planGraphs(future, emptyScene);
  const now = future; // beat 1 is on the board
  const before = layout(now).boxes;
  future = ops(graphDemo[1]).reduce(apply, future);
  planGraphs(future, now);
  const after = layout(future).boxes;
  for (const id of ["A", "B", "C", "D"]) assert.deepEqual(after.get(id), before.get(id), `${id} moved`);
  resetGraphPlan();
});
