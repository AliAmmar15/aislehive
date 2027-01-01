'use client'
import { type FormEvent, useRef, useState } from 'react'
import { Badge } from '@/components/badges'
import { type Claimable, type ClaimableReport, type ClaimLine, type ClaimType, type DeliveryProblems } from '@/lib/credits'
import { ago } from '@/lib/deliveries'
import { addEvent, renewPass } from '@/lib/device/outbox'
import { save } from '@/lib/device/person'
import type { DeliveryList, Person } from '@/lib/delivery-types'
import { centsFrom, money } from '@/lib/money'
import type { Frame, Tools } from './app'
import { Changes, ClaimBadge, Counts, Empty, Photos, Problem, problemText, Shapes, To, Trouble, units, Warning } from './parts'
import { ask, post, useBusy, useLoad } from './talk'

type Found = { problems: Claimable[]; reports: ClaimableReport[] }
type Page = Found & { next: string | null }

export function ProblemsPage({ tools, frame }: { tools: Tools; frame: Frame }) {
  const first = useLoad<Page>('/api/credits/problems')
  const [more, setMore] = useState<Page[]>([])
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const title = 'Problems to claim', subtitle = 'From finished deliveries.'
  if (!first.data) return frame(title, subtitle, first.failed ? <Trouble kind={first.failed} retry={first.reload} /> : <Shapes />)
  const pages = [first.data, ...more]
  const next = pages.at(-1)!.next
  const showMore = () => run(async () => {
    const answer = await ask<Page>(`/api/credits/problems?before=${next}`)
    setError('data' in answer ? null : 'Couldn’t load more. Try again.')
    if ('data' in answer) setMore([...more, answer.data])
  })
  // Coming back to this screen loads the first page again, so nothing may show twice.
  const seen = new Set<string>()
  const once = <T,>(list: T[], key: (item: T) => string) => list.filter((item) => !seen.has(key(item)) && seen.add(key(item)))
  const problems = once(pages.flatMap((p) => p.problems), (p) => `${p.deliveryId} ${p.lineId} ${p.type}`)
  const reports = once(pages.flatMap((p) => p.reports), (r) => r.id)
  return frame(title, subtitle, (
    <>
      <FoundRows tools={tools} found={{ problems, reports }} />
      {!problems.length && !reports.length && (
        <Empty title={next ? 'Nothing in the newest deliveries' : 'Nothing to claim'}><p>Short, damaged and wrong items show here once their delivery is finished and uploaded.</p></Empty>
      )}
      <Problem>{error}</Problem>
      {next && <button disabled={busy} onClick={showMore}>{busy ? 'Loading…' : 'Look in older deliveries'}</button>}
    </>
  ))
}

function FoundRows({ tools, found: { problems, reports } }: { tools: Tools; found: Found }) {
  return (
    <>
      {problems.length > 0 && (
        <ul className="rows">
          {problems.map((p) => (
            <li key={`${p.deliveryId} ${p.lineId} ${p.type}`}>
              <To tools={tools} to={{ delivery: p.deliveryId, line: p.lineId, type: p.type }} className="money-row">
                <span><strong>{p.item}</strong><span>{problemText(p.type, p.found, p.unit)}</span><span>{p.vendor}, {ago(p.finishedAt)}</span></span>
                {(p.disputed || p.late || p.otherProblems) && (
                  <span className="badge-row">
                    {(p.disputed || p.late) && <Badge kind="needs-check" label={p.disputed ? 'Counts disagree' : 'Late change'} />}
                    {p.otherProblems && <Badge kind="needs-check" label="More than one problem" />}
                  </span>
                )}
              </To>
            </li>
          ))}
        </ul>
      )}
      {reports.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Found after finishing</h2>
          <ul className="rows">
            {reports.map((r) => (
              <li key={r.id}>
                <To tools={tools} to={{ delivery: r.deliveryId, report: r.id, ...(r.lineId && { line: r.lineId }) }} className="money-row">
                  <span><strong>{r.note}</strong><span>{r.vendor}{r.claims > 0 && ` · ${r.claims} ${r.claims === 1 ? 'claim' : 'claims'} made`}</span></span>
                  {r.late && <span className="badge-row"><Badge kind="needs-check" label="Late change" /></span>}
                </To>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

export function DeliveryProblemsPage({ tools, frame, id }: { tools: Tools; frame: Frame; id: string }) {
  const { data, failed, reload } = useLoad<DeliveryProblems>(`/api/credits/problems/${id}`)
  if (!data) return frame('Start a claim', null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  const none = !data.problems.length && !data.reports.length
  return frame('Start a claim', data.vendor, (
    <>
      {!none && <p>Choose the problem to claim.</p>}
      <FoundRows tools={tools} found={data} />
      {none && (
        <Empty title={data.claims.length ? 'Everything here has a claim' : 'Nothing to claim here'}>
          {!data.claims.length && <p>This delivery has no short, damaged or wrong items{data.finishedAt ? '' : ', or isn’t finished yet'}.</p>}
        </Empty>
      )}
      {data.claims.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Claims from this delivery</h2>
          <ul className="rows">
            {data.claims.map((c) => (
              <li key={c.id}><To tools={tools} to={{ claim: c.id }} className="money-row"><span><strong>Claim #{c.number}</strong><span>{c.item}</span></span><span className="badge-row"><ClaimBadge state={c.state} /></span></To></li>
            ))}
          </ul>
        </section>
      )}
    </>
  ))
}

/** Saves a count the manager picked as an ordinary correction, the same way Deliveries does. */
async function correctCount(person: Person, deliveryId: string, lineId: string, received: number) {
  const list = await ask<DeliveryList>('/api/deliveries')
  if (!('data' in list)) throw new Error('This needs a signal. Nothing was saved.')
  save('person', person)
  save('key', list.data.lockingKey)
  await renewPass(person)
  await addEvent(person, deliveryId, { kind: 'correction', data: { lineId, billed: null, received, reason: 'Chose between two counts' } })
}

type FormProps = { tools: Tools; frame: Frame; deliveryId: string; lineId: string | null; reportId: string | null; type: string | null }
export function ClaimForm({ tools, frame, deliveryId, lineId, reportId, type }: FormProps) {
  const { data, failed, reload } = useLoad<DeliveryProblems>(`/api/credits/problems/${deliveryId}`)
  const [picked, setPicked] = useState(lineId ?? '')
  if (!data) return frame('Make a claim', null, failed ? <Trouble kind={failed} retry={reload} /> : <Shapes />)
  const report = reportId ? data.reports.find((r) => r.id === reportId) : undefined
  const problem = reportId ? undefined : data.problems.find((p) => p.lineId === lineId && p.type === type)
  const line = data.lines.find((l) => l.id === (lineId ?? picked))
  const claim = data.claims.at(-1)
  const back = <To tools={tools} to={{ delivery: deliveryId }} className="button">See this delivery’s problems</To>
  if (!report && !problem) {
    return frame('Make a claim', data.vendor, (
      <Empty title="This isn’t waiting to be claimed"><p>{claim ? 'It may already have a claim, or the delivery was corrected.' : 'The delivery may have been corrected.'}</p>{back}</Empty>
    ))
  }
  return frame('Make a claim', data.vendor, (
    <div className="columns">
      <div className="stack">
        {report && <section className="panel amber"><Badge kind="problem" label="Found after finishing" /><h2>{report.note}</h2></section>}
        {report && !report.lineId && (
          <section className="card">
            <label>Which item?
              <select value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">Choose an item</option>
                {data.lines.map((l) => <option key={l.id} value={l.id}>{l.item}</option>)}
              </select>
            </label>
          </section>
        )}
        {line && <Settle key={`settle ${line.id}`} tools={tools} deliveryId={deliveryId} line={line} reload={reload} />}
        {line && !line.disputed && (
          <Amounts
            key={line.id} tools={tools} data={data} line={line} problem={problem} report={report} reload={reload}
          />
        )}
      </div>
      <div className="stack beside">
        {line && (
          <section className="card">
            <h2>{line.item}</h2>
            <dl className="facts">
              <div><dt>Billed</dt><dd>{units(line.billed, line.unit)}</dd></div>
              <div><dt>Received</dt><dd>{line.received === null ? 'Not counted' : units(line.received, line.unit)}</dd></div>
              {data.finishedAt && <div><dt>Finished</dt><dd>{ago(data.finishedAt)}</dd></div>}
            </dl>
            {problem?.note && <p>{problem.note}</p>}
            <h2>Counts</h2>
            <Counts counts={line.counts} unit={line.unit} />
            <a className="button" href={`/deliveries?d=${deliveryId}`}>Open the delivery</a>
          </section>
        )}
        <Photos photos={data.photos.filter((p) => p.of === 'invoice' || p.id === problem?.photoId || p.id === report?.photoId)} />
      </div>
    </div>
  ))
}

/** Two counts that disagree, or something that came in late. */
function Settle({ tools, deliveryId, line, reload }: { tools: Tools; deliveryId: string; line: ClaimLine; reload: () => Promise<DeliveryProblems | null> }) {
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useBusy()
  if (!line.disputed && !line.late.length) return null
  const choices = new Map<number, string[]>()
  for (const { by, received } of line.choices) choices.set(received, [...new Set([...(choices.get(received) ?? []), by])])
  const choose = (received: number) => run(async () => {
    setError(null)
    try {
      await correctCount(tools.person, deliveryId, line.id, received)
      for (let tries = 0; tries < 20; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 500))
        const now = (await reload())?.lines.find((l) => l.id === line.id)
if (now?.received === received && !now.choices.length) return
      }
      setError('Your choice is saved on this device and is still uploading. This screen changes once it arrives.')
    } catch (failed) {
      setError((failed as Error).message)
    }
  })
  const counting = line.choices.length > 0
  return (
    <Warning title={line.disputed ? 'Two people counted this differently' : counting ? 'A late count disagrees with this delivery' : 'Something came in after this delivery was finished'} badge="Check first">
      {line.received !== null && <p>The delivery says {units(line.received, line.unit)} arrived, of {line.billed} billed.</p>}
      {line.disputed && <ul className="history">{line.choices.map((c, i) => <li key={i}><p><strong>{c.by}</strong> counted {units(c.received, line.unit)}</p></li>)}</ul>}
      {!line.disputed && <Changes changes={line.late} />}
      {counting && (
        <>
          <p>Which count is right? Your choice is saved as a correction on the delivery.</p>
          <div className="actions">
            {[...choices].sort(([a], [b]) => a - b).map(([received, by]) => (
              <button key={received} disabled={busy} onClick={() => choose(received)}>{received} ({by.join(', ')})</button>
            ))}
          </div>
        </>
      )}
      <Problem>{error}</Problem>
      {busy && <p role="status">Saving the correction…</p>}
      <p className="note">
        {counting ? 'Neither? ' : 'Not right? '}<a href={`/deliveries?d=${deliveryId}`}>Correct it on the delivery</a>.
        {!line.disputed && ' Or go ahead below and say why.'}
      </p>
    </Warning>
  )
}

function Amounts({ tools, data, line, problem, report, reload }: {
  tools: Tools; data: DeliveryProblems; line: ClaimLine; problem?: Claimable; report?: ClaimableReport; reload: () => Promise<unknown>
}) {
  const most = problem ? problem.canClaim : line.billed
  const [quantity, setQuantity] = useState(problem && most ? String(most) : '')
  // Correcting the delivery changes how many can be claimed. The typed cost stays.
  const [from, setFrom] = useState(most)
  if (from !== most) { setFrom(most); setQuantity(problem && most ? String(most) : '') }
  const [cost, setCost] = useState('')
  const [kind, setKind] = useState<ClaimType | ''>(problem?.type ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<string | null>(null)
  const lost = useRef(false)
  const { busy, run } = useBusy()
  const late = line.late.at(-1)
  const count = /^\d{1,4}$/.test(quantity.trim()) ? Number(quantity) : null
  const each = centsFrom(cost)
  const others = problem ? problem.otherProblems : data.claims.some((c) => c.item === line.item) || data.problems.some((p) => p.lineId === line.id)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setMade(null)
    if (!kind) return setError('Say whether it was damaged or the wrong item.')
    if (!count) return setError('Enter how many to claim, as a whole number.')
    if (count > most) return setError(`You can claim ${units(most, line.unit)} at most.`)
    if (!each || each > 1_000_000) return setError('Enter the cost of one, from $0.01 to $10,000, such as 4.90.')
    if (late && !note.trim()) return setError('Say why you’re going ahead.')
    run(async () => {
      setError(null)
      const reply = await post('/api/credits/claims', {
        deliveryId: data.deliveryId, lineId: line.id, type: kind, quantity: count, unitCostCents: each,
        ...(report && { reportId: report.id }), ...(late && { seen: late.id, note: note.trim() }),
      })
      // The same problem can only be claimed once, so after a lost answer this is the earlier try.
      if (reply.done || (reply.reason === 'claimed' && lost.current)) {
        tools.overview.reload()
        return tools.go({ claim: reply.claim! }, true)
      }
      if (reply.lost) lost.current = true
      if (reply.reason === 'claimed') setMade(reply.claim!)
      else if (!reply.lost) await reload()
      setError(reply.message)
    })
  }
  if (problem && !most) {
    return <Warning title="This is already covered"><p>Other claims on this item add up to everything that was billed, so no more can be claimed.</p></Warning>
  }
  return (
    <form method="post" className="card" onSubmit={submit} onChange={() => setError(null)} noValidate>
      <h2>{problem ? `${line.item}: ${problemText(problem.type, problem.found, line.unit)}` : line.item}</h2>
      {others && <p className="problem-line">This item has another problem or claim. Check that the same {line.unit === 'case' ? 'cases aren’t' : 'items aren’t'} claimed twice.</p>}
      {report && (
        <>
          <fieldset className="choice">
            <legend>What was wrong?</legend>
            {(['damaged', 'wrong'] as const).map((t) => <label key={t}><input type="radio" name="kind" checked={kind === t} onChange={() => setKind(t)} />{t === 'wrong' ? 'Wrong item' : 'Damaged'}</label>)}
          </fieldset>
          <p className="note">Something missing? Correct the delivery’s count instead, then claim the shortage.</p>
        </>
      )}
      <div className="actions">
        <label>How many {line.unit === 'case' ? 'cases' : 'singles'}?<input inputMode="numeric" maxLength={4} autoComplete="off" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
        <label>Cost of one {line.unit}<input inputMode="decimal" maxLength={12} autoComplete="off" placeholder="0.00" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
      </div>
      <p className="note">Use the cost on the invoice. The app doesn’t check it yet.</p>
      <div className="total" role="status"><span>Total</span><strong className="metric">{count && each ? money(count * each) : '—'}</strong></div>
      {late && <label>Why go ahead without changing the delivery?<input maxLength={300} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} /></label>}
      <Problem>{error}</Problem>
      {made && <To tools={tools} to={{ claim: made }} className="button">Open that claim</To>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : late ? 'Go ahead and make the draft' : 'Make the draft claim'}</button>
      <p className="note">Nothing goes to the vendor. You approve the draft next.</p>
    </form>
  )
}
