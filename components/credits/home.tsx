'use client'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/badges'
import { NotchedCard } from '@/components/notched'
import { type Claim, needsAdmin } from '@/lib/credits'
import { money } from '@/lib/money'
import type { Frame, Tools } from './app'
import { ClaimRows, Empty, Problem, problemText, To, Trouble } from './parts'
import { post, useBusy } from './talk'

export function Home({ tools, frame }: { tools: Tools; frame: Frame }) {
  const { overview, manager } = tools
  if (!overview.data) return frame('Credits', null, <Trouble kind={overview.failed!} retry={overview.reload} />)
  const { claims, totals, credits, managerLimitCents } = overview.data
  const mayApprove = (c: Claim) => manager && (tools.person.role === 'admin' || !needsAdmin(c, managerLimitCents))
  const isOpen = (c: Claim) => c.state !== 'paid' && c.state !== 'denied' && c.state !== 'cancelled'
  // The oldest draft this person can approve. One that changed needs a look first.
  const first = claims.filter((c) => c.state === 'draft' && !c.flagged && mayApprove(c)).at(-1)
  const check = claims.filter((c) => c.flagged)
  const rest = claims.filter((c) => c !== first && !c.flagged)
  const groups: [string, Claim[]][] = [
    ['Needs a check', check],
    ['Not sent yet', rest.filter((c) => c.state === 'draft' || c.state === 'approved')],
    ['Waiting on the vendor', rest.filter((c) => c.state === 'sent' || c.state === 'promised' || c.state === 'partly_paid')],
    ['Closed', rest.filter((c) => !isOpen(c))],
  ]
  const unmatched = credits.filter((c) => !c.voided && c.leftCents > 0).length
  return frame('Credits', `${money(totals.openCents)} open`, (
    <>
      {first && <ToApprove key={first.id} tools={tools} claim={first} />}
      <section className="card" aria-label="Totals">
        <dl className="facts sums">
          <div><dt>Not sent yet</dt><dd>{money(totals.notSentCents)}</dd></div>
          <div><dt>Vendors still owe</dt><dd>{money(totals.waitingCents)}</dd></div>
          <div><dt>Recovered</dt><dd>{money(totals.recoveredCents)}</dd></div>
        </dl>
      </section>
      <ul className="list">
        {manager && <li><To tools={tools} to={{ show: 'problems' }}><span>Problems to claim</span><ChevronRight aria-hidden size={20} /></To></li>}
        <li><To tools={tools} to={{ show: 'credits' }}><span>Vendor credits{unmatched > 0 && `, ${unmatched} not fully matched`}</span><ChevronRight aria-hidden size={20} /></To></li>
        <li><To tools={tools} to={{ show: 'record' }}><span>Record a vendor credit</span><ChevronRight aria-hidden size={20} /></To></li>
      </ul>
      {groups.map(([name, list]) => list.length > 0 && (
        <section key={name} className="stack"><h2 className="section-title">{name}</h2><ClaimRows tools={tools} claims={list} /></section>
      ))}
      {!claims.length && (
        <Empty title="No claims yet">
          <p>{manager ? 'When a delivery is short, damaged or wrong, claim it from “Problems to claim”.' : 'A manager makes them when a delivery is short, damaged or wrong.'}</p>
        </Empty>
      )}
    </>
  ))
}

function ToApprove({ tools, claim }: { tools: Tools; claim: Claim }) {
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const approve = () => run(async () => {
    setError(null)
    const reply = await post(`/api/credits/claims/${claim.id}/step`, { action: 'approve' })
    const fresh = await tools.overview.reload()
    // A lost answer may still have been saved, so the list decides.
    const now = fresh?.claims.find((c) => c.id === claim.id)?.state
    if (!reply.done && (!now || now === 'draft')) setError(reply.message)
  })
  return (
    <NotchedCard className="pine-card" proof={{ name: `Open claim ${claim.number}`, open: () => tools.go({ claim: claim.id }) }}>
      <div className="beside-notch">
        <Badge kind="approval" />
        <h2>{claim.vendor} · Claim #{claim.number}</h2>
        <strong className="metric">{money(claim.amountCents)}</strong>
        <p>{claim.item}, {problemText(claim.type, claim.quantity, claim.unit)}</p>
      </div>
      <Problem>{error}</Problem>
      <div className="actions">
        <button className="mint" disabled={busy} onClick={approve}>{busy ? 'Approving…' : 'Approve'}</button>
        <button onClick={() => tools.go({ claim: claim.id })}>Check it first</button>
      </div>
    </NotchedCard>
  )
}
