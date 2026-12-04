/**
 * The student's own ink: a transparent layer over the board, in the board's coordinates (so a sketch stays
 * on the thing it was drawn next to). Pen draws blue freehand strokes; the eraser removes whole strokes it touches.
 * With no tool picked the layer ignores the pointer and the board behaves as before.
 */
import { useRef, useState } from "react";
import { getStroke } from "perfect-freehand";

export type Tool = "pen" | "eraser" | null;
export type InkStroke = { id: number; pts: [number, number, number][] }; // x, y, pressure

const ERASE_R = 16;
let nextId = 1;

export function Ink({ size, tool, strokes, onChange, onStart, fading }: {
  fading?: boolean; // the tutor is wiping it
  size: { w: number; h: number };
  tool: Tool;
  strokes: InkStroke[];
  onChange: (s: InkStroke[]) => void;
  onStart?: () => void; // pen or eraser touched the board
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<InkStroke | null>(null);
  const cur = useRef<InkStroke | null>(null);
  const all = useRef(strokes);
  all.current = strokes;

  const at = (e: React.PointerEvent): [number, number, number] => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y, e.pressure || 0.5];
  };

  const erase = (x: number, y: number) => {
    const left = all.current.filter((s) => !s.pts.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < ERASE_R ** 2));
    if (left.length !== all.current.length) { all.current = left; onChange(left); }
  };

  function down(e: React.PointerEvent) {
    if (!tool) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onStart?.();
    const p = at(e);
    if (tool === "eraser") return erase(p[0], p[1]);
    cur.current = { id: nextId++, pts: [p] };
    setLive(cur.current);
  }

  function move(e: React.PointerEvent) {
    if (!tool || !(e.buttons & 1)) return;
    const p = at(e);
    if (tool === "eraser") return erase(p[0], p[1]);
    if (!cur.current) return;
    cur.current = { ...cur.current, pts: [...cur.current.pts, p] };
    setLive(cur.current);
  }

  function up() {
    if (cur.current && cur.current.pts.length > 1) onChange([...all.current, cur.current]);
    cur.current = null;
    setLive(null);
  }

  return (
    <svg ref={svg} className={`ink ${tool ? `ink-${tool}` : ""} ${fading ? "ink-fade" : ""}`} viewBox={`0 0 ${size.w} ${size.h}`}
      preserveAspectRatio="xMidYMid meet" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {strokes.map((s) => <path key={s.id} d={inkPath(s.pts)} />)}
      {live && <path d={inkPath(live.pts, false)} />}
    </svg>
  );
}

export function inkPath(pts: [number, number, number][], last = true, size = 7): string {
  const o = getStroke(pts, { size, thinning: 0.5, smoothing: 0.5, streamline: 0.5, simulatePressure: pts.every((p) => p[2] === 0.5), last });
  if (o.length < 3) return "";
  return `M${o.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`;
}
