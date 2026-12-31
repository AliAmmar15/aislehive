'use client'
import { useState } from 'react'
import { wholeDollars } from '@/lib/money'

/** The last seven days, with today always last. Today's total is already on the card, so the line above the bars is only for other days. Every bar reads out its day and amount. */
export function SalesChart({ days }: { days: { day: string; cents: number }[] }) {
  const [shown, setShown] = useState(days.length - 1)
  const most = Math.max(...days.map((d) => d.cents), 1)
  const name = (i: number) => (i === days.length - 1 ? 'Today' : days[i].day)
  return (
    <div className="sales">
      <p className="note" aria-hidden>{shown < days.length - 1 && <>{name(shown)}: <b>{wholeDollars(days[shown].cents)}</b></>}</p>
      <ul className="sales-bars" aria-label="Sales for the last seven days">
        {days.map((d, i) => (
          <li key={d.day}>
            <button type="button" className={i === days.length - 1 ? 'today' : ''} aria-pressed={i === shown} aria-label={`${name(i)}: ${wholeDollars(d.cents)}`} onClick={() => setShown(i)}>
              <i style={{ height: `${Math.max(8, (d.cents / most) * 100)}%` }} /><span aria-hidden>{d.day.slice(0, 2)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
