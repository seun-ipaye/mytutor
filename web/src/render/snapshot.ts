/**
 * The board as the model sees it: the tutor's drawing with the student's blue ink on top, flattened to a PNG.
 * Both SVGs share the board's viewBox, so they're drawn onto one canvas at the same size. The page's stylesheet
 * isn't available inside an <img>, so the colours and the handwriting font are written into the copy.
 */
const STYLE = `
  .hand { font-family: "Caveat", "Comic Sans MS", cursive; font-weight: 500; fill: #1e2a44; }
  .write-in { clip-path: none; } .pop { transform: none; } .erasing { display: none; }
  .ink path { fill: #2f6fd6; }`;
const VARS = ["--paper", "--grid", "--ink", "--marker", "--pointer", "--marker-soft"];
const MAX_W = 1200; // plenty for the model, and keeps the upload small

function serialize(svg: SVGSVGElement, w: number, h: number): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const root = getComputedStyle(document.documentElement);
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(w));
  copy.setAttribute("height", String(h));
  copy.setAttribute("style", VARS.map((v) => `${v}:${root.getPropertyValue(v).trim()}`).join(";"));
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = STYLE;
  copy.prepend(style);
  return new XMLSerializer().serializeToString(copy);
}

function load(svgText: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
  });
}

/** PNG data URL of the board plus ink, or null if there's nothing to snapshot. */
export async function snapshot(board: SVGSVGElement | null, ink: SVGSVGElement | null): Promise<string | null> {
  if (!board) return null;
  const vb = board.viewBox.baseVal;
  const scale = Math.min(1, MAX_W / vb.width);
  const w = Math.round(vb.width * scale), h = Math.round(vb.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f6f2e8";
  ctx.fillRect(0, 0, w, h);
  // copy both right now (synchronously), before the caller's next render can change the board
  const layers = [board, ink].filter((x): x is SVGSVGElement => !!x).map((svg) => serialize(svg, w, h));
  for (const text of layers) ctx.drawImage(await load(text), 0, 0, w, h);
  return canvas.toDataURL("image/png");
}
