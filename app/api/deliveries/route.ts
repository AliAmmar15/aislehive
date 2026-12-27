import { NextResponse } from 'next/server'
import { ok, signedIn } from '@/lib/api'
import { listDeliveries } from '@/lib/delivery-records'

export async function GET() {
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  return ok(await listDeliveries(session))
}
