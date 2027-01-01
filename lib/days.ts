// Days are kept as YYYY-MM-DD, without a time, because a register's day belongs to the store.
export const DAY_MS = 86_400_000
const at = (day: string) => new Date(`${day}T00:00:00Z`)
export const addDays = (day: string, days: number) => new Date(at(day).getTime() + days * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / DAY_MS) + 1
export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) && !Number.isNaN(at(value).getTime()) && addDays(value, 0) === value

export const weekday = (day: string) => at(day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
const named = (day: string, more: Intl.DateTimeFormatOptions = {}) =>
  at(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC', ...more })
/** "Thu, Dec 31, 2026", or "Dec 25, 2026 to Dec 31, 2026". */
export const daysName = (from: string, to: string) => (from === to ? named(from, { weekday: 'short' }) : `${named(from)} to ${named(to)}`)
