'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutbox } from '@/components/device-work'
import { setOnline } from '@/lib/device/outbox'

// Credits never keeps anything on the device. It asks the server, and says so when it can't.

export type Failed = 'offline' | 'missing' | 'refused' | 'error'
export const NO_REPLY = 'No reply from AisleHive, so this may not be saved. Try again when you have a signal. It won’t be recorded twice.'

export async function ask<T>(url: string): Promise<{ data: T } | { failed: Failed }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' })
    const body = response.ok ? await response.json() as T : null
    setOnline(true)
    if (body) return { data: body }
    if (response.status === 401) window.location.replace('/sign-in')
    return { failed: response.status === 404 ? 'missing' : response.status === 401 || response.status === 403 ? 'refused' : 'error' }
  } catch {
    setOnline(false)
    return { failed: 'offline' }
  }
}

/** "lost" means no answer came back, so it may or may not be saved. */
export type Reply = { done: boolean; lost: boolean; message: string; reason?: string; claim?: string; credit?: string }
export async function post(url: string, body: object): Promise<Reply> {
  try {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    })
    const answer = await response.json()
    setOnline(true)
    // After a server error, nobody knows whether it was saved.
    if (response.status >= 500) return { done: false, lost: true, message: NO_REPLY }
    return { done: response.ok, lost: false, message: 'Something went wrong. Try again.', ...answer }
  } catch {
    setOnline(false)
    return { done: false, lost: true, message: NO_REPLY }
  }
}

/** Loads something, and again when asked, when the person comes back, or when the signal does. */
export function useLoad<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data: T | null; failed: Failed | null }>({ url, data: null, failed: null })
  const latest = useRef(0)
  const reload = useCallback(async (): Promise<T | null> => {
    if (!url) return null
    const turn = ++latest.current
    const answer = await ask<T>(url)
    const data = 'data' in answer ? answer.data : null
    // An older answer never replaces a newer one.
    if (turn === latest.current) {
      setState((old) => ({
        // Without a signal, what was already on screen stays. Anything else replaces it.
        url, data: data ?? (old.url === url && 'failed' in answer && answer.failed === 'offline' ? old.data : null),
        failed: 'failed' in answer ? answer.failed : null,
      }))
    }
    return data
  }, [url])
  const offline = state.failed === 'offline'
  useEffect(() => {
    reload()
    const back = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [reload])
  useEffect(() => {
    if (!offline) return
    const timer = setInterval(reload, 4000)
    window.addEventListener('online', reload)
    return () => { clearInterval(timer); window.removeEventListener('online', reload) }
  }, [offline, reload])
  const current = state.url === url
  return { data: current ? state.data : null, failed: current ? state.failed : null, reload }
}

export function useOffline() {
  const outbox = useOutbox()
  return outbox !== null && !outbox.online
}

/** Runs one thing at a time, so a repeated tap does nothing. */
export function useBusy() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try { await work() } finally { running.current = false; setBusy(false) }
  }
  return { busy, run }
}
