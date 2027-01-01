import { NextResponse } from 'next/server'
import { adminOnly, isId, ok, problem, readBody } from '@/lib/api'
import { isRole } from '@/lib/roles'
import { changeTeam, teamProblem } from '@/lib/team'

/** Changes someone's role. */
export async function PATCH(request: Request, { params }: RouteContext<'/api/team/[id]'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { id } = await params
  if (!isId(id)) return problem(400, 'Choose a person.')
  if (!isRole(body.role)) return problem(400, 'Choose a role.')
  return teamProblem(await changeTeam(session, 'admin_change_role($1, $2)', [id, body.role])) ?? ok()
}

/** Ends someone's access. Their name and past work stay in the history. */
export async function DELETE(request: Request, { params }: RouteContext<'/api/team/[id]'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { id } = await params
  if (!isId(id)) return problem(400, 'Choose a person.')
  return teamProblem(await changeTeam(session, 'admin_remove_member($1)', [id])) ?? ok()
}
