/**
 * Handwriting capture (H2): open /?glyphs on the iPad and write each character a few times with the Pencil.
 * Every sample is kept as its raw strokes (points + pressure) in one box's coordinates, so H3 can redraw it
 * stroke by stroke and pick a different sample each time. Saves to lessons/glyphs.json through the backend
 * (proxied by Vite, so the iPad only needs the dev server's address), and to localStorage as a backup.
 */
import { useEffect, useRef, useState } from "react";
import { inkPath } from "../render/Ink";

/** One writing box: x 0..100, y 0..140. Guides: cap height, x-height, baseline, descender. */
export const BOX = { w: 100, h: 140, cap: 30, x: 62, base: 105, desc: 130 };
export type Pt = [number, number, number]; // x, y, pressure
export type Sample = Pt[][]; // strokes
export interface GlyphFile { version: 1; box: typeof BOX; glyphs: Record<string, Sample[]> }

const sets: [string, number][] = [
  ["0123456789", 7],
  ["abcdefghijklmnopqrstuvwxyz", 5],
  ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", 4],
  [".,:;!?'\"()[]{}+-=<>/*_#%&|→", 3],
];
export const CHARS = sets.flatMap(([cs, n]) => [...cs].map((c) => ({ c, want: n })));
const KEY = "mytutor.glyphs";

const empty = (): GlyphFile => ({ version: 1, box: BOX, glyphs: {} });

export function Capture() {
  const [file, setFile] = useState<GlyphFile>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) ?? "") as GlyphFile; } catch { return empty(); }
  });
  const [i, setI] = useState(() => Math.max(0, CHARS.findIndex(({ c, want }) => (file.glyphs[c]?.length ?? 0) < want)));
  const [strokes, setStrokes] = useState<Sample>([]);
  const [saved, setSaved] = useState<"saved" | "saving" | "offline">("saved");
  const [grid, setGrid] = useState(false);
  const cur = useRef<Pt[] | null>(null);
  const [live, setLive] = useState<Pt[] | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const penSeen = useRef(false);

  // merge what the server already has (e.g. written on another device) with this device's copy
  useEffect(() => {
    fetch("/glyphs").then((r) => r.json()).then((srv: GlyphFile) => {
      setFile((mine) => {
        const g = { ...srv.glyphs };
        for (const [c, ss] of Object.entries(mine.glyphs)) if ((ss?.length ?? 0) > (g[c]?.length ?? 0)) g[c] = ss;
        return { ...empty(), glyphs: g };
      });
    }).catch(() => setSaved("offline"));
  }, []);

  function persist(next: GlyphFile) {
    setFile(next);
    localStorage.setItem(KEY, JSON.stringify(next));
    setSaved("saving");
    fetch("/glyphs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) })
      .then((r) => setSaved(r.ok ? "saved" : "offline")).catch(() => setSaved("offline"));
  }

  const { c, want } = CHARS[i];
  const have = file.glyphs[c] ?? [];
  const total = CHARS.reduce((n, x) => n + x.want, 0);
  const done = CHARS.reduce((n, x) => n + Math.min(x.want, file.glyphs[x.c]?.length ?? 0), 0);

  function keep() {
    if (!strokes.length) return;
    const next = { ...file, glyphs: { ...file.glyphs, [c]: [...have, strokes] } };
    setStrokes([]);
    persist(next);
    if (have.length + 1 >= want) setI(Math.min(CHARS.length - 1, i + 1)); // this character is done: next one
  }
  function drop(k: number) {
    persist({ ...file, glyphs: { ...file.glyphs, [c]: have.filter((_, j) => j !== k) } });
  }

  const at = (e: React.PointerEvent): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round((e.pressure || 0.5) * 100) / 100];
  };
  // palm rejection: once the Pencil has been used, fingers don't draw
  const ignore = (e: React.PointerEvent) => { if (e.pointerType === "pen") penSeen.current = true; return penSeen.current && e.pointerType === "touch"; };
  const down = (e: React.PointerEvent) => {
    if (ignore(e)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    cur.current = [at(e)];
    setLive(cur.current);
  };
  const move = (e: React.PointerEvent) => {
    if (!cur.current || ignore(e)) return;
    const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of evs) cur.current.push(at({ clientX: ev.clientX, clientY: ev.clientY, pressure: ev.pressure } as React.PointerEvent));
    setLive([...cur.current]);
  };
  const up = () => {
    if (cur.current && cur.current.length) {
      const s = cur.current.length === 1 ? [cur.current[0], [cur.current[0][0] + 0.4, cur.current[0][1] + 0.4, cur.current[0][2]] as Pt] : cur.current; // a dot
      setStrokes((ss) => [...ss, s]);
    }
    cur.current = null;
    setLive(null);
  };

  return (
    <div className="cap">
      <header className="cap-top">
        <b>Handwriting</b>
        <span className="cap-progress"><i style={{ width: `${(done / total) * 100}%` }} /></span>
        <span>{done}/{total}</span>
        <span className={`cap-save ${saved}`}>{saved === "saved" ? "saved" : saved === "saving" ? "saving…" : "not saved to server"}</span>
        <button onClick={() => setGrid(!grid)}>{grid ? "Back" : "All characters"}</button>
      </header>

      {grid ? (
        <div className="cap-grid">
          {CHARS.map((x, k) => {
            const n = file.glyphs[x.c]?.length ?? 0;
            return (
              <button key={x.c} className={n >= x.want ? "full" : n ? "some" : ""} onClick={() => { setI(k); setGrid(false); setStrokes([]); }}>
                <span>{x.c}</span><small>{n}/{x.want}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="cap-main">
          <div className="cap-side">
            <div className="cap-char">{c}</div>
            <div className="cap-count">{have.length} of {want}{have.length >= want ? " ✓ (extra ones are welcome)" : ""}</div>
            <div className="cap-hint">{hint(c)}</div>
            <div className="cap-nav">
              <button onClick={() => { setI(Math.max(0, i - 1)); setStrokes([]); }}>‹ Prev</button>
              <button onClick={() => { setI(Math.min(CHARS.length - 1, i + 1)); setStrokes([]); }}>Skip ›</button>
            </div>
          </div>

          <div className="cap-write">
            <svg ref={svg} viewBox={`0 0 ${BOX.w} ${BOX.h}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <line x1="0" x2={BOX.w} y1={BOX.cap} y2={BOX.cap} className="g-cap" />
              <line x1="0" x2={BOX.w} y1={BOX.x} y2={BOX.x} className="g-x" />
              <line x1="0" x2={BOX.w} y1={BOX.base} y2={BOX.base} className="g-base" />
              <line x1="0" x2={BOX.w} y1={BOX.desc} y2={BOX.desc} className="g-desc" />
              <text x="1.5" y={BOX.cap - 1.5} className="g-label">capitals, digits, tall letters (b d h k l t)</text>
              <text x="1.5" y={BOX.x - 1.5} className="g-label">small letters (a c e m o…)</text>
              <text x="1.5" y={BOX.base - 1.5} className="g-label">baseline: everything sits here</text>
              <text x="1.5" y={BOX.desc - 1.5} className="g-label">tails (g j p q y)</text>
              {strokes.map((s, k) => <path key={k} d={glyphPath(s)} />)}
              {live && <path d={glyphPath(live, false)} />}
            </svg>
            <div className="cap-actions">
              <button onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length}>Undo</button>
              <button onClick={() => setStrokes([])} disabled={!strokes.length}>Clear</button>
              <button className="cap-keep" onClick={keep} disabled={!strokes.length}>Keep →</button>
            </div>
          </div>

          <div className="cap-samples">
            {have.map((s, k) => (
              <button key={k} title="Tap to delete" onClick={() => drop(k)}>
                <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`}>
                  <line x1="0" x2={BOX.w} y1={BOX.base} y2={BOX.base} className="g-base" />
                  {s.map((st, j) => <path key={j} d={glyphPath(st)} />)}
                </svg>
              </button>
            ))}
            {have.length > 0 && <small>tap one to delete it</small>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Pen-like outline for a stroke in box units (thinner than the board ink: these get scaled up). */
export function glyphPath(pts: Pt[], last = true) {
  return inkPath(pts, last, 4.2);
}

function hint(c: string) {
  if (/[a-z]/.test(c)) return /[bdfhklt]/.test(c) ? "tall letter: reach the top line" : /[gjpqy]/.test(c) ? "drop below the baseline" : "between the middle line and the baseline";
  if (/[A-Z0-9]/.test(c)) return "from the top line to the baseline";
  return "write it the size you would next to letters";
}
