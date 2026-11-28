/**
 * Speech-to-text by recording: the mic records a clip while you talk, then the backend transcribes it
 * (ElevenLabs Scribe). Works in every browser, unlike the built-in recognizer.
 */
const API = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export const canListen = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

const MIME = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(
  (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(m),
) ?? "";

export class Listener {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private analyser: AnalyserNode | null = null;
  private raf = 0;

  /** onLevel: 0..1 mic loudness while recording, for the meter. */
  constructor(private onLevel: (v: number) => void, private onError: (msg: string) => void) {}

  get active() {
    return this.rec?.state === "recording";
  }

  async start() {
    if (this.active) return;
    try {
      this.stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      this.onError(`Microphone blocked: ${(e as Error).message}. Allow mic access for this site in your browser settings.`);
      return;
    }
    this.chunks = [];
    const rec = new MediaRecorder(this.stream, MIME ? { mimeType: MIME } : undefined);
    rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    rec.start(250);
    this.rec = rec;
    this.meter();
  }

  /** Stop recording and return the transcript ("" if nothing usable was said). */
  async stop(): Promise<string> {
    const rec = this.rec;
    this.rec = null;
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
    if (!rec || rec.state === "inactive") return "";
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      rec.stop();
    });
    const blob = new Blob(this.chunks, { type: rec.mimeType || MIME || "audio/webm" });
    if (blob.size < 2000) return ""; // just a click
    try {
      const r = await fetch(`${API}/stt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio_b64: await toBase64(blob), mime: blob.type }),
      });
      if (!r.ok) throw new Error(await r.text());
      return ((await r.json()).text ?? "").trim();
    } catch (e) {
      this.onError(`Couldn't transcribe: ${(e as Error).message.slice(0, 200)}`);
      return "";
    }
  }

  cancel() {
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
    if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    this.rec = null;
  }

  private meter() {
    if (!this.stream) return;
    if (!this.analyser) {
      const ctx = new AudioContext();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 512;
      ctx.createMediaStreamSource(this.stream).connect(this.analyser);
    }
    const buf = new Uint8Array(this.analyser.fftSize);
    const tick = () => {
      if (!this.active || !this.analyser) return;
      this.analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      this.onLevel(Math.min(1, peak / 64));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
