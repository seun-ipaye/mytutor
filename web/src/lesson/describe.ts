import type { ElemItem, Item, Scene } from "../scene/types";

/** Plain-text board snapshot for the model, so an interruption answer can build on what's drawn. */
export function describeScene(scene: Scene): string {
  const live = scene.items.filter((i) => !i.erasing);
  const elem = new Map(live.filter((i): i is ElemItem => i.kind === "elem").map((e) => [e.id, e]));
  const out: string[] = [];

  for (const s of scene.structs) {
    const shape = s.kind === "hash" ? ` with ${s.buckets} buckets (ids ${s.id}:b0..)` : s.kind === "grid" ? ` ${s.rows}x${s.cols} (cell ids ${s.id}[r][c])` : "";
    const head = `${s.directed ? "directed " : ""}${s.kind} "${s.id}"${shape}${s.title ? ` titled "${s.title}"` : ""}`;
    if (s.kind === "code") {
      out.push(`${head}: ${(s.lines ?? []).map((l, i) => `L${i + 1}: ${l}`).join(" | ")}${s.cursor ? ` (cursor on L${s.cursor})` : ""}`);
      continue;
    }
    const parts = s.elems.map((id) => {
      const e = elem.get(id);
      const rel = s.kind === "tree" && e?.parent ? ` <${e.side ?? "child"} of ${e.parent}>` : "";
      const where = s.kind === "hash" ? ` <bucket ${e?.bucket ?? 0}>` : "";
      return `${id}=${e?.label ?? "?"}${rel}${where}${e?.visited ? " [visited]" : ""}`;
    });
    const order = s.kind === "stack" ? " (bottom -> top)" : s.kind === "list" ? " (head -> tail, ends in null)" : s.kind === "queue" ? " (front -> back)" : "";
    out.push(`${head}${order}: ${parts.join(", ") || "(empty)"}`);
    if (s.kind === "graph") {
      const es = live.filter((i) => i.kind === "edge" && i.struct === s.id)
        .map((e) => e.kind === "edge" && `${e.id}: ${e.from}${s.directed ? "->" : "--"}${e.to}${e.w ? ` (w ${e.w})` : ""}${e.mark ? " [marked]" : ""}`);
      out.push(`  edges: ${es.join(", ") || "(none)"}`);
    }
  }

  const by = (k: Item["kind"]) => live.filter((i) => i.kind === k);
  const pointers = by("pointer").map((p) => p.kind === "pointer" && `${p.id}->${p.target}`).filter(Boolean);
  if (pointers.length) out.push(`pointers: ${pointers.join(", ")}`);
  const marks = by("highlight").map((h) => h.kind === "highlight" && `${h.id} circles ${h.target}`).filter(Boolean);
  if (marks.length) out.push(`highlights: ${marks.join(", ")}`);
  const labels = by("label").map((l) => l.kind === "label" && `${l.id} on ${l.target}: "${l.text}"`).filter(Boolean);
  if (labels.length) out.push(`labels: ${labels.join(", ")}`);
  const links = by("arrow").map((a) => a.kind === "arrow" && `${a.id}: ${a.from}->${a.to}`).filter(Boolean);
  if (links.length) out.push(`extra arrows: ${links.join(", ")}`);
  const text = by("text").map((t) => t.kind === "text" && `${t.id} (${t.at}): "${t.text}"`).filter(Boolean);
  if (text.length) out.push(`writing: ${text.join(", ")}`);
  return out.join("\n");
}
