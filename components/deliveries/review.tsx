'use client'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { amount, beforeFinishing, type DriverAnswer, problemLines } from '@/lib/deliveries'
import type { Frame, Shown, Tools } from './app'
import { problemText } from './count'
import { Back, Counting, Steps } from './parts'

const answers: Record<DriverAnswer, string> = { agreed: 'Driver agreed', refused: 'Driver refused', left: 'Driver already left' }

export function ReviewStep({ tools, frame, shown }: { tools: Tools; frame: Frame; shown: Shown }) {
  const { delivery, id } = shown
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { uncounted, conflicts, needsDriver, noLines } = beforeFinishing(delivery)
  const wrong = problemLines(delivery)
  const toCount = () => tools.go({ d: id, step: 'count' })

  async function finish() {
    setBusy(true)
    try {
      await tools.add(id, { kind: 'finish', data: {} })
      tools.go({ d: id }, true)
    } catch (failed) {
      setError((failed as Error).message)
      setBusy(false)
    }
  }
  const blocked = noLines ? 'Enter at least one line first.'
    : conflicts ? 'Choose the right count where two people differ.'
    : needsDriver ? 'Say what the driver answered first.' : null

  return frame({
    title: 'Review and finish',
    subtitle: delivery.vendor,
    back: <Back onClick={toCount} />,
    footer: (
      <>
        {blocked && <p className="note">{blocked}</p>}
        <button className="primary" disabled={!!blocked || busy} onClick={finish}>
          {uncounted && !blocked ? `Finish with ${uncounted} not counted` : 'Finish delivery'}
        </button>
      </>
    ),
    children: (
      <>
        <Steps at={4} />
        <Counting names={shown.record?.counting ?? []} />
        {wrong.length > 0 && (
          <section className="panel amber">
            <span className="badge review"><TriangleAlert aria-hidden size={14} strokeWidth={2.2} />Before the driver leaves</span>
            <h2>Ask the driver to write this on the invoice</h2>
            <ul className="stack-small">
              {wrong.map((line) => <li key={line.id}><strong>{line.name}:</strong> {line.problems.map((p) => problemText(p, line.unit).toLowerCase()).join(', ')}</li>)}
            </ul>
            <div className="answers" role="group" aria-label="What did the driver say?">
              {(Object.keys(answers) as DriverAnswer[]).map((answer) => (
                <button key={answer} aria-pressed={delivery.driver === answer} onClick={() => tools.add(id, { kind: 'driver', data: { answer } })}>{answers[answer]}</button>
              ))}
            </div>
          </section>
        )}
        {(uncounted > 0 || conflicts > 0) && (
          <section className="panel amber">
            <h2>{[uncounted && `${uncounted} not counted`, conflicts && `${conflicts} counted two ways`].filter(Boolean).join(', ')}</h2>
            <p>Lines you don’t count stay marked “Not counted”.</p>
            <button className="soft" onClick={toCount}>Go back and count</button>
          </section>
        )}
        <section className="card">
          <dl className="facts">
            <div><dt>Invoice</dt><dd>{delivery.pages.length ? `${delivery.pages.length} ${delivery.pages.length === 1 ? 'page' : 'pages'} photographed` : 'No photo'}</dd></div>
            <div><dt>Lines counted</dt><dd>{delivery.lines.length - uncounted} of {delivery.lines.length}</dd></div>
            <div><dt>Problems</dt><dd>{wrong.length || 'None'}</dd></div>
          </dl>
        </section>
        <LinesTable delivery={delivery} />
        {error && <p role="alert" className="error">{error}</p>}
      </>
    ),
  })
}

export function LinesTable({ delivery, onCorrect }: { delivery: Shown['delivery']; onCorrect?: (lineId: string) => void }) {
  if (!delivery.lines.length) return null
  return (
    <section className="card">
      <h2>Billed and received</h2>
      <ul className="result-lines">
        {delivery.lines.map((line) => (
          <li key={line.id}>
            <strong>{line.name}</strong>
            <dl>
              <div><dt>Billed</dt><dd>{amount(line.billed, line.unit)}</dd></div>
              <div><dt>Received</dt><dd>{line.received === null ? 'Not counted' : amount(line.received, line.unit)}</dd></div>
            </dl>
            {line.before && (
              <p className="note">Corrected. When finished: billed {line.before.billed}, received {line.before.received ?? 'not counted'}.</p>
            )}
            {line.problems.map((p) => (
              <p key={p.type} className="problem-line">
                <TriangleAlert aria-hidden size={16} /> {problemText(p, line.unit)}
                {p.note && `. ${p.note}`}{p.expires && `. Expires ${showDay(p.expires)}`}
              </p>
            ))}
            {onCorrect && <button aria-label={`Correct ${line.name}`} onClick={() => onCorrect(line.id)}>Correct</button>}
          </li>
        ))}
      </ul>
    </section>
  )
}
const showDay = (day: string) =>
  new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
