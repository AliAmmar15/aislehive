'use client'
import { ChevronLeft, Users } from 'lucide-react'
import { useEffect } from 'react'
import { WaitingNotice } from '@/components/device-work'

export function Back({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return <button className="back" onClick={onClick}><span><ChevronLeft aria-hidden size={22} /></span>{label}</button>
}

const names = ['Photos', 'Lines', 'Count', 'Review']
export function Steps({ at }: { at: number }) {
  return (
    <div className="progress">
      <span>Step {at} of 4: {names[at - 1]}</span>
      <div aria-hidden>{names.map((name, i) => <i key={name} className={i < at ? 'reached' : ''} />)}</div>
    </div>
  )
}

export function Counting({ names: people }: { names: string[] }) {
  if (!people.length) return null
  const first = people.map((name) => name.split(' ')[0])
  const who = first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first.at(-1)} are` : `${first[0]} is`
  return <p className="counting" role="status"><Users aria-hidden size={18} />{who} counting this now</p>
}

/** Grey shapes in the layout of the finished list. */
export function Shapes() {
  return (
    <div className="shapes" role="status" aria-label="Loading">
      <i className="shape-button" />
      {[0, 1, 2].map((n) => <i key={n} />)}
    </div>
  )
}
export function Loading() {
  return <main className="sign-in"><h1>Deliveries</h1><Shapes /></main>
}

const messages = {
  offline: ['No signal', 'This hasn’t been opened on this device before, so it needs a signal.'],
  missing: ['Delivery not found', 'It isn’t in this store’s deliveries.'],
  error: ['Couldn’t load deliveries', 'Something went wrong on our side. Anything you entered is still on this device.'],
  'signed-out': ['Signed out', 'Sign in again to carry on.'],
} as const
export function Trouble({ kind, retry }: { kind: keyof typeof messages; retry: () => unknown }) {
  const [title, text] = messages[kind]
  return (
    <section className="card" role="alert">
      <h2>{title}</h2>
      <p>{text}</p>
      {kind === 'signed-out' ? <a className="button pine" href="/sign-in">Sign in</a> : <button onClick={retry}>Try again</button>}
    </section>
  )
}
export function NoSignal() {
  useEffect(() => {
    const again = () => window.location.reload()
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [])
  return (
    <main className="sign-in">
      <h1>No signal</h1>
      <WaitingNotice always />
      <p>Signing in needs a signal. This opens by itself when the signal is back. Anything already saved on this device is safe.</p>
      <button className="primary" onClick={() => window.location.reload()}>Try again</button>
    </main>
  )
}
