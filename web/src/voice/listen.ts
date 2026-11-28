/**
 * Speech-to-text while you talk: mic audio streams as PCM16 to the backend's /stt-live socket (ElevenLabs Scribe
 * realtime), so partial text arrives as you speak and the final text right after you let go.
 * A clip is recorded alongside; if the live path fails, that clip goes to /stt instead (the old way).
 */
const API = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const LIVE_URL = API.replace(/^http/, "ws") + "/stt-live";
const RATE = 16000;

// Runs on the audio thread: hands each block of mic samples to the main thread.
const WORKLET = `registerProcessor("tap", class extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
});`;

/** One talk turn's live socket. Audio sent before it opens is queued. */
class LiveTurn {
  private ws: WebSocket;
  private queue: ArrayBuffer[] = [];
  private final: Promise<string | null>;
  failed = false;

  constructor(onPartial: (t: string) => void) {
    this.ws = new WebSocket(LIVE_URL);
    this.ws.binaryType = "arraybuffer";
    this.ws.onopen = () => { this.queue.forEach((b) => this.ws.send(b)); this.queue = []; };
    this.final = new Promise((resolve) => {
      this.ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "partial") onPartial(m.text);
        else if (m.type === "final") resolve(m.text ?? "");
        else if (m.type === "error") { console.warn("[stt-live]", m.message); this.failed = true; resolve(null); }
      };
      this.ws.onerror = this.ws.onclose = () => { this.failed = true; resolve(null); };
    });
  }

  send(pcm: ArrayBuffer) {
    if (this.failed) return;
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm);
    else if (this.ws.readyState === WebSocket.CONNECTING) this.queue.push(pcm);
  }

  /** Let go: the final text, or null if the live path failed (then use the recorded clip). */
  async finish(): Promise<string | null> {
    const sendStop = () => this.ws.send(JSON.stringify({ type: "stop" }));
    if (this.ws.readyState === WebSocket.OPEN) sendStop();
    else if (this.ws.readyState === WebSocket.CONNECTING) this.ws.addEventListener("open", sendStop);
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), 4000));
    const text = await Promise.race([this.final, timeout]);
    this.close();
    return text;
  }

  close() {
    this.ws.onclose = null;
    if (this.ws.readyState <= WebSocket.OPEN) this.ws.close();
  }
}

/** Mic samples at the device rate -> 16 kHz PCM16, sent in ~100 ms frames. */
class Pcm16 {
  private out: number[] = [];
  private acc = 0; // running sum of input samples for the current output sample
  private n = 0; // how many input samples are in it
  private due = 0; // input samples per output sample still owed
  constructor(private inRate: number, private emit: (b: ArrayBuffer) => void) {}
  /** Averages each window of input samples into one output sample: a box low-pass, so downsampling doesn't alias. */
  push(f: Float32Array) {
    const step = this.inRate / RATE;
    for (const x of f) {
      if (this.due <= 0) this.due += step;
      this.acc += x;
      this.n++;
      if (--this.due <= 0) {
        const v = Math.max(-1, Math.min(1, this.acc / this.n));
        this.out.push(v < 0 ? v * 0x8000 : v * 0x7fff);
        this.acc = this.n = 0;
      }
    }
    if (this.out.length >= RATE / 10) this.flush();
  }
  flush() {
    if (!this.out.length) return;
    this.emit(Int16Array.from(this.out).buffer);
    this.out = [];
  }
}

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
  private ctx: AudioContext | null = null;
  private tap: AudioWorkletNode | null = null;
  private live: LiveTurn | null = null;
  private pcm: Pcm16 | null = null;

  /** onLevel: 0..1 mic loudness while recording, for the meter. onPartial: live transcript so far. */
  constructor(
    private onLevel: (v: number) => void,
    private onError: (msg: string) => void,
    private onPartial: (text: string) => void = () => {},
  ) {}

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
    await this.startLive();
  }

  private async startLive() {
    try {
      const ctx = this.audioCtx();
      if (!this.tap) {
        await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })));
        this.tap = new AudioWorkletNode(ctx, "tap");
        ctx.createMediaStreamSource(this.stream!).connect(this.tap);
        const mute = ctx.createGain(); // keeps the node pulled by the graph without playing the mic back
        mute.gain.value = 0;
        this.tap.connect(mute).connect(ctx.destination);
      }
      const live = new LiveTurn(this.onPartial);
      const pcm = new Pcm16(ctx.sampleRate, (b) => live.send(b));
      this.live = live;
      this.pcm = pcm;
      this.tap.port.onmessage = (e) => { if (this.live === live) pcm.push(e.data); };
    } catch (e) {
      console.warn("[stt-live] unavailable, using recorded clip", e);
      this.live = null;
    }
  }

  private audioCtx() {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  }

  /** Stop recording and return the transcript ("" if nothing usable was said). */
  async stop(): Promise<string> {
    const rec = this.rec;
    this.rec = null;
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
    const live = this.live;
    this.live = null;
    if (!rec || rec.state === "inactive") { live?.close(); return ""; }
    this.pcm?.flush();
    const [liveText] = await Promise.all([
      live ? live.finish() : Promise.resolve(null),
      new Promise<void>((resolve) => { rec.onstop = () => resolve(); rec.stop(); }),
    ]);
    if (liveText?.trim()) return liveText.trim(); // empty or failed: try the recorded clip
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
    this.live?.close();
    this.live = null;
    if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    this.rec = null;
  }

  private meter() {
    if (!this.stream) return;
    if (!this.analyser) {
      const ctx = this.audioCtx();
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
