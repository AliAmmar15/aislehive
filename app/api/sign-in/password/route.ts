import { NextResponse } from 'next/server'
import { ok, problem, readBody } from '@/lib/api'
import { query } from '@/lib/db'
import { checkPassword } from '@/lib/secrets'
import { deviceTokenHash, SHARED_DEVICE_IDLE_SECONDS, startSession } from '@/lib/session'

// Checked when the email is unknown, so both cases take equally long.
const NO_ONE = `${'00'.repeat(16)}:${'00'.repeat(32)}`

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const { email, password } = body
  if (typeof email !== 'string' || typeof password !== 'string' || password.length > 200) {
    return problem(400, 'Enter your email and password.')
  }

  const [login] = await query<{ member_id: string; password_hash: string }>(
    'select * from begin_password_attempt($1)',
    [email.trim()],
  )
  const correct = await checkPassword(password, login?.password_hash ?? NO_ONE)
  if (!login || !correct) {
    return problem(401, 'That didn’t work. Check your email and password. After 10 wrong tries, wait 15 minutes.')
  }

  const device = await deviceTokenHash()
  await startSession((tokenHash) =>
    query('select finish_password_sign_in($1, $2, $3, $4)', [
      login.member_id,
      tokenHash,
      device,
      SHARED_DEVICE_IDLE_SECONDS,
    ]),
  )
  return ok()
}
