"""Live speech-to-text: relay the browser's mic audio to ElevenLabs Scribe realtime while the student talks.

Browser -> us:  binary frames of PCM16 mono 16 kHz audio; text {"type":"stop"} when they let go.
Us -> browser:  {"type":"ready"}, {"type":"partial","text"}, {"type":"final","text"}, {"type":"error","message"}.
The API key stays on the server.
"""
import asyncio
import base64
import json
import os
from urllib.parse import urlencode

from fastapi import WebSocket, WebSocketDisconnect
from websockets.asyncio.client import connect

URL = "wss://api.elevenlabs.io/v1/speech-to-text/realtime"
RATE = 16000
# Words Scribe should favour, so "stacks" isn't heard as something else. (Commit 13 will pull these from the topic dictionary.)
KEYTERMS = [
    "data structure", "algorithm", "array", "linked list", "node", "pointer", "stack", "push", "pop", "queue",
    "enqueue", "dequeue", "hash table", "hash map", "tree", "binary tree", "binary search tree", "BST", "heap",
    "trie", "graph", "BFS", "DFS", "Dijkstra", "recursion", "big O", "binary search", "sorting", "merge sort",
    "quicksort", "dynamic programming", "two pointers", "sliding window",
]
ERRORS = {
    "error", "auth_error", "quota_exceeded", "commit_throttled", "unaccepted_terms", "rate_limited", "queue_overflow",
    "resource_exhausted", "session_time_limit_exceeded", "input_error", "invalid_request", "chunk_size_exceeded",
    "insufficient_audio_activity", "transcriber_error",
}


def chunk(audio: bytes, commit: bool = False) -> str:
    return json.dumps({
        "message_type": "input_audio_chunk",
        "audio_base_64": base64.b64encode(audio).decode(),
        "commit": commit,
        "sample_rate": RATE,
    })


async def relay(ws: WebSocket):
    await ws.accept()
    key = os.getenv("ELEVENLABS_API_KEY")
    if not key:
        await ws.send_json({"type": "error", "message": "ELEVENLABS_API_KEY not set"})
        return await ws.close()
    model = os.getenv("STT_REALTIME_MODEL", "scribe_v2_realtime")
    params = [("model_id", model), ("audio_format", f"pcm_{RATE}"), ("language_code", "en"), ("commit_strategy", "manual")]
    params += [("keyterms", k) for k in KEYTERMS]
    url = f"{URL}?{urlencode(params)}"

    committed: list[str] = []
    partial = ""
    stopped = asyncio.Event()  # browser let go
    final_sent = False

    async def finish():
        nonlocal final_sent
        if final_sent:
            return
        final_sent = True
        text = " ".join(t for t in committed if t).strip() or partial.strip()
        print(f"[stt-live] {text!r}", flush=True)
        await ws.send_json({"type": "final", "text": text})

    try:
        async with connect(url, additional_headers={"xi-api-key": key}, open_timeout=5) as up:
            async def upstream():  # browser -> ElevenLabs
                while True:
                    m = await ws.receive()
                    if m["type"] == "websocket.disconnect":
                        raise WebSocketDisconnect()
                    if m.get("bytes"):
                        await up.send(chunk(m["bytes"]))
                    elif m.get("text") and json.loads(m["text"]).get("type") == "stop":
                        await up.send(chunk(b"", commit=True))
                        stopped.set()
                        return

            async def downstream():  # ElevenLabs -> browser
                nonlocal partial
                async for raw in up:
                    msg = json.loads(raw)
                    kind = msg.get("message_type")
                    if kind == "session_started":
                        await ws.send_json({"type": "ready"})
                    elif kind == "partial_transcript":
                        partial = msg.get("text", "")
                        live = " ".join([*committed, partial]).strip()
                        if live:
                            await ws.send_json({"type": "partial", "text": live})
                    elif kind in ("committed_transcript", "committed_transcript_with_timestamps"):
                        if kind == "committed_transcript":
                            committed.append(msg.get("text", "").strip())
                            partial = ""
                        if stopped.is_set():
                            return await finish()
                    elif kind in ERRORS:
                        if kind == "insufficient_audio_activity" and stopped.is_set():
                            return await finish()
                        raise RuntimeError(f"{kind}: {msg.get('error', '')}")

            up_task = asyncio.create_task(upstream())
            down_task = asyncio.create_task(downstream())
            try:
                await asyncio.wait({up_task, down_task}, return_when=asyncio.FIRST_COMPLETED)
                if down_task.done():
                    down_task.result()  # raises if ElevenLabs reported an error
                else:
                    up_task.result()  # raises if the browser went away
                    # let go: wait briefly for the committed text, then send whatever we have
                    await asyncio.wait({down_task}, timeout=3)
                    if down_task.done():
                        down_task.result()
            finally:
                down_task.cancel()
                up_task.cancel()
            await finish()
    except WebSocketDisconnect:
        return
    except Exception as e:  # upstream failed: the browser falls back to the recorded clip
        print(f"[stt-live] {e}", flush=True)
        try:
            await ws.send_json({"type": "error", "message": str(e)[:200]})
        except Exception:
            pass
    try:
        await ws.close()
    except Exception:
        pass
