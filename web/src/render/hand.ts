/**
 * Seun's handwriting (H3). Every character was written several times on the iPad (glyphs/Capture.tsx,
 * saved in lessons/glyphs.json). To write a word, each letter picks one of its samples at random, gets a
 * touch of size and baseline wobble, and sits on a shared baseline with a natural gap to the next.
 * The result is a list of pen strokes in board coordinates, in the order they were written.
 */
import data from "../../../lessons/glyphs.json" with { type: "json" };
import type { Point } from "../scene/types";

type Pt = [number, number, number];
const FILE = data as unknown as { box: { cap: number; x: number; base: number }; glyphs: Record<string, Pt[][][]> };
const BOX = FILE.box;
const CAP = BOX.base - BOX.cap; // cap height in box units

interface Glyph { strokes: Pt[][]; minX: number; maxX: number; norm: number }
const GLYPHS = new Map<string, Glyph[]>();
for (const [c, samples] of Object.entries(FILE.glyphs)) {
  const kept = samples.filter((s) => s.length);
  const height = (s: Pt[][]) => { const ys = s.flat().map((p) => p[1]); return Math.max(...ys) - Math.min(...ys) || 1; };
  const hs = kept.map(height).sort((a, b) => a - b), median = hs[Math.floor(hs.length / 2)];
  const gs = kept.map((strokes) => {
    const xs = strokes.flat().map((p) => p[0]);
    // pull unusually small or big samples partway to this character's usual height (shape untouched)
    return { strokes, minX: Math.min(...xs), maxX: Math.max(...xs), norm: (median / height(strokes)) ** 0.6 };
  });
  if (gs.length) GLYPHS.set(c, gs);
}

/** Can this text be written by hand? (Anything else falls back to the font, character by character.) */
export const hasGlyph = (c: string) => GLYPHS.has(c);

export interface Written {
  strokes: Point[][]; // pen strokes, board coordinates, in writing order
  fallback: { x: number; y: number; c: string; size: number }[]; // characters we have no sample for
  width: number;
}

/**
 * Lays out `text` in handwriting. size is the old font size (so callers don't change); x/y/anchor mean what they
 * meant for <text dominantBaseline="central">: y is the middle of the line.
 */
export function write(text: string, x: number, y: number, size: number, anchor: "start" | "middle" | "end", rand: () => number): Written {
  const s = (size * 0.6) / CAP; // box units -> px: cap height = 0.6 × font size
  const base = y + size * 0.3; // baseline sits a bit below the line's middle
  const gap = size * (0.09 + rand() * 0.04), space = size * 0.32;
  const out: Written = { strokes: [], fallback: [], width: 0 };
  let pen = 0;
  const placed: { glyph: Glyph | null; c: string; at: number; k: number; dy: number }[] = [];
  for (const c of text) {
    if (c === " ") { pen += space; continue; }
    const options = GLYPHS.get(c);
    if (!options) { // no sample: the font writes this one
      placed.push({ glyph: null, c, at: pen, k: 1, dy: 0 });
      pen += size * 0.5 + gap;
      continue;
    }
    const g = options[Math.floor(rand() * options.length)];
    const k = (0.96 + rand() * 0.08) * g.norm; // each letter a touch bigger or smaller
    const dy = (rand() - 0.5) * size * 0.05; // and a touch higher or lower
    placed.push({ glyph: g, c, at: pen, k, dy });
    pen += (g.maxX - g.minX) * s * k + gap;
  }
  out.width = Math.max(0, pen - gap);
  const left = anchor === "start" ? x : anchor === "end" ? x - out.width : x - out.width / 2;
  for (const p of placed) {
    if (!p.glyph) { out.fallback.push({ x: left + p.at, y, c: p.c, size }); continue; }
    const { minX } = p.glyph, k = s * p.k;
    for (const st of p.glyph.strokes) {
      out.strokes.push(st.map(([gx, gy]) => ({ x: left + p.at + (gx - minX) * k, y: base + p.dy + (gy - BOX.base) * k })));
    }
  }
  return out;
}
