/**
 * Draw before speaking: while the student is still talking, the topic dictionary recognises the question
 * ("...how stacks work") and the board starts drawing the topic's opening shape (title + empty structure),
 * long before the model's first beat arrives. The model is told what's already there and to reuse its ids.
 * If the model still opens its own structure of that kind under another id, its ops are redirected onto ours.
 */
import type { Op, Kind } from "../scene/types";
import type { Beat } from "./types";
import type { Topic } from "./topics";

export class Predraw {
  topic: Topic | null = null;
  private alias = new Map<string, string>(); // model's struct id -> our pre-drawn one
  private claimed = false;

  /** The pre-drawn structure, if the opening has one (title-only topics have none). */
  private get struct(): { id: string; kind: Kind } | null {
    const n = this.topic?.opening.find((o): o is Extract<Op, { op: "new" }> => o.op === "new");
    return n ? { id: n.id, kind: n.kind } : null;
  }

  set(topic: Topic | null) {
    this.topic = topic;
    this.alias.clear();
    this.claimed = false;
  }

  /** For the model's prompt: what's on the board and how to build on it. */
  note(): string {
    if (!this.topic) return "";
    const s = this.struct;
    return `The board already shows the title "${this.topic.name}" (id "title")` +
      (s ? ` and an empty ${s.kind} with id "${s.id}". Don't create them again: start by adding into "${s.id}".` : ". Don't write the title again.");
  }

  /** Rewrites one of the model's beats so it builds on what's pre-drawn instead of duplicating it. */
  fix(beat: Beat): Beat {
    if (!this.topic) return beat;
    const s = this.struct;
    const out: Beat = [];
    for (const part of beat) {
      if (typeof part === "string") { out.push(part); continue; }
      const op = part as Op;
      if (op.op === "write" && (op.at === "title" || op.id === "title")) continue; // title is already up
      if (op.op === "new" && s && op.kind === s.kind) {
        if (op.id === s.id) continue;
        if (!this.claimed) { this.alias.set(op.id, s.id); this.claimed = true; continue; }
      }
      out.push(this.rename(op));
    }
    return out;
  }

  private rename(op: Op): Op {
    if (!this.alias.size) return op;
    const o = { ...op } as Record<string, unknown>;
    for (const k of ["in", "target", "from", "to", "parent"]) {
      const v = o[k];
      if (typeof v !== "string") continue;
      if (this.alias.has(v)) o[k] = this.alias.get(v);
      const [head, rest] = v.split(":"); // "S:null"-style targets name the structure before the colon
      if (rest !== undefined && this.alias.has(head)) o[k] = `${this.alias.get(head)}:${rest}`;
    }
    return o as Op;
  }
}
