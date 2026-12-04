import { drawDuration } from "../scene/reducer";
import type { AnyOp as Op } from "../scene/types";
import { prepare, speak, type Speech } from "../voice";
import { compile, type Beat, type CompiledBeat } from "./types";

export type Status = "idle" | "waiting" | "playing" | "paused" | "done";

/** Where we are in the lesson. Commit 8 hands this to the model when you interrupt. */
export interface Playhead {
  status: Status;
  beat: number;
  total: number;
  char: number; // how far into the current beat's text we've spoken
  text: string; // current beat text, for captions
}

/**
 * Plays beats: speaks each one and fires its ops when speech reaches them.
 * Beats can be loaded up front (scripted) or pushed as they stream in from the model.
 * Ops are queued so drawings never overlap; the next beat waits for drawing to finish.
 */
export class LessonPlayer {
  private beats: CompiledBeat[] = [];
  private streamDone = true;
  private beat = 0;
  private char = 0;
  private fired = new Set<number>(); // cue indexes fired in the current beat
  private status: Status = "idle";
  private speech: Speech | null = null;
  private busyUntil = 0;
  private gen = 0; // bumps on pause/restart so stale speech callbacks die
  private epoch = 0; // bumps only on restart/load — queued drawings survive a pause
  private held: CompiledBeat[] | null = null; // the rest of the lesson, parked during an interruption
  private asked = new WeakSet<CompiledBeat>(); // question beats that already stopped for an answer
  private sortSteps = new WeakSet<CompiledBeat>(); // beats inserted by the sorting engine (can be silenced)
  private holding = false; // the student is talking: beats that arrive wait until they're done

  constructor(
    private onOp: (op: Op) => void,
    private onReset: () => void,
    private onPlayhead: (p: Playhead) => void,
    private onSpeak: (text: string) => void = () => {}, // a beat's voice actually started (for latency timing)
  ) {
    this.emit();
  }

  /** Replace the lesson. streaming=true means more beats will arrive via push(). keepBoard: don't wipe what's drawn
   * (the pre-drawn opening for this question is already on it). */
  load(script: Beat[], streaming = false, keepBoard = false) {
    this.halt();
    this.beats = script.map(compile);
    this.streamDone = !streaming;
    this.reset(keepBoard);
  }

  push(beat: Beat) {
    this.pushCompiled(compile(beat));
  }

  private pushCompiled(beat: CompiledBeat) {
    this.beats.push(beat);
    const i = this.beats.length - 1;
    if (i === this.beat + 1) prepare(this.beats[i].text).catch(() => {});
    if (this.status === "waiting" && !this.holding) {
      this.status = "playing";
      this.speakFrom(this.beat, this.char);
    } else this.emit();
  }

  /** The student started talking: nothing new starts (no drawing, no voice) until release(). */
  hold() {
    this.holding = true;
  }

  /** The student finished talking: if beats arrived meanwhile, start them now. */
  release() {
    this.holding = false;
    if (this.status === "waiting" && this.beats[this.beat]) {
      this.status = "playing";
      this.speakFrom(this.beat, this.char);
    }
  }

  /** The stream has ended — no more beats coming. */
  finish() {
    if (this.held) this.resume(); // an answer ended without a decision: carry on with the lesson
    this.streamDone = true;
    if (this.status === "waiting") {
      this.status = this.beats.length ? "done" : "idle";
      this.emit();
    }
  }

  get state(): Status {
    return this.status;
  }

  get hasLesson() {
    return this.beats.length > 0;
  }

  /** Every drawing op that hasn't fired yet: the rest of this beat, later beats, and any parked lesson. */
  upcomingOps(): Op[] {
    const cur = this.beats[this.beat];
    const rest = cur ? cur.cues.filter((_, i) => !this.fired.has(i)).map((c) => c.op) : [];
    const later = [...this.beats.slice(this.beat + 1), ...(this.held ?? [])].flatMap((b) => b.cues.map((c) => c.op));
    return [...rest, ...later];
  }

  /** What's been said so far and what was coming next — context for the model when interrupted. */
  transcript(): { said: string; upcoming: string } {
    const cur = this.beats[this.beat];
    const said = [...this.beats.slice(0, this.beat).map((b) => b.text), cur ? cur.text.slice(0, this.char) : ""].join(" ").trim();
    const upcoming = [cur ? cur.text.slice(this.char) : "", ...(this.held ?? this.beats.slice(this.beat + 1)).map((b) => b.text)].join(" ").trim();
    return { said, upcoming };
  }

  /**
   * Stop mid-sentence for a question. The current beat is cut at the start of the current word: the spoken part stays,
   * the unspoken rest (+ its unfired drawings) and all later beats are parked. Answer beats then arrive via push();
   * resume() brings the parked lesson back (with a spoken bridge), dropHeld() discards it for a new direction.
   */
  interrupt(filler?: string) {
    if (!this.beats.length) return;
    this.gen++; // kill the current speech, but let already-queued drawings finish
    this.speech?.stop();
    const b = Math.min(this.beat, this.beats.length - 1), cur = this.beats[b];
    let rest: CompiledBeat | null = null;
    const char = this.status === "done" ? cur.text.length : Math.min(this.char, cur.text.length);
    const cut = wordStart(cur.text, char);
    const firedCues = cur.cues.filter((_, i) => this.fired.has(i));
    const leftCues = cur.cues.filter((_, i) => !this.fired.has(i)).map((c) => ({ at: Math.max(0, c.at - cut), op: c.op }));
    if (cur.text.slice(cut).trim() || leftCues.length) rest = { text: cur.text.slice(cut), cues: leftCues };
    this.beats[b] = { text: cur.text.slice(0, cut), cues: firedCues.map((c) => ({ ...c, at: Math.min(c.at, cut) })) };
    this.fired = new Set(this.beats[b].cues.map((_, i) => i));

    // if we were already parked from an earlier interruption, keep that lesson parked behind this one
    const parkedLater = this.held ?? this.beats.slice(b + 1);
    this.held = [...(rest ? [rest] : []), ...parkedLater];
    this.beats = this.beats.slice(0, b + 1);
    this.streamDone = false;
    this.beat = b;
    this.char = this.beats[b].text.length;
    this.status = "waiting";
    if (filler) this.pushCompiled({ text: filler, cues: [] }); // instant acknowledgement while the model thinks
    else this.emit();
  }

  /** Bring the parked lesson back after an answer, led in by a short spoken bridge. */
  resume(bridge?: string, afterAnswer = false) {
    if (!this.held) return;
    const held = this.held;
    this.held = null;
    // after the student answered a question, the lesson's next beat sometimes still assumes an answer
    // ("Right, the five, because..."): the reply already covered it, so drop that opening sentence
    if (afterAnswer && held[0]) {
      const m = held[0].text.match(/^\s*(right|exactly|yes|yep|yeah|correct|that's right|that's it|good|nice|perfect)\b[^.!?]*[.!?]\s*/i);
      if (m) {
        const cut = m[0].length;
        held[0] = { text: held[0].text.slice(cut), cues: held[0].cues.map((c) => ({ ...c, at: Math.max(0, c.at - cut) })) };
      }
    }
    if (bridge?.trim()) {
      const b = bridge.trim() + " ";
      if (held[0]) held[0] = { text: b + held[0].text.trimStart(), cues: held[0].cues.map((c) => ({ ...c, at: c.at + b.length })) };
      else held.push({ text: b, cues: [] });
    }
    held.forEach((b) => this.pushCompiled(b));
  }

  /** Hand over the parked lesson (to keep for later while a different topic is taught). */
  takeHeld(): CompiledBeat[] | null {
    const h = this.held;
    this.held = null;
    return h;
  }

  /** After the current lesson has finished, carry on with a lesson parked earlier, led in by a spoken bridge. */
  continueWith(held: CompiledBeat[], bridge?: string) {
    this.halt();
    this.beats = this.beats.slice(0, this.beat);
    Object.assign(this, { char: 0, busyUntil: 0, status: "waiting" as Status, streamDone: false });
    this.fired.clear();
    this.held = held;
    this.resume(bridge);
    this.finish();
  }

  /** Play these beats right after the current one (the sorting engine's steps), before the rest of the lesson. */
  insertNext(beats: Beat[], sort = false) {
    const at = this.beat + 1, compiled = beats.map(compile);
    if (sort) compiled.forEach((b) => this.sortSteps.add(b));
    this.beats.splice(at, 0, ...compiled);
    if (this.beats[at]) prepare(this.beats[at].text).catch(() => {});
    this.emit();
  }

  /** Is a sort playing right now, or still to come? */
  get sorting() {
    return this.beats.slice(this.beat).some((b) => this.sortSteps.has(b));
  }

  /** "Don't talk, just show it": the sort's steps lose their narration and play as animation only. */
  silenceSorts() {
    for (let i = this.beat; i < this.beats.length; i++) {
      const b = this.beats[i];
      if (!this.sortSteps.has(b)) continue;
      const quiet = { text: "", cues: b.cues.map((c) => ({ at: 0, op: c.op })) };
      this.sortSteps.add(quiet);
      if (i === this.beat) { // mid-step: keep what already fired, the rest fires at once
        quiet.cues = b.cues.filter((_, k) => !this.fired.has(k)).map((c) => ({ at: 0, op: c.op }));
        this.fired.clear();
        this.char = 0;
      }
      this.beats[i] = quiet;
    }
    this.emit();
  }

  /** Throw away the parked lesson — a new direction is streaming in. */
  dropHeld() {
    this.held = null;
  }

  play() {
    if (this.status === "playing" || this.status === "waiting") return;
    if (this.status === "done") return this.restart();
    this.status = "playing";
    this.speakFrom(this.beat, this.char);
  }

  pause() {
    if (this.status !== "playing") return;
    this.gen++;
    this.speech?.stop();
    this.status = "paused";
    this.char = wordStart(this.beats[this.beat]?.text ?? "", this.char); // resume from the start of the word
    this.emit();
  }

  restart() {
    this.halt();
    this.reset();
    this.play();
  }

  stop() {
    this.halt();
  }

  private halt() {
    this.gen++;
    this.epoch++;
    this.speech?.stop();
  }

  private reset(keepBoard = false) {
    this.held = null;
    Object.assign(this, { beat: 0, char: 0, busyUntil: 0, status: "idle" as Status });
    this.fired.clear();
    if (!keepBoard) this.onReset();
    this.emit();
  }

  private speakFrom(b: number, c: number) {
    const gen = this.gen;
    const beat = this.beats[b];
    if (b !== this.beat) this.fired.clear();
    this.beat = b;
    this.char = c;
    if (!beat) {
      this.status = this.streamDone ? "done" : "waiting"; // waiting: model hasn't sent this beat yet
      return this.emit();
    }
    this.fireUpTo(c);
    this.emit();

    // prefetch the next beat's audio while this one plays
    const next = this.beats[b + 1];
    if (next) prepare(next.text).catch(() => {});

    if (!beat.text.slice(c).trim()) return this.afterBeat(gen);
    let voiced = false;
    this.speech = speak(
      beat.text,
      c,
      (i) => {
        if (gen !== this.gen) return;
        if (!voiced) { voiced = true; this.onSpeak(beat.text); }
        this.char = i;
        this.fireUpTo(this.char);
        this.emit();
      },
      () => gen === this.gen && this.afterBeat(gen),
    );
  }

  private afterBeat(gen: number) {
    const beat = this.beats[this.beat];
    this.char = beat.text.length;
    this.fireUpTo(Infinity);
    this.emit();
    // the tutor asked a question: park the rest of the lesson and wait for the answer (it arrives like an interruption's)
    if (!this.asked.has(beat) && beat.cues.some((c) => c.op.op === "ask")) {
      this.asked.add(beat); // only once: when the answer's reply arrives, playback passes through this beat again
      this.held = [...this.beats.slice(this.beat + 1), ...(this.held ?? [])];
      this.beats = this.beats.slice(0, this.beat + 1);
      this.streamDone = false;
      this.status = "waiting";
      return this.emit();
    }
    // let the drawing catch up, plus a small breath between beats
    const wait = Math.max(0, this.busyUntil - performance.now()) + (beat.text.trim() ? 250 : 700); // silent step: a moment to see it
    setTimeout(() => gen === this.gen && this.speakFrom(this.beat + 1, 0), wait);
  }

  private fireUpTo(char: number) {
    this.beats[this.beat]?.cues.forEach((cue, i) => {
      if (cue.at > char || this.fired.has(i)) return;
      this.fired.add(i);
      this.schedule(cue.op);
    });
  }

  /** Ops run one after another so strokes never pile on top of each other. */
  private schedule(op: Op) {
    const now = performance.now();
    const at = Math.max(now, this.busyUntil);
    this.busyUntil = at + drawDuration(op);
    const epoch = this.epoch;
    setTimeout(() => epoch === this.epoch && this.onOp(op), at - now);
  }

  private emit() {
    const b = this.beats[this.beat];
    this.onPlayhead({ status: this.status, beat: this.beat, total: this.beats.length, char: this.char, text: b?.text ?? "" });
  }
}

function wordStart(text: string, i: number) {
  while (i > 0 && text[i - 1] !== " ") i--;
  return i;
}
