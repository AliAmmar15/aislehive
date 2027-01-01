'use client'
import { useState } from 'react'
import { dollars } from '@/lib/money'
import type { Change, Problem } from '@/lib/product-import'
import { problemText } from '@/lib/product-import'
import { some } from './count'

const FIRST = 5
function useFirst<T>(list: T[]) {
  const [all, setAll] = useState(false)
  return {
    shown: all ? list : list.slice(0, FIRST),
    more: !all && list.length > FIRST && <button onClick={() => setAll(true)}>Show {list.length - FIRST} more</button>,
    all,
  }
}

/** Pass `text` for a file that isn't an item list. */
export function Problems({ problems, total = problems.length, text = problemText }: {
  problems: (Omit<Problem, 'kind'> & { kind: string })[]; total?: number; text?: Record<string, string>
}) {
  const { shown, more, all } = useFirst(problems)
  if (!problems.length) return null
  return (
    <section className="stack">
      <h2 className="section-title">{some(total, 'thing')} to check in the file</h2>
      <ul className="list">
        {shown.map((p, i) => (
          <li key={i}>
            <div>
              <strong>Row {p.row}{p.name && `: ${p.name}`}</strong>
              <span>{p.skipped ? 'Left out. ' : ''}{text[p.kind]}</span>
            </div>
          </li>
        ))}
      </ul>
      {more}
      {all && total > problems.length && <p className="note">The first {problems.length} are shown.</p>}
    </section>
  )
}

export function Changes({ changes, total }: { changes: Change[]; total: number }) {
  const { shown, more, all } = useFirst(changes)
  if (!changes.length) return null
  return (
    <section className="stack">
      <h2 className="section-title">{some(total, 'price or cost', 'prices and costs')} would change</h2>
      <ul className="list">
        {shown.map((c) => (
          <li key={`${c.row}${c.what}`}>
            <div><strong>{c.name}</strong><span>{c.what === 'price' ? 'Selling price' : 'Cost'}, row {c.row}</span></div>
            <strong>{c.from === null ? 'None' : dollars(c.from)} to {dollars(c.to)}</strong>
          </li>
        ))}
      </ul>
      {more}
      {all && total > changes.length && <p className="note">The first {changes.length} are shown.</p>}
    </section>
  )
}
