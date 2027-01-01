import { NextResponse } from 'next/server'
import { isId, problem, readBody } from '@/lib/api'
import { change, isCents, officeLogin } from '@/lib/credit-records'
import { creditKinds } from '@/lib/credits'

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value)

/** Records a credit or lower bill the vendor gave. The browser makes the ID, so a repeated request counts once. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  const { id, vendorId, kind, dated, amountCents, confirmed = false } = body
  const number = typeof body.number === 'string' ? body.number.trim() : body.number ?? null
  if (!isId(id) || !isId(vendorId)) return problem(400, 'Choose a vendor.')
  if (typeof kind !== 'string' || !Object.hasOwn(creditKinds, kind)) return problem(400, 'Choose a credit or a lower bill.')
  // It needs a letter or digit, so marks alone never count as a number.
  if (number !== null && (typeof number !== 'string' || number.length > 60 || number.includes('\0') || !/[\p{L}\p{N}]/u.test(number))) {
    return problem(400, 'Enter the number on the credit, or leave it empty.')
  }
  if (!isDay(dated)) return problem(400, 'Enter the date on the credit.')
  if (!isCents(amountCents, 100_000_000)) return problem(400, 'Enter the amount, from $0.01 to $1,000,000.')
  if (typeof confirmed !== 'boolean') return problem(400, 'Say whether this is a different credit.')
  return change(session, 'select * from record_vendor_credit($1, $2, $3, $4, $5, $6, $7)',
    [id, vendorId, kind, number, dated, amountCents, confirmed])
}
