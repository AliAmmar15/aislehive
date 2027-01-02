'use client'
import { useEffect, useState } from 'react'
import { wholeDollars } from '@/lib/money'

type Day = {
  day: string
  /** Null when no report covers this day. */
  cents: number | null
  /** YYYY-MM-DD, when the last day may not be today. */
  date?: string
}

/**
 * Seven days, oldest first. Today's total is already on the card, so the line above the bars is only for other days.
 * "lastIsShown" says the same when the last day has a date.
 * With dates, the last day is the newest one reported, and only looks like today when it is. Every bar reads out its day and amount.
 */
export function SalesChart({ days, lastIsShown }: { days: Day[]; lastIsShown?: boolean }) {
  const last = days.length - 1
  const [shown, setShown] = useState(last)
  const [isToday, setIsToday] = useState(!days[last].date)
  // Only the person's device knows which day it is for them.
  useEffect(() => { if (days[last].date) setIsToday(new Date().toLocaleDateString('en-CA') === days[last].date) }, [days, last])
  const most = Math.max(...days.map((d) => d.cents ?? 0), 1)
  const name = (i: number) => (i === last && isToday ? 'Today' : days[i].day)
  const amount = ({ cents }: Day) => (cents === null ? 'No report' : wholeDollars(cents))
  return (
    <div className="sales">
      <p className="note" aria-hidden>{(shown < last || (days[last].date && !lastIsShown)) && <>{name(shown)}: <b>{amount(days[shown])}</b></>}</p>
      <ul className="sales-bars" aria-label={isToday ? 'Sales for the last seven days' : 'Sales for the newest seven days'}>
        {days.map((d, i) => (
          <li key={d.day}>
            <button
              type="button" className={`${i === last && isToday ? 'today' : ''}${d.cents === null ? ' unknown' : ''}`}
              aria-pressed={i === shown} aria-label={`${name(i)}: ${amount(d)}`} onClick={() => setShown(i)}
            >
              <i style={{ height: `${Math.max(8, ((d.cents ?? 0) / most) * 100)}%` }} /><span aria-hidden>{d.day.slice(0, 2)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
