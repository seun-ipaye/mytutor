import { test } from "node:test";
import assert from "node:assert/strict";
import { write } from "../src/render/hand.ts";

const seeded = (n = 1) => () => ((n = (n * 16807) % 2147483647) / 2147483647);

test("a word is written as strokes centred on x, sitting on one baseline", () => {
  const w = write("head", 100, 50, 30, "middle", seeded());
  assert.ok(w.strokes.length >= 4, "at least one stroke per letter");
  assert.equal(w.fallback.length, 0);
  const xs = w.strokes.flat().map((p) => p.x);
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 100) < 6, "centred");
  const ys = w.strokes.flat().map((p) => p.y);
  assert.ok(Math.max(...ys) < 50 + 30 && Math.min(...ys) > 50 - 30, "stays on its line");
});

test("characters without a sample fall back to the font; the same seed writes the same way", () => {
  const w = write("n²", 0, 0, 30, "start", seeded());
  assert.deepEqual(w.fallback.map((f) => f.c), ["²"]);
  assert.deepEqual(write("null", 0, 0, 30, "start", seeded(7)), write("null", 0, 0, 30, "start", seeded(7)));
  assert.notDeepEqual(write("null", 0, 0, 30, "start", seeded(7)).strokes, write("null", 0, 0, 30, "start", seeded(99)).strokes);
});
