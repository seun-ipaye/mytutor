// Run: npm test   (plain Node test runner, no extra dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchTopic, scoreTopics, TOPICS } from "../src/lesson/topics.ts";

const id = (q: string, partial = false) => matchTopic(q, partial)?.id ?? null;

test("names the obvious topic", () => {
  assert.equal(id("uh can you tell me how stacks work?"), "stacks");
  assert.equal(id("How do push and pop works for stacks again?"), "stacks");
  assert.equal(id("what is a linked list"), "linked-lists");
  assert.equal(id("explain Dijkstra's algorithm"), "dijkstra");
  assert.equal(id("how does a hash map handle collisions"), "hash-tables");
});

test("longest phrase wins", () => {
  assert.equal(id("how do binary search trees work"), "binary-search-tree");
  assert.equal(id("explain binary search"), "binary-search");
  assert.equal(id("what is a priority queue"), "heaps");
  assert.equal(id("walk me through merge sort"), "merge-sort");
});

test("related words alone are enough when there are several", () => {
  assert.equal(id("what does push and pop and peek do"), "stacks");
});

test("one weak word is not confident", () => {
  assert.equal(id("what's the root of the problem"), null);
});

test("off-topic and garbled questions match nothing", () => {
  assert.equal(id("how do keyboards work"), null);
  assert.equal(id("How does the mouse darts work?"), null);
});

test("partial: the last word can be half-spoken", () => {
  assert.equal(id("how does a sta", true), "stacks");
  assert.equal(id("how does a sta", false), null);
  assert.equal(id("explain quickso", true), "quicksort");
  assert.equal(id("a q", true), null); // too short to guess
});

test("ambiguous questions are not confident", () => {
  // equal evidence for two topics
  const [a, b] = scoreTopics("stacks versus queues");
  assert.equal(a.score, b.score);
  assert.equal(id("stacks versus queues"), null);
});

test("dictionary is well formed", () => {
  const ids = new Set<string>();
  for (const t of TOPICS) {
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.ok(t.names.length, `${t.id} has no names`);
    assert.equal(t.opening[0]?.op, "write", `${t.id} opening should start with its title`);
    for (const op of t.opening) assert.ok(op.op === "write" || op.op === "new", `${t.id}: opening may only draw neutral shapes`);
  }
});
