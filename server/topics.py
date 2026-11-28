"""Topic dictionary (lessons/topics.json), shared with the browser. Mirrors web/src/lesson/topics.ts (full text only)."""
import json
import re
from pathlib import Path

DATA = json.loads((Path(__file__).parent.parent / "lessons" / "topics.json").read_text())
TOPICS: list[dict] = DATA["topics"]

NAME_W, WORD_W, MIN_SCORE, MARGIN = 3, 1, 3, 1.5


def tokens(text: str) -> list[str]:
    text = re.sub(r"['’]", "", text.lower())
    return re.sub(r"[^a-z0-9]+", " ", text).split()


def _stem(w: str) -> str:
    return w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


_PHRASES = sorted(
    [(t, [_stem(w) for w in tokens(p)], NAME_W) for t in TOPICS for p in t["names"]]
    + [(t, [_stem(w) for w in tokens(p)], WORD_W) for t in TOPICS for p in t["words"]],
    key=lambda ph: -len(ph[1]),
)


def score_topics(text: str) -> list[tuple[dict, float]]:
    toks = [_stem(w) for w in tokens(text)]
    used = [False] * len(toks)
    scores: dict[str, float] = {}
    by_id = {t["id"]: t for t in TOPICS}
    for topic, words, weight in _PHRASES:
        n = len(words)
        for i in range(len(toks) - n + 1):
            if any(used[i:i + n]) or toks[i:i + n] != words:
                continue
            used[i:i + n] = [True] * n
            scores[topic["id"]] = scores.get(topic["id"], 0) + weight
    return sorted(((by_id[k], v) for k, v in scores.items()), key=lambda kv: -kv[1])


def match_topic(text: str) -> dict | None:
    ranked = score_topics(text)
    if not ranked or ranked[0][1] < MIN_SCORE:
        return None
    if len(ranked) > 1 and ranked[0][1] < ranked[1][1] * MARGIN:
        return None
    return ranked[0][0]


def keyterms(max_chars: int = 900) -> list[str]:
    """Topic names for the speech recognizer to favour (names first, then related words).
    Scribe realtime rejects the session if the terms total more than 1000 characters, so stay under that."""
    seen: list[str] = []
    total = 0
    for field in ("names", "words"):
        for t in TOPICS:
            for p in t[field]:
                if p in seen or total + len(p) > max_chars:
                    continue
                seen.append(p)
                total += len(p)
    return seen
