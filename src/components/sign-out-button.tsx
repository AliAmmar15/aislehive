"use client";
import { useState } from "react";
import { go, send } from "./send";

export function SignOutButton() {
  const [failed, setFailed] = useState(false);
  return (
    <button onClick={async () => {
      const answer = await send("/api/sign-out");
      if (answer.ok) go("/"); else setFailed(true);
    }}>
      {failed ? "Try again" : "Sign out"}
    </button>
  );
}
