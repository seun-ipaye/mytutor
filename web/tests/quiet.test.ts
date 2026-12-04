import { test } from "node:test";
import assert from "node:assert/strict";
import { wantsQuiet, wantsTalk } from "../src/lesson/quiet.ts";

test("asking for no talking is recognised", () => {
  for (const t of ["Don't talk, just show me the animation", "can you stop talking", "do it without explaining",
    "Just show it", "be quiet and play it", "play it silently", "don’t narrate", "only the animation please", "no talking"])
    assert.ok(wantsQuiet(t), t);
});

test("ordinary questions and requests to talk are not quiet", () => {
  for (const t of ["How does merge sort work?", "show me quicksort", "why is it n log n", "talk me through it",
    "you can talk again", "explain it with talking", "what does the pivot do"])
    assert.ok(!wantsQuiet(t), t);
  assert.ok(wantsTalk("ok you can talk again"));
  assert.ok(wantsTalk("walk me through it"));
});
