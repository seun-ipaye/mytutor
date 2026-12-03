/**
 * "Want me to go back to stacks?" — after a different-topic detour, the tutor asks before returning.
 * This reads the student's reply: yes (go back), no (stay here), or something else (a new question).
 */
import { matchTopic, tokens } from "./topics";

const YES = /^(yes|yeah|yea|yep|yup|sure|ok|okay|please|go back|lets go back|lets do it|alright|sounds good|why not|of course|definitely)\b/;
const NO = /^(no|nope|nah|not now|not yet|later|maybe later|im good|stay|lets stay|keep going|dont)\b/;

export type Reply = "yes" | "no" | "other";

/** oldTopic: the parked topic's id, so "yes, back to stacks" isn't mistaken for a new stacks question. */
export function readReply(text: string, oldTopic?: string): Reply {
  const t = tokens(text).filter((w) => !["uh", "um", "hmm", "oh", "well", "so"].includes(w));
  const s = t.join(" ");
  const other = matchTopic(text);
  if (!s || (other && other.id !== oldTopic)) return "other"; // "no, how do heaps work?" is a new question
  if (NO.test(s)) return "no";
  if (YES.test(s) || (other && /\bback\b/.test(s))) return t.length <= 8 ? "yes" : "other";
  return "other";
}

/** "how do stacks work" -> "stacks", for the fallback question when the model didn't phrase one. */
export function topicName(question: string): string {
  return matchTopic(question)?.name.toLowerCase() ?? "what we were doing";
}
