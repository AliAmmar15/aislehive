'use client'
import { Check, Clock, PencilLine, Send } from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge } from '@/components/badges'
import { NotchedCard } from '@/components/notched'
import { type Claim, type ClaimAction, type ClaimDetail, type HistoryEntry, needsAdmin } from '@/lib/credits'
import { driverAnswers, type DriverAnswer, ago } from '@/lib/deliveries'
import { money } from '@/lib/money'
import type { Frame, Tools } from './app'
import { MatchDialog } from './match'
import { Changes, ClaimBadge, Counts, creditName, History, Photos, Problem, problemText, ReasonDialog, Shapes, To, Trouble, units, Warning } from './parts'
import { post, useBusy, useLoad } from './talk'

const steps = [
  ['draft', PencilLine, 'Draft'], ['approved', Check, 'Approved'], ['sent', Send, 'Sent'], ['promised', Clock, 'Promised'], ['paid', Check, 'Paid'],
] as const
function Steps({ claim, history }: { claim: Claim; history: HistoryEntry[] }) {
  if (claim.state === 'denied' || claim.state === 'cancelled') return null
  const promised = history.some((h) => h.kind === 'promised') && history.findLast((h) => h.kind === 'promised' || h.kind === 'reopened')?.kind === 'promised'
  const at = claim.state === 'partly_paid' ? (promised ? 3 : 2) : steps.findIndex(([state]) => state === claim.state)
  return (
    <ol className="steps five">
      {steps.map(([state, Icon, name], i) => {
        // A claim can be paid without the vendor promising it first.
        const reached = i <= at && (state !== 'promised' || promised)
        return (
          <li key={state} className={reached ? 'reached' : ''} aria-current={i === at ? 'step' : undefined}>
            <span><Icon aria-hidden size={18} /></span>{name}
          </li>
        )
      })}
    </ol>
  )
}

const saidFor: Record<ClaimAction, HistoryEntry['kind']> = {
  approve: 'approved', send: 'sent', promise: 'promised', deny: 'denied', reopen: 'reopened', cancel: 'cancelled', keep: 'kept',
}
type Asking = { action: 'deny' | 'reopen' | 'cancel' | 'keep'; title: string; text: string; button: string } | { undo: HistoryEntry }

export function ClaimPage({ tools, frame, id }: { tools: Tools; frame: Frame; id: string }) {
  const { data, failed, reload } = useLoad<ClaimDetail>(`/api/credits/claims/${id}`)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [matching, setMatching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const matchId = useRef<string | null>(null)
  const { busy, run } = useBusy()
  if (!data) return frame('Claim', null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  const { claim, managerLimitCents, history, changes, source } = data
  const { state, flagged } = claim
  const overLimit = needsAdmin(claim, managerLimitCents)
  const mayApprove = tools.manager && (tools.person.role === 'admin' || !overLimit)

  /** Saves something, then looks at the history, because a lost answer may still have been saved. */
  async function record(url: string, body: object, kind: HistoryEntry['kind'], undoing?: string) {
    const known = new Set(history.map((h) => h.id))
    const reply = await post(url, body)
    const fresh = await reload()
    tools.overview.reload()
    if (reply.done) return null
    const saved = fresh && (undoing
      ? fresh.history.some((h) => h.id === undoing && h.undone)
      : fresh.history.some((h) => !known.has(h.id) && h.kind === kind && h.by === tools.person.name))
    return saved ? null : reply.message
  }
  const step = (action: ClaimAction, note?: string) =>
    record(`/api/credits/claims/${id}/step`, { action, ...(note && { note }), ...(action === 'keep' && { seen: changes.at(-1)?.id }) }, saidFor[action])
  const now = (action: ClaimAction) => () => run(async () => { setError(null); setError(await step(action)) })

  const waiting = state === 'sent' || state === 'promised' || state === 'partly_paid'
  const cancel: Asking = { action: 'cancel', title: 'Cancel this claim?', text: 'The problem can then be claimed again, with the right numbers.', button: 'Cancel the claim' }
  const close: Asking = { action: 'deny', title: 'Close the rest?', text: `${money(claim.matchedCents)} stays recovered. The other ${money(claim.leftCents)} is no longer expected.`, button: 'Close the rest' }
  const mayCancel = claim.matchedCents === 0 && state !== 'denied' && state !== 'cancelled'
  const matches = history.filter((h) => h.kind === 'matched' && !h.undone)
  const credits = tools.overview.data?.credits ?? []

  return frame(`Claim #${claim.number}`, claim.vendor, (
    <div className="columns">
      <div className="stack">
        {flagged && (
          <Warning title="The delivery changed after this claim was made">
            <Changes changes={changes} />
            <dl className="facts">
              <div><dt>When claimed</dt><dd>{claim.billed} billed, {claim.received ?? 'not'} {claim.received === null ? 'counted' : 'received'}</dd></div>
              <div><dt>Delivery now</dt><dd>{source.billed ?? '—'} billed, {source.received === null ? 'not counted' : `${source.received} received`}</dd></div>
              <div><dt>This claim</dt><dd>{units(claim.quantity, claim.unit)}, {money(claim.amountCents)}</dd></div>
            </dl>
            <p>The claim’s amount hasn’t changed.</p>
            {tools.manager ? (
              <div className="actions">
                <button onClick={() => setAsking({ action: 'keep', title: 'Keep this claim?', text: `It stays at ${money(claim.amountCents)}.`, button: 'Keep the claim' })}>Keep it</button>
                {mayCancel && <button className="plain" onClick={() => setAsking(cancel)}>Cancel it</button>}
                {state === 'partly_paid' && <button className="plain" onClick={() => setAsking(close)}>Close the rest</button>}
              </div>
            ) : <p>A manager needs to keep or cancel it.</p>}
            {state === 'paid' && <p className="note">It’s fully paid. To change that, undo a match first.</p>}
          </Warning>
        )}
        <NotchedCard className="pine-card" proof={{ name: `Open the delivery behind claim ${claim.number}`, href: `${tools.manager ? '/deliveries' : '/invoices/deliveries'}?d=${claim.deliveryId}` }}>
          <div className="beside-notch">
            <div className="badge-row"><ClaimBadge state={state} />{overLimit && <Badge kind="approval" label="Needs an admin" />}{flagged && <Badge kind="needs-check" />}</div>
            <h2>{claim.item}</h2>
            <strong className="metric">{money(claim.amountCents)}</strong>
            <p>{problemText(claim.type, claim.quantity, claim.unit)}, at {money(claim.unitCostCents)} each</p>
            {claim.matchedCents > 0 && <p>{money(claim.matchedCents)} recovered, {money(claim.leftCents)} {state === 'denied' ? 'closed' : 'left'}</p>}
          </div>
          <Steps claim={claim} history={history} />
          <Problem>{error}</Problem>
          {tools.manager && (
            <div className="actions">
              {state === 'draft' && !flagged && mayApprove && <button className="mint" disabled={busy} onClick={now('approve')}>Approve</button>}
              {state === 'approved' && !flagged && <button className="mint" disabled={busy} onClick={now('send')}>Mark as sent</button>}
              {state === 'sent' && <button className="mint" disabled={busy} onClick={now('promise')}>Vendor promised it</button>}
              {(state === 'sent' || state === 'promised') && (
                <button disabled={busy} onClick={() => setAsking({ action: 'deny', title: 'The vendor said no?', text: 'The claim closes without a credit. You can reopen it later.', button: 'Mark as denied' })}>Vendor said no</button>
              )}
              {state === 'partly_paid' && !flagged && <button disabled={busy} onClick={() => setAsking(close)}>Close the rest</button>}
              {state === 'denied' && <button className="mint" disabled={busy} onClick={() => setAsking({ action: 'reopen', title: 'Reopen this claim?', text: 'It goes back to waiting on the vendor.', button: 'Reopen it' })}>Reopen</button>}
              {mayCancel && !flagged && <button disabled={busy} onClick={() => setAsking(cancel)}>Cancel claim</button>}
            </div>
          )}
          {overLimit && !mayApprove && <p>{managerLimitCents === 0 ? 'An admin approves every claim.' : `Managers can approve claims up to ${money(managerLimitCents!)}, so an admin needs to approve this one.`}</p>}
          {tools.manager && state === 'draft' && <p className="note">Wrong amount? Cancel this draft and make a new one.</p>}
          {tools.manager && state === 'approved' && <p className="note">AisleHive doesn’t send it. Send it to the vendor yourself, then mark it here.</p>}
        </NotchedCard>
        {(waiting || matches.length > 0) && (
          <section className="card">
            <h2>Money from the vendor</h2>
            {!matches.length && <p className="note">Nothing is matched yet.</p>}
            <ul className="list">
              {matches.map((m) => {
                const credit = credits.find((c) => c.id === m.creditId)
                return (
                  <li key={m.id}>
                    <div><strong>{money(m.amountCents!)}</strong><To tools={tools} to={{ credit: m.creditId! }}>{credit ? creditName(credit) : m.creditNumber ?? 'Vendor credit'}</To></div>
                    <button onClick={() => setAsking({ undo: m })} aria-label={`Undo the match of ${money(m.amountCents!)}`}>Undo</button>
                  </li>
                )
              })}
            </ul>
            {waiting && <button className="primary" onClick={() => setMatching(true)}>Match a vendor credit</button>}
          </section>
        )}
        <History entries={history} on="claim" />
      </div>
      <div className="stack beside">
        <section className="card">
          <h2>Proof</h2>
          <dl className="facts">
            <div><dt>Billed</dt><dd>{units(claim.billed, claim.unit)}</dd></div>
            <div><dt>Received</dt><dd>{claim.received === null ? 'Not counted' : units(claim.received, claim.unit)}</dd></div>
            {source.finishedAt && <div><dt>Finished</dt><dd>{source.finishedBy}, {ago(source.finishedAt)}</dd></div>}
            {source.driver && <div><dt>Driver</dt><dd>{driverAnswers[source.driver as DriverAnswer]}</dd></div>}
          </dl>
          {source.report && <p><strong>{source.report.by} reported:</strong> {source.report.note}</p>}
          <h2>Counts</h2>
          <Counts counts={source.counts} unit={claim.unit} />
        </section>
        <Photos photos={source.photos} />
      </div>
      {asking && ('undo' in asking ? (
        <ReasonDialog
          title="Undo this match?" text={`${money(asking.undo.amountCents!)} goes back to the vendor credit, and the claim waits for it again.`} button="Undo the match"
          save={(note) => record(`/api/credits/matches/${asking.undo.id}/undo`, { note }, 'unmatched', asking.undo.id)} onClose={() => setAsking(null)}
        />
      ) : <ReasonDialog {...asking} save={(note) => step(asking.action, note)} onClose={() => setAsking(null)} />)}
      {matching && <MatchDialog tools={tools} claim={claim} idRef={matchId} reload={reload} onClose={() => setMatching(false)} />}
    </div>
  ))
}
