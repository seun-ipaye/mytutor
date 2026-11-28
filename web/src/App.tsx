import { useEffect, useRef, useState } from "react";
import { Board } from "./render/Board";
import { apply, emptyScene } from "./scene/reducer";
import type { Scene } from "./scene/types";
import { LessonPlayer, type Playhead } from "./lesson/player";
import type { Beat } from "./lesson/types";
import { linkedListLesson } from "./lesson/linkedLists";
import { kitsDemo, treeDemo } from "./lesson/kitsDemo";
import { describeScene } from "./lesson/describe";
import { Caption } from "./lesson/Caption";
import { useSession } from "./useSession";
import { prepare, setEngineListener, unlockAudio, type Engine } from "./voice";
import { canListen, Listener } from "./voice/listen";
import * as timing from "./dev/timing";
import { Timings } from "./dev/Timings";

const DEV = new URLSearchParams(location.search).has("dev");

const FILLERS = ["Mm, good question.", "Oh — okay, hold on.", "Ooh, okay. Look here.", "Right, let me show you."];

export default function App() {
  const [scene, setScene] = useState<Scene>(emptyScene);
  const [head, setHead] = useState<Playhead>({ status: "idle", beat: 0, total: 0, char: 0, text: "" });
  const [question, setQuestion] = useState("How do linked lists work?");
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const player = useRef<LessonPlayer | null>(null);
  // talk state: null = idle, "recording", "transcribing", or the transcript itself (shown briefly)
  const [heard, setHeard] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState(""); // live transcript while you talk
  const listener = useRef<Listener | null>(null);
  listener.current ??= new Listener(setLevel, setError, setPartial);

  // every request gets a stream id; replies from superseded requests are ignored
  const sid = useRef(0);
  const topic = useRef("");
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  const { status, send } = useSession((msg) => {
    const p = player.current;
    if (msg.sid !== undefined && msg.sid !== sid.current) return;
    if (msg.type === "beat") { timing.mark("beat"); p?.push(msg.beat as Beat); }
    else if (msg.type === "then") msg.then === "replan" ? p?.dropHeld() : p?.resume(String(msg.bridge ?? ""));
    else if (msg.type === "done") p?.finish();
    else if (msg.type === "error") setError(String(msg.message));
  });

  useEffect(() => {
    const p = new LessonPlayer(
      (op) => { timing.markAfter("ink", "beat"); setScene((s) => apply(s, op)); },
      () => setScene(emptyScene),
      setHead,
      (text) => { timing.mark("sound"); if (!FILLERS.includes(text)) timing.mark("answer"); },
    );
    player.current = p;
    setEngineListener(setEngine);
    return () => p.stop();
  }, []);

  const p = player.current;

  function ask(q = question) {
    if (!q.trim() || status !== "open") return;
    unlockAudio();
    setError(null);
    topic.current = q;
    timing.setQuestion(q, "ask");
    p?.load([], true);
    p?.play(); // sits in "waiting" until the first beat arrives
    send({ type: "ask", sid: ++sid.current, question: q });
  }

  /** Mid-lesson question: stop, acknowledge instantly, answer on the current board, then resume or replan. */
  function interrupt(q: string) {
    if (!q.trim() || status !== "open" || !p) return;
    unlockAudio();
    setError(null);
    timing.setQuestion(q, "interrupt");
    const { said, upcoming } = p.transcript();
    p.interrupt(FILLERS[Math.floor(Math.random() * FILLERS.length)]);
    send({ type: "interrupt", sid: ++sid.current, question: q, topic: topic.current, said, upcoming, board: describeScene(sceneRef.current) });
  }

  /** A question goes to the current lesson if there is one, otherwise it starts a lesson. */
  function handle(q: string) {
    if (p?.hasLesson && p.state !== "idle") interrupt(q);
    else ask(q);
  }

  function newTopic() {
    timing.cancelTurn();
    send({ type: "cancel" });
    sid.current++;
    p?.load([]);
    setQuestion("");
  }

  // Talk: hold Space or the button while speaking, or click once to start and once more to send.
  // Talking pauses the tutor; what you said becomes a question (an interruption if a lesson is going).
  const talk = useRef({ on: false, pausedByMic: false, pressedAt: 0, latched: false });

  async function startTalking() {
    if (!canListen || talk.current.on) return;
    unlockAudio();
    setError(null);
    talk.current.on = true;
    setPartial("");
    const playing = p?.state === "playing";
    talk.current.pausedByMic = playing;
    if (playing) p?.pause();
    setHeard("recording");
    await listener.current?.start();
    if (!listener.current?.active) { // mic refused
      talk.current.on = false;
      setHeard(null);
    }
  }

  async function stopTalking() {
    if (!talk.current.on) return;
    talk.current.on = false;
    talk.current.latched = false;
    setHeard("transcribing");
    timing.startTurn("voice");
    const text = await listener.current!.stop();
    if (text) {
      timing.mark("transcript");
      setHeard(text);
      setTimeout(() => setHeard((h) => (h === text ? null : h)), 2500);
      setQuestion(text);
      handle(text);
    } else {
      setHeard(null);
      timing.cancelTurn();
      if (talk.current.pausedByMic) p?.play(); // said nothing: carry on, but only if *we* paused it
    }
    talk.current.pausedByMic = false;
  }

  // button: press starts; release sends — unless it was a quick click, then it stays on until the next click
  function micDown() {
    if (talk.current.on && talk.current.latched) return void stopTalking();
    talk.current.pressedAt = performance.now();
    startTalking();
  }
  function micUp() {
    if (!talk.current.on || talk.current.latched) return;
    if (performance.now() - talk.current.pressedAt < 350) talk.current.latched = true;
    else stopTalking();
  }

  function scripted(lesson = linkedListLesson, name = "linked lists") {
    timing.cancelTurn();
    unlockAudio();
    setError(null);
    send({ type: "cancel" });
    sid.current++;
    topic.current = name;
    p?.load(lesson);
    p?.play();
  }

  const toggle = () => {
    unlockAudio();
    FILLERS.forEach((f) => prepare(f).catch(() => {})); // pre-voice the acknowledgements
    head.status === "playing" ? p?.pause() : p?.play();
  };
  const label = { idle: "Play", waiting: "Thinking…", playing: "Pause", paused: "Resume", done: "Replay" }[head.status];

  // Hold Space to talk, P to pause/resume. Ignored while typing in the input.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).tagName === "INPUT";
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === "Space") { e.preventDefault(); if (!e.repeat) startTalking(); }
      else if (e.code === "KeyP") toggle();
    };
    const up = (e: KeyboardEvent) => {
      if (!typing(e) && e.code === "Space") { e.preventDefault(); stopTalking(); }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  return (
    <div className="app">
      <header>
        <span className="logo">mytutor</span>
        <form className="ask" onSubmit={(e) => (e.preventDefault(), timing.startTurn("typed"), handle(question))}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask anything about linked lists…" />
          <button type="submit" disabled={status !== "open"} title={p?.hasLesson && head.status !== "idle" ? "Interrupts the lesson" : "Starts a lesson"}>Send</button>
          <button type="button" className={`mic ${heard === "recording" ? "on" : ""}`} disabled={!canListen}
            title={canListen ? "Hold to talk (or hold Space), or click to start and click again to send" : "This browser cannot record audio"}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); micDown(); }} onPointerUp={micUp}>
            {heard === "recording" ? (talk.current.latched ? "Click to send" : "Release to send") : heard === "transcribing" ? "…" : "Hold to talk"}
          </button>
        </form>
        <div className="controls">
          <button onClick={toggle} disabled={head.total === 0 && head.status !== "waiting"}>{label}</button>
          <button onClick={() => p?.restart()} disabled={!head.total}>Restart</button>
          <button onClick={newTopic} disabled={!head.total}>New topic</button>
          <button onClick={() => scripted()} title="Hand-written lesson — demo fallback">Scripted</button>
          <button onClick={() => scripted(kitsDemo, "binary search and stacks")} title="Array + pointers + stack, no model calls">Kits demo</button>
          <button onClick={() => scripted(treeDemo, "binary search trees")} title="Tree + code panel, no model calls">Tree demo</button>
          <span className="beat">{head.total ? `beat ${Math.min(head.beat + 1, head.total)}/${head.total}` : ""}</span>
          {engine && <span className={`status ${engine === "elevenlabs" ? "open" : ""}`}>{engine}</span>}
          <span className={`status ${status}`}>{status}</span>
        </div>
      </header>
      {error && <div className="error">{error}</div>}
      {DEV && <Timings />}
      <main className="board">
        <Board scene={scene} />
        <Caption p={head} />
        {heard !== null && (
          <div className="heard">
            <span>you</span>
            {heard === "recording" || heard === "transcribing" ? (
              partial ? <em className="partial">{partial}</em>
                : heard === "recording" ? <i className="meter" style={{ transform: `scaleX(${0.08 + level * 0.92})` }} /> : "…"
            ) : heard}
          </div>
        )}
      </main>
    </div>
  );
}
