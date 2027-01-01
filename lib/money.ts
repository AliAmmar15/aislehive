export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`
export const wholeDollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-US')}`
/** With commas, for amounts that can grow large. */
export const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
/** Reads a typed amount such as "$1,204.50" as whole cents, without decimal math. Null if it isn't one. */
export function centsFrom(typed: string) {
  const match = typed.trim().match(/^\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?$/)
  return match ? Number(match[1].replaceAll(',', '')) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}
