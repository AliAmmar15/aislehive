'use client'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Badge } from '@/components/badges'
import { Problem, problemText } from '@/components/credits/parts'
import { post, useBusy } from '@/components/credits/talk'
import { NotchedCard } from '@/components/notched'
import type { ToApprove } from '@/lib/dashboard'
import { money } from '@/lib/money'

/** The oldest draft this person can approve. It stays on the page after the last one, to say what was approved. */
export function Approval({ next }: { next: ToApprove | null }) {
  const router = useRouter()
  const [approved, setApproved] = useState<{ number: number; vendor: string } | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)
  const [refreshing, refresh] = useTransition()
  const { busy, run } = useBusy()
  const claim = next?.claim
  const approve = () => claim && run(async () => {
    setError(null)
    setApproved(null)
    const reply = await post(`/api/credits/claims/${claim.id}/step`, { action: 'approve' })
    if (reply.done) setApproved(claim)
    else setError({ id: claim.id, message: reply.message })
    // A lost answer may still have been saved. The page looks again by itself once there's a signal.
    if (!reply.lost) refresh(() => router.refresh())
  })
  const open = claim && `/invoices/credits?claim=${claim.id}`
  const working = busy || refreshing
  return (
    <>
      <div role="status" className="approval-said">{approved && <p className="notice">Claim #{approved.number} is approved. Send it to {approved.vendor}, then mark it as sent.</p>}</div>
      {claim && open && (
        <NotchedCard className="approval pine-card" aria-label="Needs your approval" proof={{ name: `Open the proof for claim ${claim.number}`, href: open }}>
          <div className="approval-text beside-notch">
            <Badge kind="approval" />
            <h2>{claim.item}: {problemText(claim.type, claim.quantity, claim.unit)}. {money(claim.amountCents)} claim ready.</h2>
            <p>{claim.vendor} · Claim #{claim.number}</p>
          </div>
          {next.photo && (
            <Link className="approval-photo" href={`/deliveries?d=${next.photo.deliveryId}&photo=${next.photo.id}`} prefetch={false}>
              <img src={`/api/photos/${next.photo.id}`} alt={`Invoice from ${claim.vendor}`} loading="lazy" />
            </Link>
          )}
          <Problem>{error?.id === claim.id && error.message}</Problem>
          <div className="actions">
            <button className="mint" disabled={working} onClick={approve}>{working ? 'Approving…' : 'Approve'}</button>
            <Link className="button" href={open} prefetch={false}>Check it first</Link>
          </div>
        </NotchedCard>
      )}
      {next && next.more.count > 0 && (
        <ul className="list">
          <li>
            <Link className="row-link" href="/invoices/credits" prefetch={false}>
              <span><strong>{next.more.count} more {next.more.count === 1 ? 'claim needs' : 'claims need'} approval</strong><span>{money(next.more.cents)}{next.more.count > 1 && ' in all'}</span></span>
              <ChevronRight aria-hidden size={20} />
            </Link>
          </li>
        </ul>
      )}
    </>
  )
}
