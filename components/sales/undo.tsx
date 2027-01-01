'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { NO_CONNECTION, sendFor } from '@/lib/send'

export function UndoUpload({ id }: { id: string }) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function undo() {
    setBusy(true)
    setError(null)
    const { failed } = await sendFor(`/api/sales/import/${id}/undo`)
    setBusy(false)
    setError(failed)
    if (failed !== NO_CONNECTION) router.refresh()
    if (!failed) setAsking(false)
  }

  if (!asking) return <button className="plain danger" onClick={() => setAsking(true)}>Undo this upload</button>
  return (
    <section className="panel trouble" role="group" aria-label="Undo this upload?">
      <h2>Undo this upload?</h2>
      <p>Its sales stop counting. Any earlier report it replaced counts again. This page stays as a record, and you can upload the file again.</p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={undo}>Yes, undo</button>
        <button autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  )
}
