'use client'
import { Check, TriangleAlert, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { ago, moneyInNote, NO_MONEY_IN_NOTES, type Report } from '@/lib/deliveries'
import { canManage, isManager } from '@/lib/delivery-types'
import { send } from '@/lib/send'
import type { Shown, Tools } from './app'
import { Camera } from './camera'

/** Things found after the delivery was finished. They never change the numbers. */
export function Reports({ shown, tools, mayReport }: { shown: Shown; tools: Tools; mayReport: boolean }) {
  const [writing, setWriting] = useState(false)
  const { reports } = shown.delivery
  const decided = reports.filter((r) => r.decision)
  return (
    <>
      {reports.filter((r) => !r.decision).map((report) => <Waiting key={report.id} report={report} shown={shown} tools={tools} />)}
      {decided.length > 0 && (
        <section className="card">
          <h2>Found after finishing</h2>
          <ul className="history">
            {decided.map((r) => (
              <li key={r.id}>
                <p><strong>{r.item}:</strong> {r.note}</p>
                <span className="meta">From {r.by}, {ago(r.at)}</span>
                <p className="calm-line">
                  {r.decision!.accepted ? <span className="check"><Check aria-hidden size={15} strokeWidth={3} /></span> : <X aria-hidden size={18} />}
                  {r.decision!.accepted ? 'Accepted' : 'Dismissed'} by {r.decision!.by}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mayReport && <button onClick={() => setWriting(true)}>Report something found later</button>}
      {writing && <Write shown={shown} tools={tools} onDone={() => setWriting(false)} />}
    </>
  )
}

function Waiting({ report, shown, tools }: { report: Report; shown: Shown; tools: Tools }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { person } = tools
  async function decide(accept: boolean) {
    setBusy(true)
    const failed = await send('/api/deliveries/report', { deliveryId: shown.id, reportId: report.id, accept })
    // Someone else may have decided first, so look again either way.
    await tools.refresh()
    setError(failed)
    setBusy(false)
  }
  return (
    <section className="panel amber">
      <span className="badge review"><TriangleAlert aria-hidden size={14} strokeWidth={2.2} />Found after finishing</span>
      <h2>{report.item}</h2>
      <p>{report.note}</p>
      <span className="meta">From {report.by}, {ago(report.at)}{report.photoId && ' · With a photo'}{report.waiting && ' · Not uploaded yet'}</span>
      {canManage(person) && !report.waiting ? (
        <>
          <p>Accepting it doesn’t change the billed or received numbers.</p>
          {report.photoId && <button onClick={() => tools.go({ d: shown.id, photo: report.photoId! })}>See the photo</button>}
          {error && <p role="alert" className="error">{error}</p>}
          <div className="actions">
            <button disabled={busy} onClick={() => decide(true)}>Accept</button>
            <button className="plain" disabled={busy} onClick={() => decide(false)}>Dismiss</button>
          </div>
        </>
      ) : <p>{isManager(person) ? 'Use your own login to accept or dismiss it.' : 'Waiting for a manager.'}</p>}
    </section>
  )
}

function Write({ shown, tools, onDone }: { shown: Shown; tools: Tools; onDone: () => void }) {
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const note = String(values.get('note')).trim()
    if (!note) return setError('Say what you found.')
    if (moneyInNote(note)) return setError(NO_MONEY_IN_NOTES)
    setBusy(true)
    try {
      const photoId = photo && await tools.addPhoto(shown.id, photo)
      await tools.add(shown.id, { kind: 'report', data: { lineId: String(values.get('line')) || null, note, photoId } })
      onDone()
    } catch (failed) {
      setError((failed as Error).message)
      setBusy(false)
    }
  }
  return (
    <>
      <dialog ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal() }} onCancel={onDone} aria-label="Report something found later">
        <form method="post" className="stack" onSubmit={submit} onChange={() => setError(null)} noValidate>
          <h2>What did you find?</h2>
          <p className="note">A manager will check it. The billed and received numbers stay the same.</p>
          <label>Item
            <select name="line">
              <option value="">Not about one item</option>
              {shown.delivery.lines.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}
            </select>
          </label>
          <label>Note<input name="note" maxLength={300} autoComplete="off" placeholder="Three jars broken inside the case" /></label>
          <button type="button" onClick={() => setCamera(true)}>{photo ? 'Retake the photo' : 'Add a photo'}</button>
          {photo && <p className="note" role="status">Photo added.</p>}
          {error && <p role="alert" className="error">{error}</p>}
          <button className="primary" disabled={busy}>Send to a manager</button>
          <button type="button" onClick={onDone}>Cancel</button>
        </form>
      </dialog>
      {camera && (
        <Camera title="What you found" sharedDevice={tools.person.sharedDevice} onClose={() => setCamera(false)}
          onTake={async (taken) => { setPhoto(taken); setCamera(false) }} />
      )}
    </>
  )
}
