import { NextResponse } from 'next/server'
import { isId, ok, problem } from '@/lib/api'
import { getDeliveryProblems, managerLogin } from '@/lib/credit-records'

/** What can be claimed from one delivery, and what to check before claiming it. */
export async function GET(_: Request, { params }: RouteContext<'/api/credits/problems/[id]'>) {
  const session = await managerLogin()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const found = isId(id) ? await getDeliveryProblems(session, id) : null
  return found ? ok(found) : problem(404, 'That delivery isn’t in your store.')
}
