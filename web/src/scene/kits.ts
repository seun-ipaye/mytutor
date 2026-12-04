import type { Box, Kind, Point } from "./types";

/** Per-kit geometry. Each kit: element size, the structure's footprint for n elements, and where element i goes. */
export const ELEM: Record<Kind, { w: number; h: number }> = {
  list: { w: 150, h: 70 },
  array: { w: 72, h: 60 },
  stack: { w: 150, h: 48 },
  tree: { w: 56, h: 56 },
  code: { w: 0, h: 34 }, // width comes from the longest line
  graph: { w: 56, h: 56 },
  queue: { w: 72, h: 60 },
  hash: { w: 90, h: 46 }, // an entry (width grows with its label); buckets use HASH
  grid: { w: 58, h: 46 },
  heap: { w: 56, h: 56 }, // tree node; the array view below uses HEAP.cell
  vars: { w: 260, h: 44 },
  intervals: { w: 0, h: 26 }, // width = the span
  chart: { w: 420, h: 260 }, // every curve shares the whole plot area
  splits: { w: 46, h: 40 }, // merge sort's split/merge rows (SPLITS)
};
/** Merge sort's picture: one row per split level, then one per merge level; chunks in a row sit apart by gap. */
export const SPLITS = { row: 64, gap: 24, pad: 5 }; // row leaves room under each cell for a small L/R pointer
export const HEAP = { dy: 84, cell: 52, gapToArray: 40 };
export const IV = { axisW: 520, left: 20, row: 40 };
export const CHART = { left: 56, n: 10, yMax: 40 };
export const HASH = { bucketW: 58, gap: 10, chainGap: 46, indexW: 34 };
export const GRID = { headW: 46, headH: 34 };
export const QUEUE = { left: 24, minCells: 4 }; // room before the front cell; rails always show at least 4 cells
export const TREE = { dx: 72, dy: 92 };
export const CODE = { lineH: 30, charW: 10, pad: 16, maxW: 440, font: 22 };
export const NULL_BOX = { w: 70, h: 40 };
export const TOP_PAD = 46; // room above elements for the title and labels
export const MAX_ROW_W = 1020;

const listSlot = (n: number) => Math.min(ELEM.list.w + 110, (MAX_ROW_W - NULL_BOX.w - 40) / Math.max(n, 1));
const stackCap = (n: number) => Math.max(n, 4);
const STACK_STEP = ELEM.stack.h + 6;
const STACK_LEFT = 80; // room for "top →"

/** list / array / stack only — tree, code and graph are laid out in layout.ts (they need more than a count). */
export function structSize(kind: Kind, n: number): { w: number; h: number } {
  switch (kind) {
    case "tree": case "code": case "graph": case "hash": case "grid": case "heap": case "vars": case "intervals": case "chart": case "splits": return { w: 0, h: 0 };
    case "list": return { w: n * listSlot(n) + NULL_BOX.w + 20, h: TOP_PAD + ELEM.list.h + 60 };
    case "array": return { w: Math.max(n, 1) * ELEM.array.w + 20, h: TOP_PAD + ELEM.array.h + 30 + 80 };
    case "stack": return { w: STACK_LEFT + ELEM.stack.w + 140, h: TOP_PAD + stackCap(n) * STACK_STEP + 24 };
    case "queue": return { w: QUEUE.left + Math.max(n + 1, QUEUE.minCells) * ELEM.queue.w + 30, h: TOP_PAD + ELEM.queue.h + 60 };
  }
}

export function elemBox(kind: Kind, i: number, n: number, o: Point): Box {
  const { w, h } = ELEM[kind];
  switch (kind) {
    case "tree": case "code": case "graph": case "hash": case "grid": case "heap": case "vars": case "intervals": case "chart": case "splits": return { x: o.x, y: o.y, w, h };
    case "list": return { x: o.x + i * listSlot(n), y: o.y + TOP_PAD, w, h };
    case "array": return { x: o.x + i * w, y: o.y + TOP_PAD, w, h };
    case "queue": return { x: o.x + QUEUE.left + i * w, y: o.y + TOP_PAD + 8, w, h };
    case "stack": return { x: o.x + STACK_LEFT, y: o.y + TOP_PAD + (stackCap(n) - 1 - i) * STACK_STEP + 6, w, h };
  }
}

export function nullBox(n: number, o: Point): Box {
  return { x: o.x + n * listSlot(n), y: o.y + TOP_PAD + (ELEM.list.h - NULL_BOX.h) / 2, ...NULL_BOX };
}

/** Stack container: left wall, base, right wall. */
export function stackWalls(n: number, o: Point) {
  const top = o.y + TOP_PAD, bottom = top + stackCap(n) * STACK_STEP + 10;
  const l = o.x + STACK_LEFT - 10, r = o.x + STACK_LEFT + ELEM.stack.w + 10;
  return { top, bottom, l, r };
}
