import { NextResponse } from 'next/server'
import { isId, ok, problem, readBody } from '@/lib/api'
import { query } from '@/lib/db'
import { checkPin } from '@/lib/secrets'
import { deviceTokenHash, SHARED_DEVICE_IDLE_SECONDS, startSession } from '@/lib/session'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const { memberId, pin } = body
  if (!isId(memberId) || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
    return problem(400, 'Choose your name and enter your 4-digit PIN.')
  }
  const device = await deviceTokenHash()
  if (!device) return problem(403, 'PINs only work on a shared store device.')

  const [attempt] = await query<{ outcome: string; pin_hash: string }>(
    'select * from begin_pin_attempt($1, $2)',
    [device, memberId],
  )
  if (attempt.outcome === 'locked') {
    return problem(429, 'Too many wrong tries. Wait 15 minutes, or ask an admin to set a new PIN.')
  }
  if (attempt.outcome === 'needs_reset') {
    return problem(429, 'This PIN is locked. Ask an admin to set a new one.')
  }
  if (attempt.outcome !== 'check') {
    return problem(403, 'This PIN sign-in isn’t available on this device.')
  }
  if (!(await checkPin(pin, attempt.pin_hash))) {
    return problem(401, 'Wrong PIN. Try again.')
  }

  await startSession((tokenHash) =>
    query('select finish_pin_sign_in($1, $2, $3, $4)', [
      device,
      memberId,
      tokenHash,
      SHARED_DEVICE_IDLE_SECONDS,
    ]),
  )
  return ok()
}
