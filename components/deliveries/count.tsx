'use client'
import { Check, Minus, Plus, TriangleAlert } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/badges'
import { amount, type Line, moneyInName, moneyInNote, NO_MONEY, NO_MONEY_IN_NOTES, type Problem, problemNames, type ProblemType, type Unit, units } from '@/lib/deliveries'
import { beforeLeaving } from '@/lib/device/leave'
import type { Frame, Shown, Tools } from './app'
import { Camera } from './camera'
import { UnitChoice } from './lines'
import { Back, Counting, Steps } from './parts'
import { photoPlace } from './photos'

export function Stepper({ value, label, onChange, children }: {
  value: number | null; label: string; onChange: (n: number) => void; children?: React.ReactNode
}) {
  const [typing, setTyping] = useState<string | null>(null)
  const at = value ?? 0
  return (
    <div className="stepper">
      <button type="button" aria-label={`One less ${label}`} onClick={() => onChange(Math.max(0, at - 1))}><Minus aria-hidden size={26} /></button>
      <input
        aria-label={`${label}, how many arrived`} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="–"
        value={typing ?? value ?? ''} onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const typed = e.target.value.replace(/\D/g, '')
          setTyping(typed)
          if (typed) onChange(Number(typed))
        }}
        onBlur={() => setTyping(null)}
      />
      <button type="button" aria-label={`One more ${label}`} onClick={() => onChange(Math.min(9999, at + 1))}><Plus aria-hidden size={26} /></button>
      {children}
    </div>
  )
}

export function CountStep({ tools, frame, shown }: { tools: Tools; frame: Frame; shown: Shown }) {
  const { delivery, id } = shown
  const [adding, setAdding] = useState(false)
  const left = delivery.lines.filter((l) => l.received === null).length
  return frame({
    title: 'Count what arrived',
    subtitle: left ? `${left} of ${delivery.lines.length} left to count` : 'Every line is counted.',
    back: <Back onClick={() => tools.go({ d: id, step: 'lines' })} />,
    footer: <button className="primary" onClick={() => tools.go({ d: id, step: 'review' })}>Next: review</button>,
    children: (
      <>
        <Steps at={3} />
        <Counting names={shown.record?.counting ?? []} />
        <ol className="count-list">
          {delivery.lines.map((line) => <CountLine key={line.id} line={line} tools={tools} shown={shown} />)}
        </ol>
        {adding
          ? <ExtraItem tools={tools} deliveryId={id} onDone={() => setAdding(false)} />
          : <button onClick={() => setAdding(true)}>Add an item that isn’t on the invoice</button>}
      </>
    ),
  })
}

function CountLine({ line, tools, shown }: { line: Line; tools: Tools; shown: Shown }) {
  const [draft, setDraft] = useState<number | null>(null)
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<{ value: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const { add } = tools
  const latest = useRef(add)
  latest.current = add

  // Several quick taps become one entry in the history.
  const keep = useCallback(async () => {
    const waiting = pending.current
    if (!waiting) return
    pending.current = null
    clearTimeout(waiting.timer)
    try {
      await latest.current(shown.id, { kind: 'count', data: { lineId: line.id, received: waiting.value, settles: false } })
      setError(null)
      if (!pending.current) setDraft(null)
    } catch (failed) {
      setError((failed as Error).message)
    }
  }, [shown.id, line.id])
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') keep() }
    beforeLeaving.add(keep)
    document.addEventListener('visibilitychange', hide)
    return () => {
      beforeLeaving.delete(keep)
      document.removeEventListener('visibilitychange', hide)
      keep()
    }
  }, [keep])

  function change(value: number) {
    if (pending.current) clearTimeout(pending.current.timer)
    setDraft(value)
    pending.current = { value, timer: setTimeout(keep, 600) }
  }
  const settle = (received: number) => add(shown.id, { kind: 'count', data: { lineId: line.id, received, settles: true } })

  const value = draft ?? line.received
  const here = { ...line, received: value }
  const short = value !== null && value < line.billed
  return (
    <li className={`panel${line.conflict ? ' amber' : ''}`}>
      <div className="line-head">
        <div>
          <h2>{line.name}</h2>
          <p className="note">{line.billed ? `${amount(line.billed, line.unit)} billed` : 'Not on the invoice'}</p>
        </div>
        {value === null ? <span className="meta">Not counted</span> : <span className="counted"><Check aria-hidden size={18} />Counted</span>}
      </div>
      <Stepper value={value} label={line.name} onChange={change}>
        {line.billed > 0 && <button type="button" className={value === line.billed ? 'all-here pine' : 'all-here'} aria-label={`All here: ${line.name}`} onClick={() => change(line.billed)}>All here</button>}
      </Stepper>
      {line.conflict && (
        <div className="stack-small" role="group" aria-label={`Two counts for ${line.name}`}>
          <p><strong>Two people counted this differently. Which is right?</strong></p>
          <div className="actions">
            {line.conflict.map((c) => <button key={c.by} onClick={() => settle(c.received)}>{c.received} ({c.by.split(' ')[0]})</button>)}
          </div>
        </div>
      )}
      <ProblemBadges line={here} billed={line.billed} />
      <button type="button" className={short ? 'pine' : ''} aria-expanded={marking} onClick={() => { keep(); setMarking(!marking) }}>
        {marking ? 'Done' : line.problems.length || short ? 'Add a photo, note or date' : 'Something’s wrong'}
      </button>
      {marking && <Marking line={here} tools={tools} shown={shown} />}
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  )
}

export const problemText = (p: Problem, unit: Unit) => `${problemNames[p.type]} ${p.quantity} ${units[unit][p.quantity === 1 ? 0 : 1]}`

function ProblemBadges({ line, billed }: { line: Line; billed: number }) {
  // Follows the counter while someone is still tapping.
  const typed = line.problems.filter((p) => p.type === 'damaged' || p.type === 'wrong')
  const gap = line.received === null ? 0 : line.received - billed
  const details = { note: null, expires: null, photoId: null }
  const all: Problem[] = [
    ...(gap ? [{ ...details, type: gap < 0 ? 'short' as const : 'extra' as const, quantity: Math.abs(gap) }] : []), ...typed,
  ]
  if (!all.length) return null
  return <div className="badge-row">{all.map((p) => <Badge key={p.type} kind="problem" label={problemText(p, line.unit)} />)}</div>
}

function Marking({ line, tools, shown }: { line: Line; tools: Tools; shown: Shown }) {
  const gap = line.received === null ? 0 : line.received - line.billed
  const fromCount: ProblemType | null = gap < 0 ? 'short' : gap > 0 ? 'extra' : null
  const [type, setType] = useState<ProblemType | null>(fromCount)
  const existing = line.problems.find((p) => p.type === type)
  const counted = type === 'short' || type === 'extra'
  const [quantity, setQuantity] = useState<number | null>(null)
  const [camera, setCamera] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)
  const [photoId, setPhotoId] = useState<string | null>(null)
  const howMany = quantity ?? existing?.quantity ?? null
  const picture = photoId ?? existing?.photoId ?? null
  const form = useRef<HTMLFormElement>(null)

  function pick(next: ProblemType) {
    setType(next)
    setQuantity(null)
    setPhotoId(null)
    setMessage(null)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const note = String(values.get('note')).trim()
    if (moneyInNote(note)) return setMessage({ text: NO_MONEY_IN_NOTES, bad: true })
    if (!counted && !howMany) return setMessage({ text: 'Say how many.', bad: true })
    await save({ note: note || null, expires: String(values.get('expires')) || null, photoId: picture })
  }
  async function save(details: { note: string | null; expires: string | null; photoId: string | null }) {
    try {
      await tools.add(shown.id, {
        kind: 'problem',
        data: { lineId: line.id, type: type!, quantity: counted ? null : howMany, removed: false, ...details },
      })
      setMessage({ text: 'Saved.', bad: false })
    } catch (failed) {
      setMessage({ text: (failed as Error).message, bad: true })
    }
  }
  async function take(photo: Blob) {
    setPhotoId(await tools.addPhoto(shown.id, photo))
    setCamera(false)
    setMessage({ text: 'Photo saved. Tap Save problem to attach it.', bad: false })
  }

  const needsCount = counted && type !== fromCount
  return (
    <div className="marking">
      <div className="problem-types" role="group" aria-label="What’s wrong?">
        {(Object.keys(problemNames) as ProblemType[]).map((t) => (
          <button key={t} type="button" aria-pressed={type === t} onClick={() => pick(t)}>{problemNames[t]}</button>
        ))}
      </div>
      {needsCount && (
        <p className="note">
          {type === 'short'
            ? 'Set the count above to how many arrived. The app works out how many are short.'
            : 'Set the count above to how many arrived. Anything over the billed number shows as extra.'}
        </p>
      )}
      {type && !needsCount && (
        <form key={type} ref={form} method="post" className="stack" onSubmit={submit}>
          {!counted && (
            <div><p><strong>How many {type === 'damaged' ? 'are damaged' : 'are the wrong item'}?</strong></p>
              <Stepper value={howMany} label={`${problemNames[type]} ${line.name}`} onChange={setQuantity} />
            </div>
          )}
          <label>Note (optional)<input name="note" maxLength={300} autoComplete="off" defaultValue={existing?.note ?? ''} /></label>
          <label>Expiration date (optional)<input name="expires" type="date" defaultValue={existing?.expires ?? ''} /></label>
          <button type="button" onClick={() => setCamera(true)}>{picture ? 'Retake the photo' : 'Add a photo (optional)'}</button>
          {picture && <p className="note">Photo: {photoPlace(shown, picture)}</p>}
          <button className="primary">Save problem</button>
          {existing && !counted && (
            <button type="button" onClick={() => {
              tools.add(shown.id, {
                kind: 'problem',
                data: { lineId: line.id, type, quantity: null, note: null, expires: null, photoId: null, removed: true },
              })
              pick(type)
            }}>Remove this problem</button>
          )}
        </form>
      )}
      {message && <p role={message.bad ? 'alert' : 'status'} className={message.bad ? 'error' : 'note'}>{message.text}</p>}
      {camera && <Camera title={`${problemNames[type!]}: ${line.name}`} sharedDevice={tools.person.sharedDevice} onTake={take} onClose={() => setCamera(false)} />}
    </div>
  )
}

function ExtraItem({ tools, deliveryId, onDone }: { tools: Tools; deliveryId: string; onDone: () => void }) {
  const [unit, setUnit] = useState<Unit>('case')
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('item')).trim()
    if (!name || moneyInName(name)) return setError(name ? NO_MONEY : 'Type the item’s name.')
    try {
      await tools.add(deliveryId, { kind: 'line', data: { lineId: crypto.randomUUID(), name, billed: 0, unit } })
      onDone()
    } catch (failed) {
      setError((failed as Error).message)
    }
  }
  return (
    <form method="post" className="card" onSubmit={submit}>
      <h2><TriangleAlert aria-hidden size={18} className="in-button" />Not on the invoice</h2>
      <label>Item<input name="item" maxLength={80} autoComplete="off" autoFocus /></label>
      <UnitChoice unit={unit} onChange={setUnit} />
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary">Add and count it</button>
      <button type="button" onClick={onDone}>Cancel</button>
    </form>
  )
}
