"""mytutor backend. Run: uvicorn app:api --reload --port 8000"""
import asyncio
import json
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv()

import budget  # noqa: E402
from llm import LLMError  # noqa: E402
from stt import STTError, transcribe  # noqa: E402
from stt_stream import relay  # noqa: E402
from tts import TTSError, synthesize  # noqa: E402
from tutor import answer, aside, continuation, ensure_asks, lesson, ok_image  # noqa: E402

api = FastAPI(title="mytutor")
api.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@api.get("/health")
def health():
    return {"ok": True}


# Your handwriting (H2): the capture page (web ?glyphs) saves every character you write here; H3 draws with it.
GLYPHS = Path(__file__).resolve().parent.parent / "lessons" / "glyphs.json"


@api.get("/glyphs")
def get_glyphs():
    return json.loads(GLYPHS.read_text()) if GLYPHS.exists() else {"version": 1, "glyphs": {}}


@api.put("/glyphs")
async def put_glyphs(req: Request):
    body = await req.body()
    if len(body) > 8_000_000:
        raise HTTPException(413, "too big")
    data = json.loads(body)
    if not isinstance(data, dict) or not isinstance(data.get("glyphs"), dict):
        raise HTTPException(400, "expected {glyphs: {char: [sample, ...]}}")
    GLYPHS.write_text(json.dumps(data, separators=(",", ":")))
    n = sum(len(v) for v in data["glyphs"].values())
    print(f"[glyphs] saved {n} samples of {len(data['glyphs'])} characters", flush=True)
    return {"ok": True, "samples": n}


class TTSRequest(BaseModel):
    text: str


@api.post("/tts")
async def tts(req: TTSRequest):
    """Speech for one beat, with a start time for every character (drives op timing)."""
    try:
        return await synthesize(req.text)
    except TTSError as e:
        print(f"[tts] {e}", flush=True)
        raise HTTPException(503, str(e))


class STTRequest(BaseModel):
    audio_b64: str
    mime: str = "audio/webm"


@api.post("/stt")
async def stt(req: STTRequest):
    """A recorded clip of the student talking -> text."""
    try:
        text = await transcribe(req.audio_b64, req.mime)
        print(f"[stt] {text!r}", flush=True)
        return {"text": text}
    except STTError as e:
        print(f"[stt] {e}", flush=True)
        raise HTTPException(503, str(e))


@api.websocket("/stt-live")
async def stt_live(ws: WebSocket):
    """Live transcription while the student talks (see stt_stream.py)."""
    await relay(ws)


@api.websocket("/ws")
async def session(ws: WebSocket):
    """
    One tutoring session. Every client request carries a stream id (sid); replies echo it so the client can ignore stale ones.
      {"type":"ask", sid, question, predrawn?, image?}   image: PNG data URL of the board + student's ink                       -> beat* , done
      {"type":"interrupt", sid, question, topic, said, upcoming, board}
                                                            -> beat* , then{resume|replan, bridge} , [beat* if replan] , done
                                                            or then{switch, ask} , beat* (fresh lesson) , done
      {"type":"answer", sid, question, expect, answer, topic, said, upcoming, board, image?}
                                                            -> beat* , then{resume, bridge} , done
      {"type":"cancel"}
    """
    await ws.accept()
    await ws.send_json({"type": "hello"})
    task: asyncio.Task | None = None

    async def send(sid, **msg):
        await ws.send_json({"sid": sid, **msg})

    async def guarded(sid, label: str, body):
        n = 0
        try:
            if not budget.take():
                await send(sid, type="error", message="Daily Meta API cap reached (MAX_SPEND_CALLS_PER_DAY)")
                return
            n = await body()
        except LLMError as e:
            print(f"[tutor] {e}", flush=True)
            await send(sid, type="error", message=str(e))
        except asyncio.CancelledError:
            raise
        finally:
            print(f"[tutor] {label}: {n} beats", flush=True)
            if n == 0:
                await send(sid, type="error", message="The model replied but no beats could be read — see server/.cache/")
            await send(sid, type="done", beats=n)

    async def run_lesson(sid, question: str, predrawn: str = "", image: str = ""):
        async def body():
            n = 0
            async for beat in ensure_asks(lesson(question, predrawn, image)):
                n += 1
                await send(sid, type="beat", beat=beat)
            return n
        await guarded(sid, f"lesson {question!r}", body)

    async def run_interrupt(sid, m: dict):
        q, topic = m.get("question", ""), m.get("topic", "")
        said, upcoming, board = m.get("said", ""), m.get("upcoming", ""), m.get("board", "")
        image = ok_image(m.get("image"))

        async def body():
            n, decision, aside_beats = 0, None, []
            async for kind, val in aside(q, topic, said, upcoming, board, image):
                if kind == "beat":
                    n += 1
                    aside_beats.append(val)
                    await send(sid, type="beat", beat=val)
                elif decision is None:
                    decision = val
            decision = decision or {"then": "resume", "bridge": ""}
            print(f"[tutor] interrupt {q!r} -> {decision}", flush=True)
            await send(sid, type="then", **decision)
            if decision["then"] == "switch" and budget.take():  # a different topic: teach it fresh, the old lesson stays parked
                async for beat in ensure_asks(lesson(q, "", image)):
                    n += 1
                    await send(sid, type="beat", beat=beat)
            elif decision["then"] == "replan" and budget.take():
                async for beat in continuation(q, topic, said, board, aside_beats):
                    n += 1
                    await send(sid, type="beat", beat=beat)
            return n
        await guarded(sid, f"interrupt {q!r}", body)

    async def run_answer(sid, m: dict):
        """The student answered the tutor's question: reply (grade / walk through it), then resume the lesson."""
        reply = m.get("answer", "")

        async def body():
            n, decision = 0, None
            async for kind, val in answer(m.get("question", ""), m.get("expect", ""), reply, m.get("topic", ""),
                                          m.get("said", ""), m.get("upcoming", ""), m.get("board", ""),
                                          ok_image(m.get("image"))):
                if kind == "beat":
                    n += 1
                    await send(sid, type="beat", beat=val)
                elif decision is None:
                    decision = val
            await send(sid, type="then", **(decision or {"then": "resume", "bridge": ""}))
            return n
        await guarded(sid, f"answer {reply!r}", body)

    try:
        while True:
            msg = json.loads(await ws.receive_text())
            kind, sid = msg.get("type"), msg.get("sid")
            if kind in ("ask", "interrupt", "answer", "cancel") and task and not task.done():
                task.cancel()  # a new request always supersedes the old stream
            if kind == "ask" and msg.get("question", "").strip():
                task = asyncio.create_task(run_lesson(sid, msg["question"].strip(), str(msg.get("predrawn") or ""), ok_image(msg.get("image"))))
            elif kind == "answer" and msg.get("answer", "").strip():
                task = asyncio.create_task(run_answer(sid, msg))
            elif kind == "interrupt" and msg.get("question", "").strip():
                task = asyncio.create_task(run_interrupt(sid, msg))
    except WebSocketDisconnect:
        if task:
            task.cancel()
