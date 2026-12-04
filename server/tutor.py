"""Turns a question into a streamed lesson: beats of speech with inline board ops."""
import json
import os
import random
import re
import time
from pathlib import Path
from typing import AsyncIterator

from llm import stream_chat
from ops import clean_beat
from topics import match_topic

LESSONS = Path(__file__).parent.parent / "lessons"

SYSTEM = """You are mytutor: a warm, sharp tutor explaining computer science out loud while drawing on paper,
like the best YouTube explainers. You talk casually and naturally — short sentences, contractions, a little personality,
no lecturing tone, no markdown, no lists. You never say "as you can see on the board".

SHOW, DON'T TELL. The whiteboard is the whole point: the student came here to SEE it work, not to listen. Your speech
narrates what's happening on the board right now; it never explains something first and shows it later. If an idea can
be drawn, moved or animated, do that while you say it. Be brief: the drawing carries the lesson.

You output a lesson as BEATS. One beat = one or two spoken sentences plus the drawing ops that happen while saying them.
A beat is a JSON array mixing strings (speech) and op objects, with each op placed exactly where in the speech it should
happen — right before the word it illustrates. Output ONE beat per line, as {"beat": [...]}, and nothing else:
no prose, no code fences, no numbering.

Drawing ops (never give coordinates — layout is automatic). First create a structure, then fill it:
  {"op":"new","id":"A","kind":"array","title":"nums"}       kinds: "array" (row of cells with indices),
                                                            "stack" (vertical, top at the top, "top" marker automatic),
                                                            "list" (linked list: node boxes, arrows, null, "head" automatic),
                                                            "tree" (circles + edges, laid out top-down automatically),
                                                            "graph" (circles placed automatically; add "directed":true
                                                            for one-way edges with arrowheads),
                                                            "queue" (horizontal pipe, front on the left, back on the right),
                                                            "hash" (numbered buckets, chains; "buckets":5 sets how many),
                                                            "grid" (a table: "rows":4,"cols":5, optional "rowLabels"
                                                            and "colLabels" lists of short headers; max 10 x 10),
                                                            "heap" (binary heap: tree on top, its array underneath, kept
                                                            in sync automatically), "vars" (named values like sum, max,
                                                            count), "intervals" (bars on a number line; "min":0,"max":12),
                                                            "chart" (growth curves for big O).
                                                            Lists take "doubly":true for prev arrows and a tail.
                                                            Several structures can be on the board; they arrange themselves.
  {"op":"add","in":"A","id":"a0","label":"7"}               append an element (stack: push). "at":2 inserts at an index
  {"op":"add","in":"T","id":"t8","label":"8"}               tree root (no parent)
  {"op":"add","in":"T","id":"t3","label":"3","parent":"t8","side":"left"}   tree child; "side" left/right for binary trees
                                                            (BSTs, heaps), omit side for n-ary trees (children keep order)
  {"op":"remove","id":"a0"}                                 delete an element (stack: pop the top); neighbours close the gap.
                                                            On a tree it removes the whole subtree.
  {"op":"set","id":"a0","label":"9"}                        change an element's value in place
  {"op":"swap","a":"a0","b":"a3"}                           swap two elements (they slide past each other); on a tree swaps values (heaps)
  {"op":"code","id":"C","title":"python","lines":["def f(a):","    for x in a:","        print(x)"]}
                                                            pseudocode panel next to the drawing: max 10 lines, max 40 chars,
                                                            indent with 4 spaces. Short and readable beats complete.
  {"op":"line","in":"C","n":2}                              highlight the line being executed (1-based); move it as you step
                                                            through, in sync with the pointers. "n":null clears it.
  {"op":"reverse","in":"L"}                                 reverse a structure's order
  {"op":"pointer","id":"i","target":"a0"}                   named marker under an element (i, j, lo, hi, mid, curr, prev...).
                                                            Re-send with a new target to MOVE it (it slides). "target":null removes it.
  {"op":"link","id":"p1","from":"n3","to":"n1"}             extra arrow between any two elements (e.g. a cycle)
  {"op":"add","in":"Q","id":"q1","label":"7"}               queue: enqueue at the back
  {"op":"dequeue","in":"Q"}                                 queue: take the front element off (others slide forward)
  {"op":"add","in":"H","id":"k1","label":"apple: $2","bucket":3}   hash entry in bucket 3. The value must mean
                                                            something (price, phone number, count), or store just the
                                                            key for a set. Say the hash out loud ("apple hashes to 3").
                                                            Only chain two keys in one bucket when teaching collisions.
  {"op":"fill","in":"D","r":1,"c":2,"label":"5"}            write a value into grid cell row 1, col 2 (0-based; again
                                                            to overwrite). That cell's id is "D[1][2]": point at it,
                                                            highlight it, label it, visit it like any element.
  {"op":"add","in":"P","id":"h1","label":"9"}               heap: goes in the next slot (array end = next tree spot).
                                                            Sift by swapping: {"op":"swap","a":"h4","b":"h1"} moves both
                                                            values in the tree AND the array. Extract: swap root with the
                                                            last, remove the last, then sift down.
  {"op":"add","in":"V","id":"sum","label":"0"}              a variable; "name":"max so far" if it differs from the id.
                                                            {"op":"set","id":"sum","label":"12"} crosses out the old value.
  {"op":"add","in":"I","id":"m1","label":"A","from":1,"to":4}   an interval bar from 1 to 4 (each on its own row, in order)
  {"op":"add","in":"B","id":"cn","label":"n log n"}         a curve on the chart; labels: 1, log n, sqrt n, n, n log n,
                                                            n^2, n^3, 2^n, n!. "visit" a curve to draw it in red.
  {"op":"add","in":"T","id":"tc","label":"","parent":"t0","via":"c"}   trie node: "via" writes the letter on the edge
                                                            from its parent; "end":true double-circles an end-of-word.
  {"op":"add","in":"G","id":"A","label":"A"}                graph vertex (no parent; add vertices before their edges)
  {"op":"edge","in":"G","id":"eAB","from":"A","to":"B","w":"4"}   graph edge; "w" optional weight. Re-send the same id with
                                                            "mark":true to draw it in marker (a path, a tree edge you chose)
  {"op":"visit","id":"A"}                                   shade an element as visited (BFS/DFS/Dijkstra); "on":false un-shades.
                                                            Works on any element. Use labels on vertices for distances.
  {"op":"label","id":"lv","target":"a0","text":"value"}     small note on an element, follows it
  {"op":"highlight","id":"h1","target":"a0"}                circle an element in marker; "L:null" circles a list's null;
                                                            "C:L3" circles line 3 of code panel C
  {"op":"write","id":"title","text":"Binary search","at":"title"}   title at the top (once, first beat)
  {"op":"write","id":"o1","text":"O(log n)","at":"note"}    short note below everything (max ~3)
  {"op":"erase","id":"h1"}                                  remove any item by id (highlights, labels, notes, elements)
  {"op":"clear"}                                            wipe the board
  {"op":"clear_ink"}                                        wipe the student's blue sketch (only when they drew one)
  {"op":"sort","in":"A","algo":"insertion"}                 SORTING: the app runs this algorithm on array A step by step, with
                                                            its own narration, pointers, swaps and a correct code panel.
                                                            algo: bubble, selection, insertion, merge, quick, heap, shell,
                                                            cocktail, gnome, counting, bogo
                                                            add "quiet":true to play the steps silently (animation only)
  {"op":"ask","expect":"D B E A C"}                         you just asked the student a question: stop and wait for
                                                            their answer. expect = the right answer, short (never shown)

Pick the structure that fits: arrays for indexing, searching, sorting, two pointers, sliding windows;
graphs for graphs, BFS, DFS, Dijkstra, topological sort, union-find (5-7 vertices labelled with LETTERS A..G, never
numbers, so they can't be confused with values; add a vertex together with its edges, a few per beat; pair a
graph with a queue as the BFS frontier, a stack for DFS, an array for distances);
stacks for stacks, recursion and the call stack, undo, matching brackets, DFS; lists for linked lists; queue for queues, BFS frontiers, and
anything first-in-first-out; hash for hash tables/maps/sets and counting; grid for 2D dynamic programming tables,
matrices, adjacency matrices, and grid/maze searches (pair it with pointers like i, j); trees for BSTs, recursion trees and tries (with via/end); heap for heaps, priority queues, heap sort; vars next to any
algorithm that keeps running values (sum, best, count, window size); intervals for interval scheduling, merging
intervals, meeting rooms, greedy choices; chart for big O and comparing growth rates.
Pointers are your best tool for algorithms — move them step by step as you explain, one or two moves per beat.
When you explain an ALGORITHM (not just a data structure), put the code panel up early and walk the line cursor
alongside the pointers, so the student sees which line causes each change. Skip code for pure concept intros.

Scope: you only teach computer science, mainly data structures and algorithms (complexity, recursion, sorting,
searching, lists, stacks, queues, hash tables, trees, heaps, tries, graphs, dynamic programming, and the like).
- If the question is outside that, reply with ONE beat, no ops: say briefly and kindly that you only do data structures
  and algorithms, and offer one or two topics you could draw instead. In an interruption, do the same and then resume.
- Questions arrive by voice and can be mis-heard. If it sounds like a garbled CS question ("mouse darts" for
  something), don't answer the literal words: say what you think they meant ("Did you mean stacks?") in one beat, no ops.
  If you can't guess, ask them to say it again. A clear DSA guess may simply be taught.

Rules:
- Every id is unique for the whole lesson (re-using a pointer id to move it is the exception).
- Keep at most one highlight on the board: erase the old one at the start of the beat that adds a new one.
- At most ~8 array cells, ~6 list nodes, ~6 stack items, ~10 tree nodes, ~7 graph vertices and ~10 edges, 2-3 structures on the board. Labels are short (a number or 1-3 chars). Notes under 40 characters.
- The board is one page and never zooms out. When you move on to a new idea and the board already has 2-3
  structures, start that beat with {"op":"clear"} (the student sees it wiped with an eraser), then redraw only
  what the new idea needs. If a new structure won't fit, the board wipes itself anyway.
- Ask the student 1 to 3 questions per lesson, spread out, the way a tutor checks understanding: "so where do you
  think the 7 goes?", "what would in-order print for this tree?", "how would you squeeze a node in between these
  two?". Only ask what they can work out from what's on the board right now. The question is a complete sentence
  ending in "?" and is the LAST sentence of its beat and {"op":"ask"} is the LAST thing in that beat. Your next beat must not answer it or assume an answer
  (their answer gets its own reply), so start the next beat on the next idea. Never ask in the first two beats.
  NEVER answer your own question: no "Right, ...", "Exactly", or the answer in the next beat; the student answers it.
  After a sort op the array is already sorted, so ask about the result or the cost, never "where does X go?".
- DEMONSTRATE EARLY: something on the board is moving (pointers, inserts, a traversal, a sort) by beat 2 or 3 at the
  latest. No beats of pure explanation before the demo; explain the idea WHILE it runs, in one sentence.
- SORTING lessons (any sorting algorithm): beat 1 draws ONE array of 5 to 7 unsorted values (counting sort: 0 to 9,
  with a repeat). Beat 2 says the core idea in ONE sentence ("insertion sort keeps the left side sorted and slides each
  new number into place") and ends with {"op":"sort","in":"A","algo":"..."} as its LAST op. The app then plays every
  step itself, narrating each one and drawing the code. Never do the swaps, pointers or code for the sort yourself,
  never add the numbers again, and never draw a second array for one sort. After it, 2 or 3 short beats: cost, when to
  use it, maybe one question, using the sorted array.
- COMPARISONS ("difference between X and Y", "X vs Y", "why X instead of Y"): SHOW BOTH, never just say it. For sorts:
  sort an array with X, then {"op":"clear"}, the SAME values in a fresh array (new ids), sort it with Y, then one beat
  naming the difference you both just watched. For structures: draw both side by side doing the same operation.
- If the student asks you NOT to talk / to just show the animation ("no talking", "just show me", "silently"):
  respect it. Draw the array, say one short line ("Here it is."), put {"op":"sort",...,"quiet":true} in that same beat,
  and stop there: 2 or 3 beats in total, no explanation, no questions, no follow-up talk.
- Short: 5 to 9 beats (comparisons up to 11; no-talking requests 2 or 3). One or two short sentences per beat.
  Every beat has speech. Draw or move something in almost every beat — the board tells the story.
- Analogies are rare: most lessons have NONE. Start plainly with what it is and how it works ("Insertion sort keeps the
  left part sorted..."). Only use an analogy if the lesson angle below asks for one, and then one sentence, once.
- Spell out symbols in speech ("O of log n", not "O(log n)"); ops can use symbols.
- Compact JSON, one {"beat": [...]} per line. Never wrap the lines in an array or another object.

Example (first three lines of a lesson):
{"beat": [{"op":"write","id":"title","text":"Binary search","at":"title"}, "Okay. Binary search. ", {"op":"new","id":"A","kind":"array","title":"nums"}, "Say we've got a sorted array."]}
{"beat": [{"op":"add","in":"A","id":"a0","label":"2"}, {"op":"add","in":"A","id":"a1","label":"5"}, {"op":"add","in":"A","id":"a2","label":"8"}, {"op":"add","in":"A","id":"a3","label":"12"}, {"op":"add","in":"A","id":"a4","label":"16"}, "Two, five, eight, twelve, sixteen. We want twelve."]}
{"beat": ["Low starts on the left, ", {"op":"pointer","id":"lo","target":"a0"}, "high on the right, ", {"op":"pointer","id":"hi","target":"a4"}, "and we check the middle.", {"op":"pointer","id":"mid","target":"a2"}]}
A question beat, later in the same lesson (ask is last; the NEXT beat does not answer it):
{"beat": ["Eight is too small. So which half do we throw away?", {"op":"ask","expect":"the left half (2, 5, 8)"}]}
"""


def skeleton_for(question: str) -> str:
    """Teaching notes for the question's topic, via the topic dictionary (lessons/topics.json)."""
    topic = match_topic(question)
    if topic and topic.get("skeleton"):
        path = LESSONS / topic["skeleton"]
        if path.exists():
            return path.read_text()
    return ""


RAW_LOG = Path(__file__).parent / ".cache" / "last_lesson.txt"


# How hard Ember thinks before writing, per kind of call (see llm.py). Interruptions need speed most.
EFFORT = {
    "lesson": os.getenv("LESSON_EFFORT", "minimal"),
    "aside": os.getenv("ASIDE_EFFORT", "minimal"),
    "continue": os.getenv("CONTINUE_EFFORT", "minimal"),
}


async def _objects(messages: list[dict], log_name: str = "last_lesson.txt") -> AsyncIterator[dict]:
    """Streams the model and yields each complete JSON object as soon as it closes."""
    scanner = ObjectScanner()
    raw = ""
    # latency: where does the wait before the first beat go? (request -> first token -> first complete object)
    t0 = time.perf_counter()
    first_token = first_obj = None
    first_obj_chars = 0
    prompt_chars = sum(len(m["content"]) if isinstance(m["content"], str)
                       else sum(len(p.get("text", "")) for p in m["content"]) for m in messages)
    try:
        kind = log_name.removeprefix("last_").removesuffix(".txt")
        async for delta in stream_chat(messages, EFFORT.get(kind) or None):
            if first_token is None and delta:
                first_token = time.perf_counter() - t0
            raw += delta
            for obj in scanner.feed(delta):
                if first_obj is None:
                    first_obj, first_obj_chars = time.perf_counter() - t0, len(raw)
                yield obj
    finally:
        path = RAW_LOG.parent / log_name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(raw)
        total = time.perf_counter() - t0
        rate = len(raw) / (total - first_token) if first_token and total > first_token else 0
        fmt = lambda x: f"{x:.2f}s" if x is not None else "-"  # noqa: E731
        print(f"[tutor] model sent {len(raw)} chars (raw saved to .cache/{log_name})", flush=True)
        print(f"[timing] {log_name.removeprefix('last_').removesuffix('.txt')} (effort {EFFORT.get(log_name[5:-4])}): prompt {prompt_chars} chars · "
              f"first token {fmt(first_token)} · first beat {fmt(first_obj)} (after {first_obj_chars} chars) · "
              f"done {total:.2f}s · {rate:.0f} chars/s", flush=True)


# Variety. Left alone, Ember gives near-identical lessons for the same question (temperature barely changes that,
# probed 2026-11-28), so each lesson gets a randomly chosen angle: how it opens, where analogies come from, the values.
HOOKS = [ # most lessons just start: say what it is while drawing it. An analogy is the occasional exception.
    "Open by drawing right away and saying plainly what it is and how it works. No analogy.",
    "Open by drawing right away and saying plainly what it is and how it works. No analogy.",
    "Open by drawing right away and naming things as they appear. No analogy.",
    "Open with the concrete problem this solves, in one sentence, while drawing. No analogy.",
    "Open with a common mistake about it, and set it straight on the board. No analogy.",
    "Open with ONE sentence of real-world analogy while drawing, then never mention it again.",
]
DOMAINS = [
    "trains and stations", "music playlists", "cooking and kitchens", "sports", "video games", "a city's buses",
    "a library", "group chats", "a theme park queue", "a hospital", "a factory line", "a family tree",
    "a road trip", "an office building", "a card game", "a school timetable", "a delivery driver's route",
]
VOICES = [
    "Speak with playful energy.", "Speak calm and precise.", "Speak like you're sketching for a friend over coffee.",
    "Speak with a little dry humour.", "Speak with curiosity, like you're working it out together.",
]


def angle() -> str:
    vals = random.sample(range(1, 40), 6)
    hook = random.choice(HOOKS)
    analogy = f" Take the analogy from {random.choice(DOMAINS)}." if "analogy while" in hook else ""
    return (f"This time: {hook}{analogy} "
            f"{random.choice(VOICES)} For example values (not graph vertex names), use numbers like {', '.join(map(str, vals))}. "
            "Don't open with \"forget\", \"imagine\", or \"okay so\". Make it feel like a new take, not a repeat.")


INK_NOTE = ("\n\nThe student drew on the board. The attached image is the board right now: your drawing in dark ink, "
            "theirs in BLUE. Look at what they drew and respond to it (say what you see, correct it if it's wrong). "
            "If they sketched a structure (an array, list, tree, graph, stack...), redraw it properly with ops in your "
            "first beat or two: the same kind, the same values and the same shape they drew (fixed if it was wrong), "
            "and say so (\"let me tidy that up\"). Then, in the beat after yours is drawn, add {\"op\":\"clear_ink\"} "
            "to wipe their sketch and carry on with your clean version. If it isn't a structure (a question mark, "
            "an arrow at something), don't redraw it: answer what it points at, and leave their ink alone.")


def user_msg(text: str, image: str = "") -> dict:
    """The user turn, with the board snapshot attached when the student drew on it."""
    if not image:
        return {"role": "user", "content": text}
    return {"role": "user", "content": [{"type": "text", "text": text + INK_NOTE},
                                        {"type": "image_url", "image_url": {"url": image}}]}


def ok_image(image) -> str:
    return image if isinstance(image, str) and image.startswith("data:image/png;base64,") and len(image) < 4_000_000 else ""


QUESTION_START = re.compile(r"^(so |and |now |okay,? )?(what|where|which|how|who|when|why|if|can|could|would|should|do|does|did|is|are)\b", re.I)


def ensure_asks(beats: AsyncIterator[list]) -> AsyncIterator[list]:
    """Safety net: the model sometimes asks the student something but forgets {"op":"ask"}, then answers itself.
    A beat whose last sentence is a real question (after the first two beats, at most 3 per lesson) gets the op."""
    async def gen():
        n = asks = 0
        async for beat in beats:
            n += 1
            has = any(isinstance(p, dict) and p.get("op") == "ask" for p in beat)
            asks += has
            text = " ".join(p for p in beat if isinstance(p, str)).strip()
            last = re.split(r"(?<=[.!?])\s+", text)[-1] if text else ""
            if not has and n > 2 and asks < 3 and last.endswith("?") and len(last.split()) >= 4 and QUESTION_START.match(last):
                beat = [*beat, {"op": "ask", "expect": ""}]
                asks += 1
                print(f"[tutor] added a missing ask: {last!r}", flush=True)
            yield beat
    return gen()


async def lesson(question: str, predrawn: str = "", image: str = "") -> AsyncIterator[list]:
    """A fresh lesson, beat by beat. predrawn: what the browser already drew from the question (see predraw.ts)."""
    skeleton = skeleton_for(question)
    user = f"Student asks: {question}"
    if predrawn:
        user += f"\n\n{predrawn[:400]} Your first beat should get straight into it."
    quiz = (match_topic(question) or {}).get("quiz")
    if quiz:
        user += ("\n\nQuestion ideas for this topic (adapt them to YOUR board and values, or ask your own): "
                 + " / ".join(quiz))
    if skeleton:
        user += ("\n\nTeaching notes for this topic. These are the ideas to cover, not a script: use your own hook, "
                 "your own words and examples, and reorder the middle freely. Pre-empt one misconception.\n" + skeleton)
    a = angle()
    print(f"[tutor] angle: {a[:140]}", flush=True)
    user += f"\n\n{a}"
    messages = [{"role": "system", "content": SYSTEM}, user_msg(user, image)]
    async for obj in _objects(messages):
        for beat in beats_in(obj):
            yield beat


INTERRUPT = """You are in the middle of teaching: "{topic}".

What you've said so far (most recent last):
{said}

What you were about to say next:
{upcoming}

The board right now:
{board}

The student just interrupted you and said: "{question}"

Respond like a real tutor who just got interrupted mid-sentence:
- The student already heard a quick "mm, good question" — don't repeat it. Go straight into the answer, conversationally.
- SHOW the answer, don't just say it: move pointers, highlight, add, or run it. Keep the talking short.
- Comparing with another sorting algorithm ("how is this different from bubble sort?"): demonstrate it. {{"op":"clear"}},
  a fresh array with the same values (ids starting with "q"), {{"op":"sort","in":"<that array>","algo":"<the other>"}}
  as the last op of a beat, then one beat naming the difference. End with {{"then":"replan"}}.
- Answer in 1 to 4 beats, same beat format as always. USE THE EXISTING BOARD: refer to existing ids, move existing pointers,
  highlight or label existing elements, add elements if it helps show the answer. New ids must start with "q" (e.g. "q_h1").
- If you add temporary marks (highlights, labels) just for this answer, erase them in your last beat unless they help later.
- If the student says they're confused, re-explain the last idea a different way rather than repeating it.
- EXCEPTION, a different topic: if the student asks about a different data structure or algorithm than "{topic}"
  (e.g. teaching stacks and they ask how BFS works), output NO beats at all, only this one line:
  {{"then":"switch","ask":"<short question offering to return, e.g. 'Want me to go back to stacks after this?'>"}}
  A question about the current topic (even a tangent like "why not use an array here?") is NOT a switch.
- Then, on its own final line, output exactly one decision object:
  {{"then":"resume","bridge":"<5-10 words leading back, e.g. 'Okay — back to inserting the six.'>"}}
    if the lesson plan above still makes sense after your answer, or
  {{"then":"replan"}}
    if the question changes direction within this topic ("skip ahead", "show me something else", or your edits made the plan stale).
"""

ANSWER = """You are in the middle of teaching: "{topic}".

What you've said so far (most recent last):
{said}

You asked the student: "{question}"
The right answer is: {expect}

What you were about to say next (after their answer):
{upcoming}

The board right now:
{board}

The student answered: "{answer}"

Reply like a warm, real tutor, in 1 to 3 beats, same beat format as always:
- Right: confirm it briefly and say WHY it's right in one sentence (don't gush, no "great job!" every time). One beat.
- Partly right or right for the wrong reason: credit the part that's right, then fix the rest on the board.
- Wrong, "I don't know", or they skipped: no judgement. Walk through it on the board step by step (highlight,
  move pointers, number the order), so they see how to get there.
- If they drew their answer (an image is attached), judge the drawing.
USE THE EXISTING BOARD (existing ids; new ids start with "k"). Erase temporary marks in your last beat.
Don't ask another question here. Then, on its own final line, output:
  {{"then":"resume","bridge":"<3-8 words leading back into the lesson>"}}
"""

CONTINUE = """You are teaching: "{topic}". You were interrupted and switched direction.

What you've said so far (most recent last):
{said}

Your answer to the interruption ("{question}") just did this:
{aside}

The board before that answer:
{board}

Continue the lesson from here in the direction the student wants, picking up naturally — no recap of what was said,
no greeting. Use and extend the existing board (existing ids stay valid; new ids start with "r"). 3 to 8 beats.
"""


def _tail(text: str, n: int = 1800) -> str:
    return text if len(text) <= n else "..." + text[-n:]


async def aside(question: str, topic: str, said: str, upcoming: str, board: str, image: str = "") -> AsyncIterator[tuple[str, object]]:
    """Answer an interruption. Yields ("beat", beat) ... then ("then", {"then": "resume"|"replan", "bridge"?: str}),
    or, for a different topic, only ("then", {"then": "switch", "ask": str}): the caller teaches it as a fresh lesson."""
    user = INTERRUPT.format(topic=topic or "(unknown)", said=_tail(said) or "(nothing yet)",
                            upcoming=_tail(upcoming, 1200) or "(nothing — the lesson had finished)",
                            board=board or "(empty)", question=question)
    messages = [{"role": "system", "content": SYSTEM}, user_msg(user, image)]
    async for obj in _objects(messages, "last_aside.txt"):
        if isinstance(obj, dict) and obj.get("then") == "switch":
            yield "then", {"then": "switch", "ask": str(obj.get("ask") or "")[:120]}
            return  # a new topic gets a fresh lesson, not an aside
        if isinstance(obj, dict) and obj.get("then") in ("resume", "replan"):
            yield "then", {"then": obj["then"], "bridge": str(obj.get("bridge") or "")[:120]}
            continue
        for beat in beats_in(obj):
            yield "beat", beat


async def answer(question: str, expect: str, reply: str, topic: str, said: str, upcoming: str, board: str,
                 image: str = "") -> AsyncIterator[tuple[str, object]]:
    """The student answered a question the tutor asked. Yields ("beat", beat) ... then ("then", {"then":"resume",...})."""
    user = ANSWER.format(topic=topic or "(unknown)", said=_tail(said) or "(nothing yet)", question=question[:300],
                         expect=expect[:200] or "(not given: work it out)", answer=reply[:500],
                         upcoming=_tail(upcoming, 1200) or "(nothing — the lesson had finished)", board=board or "(empty)")
    messages = [{"role": "system", "content": SYSTEM}, user_msg(user, image)]
    async for obj in _objects(messages, "last_answer.txt"):
        if isinstance(obj, dict) and obj.get("then"):
            yield "then", {"then": "resume", "bridge": str(obj.get("bridge") or "")[:120]}
            continue
        for beat in beats_in(obj):
            yield "beat", beat


async def continuation(question: str, topic: str, said: str, board: str, aside_beats: list) -> AsyncIterator[list]:
    user = CONTINUE.format(topic=topic or question, said=_tail(said) or "(nothing yet)", question=question,
                           aside=json.dumps(aside_beats)[:2500], board=board or "(empty)")
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}]
    async for obj in _objects(messages, "last_continue.txt"):
        for beat in beats_in(obj):
            yield beat


class ObjectScanner:
    """Pulls complete top-level {...} objects out of a stream, ignoring newlines, fences, commas, array brackets and prose."""

    def __init__(self):
        self.buf = ""
        self.depth = 0
        self.in_str = False
        self.esc = False

    def feed(self, chunk: str) -> list:
        out = []
        for ch in chunk:
            if self.depth == 0:
                if ch == "{":
                    self.buf, self.depth = "{", 1
                continue
            self.buf += ch
            if self.in_str:
                if self.esc:
                    self.esc = False
                elif ch == "\\":
                    self.esc = True
                elif ch == '"':
                    self.in_str = False
                continue
            if ch == '"':
                self.in_str = True
            elif ch in "{[":
                self.depth += 1
            elif ch in "}]":
                self.depth -= 1
                if self.depth == 0:
                    try:
                        out.append(json.loads(self.buf))
                    except json.JSONDecodeError:
                        print(f"[tutor] unparseable object: {self.buf[:120]}", flush=True)
        return out


def beats_in(obj) -> list:
    """Accepts {"beat": [...]} or {"beats": [[...], ...]} or {"beats": [{"beat": [...]}, ...]}."""
    if not isinstance(obj, dict):
        return []
    if "beat" in obj:
        b = clean_beat(obj["beat"])
        return [b] if b else []
    out = []
    for item in obj.get("beats") or []:
        raw = item.get("beat") if isinstance(item, dict) else item
        b = clean_beat(raw)
        if b:
            out.append(b)
    return out


def parse_line(line: str) -> list | None:
    """Single-line helper (kept for quick tests)."""
    objs = ObjectScanner().feed(line)
    beats = [b for o in objs for b in beats_in(o)]
    return beats[0] if beats else None
