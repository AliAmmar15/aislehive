'use client'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { send } from '@/lib/send'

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
