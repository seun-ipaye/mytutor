/**
 * Topic dictionary matcher: which DSA topic is this (possibly half-spoken) question about?
 * Runs locally and instantly, so the board can react before the model answers (commit 14).
 * The data lives in lessons/topics.json, shared with the server (server/topics.py mirrors this logic).
 */
import data from "../../../lessons/topics.json" with { type: "json" };
import type { Op } from "../scene/types";

export interface Topic {
  id: string;
  name: string;
  kit: string | null;
  names: string[]; // strong: the topic itself
  words: string[]; // weaker: related terms
  skeleton: string | null;
  opening: Op[];
}

export const TOPICS = data.topics as unknown as Topic[];

const NAME_W = 3;
const WORD_W = 1;
/** A match is confident when the best score reaches this and clearly beats the runner-up. */
const MIN_SCORE = 3;
const MARGIN = 1.5;

export function tokens(text: string): string[] {
  return text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

interface Phrase { topic: Topic; words: string[]; weight: number }
const PHRASES: Phrase[] = TOPICS.flatMap((topic) => [
  ...topic.names.map((p) => ({ topic, words: tokens(p).map(stem), weight: NAME_W })),
  ...topic.words.map((p) => ({ topic, words: tokens(p).map(stem), weight: WORD_W })),
]).sort((a, b) => b.words.length - a.words.length); // longest first: "binary search tree" beats "binary search"

export interface Scored { topic: Topic; score: number }

/**
 * Scores every topic against the text. partial=true means the last word may still be mid-utterance
 * ("how does a sta"), so it may match as a prefix (half weight, at least 3 letters).
 */
export function scoreTopics(text: string, partial = false): Scored[] {
  const raw = tokens(text);
  const toks = raw.map(stem);
  const used = new Array(toks.length).fill(false);
  const scores = new Map<Topic, number>();
  for (const ph of PHRASES) {
    const n = ph.words.length;
    for (let i = 0; i + n <= toks.length; i++) {
      let ok = true, prefix = false;
      for (let j = 0; j < n && ok; j++) {
        const k = i + j;
        if (used[k]) ok = false;
        else if (toks[k] === ph.words[j]) continue;
        else if (partial && k === toks.length - 1 && j === n - 1 && raw[k].length >= 3 && ph.words[j].startsWith(raw[k])) prefix = true;
        else ok = false;
      }
      if (!ok) continue;
      // a guessed (prefix) match doesn't claim its words: "how does a sta" could be "a star" or "stack", so both score
      if (!prefix) for (let j = 0; j < n; j++) used[i + j] = true;
      scores.set(ph.topic, (scores.get(ph.topic) ?? 0) + (prefix ? ph.weight / 2 : ph.weight));
    }
  }
  return [...scores].map(([topic, score]) => ({ topic, score })).sort((a, b) => b.score - a.score);
}

/** The topic, if the match is confident; otherwise null. */
export function matchTopic(text: string, partial = false): Topic | null {
  const [best, second] = scoreTopics(text, partial);
  if (!best || best.score < (partial ? MIN_SCORE / 2 : MIN_SCORE)) return null;
  if (second && best.score < second.score * MARGIN) return null;
  return best.topic;
}
