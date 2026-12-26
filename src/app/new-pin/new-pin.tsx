"use client";
import { useState } from "react";
import { IdleSignOut } from "@/components/idle-sign-out";
import { PinPad } from "@/components/pin-pad";
import { go, send } from "@/components/send";

export function NewPin() {
  const [first, setFirst] = useState("");
  const [problem, setProblem] = useState("");

  return (
    <>
      <IdleSignOut />
      <div className="tight">
        <h1>{first ? "Enter it once more" : "Choose your own PIN"}</h1>
        <p className="muted">Only you should know it. Your admin cannot see it.</p>
      </div>
      {problem && !first && <p className="error" role="alert">{problem}</p>}
      <PinPad key={first} onPin={async (pin) => {
        setProblem("");
        if (!first) return setFirst(pin);
        const answer = pin === first
          ? await send("/api/new-pin", { pin })
          : { ok: false as const, error: "Those two did not match. Start again." };
        if (answer.ok) return go("/home");
        setProblem(answer.error);
        setFirst("");
      }} />
    </>
  );
}
