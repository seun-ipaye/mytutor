import { useEffect, useMemo, useRef, useState } from "react";
import { Board } from "./render/Board";
import { apply, emptyScene, normalize } from "./scene/reducer";
import { layout, PAGE, planGraphs, resetGraphPlan } from "./scene/layout";
import { Instant } from "./render/Stroke";
import { Ink, type InkStroke, type Tool } from "./render/Ink";
import { snapshot } from "./render/snapshot";
import { newHand } from "./render/sketch";
import type { AnyOp, Op, Scene } from "./scene/types";
import { LessonPlayer, type Playhead } from "./lesson/player";
import type { Beat } from "./lesson/types";
import { linkedListLesson } from "./lesson/linkedLists";
import { graphDemo, kitsDemo, moreDemo, tablesDemo, treeDemo } from "./lesson/kitsDemo";
import { describeScene } from "./lesson/describe";
import { Caption } from "./lesson/Caption";
import { useSession } from "./useSession";
import { setEngineListener, unlockAudio, type Engine } from "./voice";
import { canListen, Listener } from "./voice/listen";
import * as timing from "./dev/timing";
import { matchTopic } from "./lesson/topics";
import { Predraw } from "./lesson/predraw";
import { readReply, topicName } from "./lesson/goBack";
import { wantsQuiet, wantsTalk } from "./lesson/quiet";
import { ALGOS, NAMES, algoOf, sortBeats } from "./lesson/sorts";
import type { CompiledBeat } from "./lesson/types";
import { Timings } from "./dev/Timings";

const DEV = new URLSearchParams(location.search).has("dev");


/** Structures that upcoming ops still refer to (directly with "in", or through one of their elements). */
function stillNeeded(scene: Scene, ops: AnyOp[]): Set<string> {
  const owner = new Map(scene.structs.flatMap((s) => s.elems.map((e) => [e, s.id] as const)));
  const keep = new Set<string>();
  const ref = (v: unknown) => {
    if (typeof v !== "string") return;
    const base = v.split(/[:[]/)[0]; // "H:b2" -> H, "D[1][2]" -> D
    if (scene.structs.some((s) => s.id === v || s.id === base)) keep.add(scene.structs.find((s) => s.id === v || s.id === base)!.id);
    const o = owner.get(v);
    if (o) keep.add(o);
  };
  for (const op of ops) for (const k of ["in", "id", "target", "from", "to", "a", "b", "parent"]) ref((op as Record<string, unknown>)[k]);
  return keep;
}

export default function App() {
  const [scene, setSceneState] = useState<Scene>(emptyScene);
  // the board as of the last op, updated synchronously (several ops can fire before React re-renders)
  const live = useRef<Scene>(emptyScene);
  // the student's pen: their strokes sit over the board; drawing pauses the tutor, putting the pen down resumes it
  const [tool, setTool] = useState<Tool>(null);
  const [ink, setInk] = useState<InkStroke[]>([]);
  const pausedByInk = useRef(false);
  const [inkFading, setInkFading] = useState(false);
  /** The tutor wipes the student's sketch: it fades out, then it's gone. */
  const clearInk = () => {
    if (!inkRef.current.length) return;
    setInkFading(true);
    setTimeout(() => { setInk([]); setInkFading(false); }, 600);
  };
  const inkRef = useRef(ink);
  inkRef.current = ink;
  /** The board + the student's ink as a picture, if they've drawn anything (captured synchronously, rendered async). */
  const inkPicture = () => inkRef.current.length
    ? snapshot(document.querySelector<SVGSVGElement>("main.board > svg.paper"),
      document.querySelector<SVGSVGElement>("main.board > svg.ink")).catch(() => null)
    : Promise.resolve(null);
  /** Send to the tutor, with the picture of the student's drawing when there is one. */
  async function sendWithInk(msg: Record<string, unknown>, picture = inkPicture()) {
    const image = await picture;
    if (image) msg.image = image;
    if (msg.sid === sid.current) send(msg); // not superseded while snapshotting
  }
  const boardSize = useMemo(() => layout(scene, true).size, [scene]);
  const setScene = (s: Scene) => { live.current = s; setSceneState(s); };
  // the board being wiped: a frozen snapshot erased left-to-right on top of the new page
  const [wipe, setWipe] = useState<{ scene: Scene; key: number } | null>(null);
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
  const onPartial = useRef<(t: string) => void>(() => {});
  listener.current ??= new Listener(setLevel, setError, (t) => onPartial.current(t));
  const pre = useRef(new Predraw());
  const quiet = useRef(false); // "don't talk, just show me": sorts play as animation only

  // every request gets a stream id; replies from superseded requests are ignored
  const sid = useRef(0);
  const topic = useRef("");
  /**
   * A lesson parked by a different-topic question (stacks -> "how does BFS work?"): its board and unspoken beats.
   * When the new lesson ends the tutor asks `ask`; asking=true means we're waiting for the yes/no.
   */
  const parked = useRef<{ topic: string; board: Scene; beats: CompiledBeat[]; ask: string; asking: boolean } | null>(null);
  const boardAtInterrupt = useRef<Scene>(emptyScene);
  const interruptQ = useRef("");
  /**
   * One op onto the board. The board doesn't zoom out to make room: if a NEW structure won't fit on the page,
   * the old drawing is wiped (eraser animation) and the new structure starts a clean page, title kept.
   * The model's own "clear" gets the same eraser.
   */
  function step(cur: Scene, raw: AnyOp): Scene {
    const next = apply(cur, raw), op = normalize(raw);
    if (!op) return next;
    const hasInk = cur.items.some((i) => !i.erasing) || cur.structs.length > 0;
    if (op.op === "clear" && hasInk) setWipe({ scene: cur, key: performance.now() });
    if ((op.op === "new" || op.op === "code") && cur.structs.length && !cur.structs.some((x) => x.id === op.id)) {
      const fits = (s: Scene) => { const { size } = layout(s, true); return size.w <= PAGE.w && size.h <= PAGE.h; };
      if (!fits(next)) {
        // wipe only what the rest of the lesson never touches again; if everything is still needed, let it zoom
        const keep = stillNeeded(cur, player.current?.upcomingOps() ?? []);
        const kept = cur.structs.filter((x) => keep.has(x.id));
        if (kept.length < cur.structs.length) {
          const ids = new Set(kept.flatMap((x) => x.elems));
          const items = cur.items.filter((i) => !i.erasing && (i.kind === "text" ? i.at === "title" : i.kind === "elem" ? ids.has(i.id)
            : i.kind === "edge" ? keep.has(i.struct) : ids.has(i.kind === "arrow" ? i.from : i.target)));
          setWipe({ scene: cur, key: performance.now() });
          return apply({ items, structs: kept }, op);
        }
      }
    }
    return next;
  }

  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  // the board as it will be once every received beat has played; graphs are laid out for that end state
  const future = useRef<Scene>(emptyScene);
  const plan = (beat: Beat) => {
    future.current = beat.filter((p) => typeof p !== "string").reduce((sc, op) => apply(sc, op as Op), future.current);
    planGraphs(future.current, sceneRef.current);
    return beat;
  };
  const newPlan = (from: Scene = emptyScene) => { resetGraphPlan(); future.current = from; };

  const { status, send } = useSession((msg) => {
    const p = player.current;
    if (msg.sid !== undefined && msg.sid !== sid.current) return;
    if (msg.type === "beat") { timing.mark("beat"); p?.push(plan(pre.current.fix(msg.beat as Beat))); }
    else if (msg.type === "then" && msg.then === "switch") switchTopic(String(msg.ask ?? ""));
    else if (msg.type === "then") msg.then === "replan" ? p?.dropHeld() : p?.resume(String(msg.bridge ?? ""), answering.current);
    else if (msg.type === "done") {
      const back = parked.current;
      if (back && !back.asking) { back.asking = true; p?.push([back.ask]); } // "Want me to go back to stacks?"
      p?.finish();
    }
    else if (msg.type === "error") setError(String(msg.message));
  });

  useEffect(() => {
    const p = new LessonPlayer(
      (op) => {
        if (op.op === "clear_ink") return clearInk(); // the tutor has redrawn the student's sketch properly
        if (op.op === "ask") return askedYou(op.expect ?? ""); // the tutor asked a question: your turn
        if (op.op === "sort") return runSort(op); // the sorting engine plays the algorithm step by step
        timing.markAfter("ink", "beat");
        setScene(step(live.current, op));
      },
      () => setScene(emptyScene),
      setHead,
      () => { timing.mark("sound"); timing.mark("answer"); },
    );
    player.current = p;
    setEngineListener(setEngine);
    return () => p.stop();
  }, []);

  const p = player.current;
  const lessonGoing = () => !!(p?.hasLesson && p.state !== "idle");

  /**
   * Draw before speaking: as soon as the (partial) question names a topic, put its opening shape on the board.
   * Only for fresh questions — mid-lesson, the board belongs to the lesson. partial=false is the final text:
   * if it no longer matches what was drawn, the drawing is wiped (or swapped for the right topic).
   */
  function predraw(text: string, partial: boolean) {
    if (lessonGoing()) return;
    const t = matchTopic(text, partial);
    const cur = pre.current.topic;
    if (t?.id === cur?.id) return;
    if (!t && partial) return; // not sure yet: keep listening
    pre.current.set(t);
    setScene(t ? t.opening.reduce(apply, emptyScene) : emptyScene);
  }
  // nothing is drawn while the student is still talking: the opening goes up once they're done (ask)
  onPartial.current = (t) => setPartial(t);

  function ask(q = question) {
    if (!q.trim() || status !== "open") return;
    const picture = inkPicture(); // before the board is reset for the new lesson
    parked.current = null;
    quiz.current = null;
    setYourTurn(false);
    if (!pre.current.topic) newHand(); // a new lesson is drawn by a slightly different hand (not mid-predraw: it'd redraw)
    unlockAudio();
    setError(null);
    topic.current = q;
    quiet.current = wantsQuiet(q);
    timing.setQuestion(q, "ask");
    predraw(q, false);
    const drawn = !!pre.current.topic;
    if (drawn) timing.mark("ink"); // the opening is on the board already
    newPlan(drawn ? sceneRef.current : emptyScene);
    p?.load([], true, drawn);
    p?.play(); // sits in "waiting" until the first beat arrives
    sendWithInk({ type: "ask", sid: ++sid.current, question: q, predrawn: pre.current.note() }, picture);
  }

  /** Mid-lesson question: stop, acknowledge instantly, answer on the current board, then resume or replan. */
  function interrupt(q: string) {
    if (!q.trim() || status !== "open" || !p) return;
    answering.current = false;
    future.current = sceneRef.current; // answers build on the board as it is now (the parked rest is replayed later)
    unlockAudio();
    setError(null);
    timing.setQuestion(q, "interrupt");
    pre.current.set(null);
    const { said, upcoming } = p.transcript();
    boardAtInterrupt.current = sceneRef.current;
    interruptQ.current = q;
    if (parked.current) parked.current.asking = false; // interrupting the detour: ask again when it ends
    p.interrupt();
    sendWithInk({ type: "interrupt", sid: ++sid.current, question: q, topic: topic.current, said, upcoming, board: describeScene(sceneRef.current) });
  }

  /** The interruption is a different topic: park the old lesson (board + unspoken rest), wipe, and teach the new one. */
  function switchTopic(askBack: string) {
    const beats = player.current?.takeHeld();
    if (beats?.length) {
      const old = topic.current;
      parked.current = { topic: old, board: boardAtInterrupt.current, beats, asking: false,
        ask: askBack.trim() || `Want me to go back to ${topicName(old)}?` };
    }
    topic.current = interruptQ.current;
    setWipe({ scene: live.current, key: performance.now() });
    setScene(emptyScene);
    newPlan(emptyScene);
  }

  /** "Yes, go back": restore the parked board and carry on where the old lesson stopped. */
  function goBack() {
    const back = parked.current;
    parked.current = null;
    if (!back || !p) return;
    timing.cancelTurn();
    setWipe({ scene: live.current, key: performance.now() });
    setScene(back.board);
    newPlan(back.board);
    topic.current = back.topic;
    sid.current++; // nothing from the server belongs to this
    p.continueWith(back.beats, "Okay, back to it.");
  }

  /** A question goes to the current lesson if there is one, otherwise it starts a lesson. */
  function handle(q: string) {
    if (quiz.current) return answerIt(q);
    const back = parked.current;
    if (back?.asking) { // we just asked "want me to go back to stacks?"
      const r = readReply(q, matchTopic(back.topic)?.id);
      if (r === "yes") return goBack();
      if (r === "no") { parked.current = null; p?.continueWith([], "Okay, we'll leave it there."); return; }
      return ask(q); // something else entirely: a new question
    }
    if (lessonGoing() && wantsTalk(q)) quiet.current = false;
    if (lessonGoing() && wantsQuiet(q)) {
      quiet.current = true;
      if (p?.sorting) { p.silenceSorts(); p.play(); return; } // mid-sort: just go quiet, no reply needed
    }
    if (lessonGoing()) interrupt(q);
    else ask(q);
  }

  /** {"op":"sort"}: run the real algorithm on the array as it is now, and play its steps next (lesson/sorts.ts). */
  function runSort(op: { in: string; algo: string; code?: boolean; quiet?: boolean }) {
    const s = live.current.structs.find((x) => x.id === op.in), algo = algoOf(op.algo);
    if (!s || !algo) return;
    const cells = s.elems.map((id) => {
      const it = live.current.items.find((i) => i.id === id);
      return { id, label: it && it.kind === "elem" ? it.label : "" };
    });
    const beats = sortBeats(algo, s.id, cells, op.code !== false);
    // the engine owns the array now: the lesson's own pointers on it (i, j...) go, so they don't contradict the steps
    const ids = new Set(s.elems);
    const stale = live.current.items.filter((i) => i.kind === "pointer" && !i.erasing && ids.has(i.target)).map((i) => ({ op: "pointer" as const, id: i.id, target: null }));
    if (beats[0]) beats[0] = [...stale, ...beats[0]];
    const silent = op.quiet || quiet.current; // animation only: drop the narration, keep every step
    player.current?.insertNext(silent ? beats.map((b) => b.filter((x) => typeof x !== "string")) : beats, true);
  }

  /** The tutor asked you something ("what would in-order print?"): it stops after the question and waits. */
  const quiz = useRef<{ question: string; expect: string } | null>(null);
  const [yourTurn, setYourTurn] = useState(false);
  const answering = useRef(false); // the stream in flight is the reply to an answer (not an interruption)
  function askedYou(expect: string) {
    const said = player.current?.transcript().said ?? "";
    const question = said.split(/(?<=[.!])\s+/).filter((x) => x.trim()).slice(-2).join(" "); // the question sentence(s)
    quiz.current = { question, expect };
    setYourTurn(true);
  }
  /** Your answer (said, typed, or drawn): the tutor replies to it, then carries on with the lesson. */
  function answerIt(a: string) {
    const q = quiz.current, p = player.current;
    if (!q || !a.trim() || status !== "open" || !p) return;
    quiz.current = null;
    setYourTurn(false);
    answering.current = true;
    unlockAudio();
    setError(null);
    timing.setQuestion(a, "interrupt");
    const { said, upcoming } = p.transcript();
    if (p.state !== "waiting") p.interrupt(); // answered while the question was still being asked
    future.current = sceneRef.current;
    sendWithInk({ type: "answer", sid: ++sid.current, question: q.question, expect: q.expect, answer: a, topic: topic.current,
      said, upcoming, board: describeScene(sceneRef.current) });
  }

  /** Pen/eraser touched the board: the tutor stops talking while you draw. */
  function inkStart() {
    if (player.current?.state === "playing") { player.current.pause(); pausedByInk.current = true; }
  }
  /** Pick a tool (clicking the active one puts it down); putting it down resumes the tutor if the pen paused it. */
  function pickTool(t: Tool) {
    const next = tool === t ? null : t;
    setTool(next);
    if (!next && pausedByInk.current) { pausedByInk.current = false; player.current?.play(); }
  }

  function newTopic() {
    parked.current = null;
    quiz.current = null;
    setYourTurn(false);
    timing.cancelTurn();
    pre.current.set(null);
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
    p?.hold(); // a reply that lands while you're talking waits until you're done
    setHeard("recording");
    await listener.current?.start();
    if (!listener.current?.active) { // mic refused
      talk.current.on = false;
      setHeard(null);
      p?.release();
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
      if (pre.current.topic && !lessonGoing()) { pre.current.set(null); setScene(emptyScene); } // said nothing usable
      if (talk.current.pausedByMic) p?.play(); // said nothing: carry on, but only if *we* paused it
    }
    talk.current.pausedByMic = false;
    p?.release(); // after handling it: an interruption replaces whatever arrived meanwhile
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

  /** Sorts demo: each click shows the next algorithm on the same unsorted array (no model calls). */
  const nextSort = useRef(0);
  function sortsDemo() {
    const algo = ALGOS[nextSort.current++ % ALGOS.length];
    const vals = algo === "counting" ? ["3", "1", "4", "1", "5", "2"] : ["28", "4", "3", "29", "8", "25"];
    const name = NAMES[algo];
    scripted([
      [{ op: "write", id: "title", text: name[0].toUpperCase() + name.slice(1), at: "title" }, { op: "new", id: "A", kind: "array", title: "nums" },
        ...vals.map((label, i) => ({ op: "add" as const, in: "A", id: `a${i}`, label })), `Here's ${name}, step by step.`],
      ["Watch the numbers move.", { op: "sort", in: "A", algo }],
    ], name);
  }

  function scripted(lesson = linkedListLesson, name = "linked lists") {
    timing.cancelTurn();
    pre.current.set(null);
    quiet.current = false;
    unlockAudio();
    setError(null);
    send({ type: "cancel" });
    sid.current++;
    topic.current = name;
    newPlan();
    lesson.forEach((b) => (future.current = b.filter((p) => typeof p !== "string").reduce((sc, op) => apply(sc, op as Op), future.current)));
    planGraphs(future.current); // a script is known in full: plan it once
    p?.load(lesson);
    p?.play();
  }

  const toggle = () => {
    unlockAudio();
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
      else if (e.code === "KeyD") pickTool("pen");
      else if (e.code === "KeyE") pickTool("eraser");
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
          {DEV && (<>
            <button onClick={() => scripted()} title="Hand-written lesson — demo fallback">Scripted</button>
            <button onClick={() => scripted(kitsDemo, "binary search and stacks")} title="Array + pointers + stack, no model calls">Kits demo</button>
            <button onClick={() => scripted(treeDemo, "binary search trees")} title="Tree + code panel, no model calls">Tree demo</button>
            <button onClick={() => scripted(graphDemo, "graphs and breadth-first search")} title="Graph + queue, no model calls">Graph demo</button>
            <button onClick={() => scripted(tablesDemo, "queues, hash tables and grids")} title="Queue, hash table, grid, no model calls">Tables demo</button>
            <button onClick={sortsDemo} title={`Every sorting algorithm, one per click (next: ${NAMES[ALGOS[nextSort.current % ALGOS.length]]}), no model calls`}>Sorts demo</button>
            <button onClick={() => scripted(moreDemo, "heaps, variables, tries, intervals and big O")} title="Heap, variables, doubly list, trie, intervals, chart">More demo</button>
            <span className="beat">{head.total ? `beat ${Math.min(head.beat + 1, head.total)}/${head.total}` : ""}</span>
            {engine && <span className={`status ${engine === "elevenlabs" ? "open" : ""}`}>{engine}</span>}
          </>)}
          {status !== "open" && <span className={`status ${status}`}>{status}</span>}
          <div className="ink-tools">
            <button className={tool === "pen" ? "on" : ""} title="Pen (D)" onClick={() => pickTool("pen")}>✏️</button>
            <button className={tool === "eraser" ? "on" : ""} title="Eraser (E)" onClick={() => pickTool("eraser")}>🧽</button>
            <button title="Clear my ink" disabled={!ink.length} onClick={() => setInk([])}>✕</button>
            <button className="ink-ask" title={yourTurn ? "Send your drawing as your answer" : "Ask the tutor about your drawing"} disabled={!ink.length || status !== "open"}
              onClick={() => { setTool(null); pausedByInk.current = false; handle(yourTurn ? "Here's my answer, I drew it on the board." : "Look at what I drew. What do you think?"); }}>{yourTurn ? "Send my answer" : "Ask about it"}</button>
          </div>
        </div>
      </header>
      {error && <div className="error">{error}</div>}
      {DEV && <Timings />}
      <main className="board">
        <Board scene={scene} />
        {wipe && (
          <>
            <div key={wipe.key} className="wipe-layer" onAnimationEnd={(e) => e.target === e.currentTarget && setWipe(null)}>
              <Instant.Provider value={true}><div className="instant" style={{ width: "100%", height: "100%" }}><Board scene={wipe.scene} /></div></Instant.Provider>
            </div>
            <div key={`e${wipe.key}`} className="eraser" />
          </>
        )}
        <Ink size={boardSize} tool={tool} fading={inkFading} strokes={ink} onChange={setInk} onStart={inkStart} />
        <Caption p={head} />
        {yourTurn && (
          <div className="your-turn">
            <b>Your turn</b> <span>say it, type it, or draw it</span>
            <button onClick={() => answerIt("I don't know, can you show me?")}>Show me</button>
          </div>
        )}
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
