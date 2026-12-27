import { NextResponse } from 'next/server'
import { isId, ok, problem, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'

/** Tells others who is counting. It doesn't count as activity, so an idle device still signs out. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  if (!isId(body.deliveryId)) return problem(400, 'Choose a delivery.')
  await asSession(session.tokenHash, (db) => db.query('select note_presence($1)', [body.deliveryId]))
  return ok()
}
