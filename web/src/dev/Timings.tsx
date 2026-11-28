/** ?dev readout: average latency per moment, counted from when you stop talking / press Send. */
import { useEffect, useState } from "react";
import { averages, MARKS, onTimings, resetTimings } from "./timing";

export function Timings() {
  const [, tick] = useState(0);
  useEffect(() => onTimings(() => tick((n) => n + 1)), []);
  const rows = (["ask", "interrupt"] as const).map((k) => [k, averages(k)] as const).filter(([, a]) => a.n);
  return (
    <div className="timings">
      <b>latency avg</b>
      {rows.length === 0 && <span> no turns yet</span>}
      {rows.map(([k, a]) => (
        <span key={k}>
          {k} ×{a.n}: {MARKS.filter((m) => a[m] !== undefined).map((m) => `${m} ${(a[m]! / 1000).toFixed(2)}s`).join(" · ")}
        </span>
      ))}
      <button onClick={resetTimings}>reset</button>
    </div>
  );
}
