/**
 * The board is data, not pixels. The tutor emits Ops; the reducer turns them into a Scene;
 * layout() decides where everything goes (per-kit layouts + region flow); the renderer animates it as hand strokes.
 * Ops never contain coordinates — the model says *what*, layout decides *where*.
 */
export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Structure kits. Each has its own layout + look; all share the same ops. */
export type Kind = "list" | "array" | "stack" | "tree" | "code" | "graph" | "queue" | "hash" | "grid" | "heap" | "vars" | "intervals" | "chart" | "splits";

export type Op =
  | { op: "new"; id: string; kind: Kind; title?: string; directed?: boolean; // directed: graph edges get arrowheads
      buckets?: number; // hash: how many buckets
      rows?: number; cols?: number; rowLabels?: string[]; colLabels?: string[]; // grid: size + header labels
      doubly?: boolean; // list: prev arrows back + a tail marker
      min?: number; max?: number } // intervals: the number line's range
  | { op: "add"; in: string; id: string; label: string; at?: number; parent?: string; side?: "left" | "right"; bucket?: number;
      name?: string; // vars: the variable's name (label is its value)
      via?: string; end?: boolean; // tree (trie): letter on the edge from the parent; end = end-of-word node
      from?: number; to?: number // intervals: the bar's span
      row?: number; col?: number; chunk?: number } // splits (merge sort): which row, which slot, which chunk in that row
  // default: end (stack: push, queue: enqueue, heap: next slot); tree: parent/side; hash: bucket; chart: label = "n log n" etc.
  | { op: "fill"; in: string; r: number; c: number; label: string } // grid cell (row, col, 0-based); its id is "<grid>[r][c]"
  | { op: "code"; id: string; lines: string[]; title?: string } // pseudocode panel (creates or replaces)
  | { op: "line"; in: string; n: number | null } // highlight the line being executed (1-based)
  | { op: "remove"; id: string; in?: string }
  | { op: "dequeue"; in: string } // take the front element off a queue (or the first of any structure)
  | { op: "set"; id: string; label: string; end?: boolean } // change an element's value (vars: old value gets crossed out)
  | { op: "swap"; a: string; b: string; in?: string }
  | { op: "reverse"; in: string }
  | { op: "pointer"; id: string; target: string | null; name?: string } // named marker (i, j, curr...); null target removes it
  | { op: "link"; id: string; from: string; to: string } // extra arrow between elements
  | { op: "edge"; in: string; id: string; from: string; to: string; w?: string; mark?: boolean } // graph edge; w = weight; mark = drawn in marker (a path)
  | { op: "visit"; id: string; on?: boolean } // shade an element as visited (on:false un-shades)
  | { op: "label"; id: string; target: string; text: string }
  | { op: "highlight"; id: string; target: string }
  | { op: "write"; id: string; text: string; at?: "title" | "note" }
  | { op: "erase"; id: string }
  | { op: "clear" }
  | { op: "clear_ink" } // the student's sketch: handled by App, the scene doesn't change
  | { op: "ask"; expect?: string }
  | { op: "sort"; in: string; algo: string; code?: boolean; quiet?: boolean }; // run a sorting algorithm on an array, step by step (lesson/sorts.ts) // the tutor asked a question: the player stops after this beat, App waits for the answer

/** Pre-kit ops (commit 3–7, scripted lesson) — normalized into the ops above. */
export type LegacyOp =
  | { op: "list_new"; list: string; head?: boolean }
  | { op: "insert"; list: string; id: string; label: string; index?: number }
  | { op: "remove"; list: string; id: string }
  | { op: "reverse"; list: string }
  | { op: "connect"; id: string; from: string; to: string };

export type AnyOp = Op | LegacyOp;

interface Base { id: string; erasing?: boolean; ghost?: Box } // ghost: frozen box while fading out
export type ElemItem = Base & { kind: "elem"; label: string; struct: string; bornAt: number; parent?: string; side?: "left" | "right"; visited?: boolean; bucket?: number; cell?: [number, number];
  name?: string; prev?: string; via?: string; end?: boolean; span?: [number, number] };
export type EdgeItem = Base & { kind: "edge"; struct: string; from: string; to: string; w?: string; mark?: boolean };
export type ArrowItem = Base & { kind: "arrow"; from: string; to: string };
export type LabelItem = Base & { kind: "label"; target: string; text: string };
export type HighlightItem = Base & { kind: "highlight"; target: string };
export type PointerItem = Base & { kind: "pointer"; target: string; name: string };
export type TextItem = Base & { kind: "text"; text: string; at: "title" | "note" };
export type Item = ElemItem | ArrowItem | EdgeItem | LabelItem | HighlightItem | PointerItem | TextItem;

export interface Struct { id: string; kind: Kind; title?: string; elems: string[]; lines?: string[]; cursor?: number; directed?: boolean; born?: number;
  buckets?: number; rows?: number; cols?: number; rowLabels?: string[]; colLabels?: string[];
  doubly?: boolean; min?: number; max?: number } // born: when created (graph layout memory)

export interface Scene {
  items: Item[]; // draw order
  structs: Struct[];
}

export const SLIDE_MS = 450;
export const ELEM_DRAW_MS = 1000;
