import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isId, ok, problem, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'
import { isValidEvent, NO_MONEY_IN_NOTES } from '@/lib/deliveries'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { deliveryId, photoId, reason } = body
  if (!isId(deliveryId) || !isValidEvent({ kind: 'retake', data: { photoId, reason } })) {
    return problem(400, `Say what is hard to read, in a few words. ${NO_MONEY_IN_NOTES}`)
  }
  const done = await asSession(session.tokenHash, async (db) =>
    (await db.query('select request_new_photo($1, $2, $3, $4) as done', [randomUUID(), deliveryId, photoId, reason])).rows[0].done)
  return done ? ok() : problem(403, 'Only a manager or admin using their own login can ask for a new photo.')
}
