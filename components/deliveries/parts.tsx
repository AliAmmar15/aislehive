'use client'
import { ChevronLeft, TriangleAlert, Users } from 'lucide-react'
import { useEffect } from 'react'
import { WaitingNotice } from '@/components/device-work'
import { Meter } from '@/components/meter'
import { reloadWhenBack } from '@/lib/device/signal'

export function Back({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return <button className="back" onClick={onClick}><span><ChevronLeft aria-hidden size={22} /></span>{label}</button>
}

const names = ['Photos', 'Lines', 'Count', 'Review']
export function Steps({ at }: { at: number }) {
  return (
    <div className="progress">
      <span>Step {at} of 4: {names[at - 1]}</span>
      <Meter part={at} whole={4} />
    </div>
  )
}

export function Counting({ names: people }: { names: string[] }) {
  if (!people.length) return null
  const first = people.map((name) => name.split(' ')[0])
  const who = first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first.at(-1)} are` : `${first[0]} is`
  return <p className="counting" role="status"><Users aria-hidden size={18} />{who} counting this now</p>
}

/** Pale shapes in the layout of the finished screen. The corner is cut only for someone who will get an arrow. */
export function Shapes({ detail, arrow }: { detail?: boolean; arrow?: boolean }) {
  return (
    <div className="shapes" role="status" aria-label="Loading">
      {detail ? <div className={arrow ? 'shape-card notched' : 'shape-card'}>{arrow && <i />}</div> : <i className="shape-button" />}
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
    <section className="panel trouble" role="alert">
      <TriangleAlert aria-hidden size={28} />
      <h2>{title}</h2>
      <p>{text}</p>
      {kind === 'signed-out' ? <a className="button pine" href="/sign-in">Sign in</a> : <button className="primary" onClick={retry}>Try again</button>}
    </section>
  )
}
export function NoSignal() {
  useEffect(reloadWhenBack, [])
  return (
    <main className="sign-in">
      <WaitingNotice always />
      <h1>No signal</h1>
      <p>Signing in needs a signal. This opens by itself when the signal is back. Anything already saved on this device is safe.</p>
      <button className="primary" onClick={() => window.location.reload()}>Try again</button>
    </main>
  )
}
