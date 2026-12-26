'use client'
import { useEffect, useRef, useState } from 'react'
import { ago } from '@/lib/deliveries'
import { beforeLeaving, leave } from '@/lib/device/leave'
import { outboxState } from '@/lib/device/outbox'
import { save, saved } from '@/lib/device/person'
import { send } from '@/lib/send'
import { waitingText } from './device-work'

export function SignOutButton() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [waiting, setWaiting] = useState<{ deliveries: number; oldest: string | null } | null>(null)

  async function ask() {
    await Promise.allSettled([...beforeLeaving].map((finish) => finish()))
    const state = await outboxState().catch(() => null)
    if (!state?.deliveries) return leave()
    setWaiting(state)
    dialog.current?.showModal()
  }

  return (
    <>
      <button className="sign-out" onClick={ask}>Sign out</button>
      <dialog ref={dialog} aria-label="Work is still waiting to upload">
        {waiting && (
          <div className="stack">
            <h2>{waitingText(waiting.deliveries)}</h2>
            <p>
              {waiting.oldest && `The oldest is from ${ago(waiting.oldest)}. `}
              It stays locked on this device and uploads when AisleHive is open with a signal.
              Don’t clear this browser before then.
            </p>
            <button className="primary" onClick={() => dialog.current?.close()}>Stay signed in</button>
            <button onClick={leave}>Sign out anyway</button>
          </div>
        )}
      </dialog>
    </>
  )
}

/** Signs out an unattended shared device. The server applies the same limit by itself. */
export function IdleSignOut({ seconds, openDelivery = null }: { seconds: number; openDelivery?: string | null }) {
  useEffect(() => {
    let lastActive = Date.now()
    let lastReported = 0
    let leaving = false

    const report = () => {
      lastReported = Date.now()
      save('active', lastReported)
      send('/api/activity', { openDelivery })
    }
    const check = () => {
      if (leaving || Date.now() - lastActive < seconds * 1000) return
      leaving = true
      leave()
    }
    const active = () => {
      check()
      if (leaving) return
      lastActive = Date.now()
      if (lastActive - lastReported >= 15_000) report()
    }

    // Opening or closing a delivery changes how long the server waits.
    report()
    const events = ['pointerdown', 'keydown', 'scroll'] as const
    for (const event of events) window.addEventListener(event, active, { passive: true })
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 1000)
    return () => {
      for (const event of events) window.removeEventListener(event, active)
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [seconds, openDelivery])
  return null
}

/** True when a shared device was left alone too long while the app was closed. */
export const leftTooLong = (seconds: number) => {
  const active = saved('active')
  return active !== null && Date.now() - active > seconds * 1000
}
