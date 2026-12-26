'use client'
import { useEffect } from 'react'
import { send } from '@/lib/send'

async function leave() {
  await send('/api/sign-out')
  window.location.replace('/sign-in')
}

export const SignOutButton = () => <button className="sign-out" onClick={leave}>Sign out</button>

/** Signs out an unattended shared device. The server applies the same limit by itself. */
export function IdleSignOut({ seconds }: { seconds: number }) {
  useEffect(() => {
    let lastActive = Date.now()
    let lastReported = 0
    let leaving = false

    const check = () => {
      if (leaving || Date.now() - lastActive < seconds * 1000) return
      leaving = true
      leave()
    }
    const active = () => {
      check()
      if (leaving) return
      lastActive = Date.now()
      if (lastActive - lastReported < 15_000) return
      lastReported = lastActive
      send('/api/activity')
    }

    const events = ['pointerdown', 'keydown', 'scroll'] as const
    for (const event of events) window.addEventListener(event, active, { passive: true })
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 1000)
    return () => {
      for (const event of events) window.removeEventListener(event, active)
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [seconds])
  return null
}
