'use client'
import { Check, Minus, Plus, TriangleAlert } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/badges'
import { Meter } from '@/components/meter'
import { amount, type Line, moneyInName, moneyInNote, NO_MONEY, NO_MONEY_IN_NOTES, type Problem, problemNames, type ProblemType, type Unit, units } from '@/lib/deliveries'
import { beforeLeaving } from '@/lib/device/leave'
import type { Frame, Shown, Tools } from './app'
import { Camera } from './camera'
import { UnitChoice } from './lines'
import { Back, Counting } from './parts'
import { photoPlace } from './photos'

export function Stepper({ value, label, onChange }: {
  value: number | null; label: string; onChange: (n: number) => void
}) {
  const [typing, setTyping] = useState<string | null>(null)
  const at = value ?? 0
  return (
    <div className="stepper">
      <button type="button" aria-label={`One less ${label}`} onClick={() => onChange(Math.max(0, at - 1))}><Minus aria-hidden size={26} /></button>
      <input
        className={String(typing ?? value ?? '').length > 3 ? 'long' : ''} aria-label={`${label}, how many arrived`} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="–"
        value={typing ?? value ?? ''} onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const typed = e.target.value.replace(/\D/g, '')
          setTyping(typed)
          if (typed) onChange(Number(typed))
        }}
        onBlur={() => setTyping(null)}
      />
      <button type="button" aria-label={`One more ${label}`} onClick={() => onChange(Math.min(9999, at + 1))}><Plus aria-hidden size={26} /></button>
    </div>
  )
}

/** Two quick taps on the main button must not count the next item as well. */
const REST = 400

export function CountStep({ tools, frame, shown }: { tools: Tools; frame: Frame; shown: Shown }) {
  const { delivery, id } = shown
  const { lines } = delivery
  const left = lines.filter((l) => l.received === null)
  const conflicts = lines.filter((l) => l.conflict)

  const [chosen, setChosen] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [adding, setAdding] = useState(false)
  const [resting, setResting] = useState(false)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const card = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  // The open item stays open until this person moves on, even if someone else counts it meanwhile.
  const open = lines.find((l) => l.id === chosen) ?? left[0] ?? null
  useEffect(() => { if (open && open.id !== chosen) setChosen(open.id) }, [open, chosen])

  // A number that was entered but not saved is kept when the person leaves the item, the screen or the app.
  const latest = useRef({ add: tools.add, lines, draft })
  latest.current = { add: tools.add, lines, draft: latest.current.draft }
  const change = (next: Draft | null) => { latest.current.draft = next; setDraft(next) }
  const record = useCallback(async (lineId: string, received: number, settles = false) => {
    const line = latest.current.lines.find((l) => l.id === lineId)
    if (!line) return true
    try {
      await latest.current.add(id, { kind: 'count', data: { lineId, received, settles } })
      setError(null)
      return true
    } catch (failed) {
      setError((failed as Error).message)
      return false
    }
  }, [id])
  const keep = useCallback(async () => {
    const entered = latest.current.draft
    if (!entered) return true
    latest.current.draft = null
    const kept = await record(entered.lineId, entered.value)
    // Leave the number on screen if it couldn't be saved, or if it changed meanwhile.
    if (!kept) latest.current.draft ??= entered
    else setDraft(latest.current.draft)
    return kept
  }, [record])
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

  function show(lineId: string, saved?: string) {
    setChosen(lineId)
    setSearch('')
    setResting(true)
    setTimeout(() => setResting(false), REST)
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      // A count that disagrees with someone else's needs a decision, so bring that card into view.
      if (latest.current.lines.find((l) => l.id === saved)?.conflict) return window.scrollTo(0, 0)
      const top = card.current?.getBoundingClientRect().top ?? 0
      if (top < 0 || top > window.innerHeight / 2) card.current?.scrollIntoView({ block: 'start' })
    })
  }
  async function openItem(lineId: string) {
    if (await keep()) show(lineId)
  }
  async function save(line: Line, received: number) {
    // Closing a counted item without changing it adds nothing to the history.
    if (draft || line.received === null) change({ lineId: line.id, value: received })
    if (!(await keep())) return
    setLast(line.id)
    const after = lines.slice(lines.indexOf(line) + 1).concat(lines).find((l) => l.received === null && l.id !== line.id)
    show(after?.id ?? NONE, line.id)
  }

  const now = open
  const value = now && (draft?.lineId === now.id ? draft.value : now.received)
  const find = (l: Line) => l.name.toLowerCase().includes(search.trim().toLowerCase())
  const toCount = left.filter((l) => l.id !== now?.id)
  const counted = lines.filter((l) => l.received !== null && l.id !== now?.id)
  const justCounted = search ? undefined : counted.find((l) => l.id === last)
  const others = counted.filter((l) => l !== justCounted && find(l))

  return frame({
    title: delivery.vendor,
    progress: (
      <div className="progress stays">
        <span><b role="status">{lines.length - left.length} of {lines.length} counted</b><span>Step 3 of 4</span></span>
        <Meter part={lines.length - left.length} whole={lines.length} />
      </div>
    ),
    back: <Back onClick={() => tools.go({ d: id, step: 'lines' })} />,
    footer: <button className={left.length ? '' : 'primary'} onClick={async () => { if (await keep()) tools.go({ d: id, step: 'review' }) }}>Next: review</button>,
    children: (
      <>
        <Counting names={shown.record?.counting ?? []} />
        {conflicts.map((line) => (
          <section key={line.id} className="panel amber" role="group" aria-label={`Two counts for ${line.name}`}>
            <h2>{line.name}</h2>
            <p>Two people counted this differently. Which is right?</p>
            <div className="actions">
              {line.conflict!.map((c) => <button key={c.by} onClick={() => record(line.id, c.received, true)}>{c.received} ({c.by.split(' ')[0]})</button>)}
            </div>
          </section>
        ))}
        {justCounted && <ul className="count-rows"><Counted key={`${justCounted.id} ${justCounted.received}`} line={justCounted} just onChange={() => openItem(justCounted.id)} /></ul>}
        {now && (
          <section ref={card} className="pine-card count-card" aria-label={`Counting ${now.name}`}>
            <div className="stack-small">
              <h2 ref={heading} tabIndex={-1}>{now.name}</h2>
              <span className="billed">{now.billed ? `${amount(now.billed, now.unit)} billed` : 'Not on the invoice'}</span>
            </div>
            <Stepper key={now.id} value={value} label={now.name} onChange={(n) => change({ lineId: now.id, value: n })} />
            <ProblemBadges line={{ ...now, received: value }} billed={now.billed} />
            <SaveButton line={now} value={value} resting={resting} onSave={(n) => save(now, n)} />
            <Wrong key={`wrong ${now.id}`} line={{ ...now, received: value }} tools={tools} shown={shown} onOpen={keep} />
            {error && <p role="alert" className="error">{error}</p>}
          </section>
        )}
        {!now && lines.length > 0 && (
          <section className="panel suggested empty">
            <span className="check"><Check aria-hidden size={26} strokeWidth={3} /></span>
            <h2 ref={heading} tabIndex={-1}>Every line is counted</h2>
            <p>Go to review, or change a count below.</p>
          </section>
        )}
        {lines.length > 8 && (
          <label>Find an item<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" enterKeyHint="search" /></label>
        )}
        {search && !toCount.some(find) && !others.length && <p role="status">No item on this delivery matches “{search}”.</p>}
        {toCount.some(find) && (
          <section className="stack">
            <h2 className="section-title">Still to count</h2>
            <ul className="count-rows">
              {toCount.filter(find).map((line) => (
                <li key={line.id}>
                  <button className="row-link" onClick={() => openItem(line.id)}>
                    <span><strong>{line.name}</strong><span className="meta">{line.billed ? `${amount(line.billed, line.unit)} billed` : 'Not on the invoice'}</span></span>
                    <span className="meta">Not counted</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {adding
          ? <ExtraItem tools={tools} deliveryId={id} onDone={(lineId) => { setAdding(false); if (lineId) openItem(lineId) }} />
          : <button onClick={() => setAdding(true)}>Add an item that isn’t on the invoice</button>}
        {others.length > 0 && (
          <section className="stack">
            <h2 className="section-title">Counted</h2>
            <ul className="count-rows">{others.map((line) => <Counted key={line.id} line={line} onChange={() => openItem(line.id)} />)}</ul>
          </section>
        )}
      </>
    ),
  })
}
type Draft = { lineId: string; value: number }
/** Stands for "no item open", once everything is counted. */
const NONE = 'none'

function SaveButton({ line, value, resting, onSave }: { line: Line; value: number | null; resting: boolean; onSave: (n: number) => void }) {
  const gap = value === null ? 0 : value - line.billed
  const all = line.billed > 0 && gap === 0
  const label = all ? 'All here'
    : value === null ? 'Enter how many arrived'
    : `Save ${value}${line.billed ? ` · ${Math.abs(gap)} ${gap < 0 ? 'short' : 'extra'}` : ''}`
  return (
    <button
      type="button" className={`mint${resting ? ' resting' : ''}`} disabled={resting || (value === null && !all)}
      aria-label={all ? `All here: ${line.name}` : `${label}: ${line.name}`} onClick={() => onSave(value ?? line.billed)}
    >{label}</button>
  )
}

function Counted({ line, just, onChange }: { line: Line; just?: boolean; onChange: () => void }) {
  return (
    <li className={just ? 'just-counted' : ''}>
      <span className="check"><Check aria-hidden size={15} strokeWidth={3} /></span>
      <div>
        <strong>{line.name}</strong>
        <span className="meta">Counted {line.received}</span>
        {line.problems.length > 0 && <div className="badge-row">{line.problems.map((p) => <Badge key={p.type} kind="problem" label={problemText(p, line.unit)} />)}</div>}
      </div>
      <button type="button" aria-label={`Change ${line.name}`} onClick={onChange}>Change</button>
    </li>
  )
}

function Wrong({ line, tools, shown, onOpen }: { line: Line; tools: Tools; shown: Shown; onOpen: () => Promise<unknown> }) {
  const [marking, setMarking] = useState(false)
  const short = line.received !== null && line.received < line.billed
  return (
    <>
      <button type="button" className="outline" aria-expanded={marking} onClick={() => { onOpen(); setMarking(!marking) }}>
        {marking ? 'Done' : line.problems.length || short ? 'Add a photo, note or date' : 'Something’s wrong'}
      </button>
      {marking && <Marking line={line} tools={tools} shown={shown} />}
    </>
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

function ExtraItem({ tools, deliveryId, onDone }: { tools: Tools; deliveryId: string; onDone: (lineId?: string) => void }) {
  const [unit, setUnit] = useState<Unit>('case')
  const [error, setError] = useState<string | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('item')).trim()
    if (!name || moneyInName(name)) return setError(name ? NO_MONEY : 'Type the item’s name.')
    const lineId = crypto.randomUUID()
    try {
      await tools.add(deliveryId, { kind: 'line', data: { lineId, name, billed: 0, unit } })
      onDone(lineId)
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
      <button type="button" onClick={() => onDone()}>Cancel</button>
    </form>
  )
}
