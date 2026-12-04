import { CHART, CODE, ELEM, elemBox, GRID, HASH, HEAP, IV, MAX_ROW_W, nullBox, SPLITS, structSize, TOP_PAD, TREE } from "./kits";
import type { Box, EdgeItem, ElemItem, Kind, Scene, Struct } from "./types";

const MARGIN_X = 90;
const STRUCT_Y = 150;
/** The page (layout's minimum board). Code panels live in a column pinned to its right edge. */
export const PAGE = { w: 1200, h: 700 };
const COL_GAP = 50;

export interface Layout {
  boxes: Map<string, Box>; // every element, "<list>:null", and "<code>:L<n>" for code lines
  kindOf: Map<string, Kind>; // element id -> its structure's kind
  structs: Map<string, Box>; // structure footprints
  text: Map<string, { x: number; y: number }>;
  size: { w: number; h: number }; // board grows to fit
}

type Rel = { size: { w: number; h: number }; boxes: Map<string, Box> }; // boxes relative to the structure's origin

/** Pure, deterministic. Structures flow left-to-right in rows; title on top, notes below everything. */
/** probe: measuring a scene that may never be shown — don't freeze any graph positions from it. */
let probing = false;
export function layout(scene: Scene, probe = false): Layout {
  probing = probe;
  try { return layoutInner(scene); } finally { probing = false; }
}

function layoutInner(scene: Scene): Layout {
  const elems = new Map<string, ElemItem>(), edges: EdgeItem[] = [];
  for (const it of scene.items) {
    if (it.kind === "elem" && !it.erasing) elems.set(it.id, it);
    if (it.kind === "edge" && !it.erasing) edges.push(it);
  }

  const boxes = new Map<string, Box>(), kindOf = new Map<string, Kind>(), structs = new Map<string, Box>();
  let x = MARGIN_X, y = STRUCT_Y, rowH = 0, right = 0;
  const relOf = (s: Struct): Rel => s.kind === "tree" ? treeRel(s, elems) : s.kind === "code" ? codeRel(s)
    : s.kind === "graph" ? graphRel(s, edges.filter((e) => e.struct === s.id))
    : s.kind === "hash" ? hashRel(s, elems) : s.kind === "grid" ? gridRel(s, elems)
    : s.kind === "heap" ? heapRel(s) : s.kind === "vars" ? varsRel(s) : s.kind === "intervals" ? intervalsRel(s, elems)
    : s.kind === "chart" ? chartRel(s) : s.kind === "splits" ? splitsRel(s, elems) : kitRel(s);
  const place = (s: Struct, rel: Rel, px: number, py: number) => {
    for (const [id, b] of rel.boxes) boxes.set(id, { ...b, x: b.x + px, y: b.y + py });
    for (const id of s.elems) kindOf.set(id, s.kind);
    structs.set(s.id, { x: px, y: py, ...rel.size });
    right = Math.max(right, px + rel.size.w);
  };

  // code panels: a column pinned to the page's right edge, stacked top-down, so the drawing keeps the left side
  const rels = new Map(scene.structs.map((s) => [s.id, relOf(s)]));
  const codes = scene.structs.filter((s) => s.kind === "code");
  const colW = codes.length ? Math.max(...codes.map((s) => rels.get(s.id)!.size.w)) : 0;
  const colX = PAGE.w - MARGIN_X - colW;
  let colY = STRUCT_Y;
  for (const s of codes) {
    const rel = rels.get(s.id)!;
    place(s, rel, colX, colY);
    colY += rel.size.h + 20;
  }
  const rowLimit = codes.length ? colX - COL_GAP - MARGIN_X : MAX_ROW_W;

  for (const s of scene.structs) {
    if (s.kind === "code") continue;
    const rel = rels.get(s.id)!;
    const pinned = s.kind === "graph" ? graphOrigins.get(graphKey(s)) : undefined;
    if (pinned) [x, y] = [pinned.x, pinned.y];
    else if (x > MARGIN_X && x - MARGIN_X + rel.size.w > rowLimit) {
      // a new row would run off the page: tuck it under the code column if it fits there
      const below = y + rowH + 30;
      if (codes.length && below + rel.size.h > PAGE.h && rel.size.w <= colW + MARGIN_X - 20 && colY + rel.size.h <= PAGE.h) {
        place(s, rel, Math.min(colX, PAGE.w - 20 - rel.size.w), colY); // may use the right margin, never past the page
        colY += rel.size.h + 20;
        continue;
      }
      x = MARGIN_X;
      y = below;
      rowH = 0;
    }
    if (s.kind === "graph" && !pinned && !probing) graphOrigins.set(graphKey(s), { x, y });
    place(s, rel, x, y);
    x += rel.size.w + 60;
    rowH = Math.max(rowH, rel.size.h);
  }

  const text = new Map<string, { x: number; y: number }>();
  let noteY = Math.max(520, y + rowH + 50);
  for (const it of scene.items) {
    if (it.kind !== "text") continue;
    if (it.at === "title") text.set(it.id, { x: MARGIN_X, y: 95 });
    else text.set(it.id, { x: MARGIN_X, y: (noteY += 50) - 50 });
  }
  return { boxes, kindOf, structs, text, size: { w: Math.max(PAGE.w, right + 20), h: Math.max(PAGE.h, noteY + 40, colY) } };
}

function kitRel(s: Struct): Rel {
  const n = s.elems.length, o = { x: 0, y: 0 }, boxes = new Map<string, Box>();
  s.elems.forEach((id, i) => boxes.set(id, elemBox(s.kind, i, n, o)));
  if (s.kind === "list") boxes.set(`${s.id}:null`, nullBox(n, o));
  return { size: structSize(s.kind, n), boxes };
}

/**
 * Tidy tree: binary nodes (children with a side) go in-order — left subtree, node, right subtree — so a BST reads
 * left-to-right in sorted order. n-ary nodes sit centred over their children. Depth sets the row.
 */
function treeRel(s: Struct, elems: Map<string, ElemItem>): Rel {
  const inTree = new Set(s.elems), kids = new Map<string, string[]>(), roots: string[] = [];
  for (const id of s.elems) {
    const p = elems.get(id)?.parent;
    if (p && inTree.has(p)) kids.set(p, [...(kids.get(p) ?? []), id]);
    else roots.push(id);
  }
  const col = new Map<string, number>(), depth = new Map<string, number>();
  let next = 0, maxD = 0;
  const walk = (id: string, d: number) => {
    depth.set(id, d);
    maxD = Math.max(maxD, d);
    const ch = kids.get(id) ?? [];
    if (ch.some((c) => elems.get(c)?.side)) {
      ch.filter((c) => elems.get(c)?.side === "left").forEach((c) => walk(c, d + 1));
      col.set(id, next++);
      ch.filter((c) => elems.get(c)?.side !== "left").forEach((c) => walk(c, d + 1));
    } else if (!ch.length) col.set(id, next++);
    else {
      ch.forEach((c) => walk(c, d + 1));
      col.set(id, ch.reduce((a, c) => a + col.get(c)!, 0) / ch.length);
    }
  };
  roots.forEach((r) => walk(r, 0));

  const boxes = new Map<string, Box>(), { w, h } = ELEM.tree;
  for (const id of s.elems) boxes.set(id, { x: 10 + col.get(id)! * TREE.dx, y: TOP_PAD + depth.get(id)! * TREE.dy, w, h });
  return { size: { w: Math.max(next, 1) * TREE.dx + 20, h: TOP_PAD + (maxD + 1) * TREE.dy + 40 }, boxes };
}

function codeRel(s: Struct): Rel {
  const lines = s.lines ?? [], boxes = new Map<string, Box>();
  const w = Math.min(CODE.maxW, Math.max(200, ...lines.map((l) => l.length * CODE.charW + 2 * CODE.pad)));
  lines.forEach((_, i) => boxes.set(`${s.id}:L${i + 1}`, { x: 0, y: TOP_PAD + i * CODE.lineH, w, h: CODE.lineH }));
  return { size: { w, h: TOP_PAD + lines.length * CODE.lineH + 20 }, boxes };
}

/**
 * Graph: force-directed (Fruchterman–Reingold) — connected vertices pull together, all vertices push apart.
 *
 * RULE: once a vertex is drawn it never moves. Its first position is frozen for the life of the graph; after that
 * the only thing that happens between vertices is lines being drawn. To make first positions good, the app plans
 * each graph as it will END UP (planGraphs, from every beat received so far — the whole lesson usually arrives
 * before the graph is half drawn), so a vertex is placed straight where it belongs in the finished picture.
 */
const W = 420, H = 240; // one fixed frame per graph (sized for the usual 5-7 vertices)
type Plan = { sig: string; pos: Map<string, P> };
const graphPlan = new Map<string, Plan>(); // struct id -> planned positions for the finished graph
const frozen = new Map<string, Map<string, P>>(); // graph instance -> positions of vertices already drawn

export function resetGraphPlan() {
  graphPlan.clear();
}

/**
 * future: the scene as it will be once every beat received so far has played. now: what's on the board right now.
 * Vertices already drawn are fixed; everything not drawn yet is (re)planned around them.
 */
export function planGraphs(future: Scene, now: Scene = { items: [], structs: [] }) {
  const edges = future.items.filter((i): i is EdgeItem => i.kind === "edge" && !i.erasing);
  for (const s of future.structs) {
    if (s.kind !== "graph" || !s.elems.length) continue;
    const { ids, links, sig } = graphParts(s, edges.filter((e) => e.struct === s.id));
    if (graphPlan.get(s.id)?.sig === sig) continue;
    const drawn = drawnPositions(now, s.id);
    const fixed = ids.map((id) => drawn?.get(id) ?? null);
    const pos = fixed.some(Boolean) ? around(ids.length, links, fixed) : fresh(ids.length, links, W, H);
    graphPlan.set(s.id, { sig, pos: new Map(ids.map((id, i) => [id, pos[i]])) });
  }
}

/** Frozen positions of the graph with this id as it stands in `scene` (if it has been laid out). */
function drawnPositions(scene: Scene, id: string) {
  const s = scene.structs.find((x) => x.id === id);
  return s ? frozen.get(graphKey(s)) : undefined;
}

const graphKey = (s: Struct) => `${s.id}@${s.born ?? 0}`;

function graphParts(s: Struct, edges: EdgeItem[]) {
  const ids = s.elems, index = new Map(ids.map((id, i) => [id, i]));
  const links = edges.map((e) => [index.get(e.from), index.get(e.to)]).filter((l): l is [number, number] => l[0] !== undefined && l[1] !== undefined && l[0] !== l[1]);
  return { ids, links, sig: `${ids.join(",")}|${links.map((l) => l.join("-")).join(",")}` };
}

/** Lay out free vertices around fixed ones: best of several starts; fixed vertices never move. */
function around(n: number, links: [number, number][], fixed: (P | null)[]): P[] {
  let best: P[] = [], score = Infinity;
  for (let t = 0; t < 24 && score > 0; t++) {
    const cand = settleGraph(n, links, W, H, t, fixed).map((p) => ({ x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) }));
    const c = crossings(cand, links);
    if (c < score) [best, score] = [cand, c];
  }
  return best;
}

function graphRel(s: Struct, edges: EdgeItem[]): Rel {
  const { w, h } = ELEM.graph, boxes = new Map<string, Box>();
  const size = { w: W + w + 20, h: TOP_PAD + 30 + H + h + 50 }; // same size empty or full: neighbours never shift
  const { ids, links } = graphParts(s, edges);
  if (!ids.length) return { size, boxes };

  const key = graphKey(s), plan = graphPlan.get(s.id);
  const done = new Map(frozen.get(key) ?? []); // copy: a probe must not freeze anything
  const missing = ids.filter((id) => !done.has(id));
  if (missing.length) {
    // new vertices: the planned spot if there is one, else placed around what's already drawn
    const fixed = ids.map((id) => done.get(id) ?? null);
    const guess = missing.every((id) => plan?.pos.has(id)) ? null : fixed.some(Boolean) ? around(ids.length, links, fixed) : fresh(ids.length, links, W, H);
    ids.forEach((id, i) => { if (!done.has(id)) done.set(id, guess ? guess[i] : plan!.pos.get(id)!); });
    if (!probing) frozen.set(key, done);
  }
  for (const id of ids) {
    const p = done.get(id)!;
    boxes.set(id, { x: 10 + p.x, y: TOP_PAD + 30 + p.y, w, h });
  }
  return { size, boxes };
}

/** A graph's place on the board is frozen too: structures added later flow around it, never push it. */
export const graphOrigins = new Map<string, { x: number; y: number }>();

/** First layout: best of a few starts, scaled to fill the W x H frame. */
function fresh(n: number, links: [number, number][], W: number, H: number): P[] {
  let pos = settleGraph(n, links, W, H, 0), best = crossings(pos, links);
  for (let t = 1; t < 24 && best > 0; t++) {
    const cand = settleGraph(n, links, W, H, t), c = crossings(cand, links);
    if (c < best) [pos, best] = [cand, c];
  }
  const xs = pos.map((p) => p.x), ys = pos.map((p) => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), spanX = Math.max(...xs) - minX || 1, spanY = Math.max(...ys) - minY || 1;
  const scale = Math.min(n > 1 ? W / spanX : 1, n > 1 ? H / spanY : 1, 2.2);
  const offX = (W - spanX * scale) / 2, offY = (H - spanY * scale) / 2;
  return pos.map((p) => ({ x: offX + (p.x - minX) * scale, y: offY + (p.y - minY) * scale }));
}

type P = { x: number; y: number };

/** Fruchterman–Reingold from a circle; `variant` picks the starting order (0 = insertion order). */
function settleGraph(n: number, links: [number, number][], W: number, H: number, variant: number, fixed: (P | null)[] = []): P[] {
  const order = [...Array(n).keys()];
  if (variant) { // deterministic shuffle
    let seed = variant * 2654435761;
    for (let i = n - 1; i > 0; i--) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  const pos: P[] = new Array(n);
  order.forEach((v, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    pos[v] = fixed[v] ? { ...fixed[v]! } : { x: W / 2 + Math.cos(a) * W * 0.35, y: H / 2 + Math.sin(a) * H * 0.35 };
  });
  const k = Math.sqrt((W * H) / n) * 0.75;
  for (let step = 0, temp = W / 8; step < 220; step++, temp *= 0.98) {
    const d = forces(pos, links, k, W, H);
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      const len = Math.max(1, Math.hypot(d[i].x, d[i].y)), m = Math.min(len, temp);
      pos[i].x += (d[i].x / len) * m;
      pos[i].y += (d[i].y / len) * m;
    }
  }
  return pos;
}

/** One step's pushes and pulls for every vertex. */
function forces(pos: P[], links: [number, number][], k: number, W: number, H: number): P[] {
  const n = pos.length, d = pos.map(() => ({ x: 0, y: 0 }));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      if (!dx && !dy) dx = 0.1 * (i + 1); // identical spots: nudge apart, deterministically
      const dist = Math.max(1, Math.hypot(dx, dy)), f = (k * k) / dist;
      d[i].x += (dx / dist) * f; d[i].y += (dy / dist) * f;
      d[j].x -= (dx / dist) * f; d[j].y -= (dy / dist) * f;
    }
  for (const [a, b] of links) {
    const dx = pos[a].x - pos[b].x, dy = pos[a].y - pos[b].y, dist = Math.max(1, Math.hypot(dx, dy)), f = (dist * dist) / k;
    d[a].x -= (dx / dist) * f; d[a].y -= (dy / dist) * f;
    d[b].x += (dx / dist) * f; d[b].y += (dy / dist) * f;
  }
  for (let i = 0; i < n; i++) { // gentle pull to the middle keeps separate pieces on the page
    d[i].x += (W / 2 - pos[i].x) * 0.02 * k;
    d[i].y += (H / 2 - pos[i].y) * 0.02 * k;
  }
  return d;
}

function crossings(pos: P[], links: [number, number][]): number {
  const ccw = (a: P, b: P, c: P) => (c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x);
  let count = 0;
  for (let i = 0; i < links.length; i++)
    for (let j = i + 1; j < links.length; j++) {
      const [a, b] = links[i], [c, d] = links[j];
      if (a === c || a === d || b === c || b === d) continue; // sharing a vertex isn't a crossing
      const p = pos[a], q = pos[b], r = pos[c], t = pos[d];
      if (Math.sign(ccw(p, q, r)) !== Math.sign(ccw(p, q, t)) && Math.sign(ccw(r, t, p)) !== Math.sign(ccw(r, t, q))) count++;
    }
  // a vertex sitting on (or touching) an edge it isn't part of is as bad as a crossing
  const scale = Math.max(...pos.map((p) => p.x)) - Math.min(...pos.map((p) => p.x)) || 1;
  const near = 0.11 * scale; // ~ a vertex's radius plus a little, at the size the layout gets drawn
  for (const [a, b] of links)
    pos.forEach((v, i) => {
      if (i === a || i === b) return;
      const p = pos[a], q = pos[b], dx = q.x - p.x, dy = q.y - p.y, len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((v.x - p.x) * dx + (v.y - p.y) * dy) / len2));
      if (Math.hypot(v.x - (p.x + t * dx), v.y - (p.y + t * dy)) < near) count++;
    });
  return count;
}

/** Width of a hash-table entry box: fits its label ("cat: 3"). */
export const entryW = (label: string) => Math.max(ELEM.hash.w, label.length * 15 + 28);

/**
 * Hash table: a column of numbered buckets ("<id>:b<i>" boxes); each bucket's entries chain off to the right,
 * in the order they were added. Removing an entry closes the gap in its chain.
 */
function hashRel(s: Struct, elems: Map<string, ElemItem>): Rel {
  const n = s.buckets ?? 5, boxes = new Map<string, Box>(), { h } = ELEM.hash;
  const x0 = HASH.indexW, step = h + HASH.gap;
  let right = x0 + HASH.bucketW;
  for (let b = 0; b < n; b++) boxes.set(`${s.id}:b${b}`, { x: x0, y: TOP_PAD + b * step, w: HASH.bucketW, h });
  const ends = new Array(n).fill(x0 + HASH.bucketW + HASH.chainGap);
  for (const id of s.elems) {
    const e = elems.get(id);
    if (!e) continue;
    const b = e.bucket ?? 0, w = entryW(e.label);
    boxes.set(id, { x: ends[b], y: TOP_PAD + b * step, w, h });
    ends[b] += w + HASH.chainGap;
    right = Math.max(right, ends[b]);
  }
  return { size: { w: Math.max(right, 360), h: TOP_PAD + n * step + 30 }, boxes };
}

/** Merge sort's rows: each cell sits at (row, slot), pushed right by a gap for every chunk before it in its row. */
function splitsRel(s: Struct, elems: Map<string, ElemItem>): Rel {
  const { w, h } = ELEM.splits, boxes = new Map<string, Box>();
  let cols = 1, rows = 1, gaps = 0;
  for (const id of s.elems) {
    const e = elems.get(id);
    if (!e?.cell) continue;
    const [r, c] = e.cell, k = e.bucket ?? 0;
    boxes.set(id, { x: c * (w + SPLITS.pad) + k * SPLITS.gap, y: TOP_PAD + r * SPLITS.row, w, h });
    cols = Math.max(cols, c + 1); rows = Math.max(rows, r + 1); gaps = Math.max(gaps, k);
  }
  return { size: { w: cols * (w + SPLITS.pad) + gaps * SPLITS.gap + 30, h: TOP_PAD + rows * SPLITS.row + 20 }, boxes };
}

/**
 * Grid / table: rows x cols cells with optional row and column header labels. Every cell has a box
 * ("<id>[r][c]") whether filled or not, so empty cells can be pointed at and highlighted too.
 */
function gridRel(s: Struct, _elems: Map<string, ElemItem>): Rel {
  const R = s.rows ?? 3, C = s.cols ?? 3, { w, h } = ELEM.grid, boxes = new Map<string, Box>();
  const left = s.rowLabels?.length ? GRID.headW : 0, top = TOP_PAD + (s.colLabels?.length ? GRID.headH : 0);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) boxes.set(`${s.id}[${r}][${c}]`, { x: left + c * w, y: top + r * h, w, h });
  return { size: { w: left + C * w + 30, h: top + R * h + 70 }, boxes };
}

/**
 * Heap: the same elements shown twice. Above, the complete binary tree (element i's children are 2i+1 and 2i+2);
 * below, the array ("<id>:a<i>" cells). Element boxes are the tree nodes; swap reorders the array, so a value
 * slides in both views at once.
 */
export function heapDepth(n: number) {
  return n ? Math.floor(Math.log2(n)) : 0;
}
function heapRel(s: Struct): Rel {
  const n = s.elems.length, D = heapDepth(n), { w, h } = ELEM.heap, boxes = new Map<string, Box>();
  const width = Math.max(4, 2 ** D) * TREE.dx;
  s.elems.forEach((id, i) => {
    const d = Math.floor(Math.log2(i + 1)), p = i - (2 ** d - 1), slot = width / 2 ** d;
    boxes.set(id, { x: 10 + (p + 0.5) * slot - w / 2, y: TOP_PAD + d * HEAP.dy, w, h });
  });
  const ay = TOP_PAD + (D + 1) * HEAP.dy - (HEAP.dy - h) + HEAP.gapToArray, cells = Math.max(n, 4);
  for (let i = 0; i < cells; i++) boxes.set(`${s.id}:a${i}`, { x: 10 + i * HEAP.cell, y: ay, w: HEAP.cell, h: HEAP.cell });
  return { size: { w: Math.max(width, cells * HEAP.cell) + 30, h: ay + HEAP.cell + 50 }, boxes };
}

/** Variables: one row per variable, "name = value". */
function varsRel(s: Struct): Rel {
  const { w, h } = ELEM.vars, boxes = new Map<string, Box>();
  s.elems.forEach((id, i) => boxes.set(id, { x: 0, y: TOP_PAD + i * h, w, h }));
  return { size: { w: w + 20, h: TOP_PAD + Math.max(s.elems.length, 1) * h + 20 }, boxes };
}

/** Intervals: each bar on its own row, in order, over a shared number line ("<id>:axis" under the bars). */
function intervalsRel(s: Struct, elems: Map<string, ElemItem>): Rel {
  const lo = s.min ?? 0, hi = s.max ?? 10, k = IV.axisW / Math.max(1e-9, hi - lo), boxes = new Map<string, Box>();
  const x = (v: number) => IV.left + (Math.max(lo, Math.min(hi, v)) - lo) * k;
  s.elems.forEach((id, i) => {
    const [a, b] = elems.get(id)?.span ?? [lo, lo];
    boxes.set(id, { x: x(Math.min(a, b)), y: TOP_PAD + i * IV.row, w: Math.max(10, x(Math.max(a, b)) - x(Math.min(a, b))), h: ELEM.intervals.h });
  });
  const axisY = TOP_PAD + Math.max(s.elems.length, 2) * IV.row + 10;
  boxes.set(`${s.id}:axis`, { x: IV.left, y: axisY, w: IV.axisW, h: 1 });
  return { size: { w: IV.left + IV.axisW + 40, h: axisY + 60 }, boxes };
}

/** Growth chart: every curve's box is the whole plot area; the curve itself is drawn from its formula. */
function chartRel(s: Struct): Rel {
  const { w, h } = ELEM.chart, boxes = new Map<string, Box>(), plot = { x: CHART.left, y: TOP_PAD + 10, w, h };
  for (const id of s.elems) boxes.set(id, { ...plot });
  boxes.set(`${s.id}:plot`, plot);
  return { size: { w: CHART.left + w + 120, h: TOP_PAD + h + 70 }, boxes };
}
