import { useEffect, useRef, useState } from "react";

export type Status = "connecting" | "open" | "closed";
const WS_URL = import.meta.env.VITE_WS_URL ?? "ws://localhost:8000/ws";

/**
 * One WebSocket per tutoring session. Messages are JSON with a `type` field.
 * If the connection drops (backend restarted, wifi blip), it reconnects by itself, backing off up to 5s.
 * A request that was in flight when it dropped is lost: ask again.
 */
export function useSession(onMessage: (msg: { type: string; [k: string]: unknown }) => void) {
  const [status, setStatus] = useState<Status>("connecting");
  const ws = useRef<WebSocket | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    let alive = true, tries = 0, timer = 0;
    const connect = () => {
      const sock = new WebSocket(WS_URL);
      ws.current = sock;
      sock.onopen = () => { tries = 0; setStatus("open"); };
      sock.onclose = () => {
        if (!alive) return;
        setStatus("closed");
        timer = window.setTimeout(connect, Math.min(5000, 500 * 2 ** tries++));
      };
      sock.onmessage = (e) => handler.current(JSON.parse(e.data));
    };
    connect();
    return () => { alive = false; clearTimeout(timer); ws.current?.close(); };
  }, []);

  const send = (msg: object) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify(msg));
  return { status, send };
}
