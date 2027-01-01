'use client'
import { Check, ChevronRight, ImageIcon, Lock, TriangleAlert } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/badges'
import { Meter } from '@/components/meter'
import { NotchedCard } from '@/components/notched'
import { ago, buildDelivery, driverAnswers, moneyInNote, NO_MONEY_IN_NOTES, problemLines, problemNames } from '@/lib/deliveries'
import { canManage, canOpenPhotos, canReceive, type DeliveryRecord, type HeldWork, isManager } from '@/lib/delivery-types'
import { send } from '@/lib/send'
import type { Frame, Shown, Tools } from './app'
import { Camera } from './camera'
import { Back, Counting } from './parts'
import { photoPlace } from './photos'
import { Reports } from './reports'
import { LinesTable } from './review'

type Props = { tools: Tools; frame: Frame; id: string; shown: Shown | null; record: DeliveryRecord | null; viewOnly: boolean }

export function Detail({ tools, frame, id, shown, record, viewOnly }: Props) {
  const [correcting, setCorrecting] = useState<string | null>(null)
  const [retaking, setRetaking] = useState<string | null>(null)
  const { person } = tools
  const held = canManage(person) ? record?.held ?? [] : []
  const heldCards = held.map((work) => <Held key={work.memberId} deliveryId={id} work={work} record={record!} tools={tools} />)
  const back = <Back onClick={() => tools.go({})} label="Deliveries" />
  if (!shown) return frame({ title: 'Held delivery', back, children: heldCards })

  const { delivery } = shown
  const { finishedAt, finishedBy, lines, pages } = delivery
  const problems = problemLines(delivery)
  const counted = lines.filter((l) => l.received !== null).length
  // The arrow needs a saved invoice photo and someone who may open it.
  const invoice = canOpenPhotos(person) ? pages.find((p) => photoPlace(shown, p.photoId) === 'Saved') : undefined
  // Claims are made from what the server has, so the button waits until everything here has uploaded.
  const mayClaim = finishedAt && canManage(person) && !viewOnly && !delivery.history.some((h) => h.waiting)
    && (delivery.reports.some((r) => r.decision?.accepted) || problems.some((l) => l.problems.some((p) => p.type !== 'extra')))
  const mayWork = canReceive(person) && !viewOnly
  const step = !pages.length && !delivery.noPhoto ? 'photos' : !lines.length ? 'lines' : counted < lines.length ? 'count' : 'review'

  return frame({
    title: delivery.vendor,
    subtitle: finishedAt ? `Finished by ${finishedBy}, ${ago(finishedAt)}` : `Started by ${delivery.startedBy}, ${ago(delivery.startedAt)}`,
    back,
    children: (
      <>
        <NotchedCard
          className={finishedAt ? `panel ${problems.length ? 'amber' : 'suggested'}` : 'pine-card'} aria-label="Summary"
          proof={invoice && { name: `Open the ${delivery.vendor} invoice`, open: () => tools.go({ d: id, photo: invoice.photoId }) }}
        >
          <div className="beside-notch">
            <div className="badge-row">
              <Badge kind={finishedAt ? 'finished' : 'open'} />
              {problems.length > 0 && <Badge kind="problem" label={`${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}`} />}
              {delivery.driverMissing && isManager(person) && <Badge kind="problem" label="Driver’s answer missing" />}
            </div>
            <h2>{lines.length ? `${counted} of ${lines.length} counted` : 'No lines entered yet'}</h2>
          </div>
          {!finishedAt && lines.length > 0 && <Meter part={counted} whole={lines.length} />}
          {!finishedAt && mayWork && (
            <button className="mint big" onClick={() => tools.go({ d: id, step })}>
              {record?.counting.length ? 'Join and help count' : 'Continue'}
            </button>
          )}
        </NotchedCard>
        {mayClaim && <a className="button pine" href={`/invoices/credits?delivery=${id}`}>Start a claim</a>}
        <Counting names={record?.counting ?? []} />
        {heldCards}
        {pages.filter((p) => p.wanted).map((page) => (
          <section key={page.photoId} className="panel amber">
            <span className="badge review"><TriangleAlert aria-hidden size={14} strokeWidth={2.2} />New photo needed</span>
            <h2>Page {pages.indexOf(page) + 1} is hard to read</h2>
            <p>{page.wanted!.by}: {page.wanted!.reason}</p>
            {mayWork && <button onClick={() => setRetaking(page.photoId)}>Take a new photo</button>}
          </section>
        ))}
        {delivery.driver && problems.length > 0 && (
          <p className="calm-line">{delivery.driver === 'agreed' ? <span className="check"><Check aria-hidden size={15} strokeWidth={3} /></span> : <TriangleAlert aria-hidden size={20} />}{driverAnswers[delivery.driver]}</p>
        )}
        {finishedAt && <Reports shown={shown} tools={tools} mayReport={mayWork} />}
        <Photos shown={shown} tools={tools} />
        <LinesTable delivery={delivery} onCorrect={finishedAt && mayWork && isManager(person) ? setCorrecting : undefined} />
        {finishedAt && <p className="note">These quantities aren’t added to stock yet.</p>}
        <section className="card">
          <h2>History</h2>
          <ol className="history">
            {[...delivery.history].reverse().map((h) => (
              <li key={h.id}><p>{h.text}</p><span className="meta">{h.by}, {ago(h.at)}{h.waiting && ' · Not uploaded yet'}</span></li>
            ))}
          </ol>
        </section>
        {correcting && <Correct key={correcting} lineId={correcting} shown={shown} tools={tools} onDone={() => setCorrecting(null)} />}
        {retaking && (
          <Camera
            title={`Page ${pages.findIndex((p) => p.photoId === retaking) + 1}`} sharedDevice={person.sharedDevice}
            onClose={() => setRetaking(null)}
            onTake={async (photo) => {
              const photoId = await tools.addPhoto(id, photo)
              await tools.add(id, { kind: 'page', data: { photoId, replaces: retaking } })
              setRetaking(null)
            }}
          />
        )}
      </>
    ),
  })
}

function Photos({ shown, tools }: { shown: Shown; tools: Tools }) {
  const { delivery, id } = shown
  const mayOpen = canOpenPhotos(tools.person)
  const photos = [
    ...delivery.pages.flatMap((page, i) => [
      { id: page.photoId, name: `Invoice page ${i + 1}` },
      ...page.earlier.map((photoId) => ({ id: photoId, name: `Page ${i + 1}, earlier photo` })),
    ]),
    ...delivery.lines.flatMap((line) => line.problems.flatMap((p) => p.photoId ? [{ id: p.photoId, name: `${problemNames[p.type]}: ${line.name}` }] : [])),
    ...delivery.reports.flatMap((r) => r.photoId ? [{ id: r.photoId, name: `Found later: ${r.item}` }] : []),
  ]
  return (
    <section className="card">
      <h2>Photos</h2>
      {delivery.noPhoto && !delivery.pages.length && <p className="problem-line"><TriangleAlert aria-hidden size={16} /> No invoice photo. {delivery.noPhoto}.</p>}
      {photos.length > 0 && (
        <ul className="photo-list">
          {photos.map((photo) => {
            const place = photoPlace(shown, photo.id)
            const open = mayOpen && place === 'Saved'
            const inside = <><span className="with-icon">{open ? <ImageIcon aria-hidden size={22} /> : <Lock aria-hidden size={22} />}<span><strong>{photo.name}</strong><span>{place}</span></span></span>{open && <ChevronRight aria-hidden size={20} />}</>
            return (
              <li key={photo.id}>
                {open ? <button className="row-link" onClick={() => tools.go({ d: id, photo: photo.id })}>{inside}</button> : <div className="row-link">{inside}</div>}
              </li>
            )
          })}
        </ul>
      )}
      {!photos.length && !delivery.noPhoto && <p className="note">No photos yet.</p>}
      {!mayOpen && photos.length > 0 && (
        <p className="note">
          {tools.person.role === 'team_member' ? 'Photos are locked. A manager can open them.' : 'Photos can show costs. Use your own login to open them.'}
        </p>
      )}
    </section>
  )
}

function Correct({ lineId, shown, tools, onDone }: { lineId: string; shown: Shown; tools: Tools; onDone: () => void }) {
  const line = shown.delivery.lines.find((l) => l.id === lineId)!
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const [billed, received, reason] = ['billed', 'received', 'reason'].map((name) => String(values.get(name)).trim())
    const count = /^\d{1,4}$/
    if (!count.test(billed) || (received && !count.test(received))) return setError('Use whole numbers.')
    if (!received && line.received !== null) return setError('Type how many arrived.')
    if (!reason) return setError('Say why, in a few words.')
    if (moneyInNote(reason)) return setError(NO_MONEY_IN_NOTES)
    const newBilled = Number(billed) === line.billed ? null : Number(billed)
    const newReceived = received === '' || Number(received) === line.received ? null : Number(received)
    if (newBilled === null && newReceived === null) return setError('Nothing has changed.')
    try {
      await tools.add(shown.id, { kind: 'correction', data: { lineId, billed: newBilled, received: newReceived, reason } })
      onDone()
    } catch (failed) {
      setError((failed as Error).message)
    }
  }
  return (
    <dialog ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal() }} onCancel={onDone} aria-label={`Correct ${line.name}`}>
      <form method="post" className="stack" onSubmit={submit} noValidate>
        <h2>Correct {line.name}</h2>
        <p className="note">The first numbers stay in the history.</p>
        <div className="actions">
          <label>Billed<input name="billed" inputMode="numeric" maxLength={4} defaultValue={line.billed} autoComplete="off" /></label>
          <label>Received<input name="received" inputMode="numeric" maxLength={4} defaultValue={line.received ?? ''} autoComplete="off" /></label>
        </div>
        <label>Why?<input name="reason" maxLength={200} autoComplete="off" /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary">Save correction</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </form>
    </dialog>
  )
}

function Held({ deliveryId, work, record, tools }: { deliveryId: string; work: HeldWork; record: DeliveryRecord; tools: Tools }) {
  const [error, setError] = useState<string | null>(null)
  const ids = new Set(work.events.map((e) => e.id))
  const entries = (buildDelivery([...record.events, ...work.events])?.history ?? []).filter((h) => ids.has(h.id))
  async function decide(accept: boolean) {
    const failed = await send('/api/deliveries/held', { deliveryId, memberId: work.memberId, accept })
    setError(failed)
    if (!failed) await tools.refresh()
  }
  return (
    <section className="panel amber">
      <span className="badge review"><TriangleAlert aria-hidden size={14} strokeWidth={2.2} />Held for you</span>
      <h2>Work from {work.by}</h2>
      <p>It arrived after their upload pass expired or their access was removed. Nothing has changed yet.</p>
      <ul className="history">
        {entries.map((h) => <li key={h.id}><p>{h.text}</p><span className="meta">{ago(h.at)}</span></li>)}
        {work.photos > 0 && <li><p>{work.photos} {work.photos === 1 ? 'photo' : 'photos'}</p></li>}
      </ul>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        <button onClick={() => decide(true)}>Accept</button>
        <button className="plain" onClick={() => decide(false)}>Reject</button>
      </div>
    </section>
  )
}
