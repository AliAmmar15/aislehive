'use client'
import { type FormEvent, useRef, useState } from 'react'
import { amount, mentionsMoney, NO_MONEY, type Line, type Unit } from '@/lib/deliveries'
import type { Frame, Shown, Tools } from './app'
import { Back, Counting, Steps } from './parts'

export function UnitChoice({ unit, onChange }: { unit: Unit; onChange: (unit: Unit) => void }) {
  return (
    <fieldset className="choice">
      <legend>Counted by</legend>
      {(['case', 'single'] as const).map((u) => (
        <label key={u}><input type="radio" name="unit" checked={unit === u} onChange={() => onChange(u)} />{u === 'case' ? 'Case' : 'Single'}</label>
      ))}
    </fieldset>
  )
}

export function LinesStep({ tools, frame, shown }: { tools: Tools; frame: Frame; shown: Shown }) {
  const { delivery, id } = shown
  const [editing, setEditing] = useState<Line | null>(null)
  const [unit, setUnit] = useState<Unit>(delivery.lines.at(-1)?.unit ?? 'case')
  const [error, setError] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const field = (name: string) => form.current!.elements.namedItem(name) as HTMLInputElement

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = field('item').value.trim()
    const billed = Number(field('billed').value)
    if (!name) { setError('Type the item’s name.'); return field('item').focus() }
    if (mentionsMoney(name)) return setError(NO_MONEY)
    if (!/^\d{1,4}$/.test(field('billed').value.trim())) { setError('Type how many were billed, as a whole number.'); return field('billed').focus() }
    try {
      await tools.add(id, { kind: 'line', data: { lineId: editing?.id ?? crypto.randomUUID(), name, billed, unit } })
    } catch (failed) {
      return setError((failed as Error).message)
    }
    form.current!.reset()
    setEditing(null)
    setError(null)
    field('item').focus()
  }
  function edit(line: Line) {
    setEditing(line)
    setUnit(line.unit)
    field('item').value = line.name
    field('billed').value = String(line.billed)
    field('item').focus()
  }

  return frame({
    title: 'Enter the lines',
    subtitle: 'Item and quantity billed. Leave prices out.',
    back: <Back onClick={() => tools.go({ d: id, step: 'photos' })} />,
    footer: <button className="primary" disabled={!delivery.lines.length} onClick={() => tools.go({ d: id, step: 'count' })}>Next: count {delivery.lines.length ? `${delivery.lines.length} ${delivery.lines.length === 1 ? 'line' : 'lines'}` : ''}</button>,
    children: (
      <>
        <Steps at={2} />
        <Counting names={shown.record?.counting ?? []} />
        <form ref={form} method="post" className="card" onSubmit={submit} noValidate>
          <label>Item<input name="item" maxLength={80} autoComplete="off" enterKeyHint="next" /></label>
          <div className="line-form">
            <label>Billed<input name="billed" inputMode="numeric" maxLength={4} autoComplete="off" enterKeyHint="done" /></label>
            <UnitChoice unit={unit} onChange={setUnit} />
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          <button className="primary">{editing ? 'Save change' : 'Add line'}</button>
        </form>
        {delivery.lines.length > 0 && (
          <ol className="card list">
            {delivery.lines.map((line) => (
              <li key={line.id}>
                <div><strong>{line.name}</strong><span>{amount(line.billed, line.unit)} billed</span></div>
                <div className="row">
                  <button aria-label={`Edit ${line.name}`} onClick={() => edit(line)}>Edit</button>
                  <button aria-label={`Remove ${line.name}`} onClick={() => {
                    if (editing?.id === line.id) { form.current!.reset(); setEditing(null) }
                    tools.add(id, { kind: 'line_removed', data: { lineId: line.id } })
                  }}>Remove</button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </>
    ),
  })
}
