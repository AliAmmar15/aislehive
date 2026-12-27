import { NextResponse } from 'next/server'
import { isId, ok, problem, signedIn } from '@/lib/api'
import { getDelivery } from '@/lib/delivery-records'

export async function GET(_: Request, { params }: RouteContext<'/api/deliveries/[id]'>) {
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const record = isId(id) ? await getDelivery(session, id) : null
  return record ? ok(record) : problem(404, 'That delivery isn’t in your store.')
}
