'use client'
import { type FormEvent, useRef, useState } from 'react'
import { Badge } from '@/components/badges'
import { creditKinds, type CreditKind, type HistoryEntry, type VendorCredit } from '@/lib/credits'
import { centsFrom, money } from '@/lib/money'
import type { Frame, Tools } from './app'
import { MatchDialog } from './match'
import { creditName, day, Empty, History, Modal, Problem, ReasonDialog, Shapes, To, Trouble } from './parts'
import { NO_REPLY, post, useBusy, useLoad } from './talk'

const CreditBadge = ({ credit }: { credit: VendorCredit }) =>
  credit.voided ? <Badge kind="cancelled" label="Voided" />
    : !credit.leftCents ? <Badge kind="paid" label="Matched" />
      : credit.matchedCents ? <Badge kind="partly" label="Partly matched" /> : <Badge kind="draft" label="Not matched" />

export function CreditsList({ tools, frame }: { tools: Tools; frame: Frame }) {
  const { data, failed, reload } = tools.overview
  if (!data) return frame('Vendor credits', null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  return frame('Vendor credits', 'Credits and lower bills vendors gave you.', (
    <>
      <To tools={tools} to={{ show: 'record' }} className="button pine">Record a vendor credit</To>
      {data.credits.length ? (
        <ul className="rows">
          {data.credits.map((c) => (
            <li key={c.id}>
              <To tools={tools} to={{ credit: c.id }} className="money-row">
                <span><strong>{c.vendor}</strong><span>{creditName(c)}, {day(c.dated)}</span></span><b>{money(c.amountCents)}</b>
                <span className="badge-row"><CreditBadge credit={c} /></span>
              </To>
            </li>
          ))}
        </ul>
      ) : <Empty title="No vendor credits yet"><p>When a vendor sends a credit or lowers a bill, record it here and match it to its claim.</p></Empty>}
    </>
  ))
}

export function RecordCredit({ tools, frame, vendorId }: { tools: Tools; frame: Frame; vendorId: string | null }) {
  const { data, failed, reload } = tools.overview
  const [kind, setKind] = useState<CreditKind>('credit')
  const [error, setError] = useState<string | null>(null)
  /** The look-alike or duplicate that is already recorded. */
  const [other, setOther] = useState<{ id: string; ask: boolean } | null>(null)
  // One ID until an answer arrives, so a repeated tap or a lost answer records one credit.
  const id = useRef<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const { busy, run } = useBusy()
  const title = 'Record a vendor credit'
  if (!data) return frame(title, null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  if (!data.vendors.length) return frame(title, null, <Empty title="No vendors yet"><p>Vendors show here after their first delivery.</p></Empty>)

  const save = (confirmed: boolean) => {
    const values = new FormData(form.current!)
    const text = (name: string) => String(values.get(name) ?? '').trim()
    const amountCents = centsFrom(text('amount'))
    if (!text('vendor')) return setError('Choose a vendor.')
    if (!text('dated')) return setError('Enter the date on the credit.')
    if (!amountCents) return setError('Enter the amount, such as 42.00.')
    run(async () => {
      setError(null)
      setOther(null)
      id.current ??= crypto.randomUUID()
      const reply = await post('/api/credits/vendor-credits', {
        id: id.current, vendorId: text('vendor'), kind, number: text('number') || null, dated: text('dated'), amountCents, confirmed,
      })
      if (reply.done) {
        const made = id.current
        id.current = null
        tools.overview.reload()
        return tools.go({ credit: made }, true)
      }
      if (reply.reason === 'id_used') {
        setOther({ id: id.current, ask: false })
        id.current = null
        return setError('Your earlier try was saved, with different details. Open it to check.')
      }
      if (reply.reason === 'similar') return setOther({ id: reply.credit!, ask: true })
      if (reply.reason === 'duplicate') setOther({ id: reply.credit!, ask: false })
      setError(reply.lost ? NO_REPLY : reply.message)
    })
  }
  const submit = (event: FormEvent) => { event.preventDefault(); save(false) }
  return frame(title, 'From the vendor’s credit memo or lower bill.', (
    <form method="post" className="card" ref={form} onSubmit={submit} onChange={() => { setError(null); setOther(null) }} noValidate>
      <label>Vendor
        <select name="vendor" defaultValue={vendorId ?? ''}>
          <option value="">Choose a vendor</option>
          {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </label>
      <fieldset className="choice">
        <legend>What did they give you?</legend>
        {(Object.keys(creditKinds) as CreditKind[]).map((k) => <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />{creditKinds[k]}</label>)}
      </fieldset>
      <label>Number on it, if it has one<input name="number" maxLength={60} autoComplete="off" placeholder="CM-104" /></label>
      <label>Date on it<input name="dated" type="date" min="2000-01-01" max="2099-12-31" /></label>
      <label>{kind === 'credit' ? 'Amount' : 'How much lower the bill is'}<input name="amount" inputMode="decimal" maxLength={14} autoComplete="off" placeholder="0.00" /></label>
      <Problem>{error}</Problem>
      {other && !other.ask && <To tools={tools} to={{ credit: other.id }} className="button">Open the one already recorded</To>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Record it'}</button>
      {other?.ask && (
        <Modal title="Is this a different credit?" onClose={() => setOther(null)}>
          <p>A credit from this vendor with the same date and amount is already recorded.</p>
          <button type="button" className="primary" disabled={busy} onClick={() => save(true)}>Yes, record it too</button>
          <To tools={tools} to={{ credit: other.id }} className="button">No, open the first one</To>
          <button type="button" onClick={() => setOther(null)}>Go back</button>
        </Modal>
      )}
    </form>
  ))
}

export function CreditPage({ tools, frame, id }: { tools: Tools; frame: Frame; id: string }) {
  const { data, failed, reload } = useLoad<{ credit: VendorCredit; history: HistoryEntry[] }>(`/api/credits/vendor-credits/${id}`)
  const [matching, setMatching] = useState(false)
  const [undoing, setUndoing] = useState<HistoryEntry | null>(null)
  const [voiding, setVoiding] = useState(false)
  const matchId = useRef<string | null>(null)
  if (!data) return frame('Vendor credit', null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  const { credit, history } = data
  const matches = history.filter((h) => h.kind === 'matched' && !h.undone)

  /** Looks again afterwards, because a lost answer may still have been saved. */
  async function record(url: string, note: string, saved: (now: { credit: VendorCredit; history: HistoryEntry[] }) => boolean) {
    const reply = await post(url, { note })
    const fresh = await reload()
    tools.overview.reload()
    return reply.done || (fresh && saved(fresh)) ? null : reply.message
  }
  return frame(creditName(credit), credit.vendor, (
    <>
      <section className="pine-card">
        <div className="badge-row"><CreditBadge credit={credit} /></div>
        <strong className="metric">{money(credit.amountCents)}</strong>
        <p>{creditKinds[credit.kind]}, dated {day(credit.dated)}</p>
        {!credit.voided && <p>{money(credit.matchedCents)} matched, {money(credit.leftCents)} left</p>}
        {!credit.voided && (
          <div className="actions">
            {credit.leftCents > 0 && <button className="mint" onClick={() => setMatching(true)}>Match to a claim</button>}
            {credit.matchedCents === 0 && <button onClick={() => setVoiding(true)}>Void it</button>}
          </div>
        )}
        {credit.matchedCents > 0 && <p className="note">Recorded wrong? Undo its matches first, then void it.</p>}
      </section>
      {matches.length > 0 && (
        <section className="card">
          <h2>Matched to</h2>
          <ul className="list">
            {matches.map((m) => (
              <li key={m.id}>
                <div><strong>{money(m.amountCents!)}</strong><To tools={tools} to={{ claim: m.claimId! }}>Claim #{m.claimNumber}</To></div>
                <button onClick={() => setUndoing(m)} aria-label={`Undo the match of ${money(m.amountCents!)}`}>Undo</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <History entries={history} on="credit" />
      {matching && <MatchDialog tools={tools} credit={credit} idRef={matchId} reload={reload} onClose={() => setMatching(false)} />}
      {undoing && (
        <ReasonDialog
          title="Undo this match?" text={`${money(undoing.amountCents!)} goes back to this credit, and the claim waits for it again.`} button="Undo the match"
          save={(note) => record(`/api/credits/matches/${undoing.id}/undo`, note, (now) => now.history.some((h) => h.id === undoing.id && h.undone))}
          onClose={() => setUndoing(null)}
        />
      )}
      {voiding && (
        <ReasonDialog
          title="Void this credit?" text="It stays in the history, but can’t be matched." button="Void the credit"
          save={(note) => record(`/api/credits/vendor-credits/${id}/void`, note, (now) => now.credit.voided)} onClose={() => setVoiding(false)}
        />
      )}
    </>
  ))
}
