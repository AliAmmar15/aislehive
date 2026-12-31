'use client'
import { Truck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { moneyInName, NO_MONEY } from '@/lib/deliveries'
import type { Frame, Tools } from './app'
import { Back } from './parts'

export function Start({ tools, frame, vendors }: { tools: Tools; frame: Frame; vendors: { id: string; name: string }[] }) {
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function begin(vendorId: string, vendor: string) {
    setBusy(true)
    const id = crypto.randomUUID()
    try {
      await tools.add(id, { kind: 'start', data: { vendorId, vendor } })
      tools.go({ d: id, step: 'photos' }, true)
    } catch (failed) {
      setError((failed as Error).message)
      setBusy(false)
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('vendor')).trim()
    if (!name) return setError('Type the vendor’s name.')
    if (moneyInName(name)) return setError(NO_MONEY)
    const known = vendors.find((v) => v.name.toLowerCase() === name.toLowerCase())
    begin(known?.id ?? crypto.randomUUID(), known?.name ?? name)
  }

  return frame({
    title: 'Who’s delivering?',
    subtitle: vendors.length ? 'Tap the vendor.' : 'Add the vendor once. Next time, just tap the name.',
    back: <Back onClick={() => tools.go({}, true)} />,
    children: (
      <>
        {vendors.length > 0 && (
          <div className="names">
            {vendors.map((v) => <button key={v.id} className="tile" disabled={busy} onClick={() => begin(v.id, v.name)}><Truck aria-hidden size={22} strokeWidth={1.75} />{v.name}</button>)}
          </div>
        )}
        {adding || !vendors.length ? (
          <form method="post" className="card" onSubmit={submit}>
            <label>New vendor<input name="vendor" maxLength={80} autoComplete="off" autoFocus={adding} placeholder="Name on the invoice" /></label>
            <button className="primary" disabled={busy}>Start with this vendor</button>
          </form>
        ) : (
          <button onClick={() => setAdding(true)}>Add a new vendor</button>
        )}
        {error && <p role="alert" className="error">{error}</p>}
      </>
    ),
  })
}
