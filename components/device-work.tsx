'use client'
import { CloudUpload, TriangleAlert, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ago, DAY } from '@/lib/deliveries'
import { finishLeaving, wipe } from '@/lib/device/leave'
import { keepUploading, type OutboxState, watchOutbox } from '@/lib/device/outbox'

export const waitingText = (n: number) => `${n} ${n === 1 ? 'delivery' : 'deliveries'} waiting to upload`

export function useOutbox() {
  const [state, setState] = useState<OutboxState | null>(null)
  useEffect(() => watchOutbox(setState), [])
  return state
}

/** Says how much is waiting and for how long. It never says what, because anyone may be looking. */
export function WaitingNotice({ always = false }: { always?: boolean }) {
  const state = useOutbox()
  if (!state) return null
  const { deliveries, oldest, stuck, online } = state
  const old = oldest && Date.now() - Date.parse(oldest) > DAY
  if (!online && (always || deliveries)) {
    return (
      <div className="notice offline" role="status">
        <WifiOff aria-hidden size={22} />
        <p>
          <strong>Offline · Saving to this device</strong>
          {deliveries > 0 && <><br />{waitingText(deliveries)}{oldest && Date.now() - Date.parse(oldest) > DAY / 24 && `, oldest from ${ago(oldest)}`}.</>}
          {old && <> Show this to a manager.</>}
        </p>
      </div>
    )
  }
  if (!deliveries) return null
  if (stuck || old) {
    return (
      <div className="notice offline" role="status">
        <TriangleAlert aria-hidden size={22} />
        <p>
          <strong>{waitingText(deliveries)}.</strong> {oldest && `The oldest is from ${ago(oldest)}.`}{' '}
          {stuck ? 'Some of it couldn’t upload. It’s still safe on this device.' : ''} Show this to a manager.
        </p>
      </div>
    )
  }
  return (
    <div className="notice" role="status">
      <CloudUpload aria-hidden size={22} />
      <p>{waitingText(deliveries)}. Uploading now.</p>
    </div>
  )
}

/** Runs on every page, so work keeps uploading after someone signs out. */
export function DeviceWork({ signedOut = false }: { signedOut?: boolean }) {
  useEffect(() => {
    if (signedOut) {
      wipe()
      finishLeaving()
    }
    return keepUploading()
  }, [signedOut])
  return null
}
