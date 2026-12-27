import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isId, ok, problem, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { deliveryId, reportId, accept } = body
  if (!isId(deliveryId) || !isId(reportId) || typeof accept !== 'boolean') return problem(400, 'Choose a report.')
  const outcome = await asSession(session.tokenHash, async (db) =>
    (await db.query('select decide_report($1, $2, $3, $4) as outcome', [randomUUID(), deliveryId, reportId, accept])).rows[0].outcome)
  if (outcome === 'decided') return problem(409, 'Someone already decided this report.')
  return outcome === 'done' ? ok() : problem(403, 'Only a manager or admin using their own login can decide this.')
}
