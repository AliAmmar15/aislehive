"use client";
import { useState, type FormEvent } from "react";
import { go, send } from "@/components/send";

export function SignInForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const answer = await send("/api/sign-in", Object.fromEntries(form));
    if (answer.ok) return go("/home");
    setBusy(false);
    setError(answer.error);
  }

  return (
    <form className="stack" method="post" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
