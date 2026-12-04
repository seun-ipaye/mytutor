import { useMemo } from "react";
import { CHART, CODE, ELEM, GRID, HASH, HEAP, IV, QUEUE, stackWalls, TOP_PAD } from "../scene/kits";
import { entryW, layout } from "../scene/layout";
import { ELEM_DRAW_MS, SLIDE_MS, type Box, type ElemItem, type Item, type Kind, type Point, type Scene, type Struct } from "../scene/types";
import { arrow, box, line, loop, rng } from "./sketch";
import { Stroke } from "./Stroke";
import { write } from "./hand";

export function Board({ scene }: { scene: Scene }) {
  const L = useMemo(() => layout(scene), [scene]);
  const byId = useMemo(() => new Map(scene.items.map((i) => [i.id, i])), [scene]);
  const boxOf = (id: string): Box | undefined => byId.get(id)?.ghost ?? L.boxes.get(id);
  const now = performance.now();
  // arrows/markers wait for slides to finish and for brand-new elements to be drawn
  const settle = (...ids: string[]) =>
    Math.max(SLIDE_MS, ...ids.map((id) => {
      const it = byId.get(id);
      return it?.kind === "elem" ? it.bornAt + ELEM_DRAW_MS - now : 0;
    }));
  // pointers sharing a target spread out side by side
  const pointerSlot = useMemo(() => {
    const groups = new Map<string, string[]>(), slot = new Map<string, [number, number]>();
    for (const it of scene.items) if (it.kind === "pointer" && !it.erasing) groups.set(it.target, [...(groups.get(it.target) ?? []), it.id]);
    groups.forEach((ids) => ids.forEach((id, k) => slot.set(id, [k, ids.length])));
    return slot;
  }, [scene]);

  return (
    <svg className="paper" viewBox={`0 0 ${L.size.w} ${L.size.h}`} preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M32 0H0V32" fill="none" stroke="var(--grid)" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width={L.size.w} height={L.size.h} fill="url(#grid)" />

      {scene.structs.map((s) => <StructFrame key={s.id} s={s} at={L.structs.get(s.id)!} boxes={L.boxes} settle={settle} elems={byId} />)}

      {scene.items.map((it) => {
        const cls = it.erasing ? "erasing" : undefined;
        switch (it.kind) {
          case "elem": {
            const b = boxOf(it.id), kind = L.kindOf.get(it.id) ?? kindOfStruct(scene, it);
            return b && <Placed key={it.id} at={b} className={cls}><ElemView item={it} kind={kind} size={b} /></Placed>;
          }
          case "label": {
            const b = boxOf(it.target), kind = L.kindOf.get(it.target);
            if (!b) return null;
            const side = kind === "stack" ? { x: b.w + 18, y: b.h / 2, a: "start" as const } : { x: b.w / 2, y: -26, a: "middle" as const };
            return (
              <Placed key={it.id + it.text} at={b} className={cls}>
                <Handwriting x={side.x} y={side.y} text={it.text} size={26} anchor={side.a} />
              </Placed>
            );
          }
          case "highlight": {
            const b = boxOf(it.target);
            return b && (
              <Placed key={it.id + it.target} at={b} className={cls}>
                <Stroke points={loop(b.w / 2, b.h / 2, b.w * 0.68 + 8, b.h * 0.8 + 6, rng(it.id))} duration={650} size={5} color="var(--marker)" />
              </Placed>
            );
          }
          case "pointer": {
            const b = boxOf(it.target), kind = L.kindOf.get(it.target);
            if (!b) return null;
            const [k, m] = pointerSlot.get(it.id) ?? [0, 1];
            if (kind === "splits") { // merge rows sit close: a small arrow up into the cell, name beside it
              const at = { x: b.x + b.w / 2 + (k - (m - 1) / 2) * 12, y: b.y + b.h + 1 };
              return <Placed key={it.id} at={at} className={cls}><PointerMark name={it.name} side="small" id={it.id} /></Placed>;
            }
            const at: Point = kind === "stack"
              ? { x: b.x + b.w + 14, y: b.y + b.h / 2 + (k - (m - 1) / 2) * 20 }
              : { x: b.x + b.w / 2 + (k - (m - 1) / 2) * 30, y: b.y + b.h + (kind === "array" ? 34 : 14) };
            return <Placed key={it.id} at={at} className={cls}><PointerMark name={it.name} side={kind === "stack" ? "right" : "below"} id={it.id} /></Placed>;
          }
          case "edge": {
            const a = boxOf(it.from), b = boxOf(it.to);
            if (!a || !b) return null;
            const directed = scene.structs.find((s) => s.id === it.struct)?.directed;
            const key = `${it.id}@${Math.round(a.x)},${Math.round(a.y)},${Math.round(b.x)},${Math.round(b.y)}:${it.mark ? 1 : 0}`;
            return <g key={key} className={cls}><GraphEdge seed={key} a={a} b={b} w={it.w} mark={it.mark} directed={!!directed} delay={settle(it.from, it.to)} /></g>;
          }
          case "arrow": {
            const a = boxOf(it.from), b = boxOf(it.to);
            if (!a || !b) return null;
            const key = `${it.id}@${Math.round(a.x)},${Math.round(a.y)},${Math.round(b.x)},${Math.round(b.y)}`;
            const p = edgePoint(a, center(b)), q = edgePoint(b, center(a));
            return <g key={key} className={cls}><Arrow seed={key} from={p} to={q} delay={settle(it.from, it.to)} /></g>;
          }
          case "text": {
            const at = L.text.get(it.id);
            return at && <g key={it.id + it.text} className={cls}><Handwriting x={at.x} y={at.y} text={it.text} size={it.at === "title" ? 38 : 32} anchor="start" /></g>;
          }
        }
      })}
    </svg>
  );
}

const kindOfStruct = (scene: Scene, it: ElemItem): Kind => scene.structs.find((s) => s.id === it.struct)?.kind ?? "list";

/** Structure-level drawing: titles, list arrows/null/head, array indices, stack walls/top. */
function StructFrame({ s, at, boxes, settle, elems }: {
  s: Struct; at: Box; boxes: Map<string, Box>; settle: (...ids: string[]) => number; elems: Map<string, Item>;
}) {
  const n = s.elems.length;
  const title = s.title && <Handwriting x={at.x} y={at.y + 16} text={s.title} size={28} anchor="start" muted />;

  if (s.kind === "tree") {
    // parent -> child edges, redrawn whenever either end moves
    return (
      <g>
        {title}
        {s.elems.map((id) => {
          const it = elems.get(id), p = it?.kind === "elem" ? it.parent : undefined;
          const a = p ? boxes.get(p) : undefined, c = boxes.get(id);
          if (!a || !c) return null;
          const key = `${p}>${id}@${Math.round(a.x)},${Math.round(c.x)},${Math.round(c.y)}`;
          const from = towards(a, center(c), a.w / 2 + 2), to = towards(c, center(a), c.w / 2 + 2);
          const via = it?.kind === "elem" ? it.via : undefined, mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
          const side = c.x < a.x ? -1 : 1; // letter sits on the outer side of the edge
          return (
            <g key={key + (via ?? "")}>
              <Stroke points={line(from, to, rng(key), 1)} delay={settle(id)} duration={300} size={3} />
              {via && <Handwriting x={mid.x + side * 14} y={mid.y - 6} text={via} size={26} delay={settle(id) + 200} color="var(--pointer)" />}
            </g>
          );
        })}
      </g>
    );
  }

  if (s.kind === "splits") return <g>{title}</g>; // merge sort rows: just cells, no frame
  if (s.kind === "graph") return <g>{title}</g>; // edges are items, drawn with the vertices

  if (s.kind === "heap") {
    // tree edges by index (parent of i is (i-1)/2), and the array view: cells + indices, values slide on swaps
    const cells = Math.max(n, 4);
    return (
      <g>
        {title}
        {s.elems.slice(1).map((id, k) => {
          const i = k + 1, p = s.elems[(i - 1) >> 1], a = boxes.get(p)!, c = boxes.get(id)!;
          const key = `${s.id}:e${i}@${Math.round(a.x)},${Math.round(c.x)},${Math.round(c.y)}`; // by slot: survives swaps
          return <g key={key}><Stroke points={line(towards(a, center(c), a.w / 2 + 2), towards(c, center(a), c.w / 2 + 2), rng(key), 1)} delay={settle(id)} duration={300} size={3} /></g>;
        })}
        {Array.from({ length: cells }, (_, i) => {
          const b = boxes.get(`${s.id}:a${i}`)!;
          return (
            <g key={`${s.id}:a${i}`}>
              <Stroke points={box(b.x, b.y, b.w, b.h, rng(`${s.id}:a${i}`))} duration={300} size={2.5} />
              <Handwriting x={b.x + b.w / 2} y={b.y + b.h + 16} text={String(i)} size={18} muted delay={200} />
            </g>
          );
        })}
        {[...s.elems].sort().map((id) => { // fixed DOM order: a swap slides values instead of re-writing them
          const i = s.elems.indexOf(id), it = elems.get(id), b = boxes.get(`${s.id}:a${i}`)!;
          return it?.kind === "elem" && (
            <Placed key={`${id}#a`} at={b}><Handwriting key={it.label} x={HEAP.cell / 2} y={HEAP.cell / 2} text={it.label} size={28} delay={settle(id) - 400} /></Placed>
          );
        })}
      </g>
    );
  }

  if (s.kind === "intervals") {
    // a number line under the bars, with a tick at each step (at most ~10 ticks)
    const ax = boxes.get(`${s.id}:axis`)!, lo = s.min ?? 0, hi = s.max ?? 10, span = hi - lo || 1;
    const step = [1, 2, 5, 10, 20, 50, 100].find((k) => span / k <= 10) ?? Math.ceil(span / 10);
    const ticks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
    const r = rng(`${s.id}:axis`);
    return (
      <g>
        {title}
        <g key={`axis@${ax.y}`}>
          <Stroke points={line({ x: ax.x - 8, y: ax.y }, { x: ax.x + ax.w + 8, y: ax.y }, r, 0.8)} duration={400} size={3} />
          {ticks.map((v) => {
            const x = ax.x + ((v - lo) / span) * ax.w;
            return (
              <g key={v}>
                <Stroke points={line({ x, y: ax.y - 6 }, { x, y: ax.y + 6 }, r, 0.3)} delay={300} duration={80} size={2.5} />
                <Handwriting x={x} y={ax.y + 22} text={String(v)} size={20} muted delay={350} />
              </g>
            );
          })}
        </g>
      </g>
    );
  }

  if (s.kind === "chart") {
    // axes: time up, input size n along the bottom
    const p = boxes.get(`${s.id}:plot`)!, r = rng(`${s.id}:axes`);
    return (
      <g>
        {title}
        <Stroke points={line({ x: p.x, y: p.y + p.h }, { x: p.x, y: p.y - 6 }, r, 0.6)} duration={350} size={3} />
        <Stroke points={line({ x: p.x, y: p.y + p.h }, { x: p.x + p.w + 6, y: p.y + p.h }, r, 0.6)} delay={300} duration={350} size={3} />
        <Handwriting x={p.x - 30} y={p.y + 10} text="time" size={22} muted delay={500} />
        <Handwriting x={p.x + p.w} y={p.y + p.h + 22} text="n" size={24} muted delay={550} />
      </g>
    );
  }

  if (s.kind === "queue") {
    // an open-ended pipe: rails above and below, "front" under the first cell, "back" under the last
    const cw = ELEM.queue.w, cells = Math.max(n + 1, QUEUE.minCells), x0 = at.x + QUEUE.left - 12, x1 = at.x + QUEUE.left + cells * cw;
    const top = at.y + TOP_PAD + 2, bottom = top + ELEM.queue.h + 12, r = rng(`${s.id}:rails:${cells}`);
    const first = s.elems[0], last = s.elems[n - 1], fb = first ? boxes.get(first) : undefined, lb = last ? boxes.get(last) : undefined;
    return (
      <g>
        {title}
        <g key={`rails@${cells}`}>
          <Stroke points={line({ x: x0, y: top }, { x: x1, y: top }, r, 1)} duration={350} size={3} />
          <Stroke points={line({ x: x0, y: bottom }, { x: x1, y: bottom }, r, 1)} delay={150} duration={350} size={3} />
        </g>
        {fb && (
          <g key={`front@${first}`} className="placed" style={{ transform: `translate(${fb.x + fb.w / 2}px, ${bottom + 26}px)` }}>
            <Handwriting x={0} y={0} text={n === 1 ? "front / back" : "front"} size={24} delay={settle(first)} color="var(--pointer)" />
          </g>
        )}
        {lb && n > 1 && (
          <g key={`back@${last}`} className="placed" style={{ transform: `translate(${lb.x + lb.w / 2}px, ${bottom + 26}px)` }}>
            <Handwriting x={0} y={0} text="back" size={24} delay={settle(last)} color="var(--pointer)" />
          </g>
        )}
      </g>
    );
  }

  if (s.kind === "hash") {
    // numbered buckets down the left; each bucket's chain: bucket -> entry -> entry
    const nb = s.buckets ?? 5;
    const chains: string[][] = Array.from({ length: nb }, () => []);
    for (const id of s.elems) {
      const it = elems.get(id);
      if (it?.kind === "elem") chains[it.bucket ?? 0]?.push(id);
    }
    return (
      <g>
        {title}
        {Array.from({ length: nb }, (_, b) => {
          const bb = boxes.get(`${s.id}:b${b}`)!;
          return (
            <g key={`${s.id}:b${b}`}>
              <Handwriting x={bb.x - 14} y={bb.y + bb.h / 2} text={String(b)} size={22} anchor="middle" muted delay={b * 60} />
              <Stroke points={box(bb.x, bb.y, bb.w, bb.h, rng(`${s.id}:b${b}`))} delay={b * 60} duration={300} size={3} />
              {!chains[b].length && <Stroke points={line({ x: bb.x + 12, y: bb.y + bb.h - 10 }, { x: bb.x + bb.w - 12, y: bb.y + 10 }, rng(`${s.id}:e${b}`), 0.5)} delay={b * 60 + 300} duration={150} size={2} color="var(--muted, #8a8372)" />}
              {[`${s.id}:b${b}`, ...chains[b]].slice(0, -1).map((from, k) => {
                const to = chains[b][k], a = boxes.get(from)!, c = boxes.get(to)!;
                const key = `${from}>${to}@${Math.round(a.x)},${Math.round(c.x)}`;
                return <Arrow key={key} seed={key} from={{ x: a.x + a.w + 6, y: a.y + a.h / 2 }} to={{ x: c.x - 6, y: c.y + c.h / 2 }} delay={settle(to)} />;
              })}
            </g>
          );
        })}
      </g>
    );
  }

  if (s.kind === "grid") {
    // the whole table is ruled up front; filled cells are elements written into it
    const R = s.rows ?? 3, C = s.cols ?? 3, cw = ELEM.grid.w, ch = ELEM.grid.h;
    const c00 = boxes.get(`${s.id}[0][0]`)!, x0 = c00.x, y0 = c00.y, x1 = x0 + C * cw, y1 = y0 + R * ch, r = rng(`${s.id}:grid`);
    return (
      <g>
        {title}
        <g key={`rules@${R}x${C}`}>
          {Array.from({ length: R + 1 }, (_, i) => (
            <Stroke key={`h${i}`} points={line({ x: x0, y: y0 + i * ch }, { x: x1, y: y0 + i * ch }, r, 0.8)} delay={i * 50} duration={250} size={2.5} />
          ))}
          {Array.from({ length: C + 1 }, (_, j) => (
            <Stroke key={`v${j}`} points={line({ x: x0 + j * cw, y: y0 }, { x: x0 + j * cw, y: y1 }, r, 0.8)} delay={(R + 1) * 50 + j * 50} duration={250} size={2.5} />
          ))}
        </g>
        {(s.colLabels ?? []).slice(0, C).map((t, j) => (
          <Handwriting key={`cl${j}:${t}`} x={x0 + j * cw + cw / 2} y={y0 - GRID.headH / 2} text={t} size={24} muted delay={300 + j * 60} />
        ))}
        {(s.rowLabels ?? []).slice(0, R).map((t, i) => (
          <Handwriting key={`rl${i}:${t}`} x={x0 - GRID.headW / 2} y={y0 + i * ch + ch / 2} text={t} size={24} muted delay={300 + i * 60} />
        ))}
      </g>
    );
  }

  if (s.kind === "code") {
    const lines = s.lines ?? [], cur = s.cursor;
    return (
      <g>
        {title}
        <g key={`rule:${lines.length}`}>
          <Stroke points={line({ x: at.x - 4, y: at.y + TOP_PAD - 4 }, { x: at.x - 4, y: at.y + TOP_PAD + lines.length * CODE.lineH }, rng(`${s.id}:rule`), 0.8)} duration={300} size={2} color="var(--pointer)" />
        </g>
        {cur !== undefined && cur >= 1 && cur <= lines.length && (
          <g className="placed" style={{ transform: `translate(${at.x}px, ${at.y + TOP_PAD + (cur - 1) * CODE.lineH}px)` }}>
            <rect x={-2} y={2} width={at.w} height={CODE.lineH - 4} rx={6} fill="var(--marker-soft)" />
            <text x={-22} y={CODE.lineH / 2} className="hand" fontSize={24} dominantBaseline="central" style={{ fill: "var(--pointer)" }}>▸</text>
          </g>
        )}
        {lines.map((ln, i) => {
          const indent = ln.length - ln.trimStart().length;
          return (
            <Handwriting key={`${i}:${ln}`} x={at.x + CODE.pad + indent * CODE.charW} y={at.y + TOP_PAD + i * CODE.lineH + CODE.lineH / 2}
              text={ln.trimStart()} size={CODE.font} anchor="start" delay={i * 140} className="code" />
          );
        })}
      </g>
    );
  }

  if (s.kind === "list") {
    const nullId = `${s.id}:null`, chain = [...s.elems, nullId];
    return (
      <g>
        {title}
        <Placed key={nullId} at={boxes.get(nullId)!}><NullBox id={nullId} /></Placed>
        {s.elems.slice(0, 1).map((first) => (
          <Placed key={`head@${first}`} at={boxes.get(first)!}>
            <Handwriting x={(ELEM.list.w * 0.62) / 2} y={ELEM.list.h + 36} text={s.doubly && n === 1 ? "head / tail" : "head"} size={30} delay={settle(first)} />
          </Placed>
        ))}
        {chain.slice(0, -1).map((from, i) => {
          const to = chain[i + 1], a = boxes.get(from)!, b = boxes.get(to)!;
          const key = `${from}>${to}@${Math.round(a.x)},${Math.round(b.x)}`;
          const fy = s.doubly ? 0.34 : 0.5;
          const origin = { x: a.x + a.w * 0.81, y: a.y + a.h * fy }, inlet = { x: b.x, y: b.y + b.h * fy };
          return <Arrow key={key} seed={key} from={{ x: origin.x + 6, y: origin.y }} to={{ x: inlet.x - 6, y: inlet.y }} delay={settle(from, to)} />;
        })}
        {s.doubly && s.elems.slice(1).map((id, i) => {
          // prev pointers: each node back to the one before it, under the next arrows
          const prev = s.elems[i], a = boxes.get(prev)!, b = boxes.get(id)!;
          const key = `${id}<${prev}@${Math.round(a.x)},${Math.round(b.x)}`;
          return <Arrow key={key} seed={key} from={{ x: b.x - 6, y: b.y + b.h * 0.7 }} to={{ x: a.x + a.w + 6, y: a.y + a.h * 0.7 }} delay={settle(prev, id) + 300} />;
        })}
        {s.doubly && n > 1 && s.elems.slice(-1).map((last) => (
          <Placed key={`tail@${last}`} at={boxes.get(last)!}>
            <Handwriting x={(ELEM.list.w * 0.62) / 2} y={ELEM.list.h + 36} text="tail" size={30} delay={settle(last)} />
          </Placed>
        ))}
      </g>
    );
  }

  if (s.kind === "array") {
    const y = at.y + TOP_PAD + ELEM.array.h + 18;
    return (
      <g>
        {title}
        {s.elems.map((_, i) => (
          <Handwriting key={`${s.id}#${i}`} x={at.x + i * ELEM.array.w + ELEM.array.w / 2} y={y} text={String(i)} size={20} muted delay={300} />
        ))}
      </g>
    );
  }

  // stack
  const w = stackWalls(n, at), rand = rng(`${s.id}:walls:${w.bottom}`), top = s.elems[n - 1];
  const topBox = top ? boxes.get(top) : undefined;
  return (
    <g>
      {title}
      <g key={`walls@${w.bottom}`}>
        <Stroke points={[...line({ x: w.l, y: w.top }, { x: w.l, y: w.bottom }, rand), ...line({ x: w.l, y: w.bottom }, { x: w.r, y: w.bottom }, rand).slice(1), ...line({ x: w.r, y: w.bottom }, { x: w.r, y: w.top }, rand).slice(1)]} duration={450} size={3.5} />
      </g>
      {topBox && (
        <g key={`top@${top}`} className="placed" style={{ transform: `translate(${w.l - 74}px, ${topBox.y + topBox.h / 2}px)` }}>
          <Handwriting x={0} y={0} text="top" size={26} anchor="start" delay={settle(top)} />
          <Arrow seed={`top${top}`} from={{ x: 40, y: 0 }} to={{ x: 66, y: 0 }} delay={settle(top) + 200} />
        </g>
      )}
    </g>
  );
}

/** Positions a group; CSS transitions the transform so moved things slide. */
function Placed({ at, children, className }: { at: Point; children: React.ReactNode; className?: string }) {
  return <g className={`placed ${className ?? ""}`} style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>{children}</g>;
}

function ElemView({ item, kind, size }: { item: ElemItem; kind: Kind; size?: Box }) {
  const rand = rng(item.id), h = size?.h ?? ELEM[kind].h, w = kind === "hash" ? entryW(item.label) : size?.w ?? ELEM[kind].w;
  const round = kind === "tree" || kind === "graph" || kind === "heap";
  const shade = item.visited && (round
    ? <circle cx={w / 2} cy={h / 2} r={w / 2 - 3} fill="var(--marker-soft)" className="pop" />
    : <rect x={3} y={3} width={w - 6} height={h - 6} rx={4} fill="var(--marker-soft)" className="pop" />);
  if (kind === "vars") { // name = value; the previous value stays, crossed out
    const nameW = (item.name ?? item.id).length * 15 + 10, prevW = item.prev ? item.prev.length * 15 + 18 : 0;
    return (
      <g>
        <Handwriting x={0} y={h / 2} text={`${item.name ?? item.id} =`} size={30} anchor="start" />
        {item.prev && (
          <g key={`prev:${item.prev}`}>
            <Handwriting x={nameW + 22} y={h / 2} text={item.prev} size={28} anchor="start" muted />
            <Stroke points={line({ x: nameW + 16, y: h / 2 + 2 }, { x: nameW + 22 + prevW - 12, y: h / 2 - 2 }, rng(item.id + item.prev), 0.4)} delay={150} duration={200} size={3} color="var(--pointer)" />
          </g>
        )}
        <Handwriting key={item.label} x={nameW + 22 + prevW} y={h / 2} text={item.label} size={30} anchor="start" delay={item.prev ? 350 : 0} color={item.prev ? "var(--pointer)" : undefined} />
      </g>
    );
  }
  if (kind === "intervals") { // a bar along the number line, its label inside
    return (
      <g>
        {shade}
        <Stroke points={box(0, 0, w, h, rand)} duration={Math.min(700, 200 + w)} size={3} />
        <rect x={2} y={2} width={Math.max(0, w - 4)} height={h - 4} rx={4} fill="var(--marker-soft)" className="pop" style={{ animationDelay: "300ms" }} />
        <Handwriting x={w / 2} y={h / 2} text={item.label} size={22} delay={300} />
      </g>
    );
  }
  if (kind === "chart") return <Curve item={item} w={w} h={h} />;
  if (kind === "grid") { // the table is already ruled: just write the value in (shaded if visited)
    return (
      <g>
        {shade}
        <Handwriting key={item.label} x={w / 2} y={h / 2} text={item.label} size={28} />
      </g>
    );
  }
  if (round) {
    return (
      <g>
        {shade}
        <Stroke points={loop(w / 2, h / 2, w / 2, h / 2, rand)} duration={450} />
        {item.end && <Stroke key="end" points={loop(w / 2, h / 2, w / 2 - 6, h / 2 - 6, rng(item.id + "end"), 1.04)} delay={350} duration={350} size={2.5} />}
        <Handwriting key={item.label} x={w / 2} y={h / 2 + 1} text={item.label} size={30} delay={400} />
      </g>
    );
  }
  if (kind === "list") {
    const sx = w * 0.62;
    return (
      <g>
        {shade}
        <Stroke points={box(0, 0, w, h, rand)} duration={600} />
        <Stroke points={line({ x: sx, y: 2 }, { x: sx, y: h - 2 }, rand)} delay={550} duration={200} />
        <Handwriting key={item.label} x={sx / 2} y={h / 2} text={item.label} size={38} delay={700} />
        <circle cx={sx + (w - sx) / 2} cy={h / 2} r="5" fill="var(--ink)" className="pop" style={{ animationDelay: "950ms" }} />
      </g>
    );
  }
  return (
    <g>
      {shade}
      <Stroke points={box(0, 0, w, h, rand)} duration={kind === "array" ? 350 : 450} />
      <Handwriting key={item.label} x={w / 2} y={h / 2} text={item.label} size={kind === "array" ? 32 : 30} delay={kind === "array" ? 320 : 420} />
    </g>
  );
}

function NullBox({ id }: { id: string }) {
  return (
    <g>
      <Stroke points={box(0, 0, 70, 40, rng(id))} duration={350} size={3} />
      <Handwriting x={35} y={20} text="null" size={26} delay={300} />
    </g>
  );
}

/** A named marker (i, j, curr…) — an arrow pointing at its element plus the name. Slides when retargeted. */
function PointerMark({ name, side, id }: { name: string; side: "below" | "right" | "small"; id: string }) {
  const rand = rng(`ptr:${id}`);
  const [from, to, tx, ty, anchor] = side === "below"
    ? [{ x: 0, y: 34 }, { x: 0, y: 4 }, 0, 50, "middle" as const]
    : side === "small" ? [{ x: 0, y: 20 }, { x: 0, y: 2 }, 5, 14, "start" as const]
    : [{ x: 34, y: 0 }, { x: 4, y: 0 }, 40, 0, "start" as const];
  const [shaft, h1, h2] = arrow(from, to, rand);
  return (
    <g>
      <Stroke points={shaft} duration={220} size={3} color="var(--pointer)" />
      <Stroke points={h1} delay={220} duration={70} size={3} color="var(--pointer)" />
      <Stroke points={h2} delay={290} duration={70} size={3} color="var(--pointer)" />
      <Handwriting x={tx} y={ty} text={name} size={side === "small" ? 18 : 26} anchor={anchor} delay={250} color="var(--pointer)" />
    </g>
  );
}

/** Graph edge: circle edge to circle edge; arrowhead if directed; weight beside the middle; marked = on the path. */
function GraphEdge({ seed, a, b, w, mark, directed, delay }: {
  seed: string; a: Box; b: Box; w?: string; mark?: boolean; directed: boolean; delay: number;
}) {
  const from = towards(a, center(b), a.w / 2 + 3), to = towards(b, center(a), b.w / 2 + (directed ? 6 : 3));
  const rand = rng(seed), mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const nx = -(to.y - from.y) / len, ny = (to.x - from.x) / len; // weight sits off to one side of the line
  const side = ny > 0 ? -1 : 1;
  const [shaft, h1, h2] = directed ? arrow(from, to, rand) : [line(from, to, rand, 1), [], []];
  return (
    <g>
      {mark && <Stroke points={line(from, to, rng(seed + "m"), 0.6)} delay={delay} duration={420} size={11} color="var(--marker)" />}
      <Stroke points={shaft} delay={delay} duration={340} size={3} />
      {directed && <Stroke points={h1} delay={delay + 340} duration={80} size={3} />}
      {directed && <Stroke points={h2} delay={delay + 420} duration={80} size={3} />}
      {w !== undefined && <Handwriting x={mid.x + nx * 16 * side} y={mid.y + ny * 16 * side} text={w} size={24} delay={delay + 300} color="var(--pointer)" />}
    </g>
  );
}

function Arrow({ seed, from, to, delay }: { seed: string; from: Point; to: Point; delay: number }) {
  const [shaft, h1, h2] = arrow(from, to, rng(seed));
  return (
    <g>
      <Stroke points={shaft} delay={delay} duration={380} size={3.5} />
      <Stroke points={h1} delay={delay + 380} duration={90} size={3.5} />
      <Stroke points={h2} delay={delay + 470} duration={90} size={3.5} />
    </g>
  );
}

const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
/** Point at distance r from a box's centre towards p (circle edge for tree nodes). */
function towards(b: Box, p: Point, r: number): Point {
  const c = center(b), dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy) || 1;
  return { x: c.x + (dx / d) * r, y: c.y + (dy / d) * r };
}
/** Where the line from a box's center toward `p` leaves the box (plus a small gap). */
function edgePoint(b: Box, p: Point): Point {
  const c = center(b), dx = p.x - c.x, dy = p.y - c.y;
  const s = Math.min(dx ? (b.w / 2 + 6) / Math.abs(dx) : Infinity, dy ? (b.h / 2 + 6) / Math.abs(dy) : Infinity);
  return { x: c.x + dx * s, y: c.y + dy * s };
}

function Handwriting({ x, y, text, size, delay = 0, anchor = "middle", muted, color, className = "" }: {
  x: number; y: number; text: string; size: number; delay?: number; anchor?: "start" | "middle" | "end"; muted?: boolean; color?: string; className?: string;
}) {
  const fill = color ?? (muted ? "#8a8478" : "var(--ink)");
  // your handwriting (render/hand.ts), drawn stroke by stroke; code panels keep the font so code stays readable
  const w = useMemo(() => (className.includes("code") ? null : write(text, x, y, size, anchor, rng(`hand:${text}:${x}:${y}`))),
    [text, x, y, size, anchor, className]);
  if (!w) {
    return (
      <text x={x} y={y} fontSize={size} textAnchor={anchor} dominantBaseline="central" className={`hand write-in ${muted ? "muted" : ""} ${className}`}
        style={{ animationDelay: `${delay}ms`, animationDuration: `${200 + text.length * 45}ms`, ...(color ? { fill: color } : {}) }}>
        {text}
      </text>
    );
  }
  // the whole word takes as long as it used to; each stroke gets its share by length, written in order
  const total = 200 + text.length * 45;
  const lens = w.strokes.map((st) => st.reduce((n, p, i) => (i ? n + Math.hypot(p.x - st[i - 1].x, p.y - st[i - 1].y) : 0), 0) + 4);
  const sum = lens.reduce((a, b) => a + b, 0) || 1;
  let t = delay;
  const pen = Math.max(1.6, size * 0.085);
  return (
    <g className={className}>
      {w.strokes.map((st, i) => {
        const d = Math.max(30, (lens[i] / sum) * total), at = t;
        t += d;
        return <Stroke key={i} points={st} delay={at} duration={d} size={pen} color={fill} />;
      })}
      {w.fallback.map((f, i) => (
        <text key={`f${i}`} x={f.x} y={f.y} fontSize={f.size} dominantBaseline="central" className="hand" style={{ fill }}>{f.c}</text>
      ))}
    </g>
  );
}

export type { Item };

/** Growth curves for the chart kit. Same scale for all, so they compare: n runs 0..CHART.n, time 0..CHART.yMax. */
const GROWTH: Record<string, (n: number) => number> = {
  "1": () => 1, "log n": (n) => Math.log2(Math.max(n, 1)), "sqrt n": (n) => Math.sqrt(n), n: (n) => n,
  "n log n": (n) => n * Math.log2(Math.max(n, 1)), "n^2": (n) => n * n, "n^3": (n) => n ** 3, "2^n": (n) => 2 ** n,
  "n!": (n) => { let f = 1; for (let k = 2; k <= Math.round(n); k++) f *= k; return n < 1 ? 1 : f * (n - Math.floor(n) + 1); },
};
export function growthKey(label: string) {
  const t = label.toLowerCase().replace(/^o\s*\(?|\)$/g, "").replace(/²/g, "^2").replace(/³/g, "^3").replace(/√\s*n/g, "sqrt n")
    .replace(/\s*\*\s*/g, " ").replace(/\s+/g, " ").replace(/nlogn/, "n log n").replace(/logn/, "log n").trim();
  return GROWTH[t] ? t : null;
}

const PRETTY: Record<string, string> = { "n^2": "n²", "n^3": "n³", "2^n": "2ⁿ", "sqrt n": "√n" };

function Curve({ item, w, h }: { item: ElemItem; w: number; h: number }) {
  const key = growthKey(item.label), f = key ? GROWTH[key] : null;
  if (!f) return <Handwriting x={w / 2} y={h / 2} text={`? ${item.label}`} size={22} muted />;
  const pts: Point[] = [];
  for (let k = 0; k <= 80; k++) {
    const n = (k / 80) * CHART.n, y = f(n);
    if (y > CHART.yMax) { // stop where it leaves the top of the chart
      pts.push({ x: (n / CHART.n) * w, y: 0 });
      break;
    }
    pts.push({ x: (n / CHART.n) * w, y: h - (y / CHART.yMax) * h });
  }
  const end = pts[pts.length - 1], wob = rng(item.id);
  // labels: pretty superscripts; steep curves that leave the top get their label to the LEFT of the exit (so 2ⁿ and
  // n² don't collide), and the flat "1" writes under its line (so it doesn't sit on log n)
  const text = PRETTY[key!] ?? item.label, steep = key === "2^n" || key === "n!" || key === "n^3";
  const lx = steep ? end.x - 6 : Math.min(end.x + 8, w + 4), ly = key === "1" ? end.y + 14 : Math.max(end.y - 12, 10);
  const drawn = pts.map((p) => ({ x: p.x + (wob() - 0.5) * 1.5, y: p.y + (wob() - 0.5) * 1.5 }));
  return (
    <g>
      <Stroke points={drawn} duration={900} size={3.5} color={item.visited ? "var(--pointer)" : undefined} />
      <Handwriting x={lx} y={ly} text={text} size={24} anchor={steep ? "end" : "start"} delay={850} />
    </g>
  );
}
