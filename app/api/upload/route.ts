import { NextResponse } from 'next/server'
import { fromAnotherSite, isId, ok, problem } from '@/lib/api'
import { query } from '@/lib/db'
import { isValidEvent } from '@/lib/deliveries'
import { knowsKey, unseal } from '@/lib/photo-keys'
import { hashToken } from '@/lib/secrets'
import { browserHash } from '@/lib/session'

const LARGEST = 4_000_000
const answers: Record<string, [number, string]> = {
  unknown: [403, 'This device’s upload pass isn’t recognized.'],
  limit: [413, 'This upload pass is full.'],
  refused: [409, 'This couldn’t be added to the delivery.'],
}

/** Keeps nothing from an upload that's too large, but reads to its end so the device hears why. */
async function readBytes(request: Request) {
  const parts: Uint8Array[] = []
  let size = 0
  const reader = request.body?.getReader()
  for (;;) {
    const part = await reader?.read()
    if (!part || part.done) return size > LARGEST ? null : Buffer.concat(parts)
    size += part.value.length
    if (size > LARGEST) parts.length = 0
    else parts.push(part.value)
    if (size > LARGEST * 4) return reader?.cancel().then(() => null)
  }
}

/**
 * Takes one locked piece of a delivery from a device. It needs an upload pass instead of a sign-in,
 * so work still arrives after someone signs out. It never sends anything about the delivery back.
 */
export async function POST(request: Request) {
  if (fromAnotherSite(request)) return problem(403, 'This request came from another website.')
  let about: Record<string, unknown>
  try {
    about = JSON.parse(request.headers.get('x-upload') ?? '')
  } catch {
    return problem(400, 'Missing upload details.')
  }
  const { newPass, id, deliveryId, type, keyId, lockedKey, iv, madeAt } = about ?? {}
  if (
    !isId(id) || !isId(deliveryId) || typeof keyId !== 'string' || keyId.length > 40
    || typeof lockedKey !== 'string' || typeof iv !== 'string' || (newPass !== undefined && typeof newPass !== 'string')
    || typeof madeAt !== 'string' || Number.isNaN(Date.parse(madeAt))
  ) {
    return problem(400, 'Missing upload details.')
  }
  const sealed = await readBytes(request)
  if (!sealed) return problem(413, 'This photo is too large.')
  const locked = { keyId, lockedKey: Buffer.from(lockedKey, 'base64'), iv: Buffer.from(iv, 'base64'), sealed }
  // The device keeps its copy after a 503, so a key missing by mistake can be put back.
  if (!knowsKey(keyId)) return problem(503, 'The server can’t open this yet.')
  const opened = unseal(locked, id)
  if (!opened) return problem(400, 'This isn’t a delivery entry.')
  // A new pass replaces one that filled up, once the same person is signed in again.
  const who = [hashToken(newPass ?? opened.pass), await browserHash()]

  let outcome: string
  if (type === 'photo') {
    // Stored as it came, still locked. It's opened only when someone allowed looks at it.
    const [row] = await query<{ outcome: string }>(
      'select add_delivery_photo($1, $2, $3, $4, $5, $6, $7, $8) as outcome',
      [...who, id, deliveryId, keyId, locked.lockedKey, locked.iv, sealed],
    )
    outcome = row.outcome
  } else {
    let event: unknown = null
    try {
      event = JSON.parse(opened.content.toString())
    } catch {}
    if (!event || typeof event !== 'object' || !('kind' in event) || !('data' in event) || !isValidEvent(event as never)) {
      return problem(400, 'This isn’t a delivery entry.')
    }
    const { kind, data } = event
    const [row] = await query<{ outcome: string }>(
      'select add_delivery_event($1, $2, $3, $4, $5, $6, $7) as outcome',
      [...who, id, deliveryId, kind, JSON.stringify(data), madeAt],
    )
    outcome = row.outcome
  }
  const failed = answers[outcome]
  return failed ? problem(...failed) : ok({ held: outcome !== 'accepted' })
}
