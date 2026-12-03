import type { Point } from "../scene/types";

/**
 * Every shape here is generated, not stored: each call rolls its own pen habits (overshoot, bow, tilt, where the
 * stroke starts, whether it closes), so no two boxes, circles or arrows look alike, at no storage cost.
 * The randomness is seeded by the item's id plus a per-lesson salt: an item keeps its exact shape through
 * re-renders, but "a0" in today's lesson isn't drawn like "a0" in the last one.
 */
let salt = String(Math.random());
/** New lesson, new hand: call when a lesson starts. */
export function newHand() {
  salt = String(Math.random());
}

/** Seeded RNG so a given item always wobbles the same way (no jitter on re-render). */
export function rng(seed: string) {
  seed = salt + seed;
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const between = (rand: () => number, lo: number, hi: number) => lo + rand() * (hi - lo);
const pick = <T,>(rand: () => number, xs: T[]): T => xs[Math.floor(rand() * xs.length)];

/**
 * A hand-drawn line from a to b: a gentle bow to one side, a slow S-wave, a little tremor, and the pen's
 * speed easing in and out (points bunch at the ends, so the stroke is thicker where the pen slowed).
 */
export function line(a: Point, b: Point, rand: () => number, wobble = 1.6): Point[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(6, Math.round(len / 7));
  const nx = -(b.y - a.y) / (len || 1), ny = (b.x - a.x) / (len || 1);
  const bow = (rand() - 0.5) * wobble * Math.min(2.2, 0.6 + len / 90); // whole line curves one way
  const phase = rand() * Math.PI * 2, wave = wobble * between(rand, 0.3, 1.1);
  const tremor = wobble * 0.18;
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, t = u * u * (3 - 2 * u) * 0.7 + u * 0.3; // pen speed: slower at the ends
    const env = Math.sin(t * Math.PI);
    const off = bow * 2 * env + Math.sin(t * Math.PI * 2 + phase) * wave * env + (rand() - 0.5) * tremor;
    pts.push({ x: a.x + (b.x - a.x) * t + nx * off, y: a.y + (b.y - a.y) * t + ny * off });
  }
  return pts;
}

/**
 * Box as one pen stroke. Varies: which corner it starts at, clockwise or not, how sloppy the corners are,
 * how far the pen overshoots at the end, and whether it closes at all (sometimes it falls just short).
 */
export function box(x: number, y: number, w: number, h: number, rand: () => number): Point[] {
  const slop = between(rand, 2, 6), j = () => (rand() - 0.5) * 2 * slop;
  const skew = (rand() - 0.5) * 5; // whole box leans a touch
  let c: Point[] = [
    { x: x + j() + skew, y: y + j() },
    { x: x + w + j() + skew, y: y + j() },
    { x: x + w + j() - skew, y: y + h + j() },
    { x: x + j() - skew, y: y + h + j() },
  ];
  const start = Math.floor(rand() * 4);
  c = [...c.slice(start), ...c.slice(0, start)];
  if (rand() < 0.3) c = [c[0], ...c.slice(1).reverse()]; // anticlockwise
  // ending: overshoot past the start along the first side, or stop a little short of it
  const first = c[0], dir = { x: c[1].x - c[0].x, y: c[1].y - c[0].y }, dl = Math.hypot(dir.x, dir.y) || 1;
  const style = rand();
  const endGap = style < 0.6 ? between(rand, 3, 11) : style < 0.85 ? 0 : -between(rand, 2, 5);
  const end = { x: first.x + (dir.x / dl) * endGap + j() * 0.5, y: first.y + (dir.y / dl) * endGap + j() * 0.5 };
  const corners = [...c, end];
  const wob = between(rand, 0.8, 2.2);
  return corners.slice(1).flatMap((p, i) => line(corners[i], p, rand, wob).slice(i ? 1 : 0));
}

/**
 * Circling gesture. Varies: start angle, direction, how far past a full turn it goes (or just short),
 * tilt, how egg-shaped it is, and whether it drifts inward or outward as it goes round.
 */
export function loop(cx: number, cy: number, rx: number, ry: number, rand: () => number, turns?: number): Point[] {
  const start = rand() * Math.PI * 2, n = 56;
  const t = turns ?? pick(rand, [0.95, 1.04, 1.1, 1.16, 1.24, 1.32]);
  const dir = rand() < 0.75 ? 1 : -1;
  const tilt = (rand() - 0.5) * 0.35, egg = between(rand, 0.04, 0.12), eggAt = rand() * Math.PI * 2;
  const drift = (rand() - 0.4) * 0.14;
  const sx = between(rand, 0.94, 1.06), sy = between(rand, 0.94, 1.06);
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, a = start + dir * u * t * Math.PI * 2;
    const r = 1 + Math.sin(a + eggAt) * egg + u * drift + (rand() - 0.5) * 0.015;
    const ex = Math.cos(a) * rx * r * sx, ey = Math.sin(a) * ry * r * sy;
    pts.push({ x: cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), y: cy + ex * Math.sin(tilt) + ey * Math.cos(tilt) });
  }
  return pts;
}

/**
 * Arrow: shaft + head. Head size, angle and lopsidedness vary, and the head is drawn either as two
 * separate flicks or as one "V" stroke through the tip (then the third stroke is empty).
 */
export function arrow(a: Point, b: Point, rand: () => number): Point[][] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const hl = between(rand, 10, 17), spread = between(rand, 0.35, 0.62), lop = (rand() - 0.5) * 0.25;
  const l1 = hl * between(rand, 0.85, 1.15), l2 = hl * between(rand, 0.85, 1.15);
  const h1 = { x: b.x - Math.cos(ang + spread + lop) * l1, y: b.y - Math.sin(ang + spread + lop) * l1 };
  const h2 = { x: b.x - Math.cos(ang - spread + lop) * l2, y: b.y - Math.sin(ang - spread + lop) * l2 };
  const shaft = line(a, b, rand, between(rand, 1.4, 2.8));
  if (rand() < 0.45) return [shaft, [...line(h1, b, rand, 0.3), ...line(b, h2, rand, 0.3).slice(1)], []];
  return [shaft, line(h1, b, rand, 0.4), line(b, h2, rand, 0.4)];
}
