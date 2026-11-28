import { test } from "node:test";
import assert from "node:assert/strict";
import { Predraw } from "../src/lesson/predraw.ts";
import { matchTopic } from "../src/lesson/topics.ts";

const stacks = () => { const p = new Predraw(); p.set(matchTopic("how do stacks work")); return p; };

test("tells the model what is drawn", () => {
  assert.match(stacks().note(), /empty stack with id "S"/);
  assert.equal(new Predraw().note(), "");
});

test("drops a duplicate title and structure", () => {
  const out = stacks().fix([{ op: "write", id: "t", text: "Stacks", at: "title" }, "Here's a stack. ", { op: "new", id: "S", kind: "stack" }]);
  assert.deepEqual(out, ["Here's a stack. "]);
});

test("redirects the model's own stack onto the pre-drawn one", () => {
  const p = stacks();
  assert.deepEqual(p.fix([{ op: "new", id: "st", kind: "stack", title: "plates" }, "Push three. ", { op: "add", in: "st", id: "p1", label: "3" }]),
    ["Push three. ", { op: "add", in: "S", id: "p1", label: "3" }]);
  // later beats keep the redirect; a second stack is a real new structure
  assert.deepEqual(p.fix([{ op: "add", in: "st", id: "p2", label: "5" }, { op: "new", id: "st2", kind: "stack" }]),
    [{ op: "add", in: "S", id: "p2", label: "5" }, { op: "new", id: "st2", kind: "stack" }]);
});

test("no topic: beats pass through untouched", () => {
  const beat = [{ op: "write" as const, id: "title", text: "Hi", at: "title" as const }, "hello"];
  assert.deepEqual(new Predraw().fix(beat), beat);
});
