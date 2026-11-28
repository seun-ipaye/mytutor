/**
 * Latency stopwatch: how long after you stop talking (or press Send) does each thing happen?
 * One line per turn in the console; averages on window.mytutorTimings and in the ?dev readout.
 * Use it before/after each latency commit with the same few questions (5+ runs: model timing varies).
 */
export type Mark = "transcript" | "beat" | "ink" | "sound" | "answer";
export const MARKS: Mark[] = ["transcript", "beat", "ink", "sound", "answer"];
const LABEL: Record<Mark, string> = { transcript: "text", beat: "beat", ink: "ink", sound: "sound", answer: "answer" };

/** kind: a fresh lesson ("ask") or a question mid-lesson ("interrupt") — they behave very differently, so never mix them. */
export interface Turn { input: "voice" | "typed"; kind: "ask" | "interrupt"; question: string; at: Partial<Record<Mark, number>> }

let t0 = 0;
let turn: Turn | null = null;
const history: Turn[] = [];
const listeners = new Set<() => void>();

/** Call the moment the student lets go of the mic (voice) or presses Send (typed). */
export function startTurn(input: Turn["input"]) {
  if (turn) finish(); // the previous turn never reached an answer: keep what it had
  t0 = performance.now();
  turn = { input, kind: "ask", question: "", at: {} };
}

/** Called when the question is sent: what it was, and whether it started a lesson or interrupted one. */
export function setQuestion(q: string, kind: Turn["kind"]) {
  if (!turn) return;
  turn.question = q;
  turn.kind = kind;
}

/** Records the first time `m` happens in this turn; later ones are ignored. */
export function mark(m: Mark) {
  if (!turn || turn.at[m] !== undefined) return;
  turn.at[m] = Math.round(performance.now() - t0);
  if (m === "answer") finish();
}

/** Like mark(), but only once `after` has happened — e.g. ink from the model's beats, not from the old lesson's
 * drawings that are still finishing when you interrupt. */
export function markAfter(m: Mark, after: Mark) {
  if (turn?.at[after] !== undefined) mark(m);
}

/** The turn was abandoned (said nothing, new topic, demo). */
export function cancelTurn() {
  turn = null;
}

function finish() {
  if (!turn) return;
  const t = turn;
  turn = null;
  history.push(t);
  const parts = MARKS.filter((m) => t.at[m] !== undefined).map((m) => `${LABEL[m]} ${(t.at[m]! / 1000).toFixed(2)}s`);
  console.log(`%c[timing] ${t.kind} (${t.input}) ${JSON.stringify(t.question.slice(0, 50))}  ${parts.join(" · ")}`, "color:#2a6");
  listeners.forEach((fn) => fn());
}

/** Average ms per mark over the recorded turns (optionally only one kind). */
export function averages(kind?: Turn["kind"]): Partial<Record<Mark, number>> & { n: number } {
  const turns = history.filter((t) => !kind || t.kind === kind);
  const out: Partial<Record<Mark, number>> & { n: number } = { n: turns.length };
  for (const m of MARKS) {
    const v = turns.map((t) => t.at[m]).filter((x): x is number => x !== undefined);
    if (v.length) out[m] = Math.round(v.reduce((a, b) => a + b, 0) / v.length);
  }
  return out;
}

export function onTimings(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function resetTimings() {
  history.length = 0;
  listeners.forEach((fn) => fn());
}

Object.assign(window, { mytutorTimings: { history, averages, reset: resetTimings } });
