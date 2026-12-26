import { NextResponse } from 'next/server'
import { ok, problem, readBody, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'
import { hashToken, newToken } from '@/lib/secrets'
import { rememberBrowser } from '@/lib/session'

/** Gives this person, on this browser, a pass that can add to deliveries and read nothing. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const token = newToken()
  const browser = await rememberBrowser()
  const expiresAt = await asSession(session.tokenHash, async (db) =>
    (await db.query('select issue_upload_pass($1, $2) as expires', [hashToken(token), browser])).rows[0].expires)
  return expiresAt ? ok({ pass: token, expiresAt }) : problem(403, 'Your role can’t receive deliveries.')
}
