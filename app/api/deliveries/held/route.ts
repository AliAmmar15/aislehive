import { NextResponse } from 'next/server'
import { isId, ok, problem, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { deliveryId, memberId, accept } = body
  if (!isId(deliveryId) || !isId(memberId) || typeof accept !== 'boolean') return problem(400, 'Choose the held work.')
  const done = await asSession(session.tokenHash, async (db) =>
    (await db.query('select decide_held_work($1, $2, $3) as done', [deliveryId, memberId, accept])).rows[0].done)
  return done ? ok() : problem(403, 'Only a manager or admin using their own login can decide this.')
}
