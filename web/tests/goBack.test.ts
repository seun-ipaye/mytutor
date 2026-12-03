import { test } from "node:test";
import assert from "node:assert/strict";
import { readReply, topicName } from "../src/lesson/goBack.ts";

test("yes / no / something else after 'want me to go back to stacks?'", () => {
  for (const t of ["Yes", "yeah sure", "uh, okay", "yes please", "go back", "sure, back to stacks"]) assert.equal(readReply(t, "stacks"), "yes", t);
  for (const t of ["no", "nah I'm good", "not now", "no thanks"]) assert.equal(readReply(t, "stacks"), "no", t);
  for (const t of ["no, how do heaps work?", "what is a hash table", "why is BFS a queue though"]) assert.equal(readReply(t, "stacks"), "other", t);
});

test("fallback question names the old topic", () => {
  assert.match(topicName("how do stacks work"), /stack/);
});
