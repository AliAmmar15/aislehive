"use client";
import { useEffect, useState } from "react";

/** Calls onPin once four digits are in. Return a message to show it and start again. */
export function PinPad({ onPin }: { onPin: (pin: string) => Promise<string | void> }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function press(digit: string) {
    if (busy || pin.length === 4) return;
    const next = pin + digit;
    setPin(next);
    setError("");
    if (next.length < 4) return;
    setBusy(true);
    const problem = await onPin(next);
    setPin("");
    setBusy(false);
    if (problem) setError(problem);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key);
      if (event.key === "Backspace") setPin((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="stack">
      <div className="dots" role="status" aria-label={`${pin.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? "on" : ""} />)}
      </div>
      <div className="pad">
        {[..."123456789"].map((d) => <button key={d} disabled={busy} onClick={() => press(d)}>{d}</button>)}
        <span />
        <button disabled={busy} onClick={() => press("0")}>0</button>
        <button className="word" disabled={busy} onClick={() => setPin(pin.slice(0, -1))}>Delete</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
