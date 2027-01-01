import { NextResponse } from 'next/server'
import { adminOnly, isId, ok, problem, readBody } from '@/lib/api'
import { hashToken, newToken } from '@/lib/secrets'
import { changeTeam, teamProblem } from '@/lib/team'

/** Makes a link that works once. This answer is the only place it ever appears. */
export async function POST(request: Request, { params }: RouteContext<'/api/team/[id]/invite'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { id } = await params
  if (!isId(id)) return problem(400, 'Choose a person.')
  const token = newToken()
  return teamProblem(await changeTeam(session, 'admin_invite($1, $2)', [id, hashToken(token)]))
    ?? ok({ path: `/invite/${token}` })
}

export async function DELETE(request: Request, { params }: RouteContext<'/api/team/[id]/invite'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { id } = await params
  if (!isId(id)) return problem(400, 'Choose a person.')
  const outcome = await changeTeam(session, 'admin_cancel_invite($1)', [id])
  if (outcome === 'unknown') return problem(404, 'That link was already used or cancelled.')
  return teamProblem(outcome) ?? ok()
}
