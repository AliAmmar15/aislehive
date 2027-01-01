import { NextResponse } from 'next/server'
import { isId, problem, readBody } from '@/lib/api'
import { change, isCents, officeLogin } from '@/lib/credit-records'

/** Matches money to a claim. The browser makes the ID, so a repeated request counts once. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  const { id, claimId, creditId, amountCents } = body
  if (!isId(id) || !isId(claimId) || !isId(creditId)) return problem(400, 'Choose a claim and a credit.')
  if (!isCents(amountCents, 100_000_000)) return problem(400, 'Enter the amount to match.')
  return change(session, 'select match_credit($1, $2, $3, $4) as outcome', [id, claimId, creditId, amountCents])
}
