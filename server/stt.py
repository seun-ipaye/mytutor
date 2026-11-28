"""Speech-to-text via ElevenLabs Scribe. The browser records a clip; we forward it and return the text."""
import base64
import os

import httpx

API = "https://api.elevenlabs.io/v1/speech-to-text"


class STTError(Exception):
    pass


async def transcribe(audio_b64: str, mime: str) -> str:
    key = os.getenv("ELEVENLABS_API_KEY")
    if not key:
        raise STTError("ELEVENLABS_API_KEY not set")
    audio = base64.b64decode(audio_b64)
    if len(audio) < 1000:
        return ""  # a click, not speech
    ext = "mp4" if "mp4" in mime else "ogg" if "ogg" in mime else "webm"
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(
            API,
            headers={"xi-api-key": key},
            data={"model_id": os.getenv("STT_MODEL", "scribe_v2"), "language_code": "en", "tag_audio_events": "false"},
            files={"file": (f"clip.{ext}", audio, mime or "application/octet-stream")},
        )
    if r.status_code != 200:
        raise STTError(f"ElevenLabs STT {r.status_code}: {r.text[:200]}")
    return (r.json().get("text") or "").strip()
