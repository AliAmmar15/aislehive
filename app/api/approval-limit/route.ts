import { NextResponse } from 'next/server'
import { adminOnly, ok, problem, readBody } from '@/lib/api'
import { changeTeam, teamProblem } from '@/lib/team'

const MOST = 100_000_000

/** Sets the largest claim a manager can approve. Null means any, and has to be sent on purpose. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { limitCents } = body
  if (limitCents !== null && !(Number.isInteger(limitCents) && (limitCents as number) >= 0 && (limitCents as number) <= MOST)) {
    return problem(400, 'Enter an amount from $0 to $1,000,000.')
  }
  return teamProblem(await changeTeam(session, 'admin_set_manager_limit($1)', [limitCents])) ?? ok()
}
