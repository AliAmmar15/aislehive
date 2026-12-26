import { NextResponse } from 'next/server'
import { isId, ok, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  await asSession(session.tokenHash, (db) => 
    db.query('select record_activity($1)', [isId(body.openDelivery) ? body.openDelivery : null]),
  )
  return ok()
}
