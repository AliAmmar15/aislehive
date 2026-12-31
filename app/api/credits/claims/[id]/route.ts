import { NextResponse } from 'next/server'
import { isId, ok, problem } from '@/lib/api'
import { getClaim, officeLogin } from '@/lib/credit-records'

/** One claim with its history, delivery, counts and photos. */
export async function GET(_: Request, { params }: RouteContext<'/api/credits/claims/[id]'>) {
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const claim = isId(id) ? await getClaim(session, id) : null
  return claim ? ok(claim) : problem(404, 'That claim isn’t in your store.')
}
