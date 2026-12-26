import { NextResponse } from 'next/server'
import { adminOnly, isId, ok, problem, readBody } from '@/lib/api'
import { asSession } from '@/lib/db'
import { hashPin, isAcceptablePin } from '@/lib/secrets'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { memberId, pin } = body
  if (!isId(memberId)) return problem(400, 'Choose a person.')
  if (!isAcceptablePin(pin)) {
    return problem(400, 'Use 4 digits that aren’t all the same or in a row, like 1111 or 1234.')
  }
  const pinHash = await hashPin(pin)
  const changed = await asSession(
    session.tokenHash,
    async (db) =>
      (await db.query('select admin_reset_pin($1, $2) as done', [memberId, pinHash])).rows[0].done,
  )
  return changed ? ok() : problem(404, 'That person isn’t on your team.')
}
