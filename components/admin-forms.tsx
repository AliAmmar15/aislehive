'use client'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { send } from '@/lib/send'

export function ResetPin({ memberId, name }: { memberId: string; name: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const pin = new FormData(event.currentTarget).get('pin')
    const failed = await send('/api/team/pin', { memberId, pin })
    setMessage(failed ?? 'New PIN saved.')
    if (failed) return
    setOpen(false)
    router.refresh()
  }

  return (
    <>
      {open ? (
        <form method="post" onSubmit={submit} className="row">
          <input
            name="pin" type="password" inputMode="numeric" autoComplete="off" pattern="\d{4}" maxLength={4}
            required autoFocus aria-label={`New PIN for ${name}`} placeholder="4 digits"
          />
          <button className="primary">Save</button>
        </form>
      ) : (
        <button onClick={() => { setOpen(true); setMessage(null) }} aria-label={`Set new PIN for ${name}`}>
          Set new PIN
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </>
  )
}

export function AddDevice() {
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const failed = await send('/api/devices', Object.fromEntries(new FormData(event.currentTarget)))
    if (failed) setError(failed)
    else window.location.replace('/sign-in')
  }

  return (
    <form method="post" onSubmit={submit} className="stack">
      <label>
        Device name
        <input name="name" maxLength={60} placeholder="Back door tablet" required />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary">Make this a shared device</button>
    </form>
  )
}

export function RemoveDevice({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    if (!window.confirm(`Remove ${name}? Anyone signed in on it is signed out.`)) return
    const failed = await send('/api/devices', { id }, 'DELETE')
    setError(failed)
    if (!failed) router.refresh()
  }

  return (
    <>
      <button onClick={remove} aria-label={`Remove ${name}`}>Remove</button>
      {error && <p role="alert" className="error">{error}</p>}
    </>
  )
}
