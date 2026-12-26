import { NextResponse } from 'next/server'
import { ok, signedIn } from '@/lib/api'
import { listItems } from '@/lib/items'

export async function GET() {
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  return ok({ items: await listItems(session) })
}
