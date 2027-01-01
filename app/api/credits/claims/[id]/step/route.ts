import { NextResponse } from 'next/server'
import { isId, problem, readBody } from '@/lib/api'
import { change, managerLogin, noteFrom } from '@/lib/credit-records'
import { claimActions } from '@/lib/credits'

/** Records one step. "send" means the manager sent the claim themselves. Nothing leaves the app. */
export async function POST(request: Request, { params }: RouteContext<'/api/credits/claims/[id]/step'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await managerLogin()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const { action, seen = null } = body
  const note = noteFrom(body.note)
  if (!isId(id) || !claimActions.includes(action as never) || (seen !== null && !isId(seen))) {
    return problem(400, 'Choose a claim and what to do with it.')
  }
  if (note === false) return problem(400, 'Use 1 to 300 characters.')
  return change(session, 'select change_claim($1, $2, $3, $4) as outcome', [id, action, note, seen])
}
