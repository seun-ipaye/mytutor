import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { apply, emptyScene } from "../src/scene/reducer.ts";
import type { Op, Scene } from "../src/scene/types.ts";
import { ALGOS, CODE, sortBeats } from "../src/lesson/sorts.ts";

const board = (vals: number[]): Scene => {
  let s = apply(emptyScene, { op: "new", id: "A", kind: "array" });
  vals.forEach((v, i) => (s = apply(s, { op: "add", in: "A", id: `a${i}`, label: String(v) })));
  return s;
};
const labels = (s: Scene, id = "A") => s.structs.find((x) => x.id === id)!.elems.map((e) => (s.items.find((i) => i.id === e) as { label: string }).label);

const CASES = [[11, 39, 38, 19, 20, 23], [5, 1, 4, 2, 8, 3, 7], [3, 3, 1, 2], [1, 2, 3, 4], [9, 8, 7, 6, 5, 4, 3, 2], [7]];

for (const algo of ALGOS.filter((a) => a !== "bogo")) {
  test(`${algo}: the board ends up sorted, every cell shaded, pointers gone`, () => {
    for (const vals of CASES) {
      const s0 = board(algo === "counting" ? vals.map((v) => v % 10) : vals);
      const cells = labels(s0).map((label, i) => ({ id: `a${i}`, label }));
      const beats = sortBeats(algo, "A", cells);
      assert.ok(beats.length <= 18, `${algo} ${vals}: ${beats.length} beats`);
      let s = s0;
      for (const b of beats) for (const p of b) if (typeof p !== "string") s = apply(s, p as Op);
      const want = labels(s0).map(Number).sort((x, y) => x - y).map(String);
      assert.deepEqual(labels(s), want, `${algo} ${vals}`);
      assert.ok(!s.items.some((i) => i.kind === "pointer" && !i.erasing), `${algo}: pointers left`);
      const elems = s.structs.find((x) => x.id === "A")!.elems;
      assert.ok(elems.every((e) => (s.items.find((i) => i.id === e) as { visited?: boolean }).visited), `${algo}: unshaded cells`);
      for (const b of beats) assert.ok(b.some((p) => typeof p === "string" && p.trim()), `${algo}: a silent beat`);
    }
  });
}

test("bogo: shuffles a few times, then gives up with the joke", () => {
  const beats = sortBeats("bogo", "A", [5, 1, 4, 2].map((v, i) => ({ id: `a${i}`, label: String(v) })));
  assert.ok(beats.flat().some((p) => typeof p === "string" && p.includes("24 possible orders")));
});

test("the code shown on the board is real, working Python for every algorithm", () => {
  const entry: Record<string, string> = { quick: "quick_sort(a, 0, len(a) - 1)", merge: "a[:] = merge_sort(a)" };
  for (const algo of ALGOS) {
    const call = entry[algo] ?? `${algo === "counting" ? "counting_sort" : `${algo}_sort`}(a)`;
    const py = `${CODE[algo].join("\n")}\nimport random as _r\n_r.seed(1)\nfor _ in range(300):\n    a = [_r.randint(0, 9) for _ in range(_r.randint(0, ${algo === "bogo" ? 6 : 9}))]\n    want = sorted(a)\n    ${call}\n    assert a == want, (a, want)\nprint("ok")`;
    assert.equal(execFileSync("python3", ["-c", py]).toString().trim(), "ok", algo);
  }
});

test("merge sort shows the real picture: split rows down to single numbers, then merge rows back up", () => {
  const vals = [28, 4, 3, 29, 8, 25];
  const s0 = board(vals);
  let s = s0;
  for (const b of sortBeats("merge", "A", labels(s0).map((label, i) => ({ id: `a${i}`, label })))) for (const p of b) if (typeof p !== "string") s = apply(s, p as Op);
  const cells = s.items.filter((i) => i.kind === "elem" && i.struct === "A_split") as { label: string; cell: [number, number]; bucket: number }[];
  const row = (r: number) => cells.filter((c) => c.cell[0] === r).sort((a, b) => a.cell[1] - b.cell[1]);
  const chunks = (r: number) => new Set(row(r).map((c) => c.bucket)).size;
  assert.equal(Math.max(...cells.map((c) => c.cell[0])) + 1, 6, "3 split rows + 3 merge rows for 6 numbers");
  assert.deepEqual(row(0).map((c) => c.label), ["28", "4", "3", "29", "8", "25"]);
  assert.equal(chunks(0), 2, "first split: two halves");
  assert.equal(chunks(2), 6, "bottom: single numbers");
  assert.deepEqual(row(4).map((c) => c.label), ["3", "4", "28", "8", "25", "29"], "second-to-last merge: two sorted halves");
  assert.equal(chunks(4), 2);
  assert.deepEqual(row(5).map((c) => c.label), ["3", "4", "8", "25", "28", "29"]);
  assert.deepEqual(labels(s), ["3", "4", "8", "25", "28", "29"], "copied back into the array");
});
