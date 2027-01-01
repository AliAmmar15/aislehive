'use client'
import { type FormEvent, useState } from 'react'
import { openApp } from '@/components/sign-in'
import { send } from '@/lib/send'

export function InviteForm({ token, email }: { token: string; email: string }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    const failed = await send('/api/invite', { ...Object.fromEntries(new FormData(event.currentTarget)), token })
    if (!failed) return openApp()
    setError(failed)
    setBusy(false)
  }

  return (
    <form method="post" onSubmit={submit} className="stack">
      <label>
        Email
        <input name="email" type="email" autoComplete="username" maxLength={200} defaultValue={email} required />
      </label>
      <label>
        Password
        <input
          name="password" type={shown ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none"
          minLength={10} maxLength={200} aria-describedby="password-help" required
        />
      </label>
      <p id="password-help" className="note">At least 10 characters.</p>
      <button type="button" className="plain" onClick={() => setShown(!shown)}>
        {shown ? 'Hide password' : 'Show password'}
      </button>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>Save and sign in</button>
    </form>
  )
}
