'use client'
import { Check } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { save } from '@/lib/device/person'
import { OPEN_DELIVERY_IDLE_SECONDS, SHARED_DEVICE_IDLE_SECONDS } from '@/lib/idle'
import { initialsOf } from '@/lib/initials'
import { send } from '@/lib/send'

// A full page load, so nothing from an earlier sign-in stays in the browser's memory.
export const openApp = () => {
  save('active', Date.now())
  window.location.replace('/')
}

export function PasswordForm() {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    const failed = await send(
      '/api/sign-in/password',
      Object.fromEntries(new FormData(event.currentTarget)),
    )
    if (!failed) return openApp()
    setError(failed)
    setBusy(false)
  }

  return (
    <form method="post" onSubmit={submit} className="stack">
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>Sign in</button>
    </form>
  )
}

export function PinPad({ people }: { people: { id: string; name: string }[] }) {
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function press(digit: string) {
    const next = pin + digit
    setError(null)
    setPin(next)
    if (next.length < 4) return
    setBusy(true)
    const failed = await send('/api/sign-in/pin', { memberId: person?.id, pin: next })
    if (!failed) return openApp()
    setError(failed)
    setPin('')
    setBusy(false)
  }

  if (!person) {
    return (
      <>
        <div className="heading"><h1>Who is signing in?</h1><p>Tap your name, then enter your PIN.</p></div>
        <div className="names">
          {people.map((p) => (
            <button key={p.id} className="tile" onClick={() => setPerson(p)}>
              <span className="initials" aria-hidden>{initialsOf(p.name)}</span>{p.name}
            </button>
          ))}
        </div>
      </>
    )
  }

  return (
    <>
      <h1 className="hidden-text">Enter the PIN for {person.name}</h1>
      <div className="chosen">
        <span className="initials" aria-hidden>{initialsOf(person.name)}<i><Check size={12} strokeWidth={3} /></i></span>
        <strong>{person.name}</strong>
        <button disabled={busy} onClick={() => { setPerson(null); setPin(''); setError(null) }}>Not you?</button>
      </div>
      <p className="center">Enter your PIN</p>
      <p className="dots" role="status" aria-label={`${pin.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? 'full' : ''} />)}
      </p>
      {error && <p role="alert" className="error center">{error}</p>}
      <div className="pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} disabled={busy} onClick={() => press(d)}>{d}</button>
        ))}
        <button className="quiet" disabled={busy} onClick={() => setPin('')}>Clear</button>
        <button disabled={busy} onClick={() => press('0')}>0</button>
        <button className="quiet" disabled={busy} onClick={() => setPin(pin.slice(0, -1))}>Delete</button>
      </div>
      <p className="note center">
        Signs you out after {SHARED_DEVICE_IDLE_SECONDS / 60} minutes without a tap, or {OPEN_DELIVERY_IDLE_SECONDS / 60} with a delivery open.
      </p>
    </>
  )
}
