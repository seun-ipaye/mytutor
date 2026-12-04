/**
 * "Don't talk, just show me": the student wants the animation without narration (and the opposite, "talk me
 * through it"). Matched on the transcript itself, so it works mid-sort without a round trip to the model.
 */
const QUIET = [
  /\b(don'?t|do not|stop|no|quit|without)\s+(talk|talking|narrat\w*|explain\w*|speak\w*|saying anything|the commentary)\b/,
  /\b(be|keep|stay)\s+(quiet|silent)\b/,
  /\b(silently|in silence|on mute|mute)\b/,
  /\b(just|only)\s+(show|play|animate|run|watch|the animation|the steps)\b/,
  /\bshut up\b/,
];
const TALK = [
  /\b(you can|start|go back to|keep)\s+(talk|talking|explain\w*|narrat\w*)\b/,
  /\b(talk|walk|explain)\s+(me\s+)?(through|it)\b/,
  /\bwith (talking|narration|explanation)\b/,
];

const norm = (t: string) => t.toLowerCase().replace(/[’`]/g, "'");
export const wantsQuiet = (text: string) => { const t = norm(text); return !wantsTalk(t) && QUIET.some((r) => r.test(t)); };
export const wantsTalk = (text: string) => TALK.some((r) => r.test(norm(text)));
