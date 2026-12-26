"use client";
import { useState, type FormEvent } from "react";
import { go, send } from "@/components/send";

export function InviteForm({ token, email }: { token: string; email: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const answer = await send("/api/invite", { ...Object.fromEntries(form), token });
    if (answer.ok) return go("/home");
    setBusy(false);
    setError(answer.error);
  }

  return (
    <form className="stack" method="post" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="username" defaultValue={email} required /></label>
      <label>
        Password
        <input name="password" type="password" autoComplete="new-password" minLength={10} required />
        <span className="muted small">At least 10 characters.</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}>{busy ? "Saving…" : "Save and sign in"}</button>
    </form>
  );
}
