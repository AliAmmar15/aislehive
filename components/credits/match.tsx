'use client'
import { type FormEvent, type RefObject, useState } from 'react'
import type { Claim, VendorCredit } from '@/lib/credits'
import { centsFrom, money } from '@/lib/money'
import type { Tools } from './app'
import { creditName, day, Modal, Problem, problemText, To } from './parts'
import { post, useBusy } from './talk'

const typed = (cents: number) => (cents / 100).toFixed(2)

/** Matches money, starting from a claim or from a credit. Only the same vendor's are offered. */
export function MatchDialog({ tools, claim, credit, idRef, reload, onClose }: {
  tools: Tools; claim?: Claim; credit?: VendorCredit; reload: () => Promise<unknown>; onClose: () => void
  /** Kept by the page until an answer arrives, so trying again never matches twice. */
  idRef: RefObject<string | null>
}) {
  const { data } = tools.overview
  const claims = claim ? [claim] : data?.claims.filter((c) => c.vendorId === credit!.vendorId && ['sent', 'promised', 'partly_paid'].includes(c.state)) ?? []
  const credits = credit ? [credit] : data?.credits.filter((c) => c.vendorId === claim!.vendorId && !c.voided && c.leftCents > 0) ?? []
  const options = claim ? credits : claims
  const suggest = (id: string) => {
    const other = options.find((o) => o.id === id)
    return other ? typed(Math.min(other.leftCents, (claim ?? credit)!.leftCents)) : ''
  }
  const [picked, setPicked] = useState(options.length === 1 ? options[0].id : '')
  const [amount, setAmount] = useState(() => suggest(picked))
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const vendor = (claim ?? credit)!.vendor

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const cents = centsFrom(amount)
    if (!picked) return setError(claim ? 'Choose a credit.' : 'Choose a claim.')
    if (!cents) return setError('Enter the amount to match, such as 9.80.')
    run(async () => {
      setError(null)
      idRef.current ??= crypto.randomUUID()
      const reply = await post('/api/credits/matches', {
        id: idRef.current, claimId: claim?.id ?? picked, creditId: credit?.id ?? picked, amountCents: cents,
      })
      if (reply.done || reply.reason === 'id_used') idRef.current = null
      await Promise.all([reload(), tools.overview.reload()])
      if (reply.done) return onClose()
      setError(reply.reason === 'id_used' ? 'Your earlier try was saved, with different details. Close this and check what’s matched before matching more.' : reply.message)
    })
  }
  if (!options.length) {
    return (
      <Modal title={claim ? 'No credit to match' : 'No claim to match'} onClose={onClose}>
        <p>{claim ? `No credit from ${vendor} has money left on it.` : `No sent claim is waiting on ${vendor}.`}</p>
        {claim && <To tools={tools} to={{ show: 'record', vendor: claim.vendorId }} className="button pine">Record a vendor credit</To>}
        <button onClick={onClose}>Close</button>
      </Modal>
    )
  }
  return (
    <Modal title={claim ? 'Match a vendor credit' : 'Match to a claim'} onClose={onClose}>
      <form method="post" className="stack" onSubmit={submit} onChange={() => setError(null)} noValidate>
        <p>{claim ? `${money(claim.leftCents)} is left on this claim.` : `${money(credit!.leftCents)} is left on this credit.`}</p>
        <label>{claim ? 'Credit' : 'Claim'}
          <select value={picked} onChange={(e) => { setPicked(e.target.value); setAmount(suggest(e.target.value)) }}>
            <option value="">Choose one</option>
            {claim
              ? credits.map((c) => <option key={c.id} value={c.id}>{creditName(c)}, {day(c.dated)}, {money(c.leftCents)} left</option>)
              : claims.map((c) => <option key={c.id} value={c.id}>#{c.number} {c.item}, {problemText(c.type, c.quantity, c.unit)}, {money(c.leftCents)} left</option>)}
          </select>
        </label>
        <label>Amount to match<input inputMode="decimal" maxLength={14} autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <Problem>{error}</Problem>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Match it'}</button>
        <button type="button" onClick={onClose}>Close</button>
        {claim && <To tools={tools} to={{ show: 'record', vendor: claim.vendorId }}>Record a different credit</To>}
      </form>
    </Modal>
  )
}
