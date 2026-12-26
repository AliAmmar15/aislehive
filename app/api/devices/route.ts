import { NextResponse } from 'next/server'
import { adminOnly, isId, ok, problem, readBody } from '@/lib/api'
import { asSession } from '@/lib/db'
import { hashToken, newToken } from '@/lib/secrets'
import { endSession, rememberDevice } from '@/lib/session'

/** Turns the browser sending this request into a shared store device. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 60) return problem(400, 'Give this device a short name.')

  const token = newToken()
  await asSession(session.tokenHash, (db) =>
    db.query('select admin_add_device($1, $2)', [name, hashToken(token)]),
  )
  await rememberDevice(token)
  await endSession()
  return ok()
}

export async function DELETE(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  if (!isId(body.id)) return problem(400, 'Choose a device.')
  const removed = await asSession(
    session.tokenHash,
    async (db) =>
      (await db.query('select admin_remove_device($1) as done', [body.id])).rows[0].done,
  )
  return removed ? ok() : problem(404, 'That device isn’t in your store.')
}
