import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, emptyScene } from "../src/scene/reducer.ts";
import { layout, PAGE } from "../src/scene/layout.ts";
import { graphDemo } from "../src/lesson/kitsDemo.ts";
import type { Op } from "../src/scene/types.ts";

globalThis.performance ??= { now: () => 0 } as Performance;
const BFS_CODE = ["def bfs(start):", "    q = [start]", "    seen = {start}", "    while q:", "        u = q.pop(0)",
  "        for v in u.neighbors:", "            if v not in seen:", "                seen.add(v)", "                q.append(v)"];

test("graph + queue + code panel fit on one page, code pinned right", () => {
  let s = graphDemo.slice(0, 3).flat().filter((p): p is Op => typeof p !== "string").reduce(apply, emptyScene);
  s = apply(s, { op: "code", id: "C", title: "python", lines: BFS_CODE });
  const L = layout(s, true);
  assert.ok(L.size.w <= PAGE.w && L.size.h <= PAGE.h, `board ${L.size.w}x${L.size.h} overflows the page`);
  const code = L.structs.get("C")!, g = L.structs.get("G")!, q = L.structs.get("Q")!;
  assert.ok(code.x + code.w <= PAGE.w - 80, "code sits at the right edge");
  for (const o of [g, q]) {
    const overlap = o.x < code.x + code.w && code.x < o.x + o.w && o.y < code.y + code.h && code.y < o.y + o.h;
    assert.ok(!overlap, "nothing overlaps the code panel");
  }
});
