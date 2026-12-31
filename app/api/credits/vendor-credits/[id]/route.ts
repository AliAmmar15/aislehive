import { NextResponse } from 'next/server'
import { isId, ok, problem } from '@/lib/api'
import { getVendorCredit, officeLogin } from '@/lib/credit-records'

export async function GET(_: Request, { params }: RouteContext<'/api/credits/vendor-credits/[id]'>) {
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const credit = isId(id) ? await getVendorCredit(session, id) : null
  return credit ? ok(credit) : problem(404, 'That credit isn’t in your store.')
}
