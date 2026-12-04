/**
 * The sorting engine. The model says {"op":"sort","in":"A","algo":"insertion"}; this runs the real algorithm on
 * the array that's on the board and turns every step into a short narrated beat: pointers move, cells slide when
 * they swap, the sorted part shades in, and a code panel (correct, canonical Python) highlights the running line.
 * The model never has to choreograph swaps itself, so the animation and the code are always right.
 */
import type { Op } from "../scene/types";
import type { Beat } from "./types";

export const ALGOS = ["bubble", "selection", "insertion", "merge", "quick", "heap", "shell", "cocktail", "gnome", "counting", "bogo"] as const;
export type Algo = (typeof ALGOS)[number];

export const NAMES: Record<Algo, string> = {
  bubble: "bubble sort", selection: "selection sort", insertion: "insertion sort", merge: "merge sort", quick: "quicksort",
  heap: "heap sort", shell: "shell sort", cocktail: "cocktail shaker sort", gnome: "gnome sort", counting: "counting sort", bogo: "bogo sort",
};

/** Canonical code for each algorithm; step line numbers below refer to these (1-based). */
export const CODE: Record<Algo, string[]> = {
  bubble: [
    "def bubble_sort(a):",
    "    n = len(a)",
    "    for i in range(n - 1):",
    "        swapped = False",
    "        for j in range(n - 1 - i):",
    "            if a[j] > a[j + 1]:",
    "                a[j], a[j + 1] = a[j + 1], a[j]",
    "                swapped = True",
    "        if not swapped:",
    "            break",
  ],
  selection: [
    "def selection_sort(a):",
    "    n = len(a)",
    "    for i in range(n - 1):",
    "        m = i",
    "        for j in range(i + 1, n):",
    "            if a[j] < a[m]:",
    "                m = j",
    "        a[i], a[m] = a[m], a[i]",
  ],
  insertion: [
    "def insertion_sort(a):",
    "    for i in range(1, len(a)):",
    "        j = i",
    "        while j > 0 and a[j - 1] > a[j]:",
    "            a[j - 1], a[j] = a[j], a[j - 1]",
    "            j -= 1",
  ],
  merge: [
    "def merge_sort(a):",
    "    if len(a) <= 1:",
    "        return a",
    "    mid = len(a) // 2",
    "    left = merge_sort(a[:mid])",
    "    right = merge_sort(a[mid:])",
    "    return merge(left, right)",
    "",
    "def merge(left, right):",
    "    out, i, j = [], 0, 0",
    "    while i < len(left) and j < len(right):",
    "        if left[i] <= right[j]:",
    "            out.append(left[i]); i += 1",
    "        else:",
    "            out.append(right[j]); j += 1",
    "    return out + left[i:] + right[j:]",
  ],
  quick: [
    "def quick_sort(a, lo, hi):",
    "    if lo < hi:",
    "        p = partition(a, lo, hi)",
    "        quick_sort(a, lo, p - 1)",
    "        quick_sort(a, p + 1, hi)",
    "",
    "def partition(a, lo, hi):",
    "    pivot = a[hi]",
    "    i = lo",
    "    for j in range(lo, hi):",
    "        if a[j] < pivot:",
    "            a[i], a[j] = a[j], a[i]",
    "            i += 1",
    "    a[i], a[hi] = a[hi], a[i]",
    "    return i",
  ],
  heap: [
    "def heap_sort(a):",
    "    n = len(a)",
    "    for i in range(n // 2 - 1, -1, -1):",
    "        sift_down(a, i, n)",
    "    for end in range(n - 1, 0, -1):",
    "        a[0], a[end] = a[end], a[0]",
    "        sift_down(a, 0, end)",
    "",
    "def sift_down(a, i, n):",
    "    while 2 * i + 1 < n:",
    "        c = 2 * i + 1",
    "        if c + 1 < n and a[c + 1] > a[c]:",
    "            c += 1",
    "        if a[i] >= a[c]:",
    "            break",
    "        a[i], a[c] = a[c], a[i]",
    "        i = c",
  ],
  shell: [
    "def shell_sort(a):",
    "    gap = len(a) // 2",
    "    while gap > 0:",
    "        for i in range(gap, len(a)):",
    "            j = i",
    "            while j >= gap and a[j - gap] > a[j]:",
    "                a[j - gap], a[j] = a[j], a[j - gap]",
    "                j -= gap",
    "        gap //= 2",
  ],
  cocktail: [
    "def cocktail_sort(a):",
    "    lo, hi = 0, len(a) - 1",
    "    swapped = True",
    "    while swapped:",
    "        swapped = False",
    "        for j in range(lo, hi):",
    "            if a[j] > a[j + 1]:",
    "                a[j], a[j + 1] = a[j + 1], a[j]",
    "                swapped = True",
    "        hi -= 1",
    "        for j in range(hi, lo, -1):",
    "            if a[j - 1] > a[j]:",
    "                a[j - 1], a[j] = a[j], a[j - 1]",
    "                swapped = True",
    "        lo += 1",
  ],
  gnome: [
    "def gnome_sort(a):",
    "    i = 0",
    "    while i < len(a):",
    "        if i == 0 or a[i - 1] <= a[i]:",
    "            i += 1",
    "        else:",
    "            a[i - 1], a[i] = a[i], a[i - 1]",
    "            i -= 1",
  ],
  counting: [
    "def counting_sort(a):",
    "    if not a:",
    "        return",
    "    count = [0] * (max(a) + 1)",
    "    for x in a:",
    "        count[x] += 1",
    "    i = 0",
    "    for v, c in enumerate(count):",
    "        for _ in range(c):",
    "            a[i] = v",
    "            i += 1",
  ],
  bogo: [
    "import random",
    "",
    "def bogo_sort(a):",
    "    while not is_sorted(a):",
    "        random.shuffle(a)",
    "",
    "def is_sorted(a):",
    "    return all(a[i] <= a[i + 1]",
    "               for i in range(len(a) - 1))",
  ],
};

/** Spoken beats for a sort, at most this many; the rest of the steps run in one last beat. */
const MAX_BEATS = 18;
type Cell = { id: string; label: string; v: number | string };

/** Records the ops + speech of a sort as it runs on a copy of the array. */
class Run {
  steps: { say: string; ops: Op[] }[] = [];
  private pending: Op[] = [];
  private pointers = new Set<string>();
  readonly code: string;
  a: Cell[];
  readonly sid: string;
  readonly withCode: boolean;
  constructor(a: Cell[], sid: string, withCode: boolean) {
    this.a = a;
    this.sid = sid;
    this.withCode = withCode;
    this.code = `${sid}_code`;
  }
  private op(o: Op) { this.pending.push(o); }
  swap(i: number, j: number) {
    if (i === j) return;
    this.op({ op: "swap", a: this.a[i].id, b: this.a[j].id, in: this.sid });
    [this.a[i], this.a[j]] = [this.a[j], this.a[i]];
  }
  ptr(name: string, i: number | null) {
    const id = `${this.sid}.${name}`;
    if (i === null || i < 0 || i >= this.a.length) {
      if (this.pointers.delete(id)) this.op({ op: "pointer", id, target: null });
      return;
    }
    this.pointers.add(id);
    this.op({ op: "pointer", id, target: this.a[i].id, name });
  }
  done(i: number) { this.op({ op: "visit", id: this.a[i].id }); }
  line(n: number | null) { if (this.withCode) this.op({ op: "line", in: this.code, n }); }
  raw(o: Op) { this.op(o); }
  say(text: string) { this.steps.push({ say: text, ops: this.pending }); this.pending = []; }
  clearPointers() { for (const id of this.pointers) this.op({ op: "pointer", id, target: null }); this.pointers.clear(); }
  v(i: number) { return this.a[i].v; }
  l(i: number) { return this.a[i].label; }
}

const gt = (x: number | string, y: number | string) => (typeof x === "number" && typeof y === "number" ? x > y : String(x) > String(y));
const list = (xs: string[]) => xs.join(", ");

/**
 * Runs `algo` on the array's cells (in board order) and returns the beats that show it.
 * The cells' ids stay the same: swaps move them, so pointers, shading and the board stay consistent.
 */
export function sortBeats(algo: Algo, sid: string, cells: { id: string; label: string }[], withCode = true): Beat[] {
  const a: Cell[] = cells.map((c) => {
    const n = Number(c.label);
    return { ...c, v: c.label.trim() !== "" && Number.isFinite(n) ? n : c.label };
  });
  const r = new Run(a, sid, withCode);
  if (withCode) r.raw({ op: "code", id: r.code, title: NAMES[algo], lines: CODE[algo] });
  RUNNERS[algo](r);
  // finish: everything shaded, pointers gone, code cursor off
  r.clearPointers();
  r.a.forEach((_, i) => r.done(i));
  r.line(null);
  if (algo !== "bogo") r.say(`And it's sorted: ${list(r.a.map((c) => c.label))}.`);
  else r.say("");

  // keep it watchable: long runs get compressed into a last silent-ish beat
  let steps = r.steps;
  if (steps.length > MAX_BEATS) {
    const head = steps.slice(0, MAX_BEATS - 2), tail = steps.slice(MAX_BEATS - 2, -1), last = steps[steps.length - 1];
    steps = [...head, { say: "The rest goes the same way, watch.", ops: tail.flatMap((s) => s.ops) }, last];
  }
  return steps.filter((s) => s.say || s.ops.length).map((s) => [...s.ops, s.say || " "]);
}

const RUNNERS: Record<Algo, (r: Run) => void> = {
  insertion(r) {
    const n = r.a.length;
    r.done(0);
    r.line(2);
    r.say(`On its own, ${r.l(0)} is already a sorted list of one. Now we take each next number and slide it left until it fits.`);
    for (let i = 1; i < n; i++) {
      let j = i;
      const key = r.l(i);
      r.ptr("key", i);
      r.line(3);
      r.say(`Take ${key}.`);
      while (j > 0 && gt(r.v(j - 1), r.v(j))) {
        const left = r.l(j - 1);
        r.line(5);
        r.swap(j - 1, j);
        j--;
        r.ptr("key", j);
        r.say(`${left} is bigger than ${key}, so ${key} slides left.`);
      }
      r.line(4);
      r.done(j); // the sorted part grows by one: the key joins it (shading follows the cells)
      r.say(j === 0 ? `${key} goes all the way to the front.` : j === i ? `${r.l(j - 1)} isn't bigger, so ${key} stays put.` : `${r.l(j - 1)} isn't bigger, so ${key} stops there.`);
    }
    r.ptr("key", null);
  },

  bubble(r) {
    const n = r.a.length;
    for (let i = 0; i < n - 1; i++) {
      let swapped = false;
      let quiet: string[] = [];
      r.line(3);
      for (let j = 0; j < n - 1 - i; j++) {
        r.ptr("j", j);
        r.ptr("j+1", j + 1);
        r.line(6);
        if (gt(r.v(j), r.v(j + 1))) {
          const x = r.l(j), y = r.l(j + 1);
          r.line(7);
          r.swap(j, j + 1);
          r.ptr("j", j);
          r.ptr("j+1", j + 1);
          swapped = true;
          r.say(`${quiet.length ? `${list(quiet)} were fine. ` : ""}${x} is bigger than ${y}, swap.`);
          quiet = [];
        } else quiet.push(`${r.l(j)} and ${r.l(j + 1)}`);
      }
      r.done(n - 1 - i);
      r.ptr("j", null);
      r.ptr("j+1", null);
      if (!swapped) {
        r.line(10);
        r.say(`${quiet.length ? `${list(quiet)} are all in order. ` : ""}A whole pass with no swaps means we're done early.`);
        return;
      }
      r.say(`${quiet.length ? `${list(quiet)} were fine. ` : ""}${r.l(n - 1 - i)} has bubbled up to its spot at the end.`);
    }
  },

  selection(r) {
    const n = r.a.length;
    for (let i = 0; i < n - 1; i++) {
      let m = i;
      r.ptr("i", i);
      r.ptr("min", m);
      r.line(4);
      for (let j = i + 1; j < n; j++) {
        r.ptr("j", j);
        r.line(6);
        if (gt(r.v(m), r.v(j))) { m = j; r.ptr("min", m); r.line(7); }
      }
      r.ptr("j", null);
      const smallest = r.l(m);
      r.say(`Scan the rest for the smallest: it's ${smallest}.`);
      r.line(8);
      if (m !== i) { const was = r.l(i); r.swap(i, m); r.ptr("min", i); r.done(i); r.say(`Swap ${smallest} with ${was} at the front of the unsorted part.`); }
      else { r.done(i); r.say(`${smallest} is already in place.`); }
    }
    r.ptr("i", null);
    r.ptr("min", null);
  },

  gnome(r) {
    let i = 0;
    let walked = 0;
    while (i < r.a.length) {
      r.ptr("i", i);
      r.line(4);
      if (i === 0 || !gt(r.v(i - 1), r.v(i))) { i++; walked++; r.line(5); }
      else {
        const x = r.l(i - 1), y = r.l(i);
        r.line(7);
        r.swap(i - 1, i);
        i--;
        r.ptr("i", i);
        r.say(`${walked > 1 ? "Walk forward while things are in order. " : ""}${x} is bigger than ${y}: swap, and step back.`);
        walked = 0;
      }
    }
    r.ptr("i", null);
    r.say("Walked off the end with nothing out of order.");
  },

  cocktail(r) {
    let lo = 0, hi = r.a.length - 1, swapped = true;
    while (swapped) {
      swapped = false;
      r.line(6);
      for (let j = lo; j < hi; j++) {
        r.ptr("j", j);
        if (gt(r.v(j), r.v(j + 1))) { r.line(8); r.swap(j, j + 1); r.ptr("j", j + 1); swapped = true; }
      }
      r.done(hi);
      r.say(`Forward pass: the biggest left, ${r.l(hi)}, gets carried to the right end.`);
      hi--;
      if (!swapped) break;
      r.line(11);
      for (let j = hi; j > lo; j--) {
        r.ptr("j", j);
        if (gt(r.v(j - 1), r.v(j))) { r.line(13); r.swap(j - 1, j); r.ptr("j", j - 1); swapped = true; }
      }
      r.done(lo);
      r.say(`Backward pass: the smallest left, ${r.l(lo)}, gets carried to the left end.`);
      lo++;
    }
    r.ptr("j", null);
  },

  shell(r) {
    const n = r.a.length;
    for (let gap = Math.floor(n / 2); gap > 0; gap = Math.floor(gap / 2)) {
      r.line(2);
      r.say(gap > 1 ? `Gap ${gap}: compare numbers ${gap} apart, so far-off numbers can jump a long way.` : "Gap 1: now it's plain insertion sort, but there's hardly anything left to fix.");
      for (let i = gap; i < n; i++) {
        let j = i;
        const moved: string[] = [];
        while (j >= gap && gt(r.v(j - gap), r.v(j))) {
          r.ptr("j", j);
          r.ptr("j-gap", j - gap);
          r.line(7);
          moved.push(`${r.l(j)} jumps over ${r.l(j - gap)}`);
          r.swap(j - gap, j);
          j -= gap;
        }
        if (moved.length) r.say(`${moved.join(", then ")}.`);
      }
      r.ptr("j", null);
      r.ptr("j-gap", null);
    }
  },

  quick(r) {
    const go = (lo: number, hi: number) => {
      if (lo > hi) return;
      if (lo === hi) { r.done(lo); return; }
      r.line(8);
      const pivot = r.l(hi);
      r.ptr("pivot", hi);
      r.raw({ op: "highlight", id: `${r.sid}.hp`, target: r.a[hi].id });
      r.ptr("i", lo);
      r.say(`Pivot is ${pivot}, the last one. Everything smaller goes to its left.`);
      let i = lo;
      const stayed: string[] = [];
      for (let j = lo; j < hi; j++) {
        r.ptr("j", j);
        r.line(11);
        if (gt(r.v(hi), r.v(j))) {
          const x = r.l(j);
          r.line(12);
          r.swap(i, j);
          i++;
          r.ptr("i", i);
          r.say(`${stayed.length ? `${list(stayed)} ${stayed.length > 1 ? "are" : "is"} bigger, skip. ` : ""}${x} is smaller than ${pivot}, so it swaps over to the small side, at i.`);
          stayed.length = 0;
        } else stayed.push(r.l(j));
      }
      r.ptr("j", null);
      r.line(14);
      r.swap(i, hi);
      r.done(i);
      r.raw({ op: "erase", id: `${r.sid}.hp` });
      r.say(`${stayed.length ? `${list(stayed)} ${stayed.length > 1 ? "are" : "is"} bigger. ` : ""}Now ${pivot} swaps into its final spot.`);
      r.ptr("pivot", null);
      r.ptr("i", null);
      r.line(4);
      go(lo, i - 1);
      r.line(5);
      go(i + 1, hi);
    };
    go(0, r.a.length - 1);
  },

  heap(r) {
    const n = r.a.length;
    const sift = (i: number, size: number) => {
      while (2 * i + 1 < size) {
        let c = 2 * i + 1;
        if (c + 1 < size && gt(r.v(c + 1), r.v(c))) c++;
        r.ptr("i", i);
        r.ptr("child", c);
        r.line(14);
        if (!gt(r.v(c), r.v(i))) { r.say(`${r.l(i)} is bigger than its children, it stays.`); break; }
        const x = r.l(i), y = r.l(c);
        r.line(16);
        r.swap(i, c);
        r.say(`${y} is the bigger child and beats ${x}, swap them.`);
        i = c;
      }
      r.ptr("i", null);
      r.ptr("child", null);
    };
    r.line(3);
    r.say("First, turn the array into a max-heap: every parent bigger than its children. The children of slot i are 2i+1 and 2i+2.");
    for (let i = Math.floor(n / 2) - 1; i >= 0; i--) sift(i, n);
    for (let end = n - 1; end > 0; end--) {
      r.line(6);
      const top = r.l(0);
      r.swap(0, end);
      r.done(end);
      r.say(`The biggest, ${top}, is at the top. Swap it to the end, where it stays.`);
      r.line(7);
      sift(0, end);
    }
  },

  merge(r) {
    // The real picture: under the array, split it in half, then each half in half, down to single numbers (one row
    // per level); then merge back up, one row per level, each merge taking the smaller front number of two chunks.
    const n = r.a.length, M = `${r.sid}_split`;
    type Node = { lo: number; hi: number; kids?: [Node, Node] }; // [lo, hi)
    const build = (lo: number, hi: number): Node => {
      if (hi - lo <= 1) return { lo, hi };
      const mid = (lo + hi) >> 1;
      return { lo, hi, kids: [build(lo, mid), build(mid, hi)] };
    };
    const root = build(0, n);
    const depth = (t: Node): number => (t.kids ? 1 + Math.max(depth(t.kids[0]), depth(t.kids[1])) : 0);
    const D = depth(root);
    // the chunks after L splits: nodes at depth L, or a leaf that stopped splitting earlier (carried down as is)
    const level = (L: number) => {
      const out: Node[] = [];
      const walk = (t: Node, d: number): void => {
        if (d === L || !t.kids) out.push(t);
        else { walk(t.kids[0], d + 1); walk(t.kids[1], d + 1); }
      };
      walk(root, 0);
      return out;
    };
    const vals = r.a.map((c) => ({ label: c.label, v: c.v }));
    const show = (xs: { label: string }[]) => `[${xs.map((c) => c.label).join(", ")}]`;
    const id = (row: number, col: number) => `${M}_${row}_${col}`;
    const put = (row: number, col: number, chunk: number, label: string) =>
      r.raw({ op: "add", in: M, id: id(row, col), label, row, col, chunk });

    r.raw({ op: "new", id: M, kind: "splits", title: "split, then merge" });
    r.say("Merge sort is divide and conquer. First we split the list in half, and keep splitting until every piece is a single number.");
    // split rows 0..D-1: level 1..D
    for (let L = 1; L <= D; L++) {
      r.line(L === D ? 2 : 4);
      const chunks = level(L);
      chunks.forEach((t, k) => { for (let c = t.lo; c < t.hi; c++) put(L - 1, c, k, vals[c].label); });
      r.say(L === D ? `Down to single numbers. A list of one is already sorted, so now we can start merging.`
        : `${L === 1 ? "Split in half" : "Split each piece in half again"}: ${chunks.map((t) => show(vals.slice(t.lo, t.hi))).join("  ")}.`);
    }
    // merge rows: for L = D-1 down to 0, each chunk at level L is the merge of its two halves from the row above
    const sortedRow = new Map<number, { label: string; v: number | string }[]>(); // per chunk lo, current sorted contents
    for (let c = 0; c < n; c++) sortedRow.set(c, [vals[c]]);
    let above = D - 1; // the row the halves are read from
    for (let L = D - 1; L >= 0; L--) {
      const row = above + 1, chunks = level(L);
      const said: string[] = [];
      chunks.forEach((t, k) => {
        if (!t.kids) { // nothing to merge here: carried straight down
          for (let c = t.lo; c < t.hi; c++) put(row, c, k, sortedRow.get(t.lo)![c - t.lo].label);
          return;
        }
        const [A, B] = t.kids, left = sortedRow.get(A.lo)!, right = sortedRow.get(B.lo)!;
        let i = 0, j = 0, col = t.lo;
        const out: { label: string; v: number | string }[] = [];
        r.line(11);
        while (i < left.length || j < right.length) {
          if (i < left.length) r.raw({ op: "pointer", id: `${r.sid}.L`, target: id(above, A.lo + i), name: "L" });
          else r.raw({ op: "pointer", id: `${r.sid}.L`, target: null });
          if (j < right.length) r.raw({ op: "pointer", id: `${r.sid}.R`, target: id(above, B.lo + j), name: "R" });
          else r.raw({ op: "pointer", id: `${r.sid}.R`, target: null });
          const takeLeft = j >= right.length || (i < left.length && !gt(left[i].v, right[j].v));
          r.line(takeLeft ? 13 : 15);
          const x = takeLeft ? left[i++] : right[j++];
          out.push(x);
          put(row, col++, k, x.label);
        }
        r.raw({ op: "pointer", id: `${r.sid}.L`, target: null });
        r.raw({ op: "pointer", id: `${r.sid}.R`, target: null });
        sortedRow.set(t.lo, out);
        said.push(`${show(left)} and ${show(right)} give ${show(out)}`);
        r.say(`Merge ${show(left)} with ${show(right)}: compare the two front numbers, take the smaller, repeat. That gives ${show(out)}.`);
      });
      if (!said.length) r.say("Nothing to merge on this row yet.");
      above = row;
    }
    // copy the sorted row back into the real array
    r.line(7);
    sortedRow.get(0)!.forEach((x, k) => {
      r.raw({ op: "set", id: r.a[k].id, label: x.label });
      r.a[k] = { ...r.a[k], label: x.label, v: x.v };
    });
    r.say("The last merge is the whole list, sorted. Copy it back into the array.");
  },

  counting(r) {
    const vals = r.a.map((c) => c.v);
    if (!vals.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 12)) {
      r.say("Counting sort only works on small whole numbers, like zero to nine. These are too spread out for a tidy count table.");
      return;
    }
    const max = Math.max(...(vals as number[]));
    const cnt = `${r.sid}_count`;
    r.line(4);
    r.raw({ op: "new", id: cnt, kind: "array", title: "count" });
    for (let v = 0; v <= max; v++) r.raw({ op: "add", in: cnt, id: `${cnt}_${v}`, label: "0" });
    r.say(`Make a count table with one slot for every value from zero to ${max}. The slot number is the value.`);
    const count = new Array(max + 1).fill(0);
    r.line(6);
    for (let i = 0; i < r.a.length; i++) {
      const v = r.v(i) as number;
      count[v]++;
      r.ptr("x", i);
      r.raw({ op: "set", id: `${cnt}_${v}`, label: String(count[v]) });
    }
    r.ptr("x", null);
    r.say(`Go through once and tally each value: ${count.map((c, v) => (c ? `${c} of ${v}` : "")).filter(Boolean).join(", ")}.`);
    r.line(10);
    let i = 0;
    for (let v = 0; v <= max; v++) for (let k = 0; k < count[v]; k++) { r.raw({ op: "set", id: r.a[i].id, label: String(v) }); r.a[i] = { ...r.a[i], label: String(v), v }; i++; }
    r.say("Then read the table left to right and write each value out as many times as it was counted. No comparisons at all.");
  },

  bogo(r) {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const sorted = () => r.a.every((c, i) => i === 0 || !gt(r.a[i - 1].v, c.v));
    const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));
    for (let round = 1; round <= 3 && !sorted(); round++) {
      r.line(5);
      for (let i = r.a.length - 1; i > 0; i--) r.swap(i, Math.floor(rand() * (i + 1)));
      r.line(4);
      r.say(round === 1 ? "Is it sorted? No. So shuffle everything at random and check again." : round === 2 ? "Still not sorted. Shuffle again." : "Nope.");
    }
    r.say(`With ${r.a.length} numbers there are ${fact(r.a.length).toLocaleString("en-US")} possible orders, so on average it needs that many shuffles. We'll stop here: that's the joke.`);
  },
};

/** Recognises the model's algorithm name ("quicksort", "Merge Sort", "heapsort"...). */
export function algoOf(name: string): Algo | null {
  const t = name.toLowerCase().replace(/[^a-z]/g, "").replace(/sort$/, "");
  const alias: Record<string, Algo> = { quick: "quick", heap: "heap", shaker: "cocktail", cocktailshaker: "cocktail", stupid: "bogo", bozo: "bogo", count: "counting" };
  return (ALGOS as readonly string[]).includes(t) ? (t as Algo) : alias[t] ?? null;
}
