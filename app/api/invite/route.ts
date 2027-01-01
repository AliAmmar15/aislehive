import { NextResponse } from 'next/server'
import { ok, problem, readBody } from '@/lib/api'
import { query } from '@/lib/db'
import { hashPassword, hashToken } from '@/lib/secrets'
import { deviceTokenHash, SHARED_DEVICE_IDLE_SECONDS, startSession } from '@/lib/session'
import { findInvite } from '@/lib/team'

const tooOld = () => problem(410, 'This link no longer works. Ask an admin for a new one.')

/** Someone with an invite link chooses their email and password, and is signed in. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const { token, password } = body
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (typeof token !== 'string' || !(await findInvite(token))) return tooOld()
  if (email.length > 200 || !/^[^\s@\p{C}]+@[^\s@\p{C}]+\.[^\s@\p{C}]+$/u.test(email)) {
    return problem(400, 'Check the email address.')
  }
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
    return problem(400, 'Use a password of at least 10 characters.')
  }

  const [accepted] = await query<{ outcome: string; member_id: string }>(
    'select * from accept_invite($1, $2, $3)', [hashToken(token), email, await hashPassword(password)],
  )
  if (accepted.outcome === 'email_taken') return problem(409, 'That email can’t be used here. Try a different one.')
  if (accepted.outcome !== 'ok') return tooOld()

  const device = await deviceTokenHash()
  await startSession((tokenHash) =>
    query('select finish_password_sign_in($1, $2, $3, $4)', [
      accepted.member_id, tokenHash, device, SHARED_DEVICE_IDLE_SECONDS,
    ]),
  )
  return ok()
}
