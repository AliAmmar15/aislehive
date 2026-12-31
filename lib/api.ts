import 'server-only'
import { NextResponse } from 'next/server'
import { getSession, isPersonalAdmin, type Session } from './session'

export const problem = (status: number, message: string) =>
  NextResponse.json({ message }, { status })

export const ok = (body: object = { ok: true }) =>
  NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })

export { isId } from './deliveries'

/**
 * GitHub's tunnel can change the Host header, so the demo names its codespace's one address here.
 * Only scripts/demo.ts sets DEMO_ADDRESS. Even if it were set elsewhere, it can only be a codespace.
 */
const demoAddress = /^https:\/\/[a-z0-9-]+-3000\.app\.github\.dev$/.test(process.env.DEMO_ADDRESS ?? '')
  ? process.env.DEMO_ADDRESS : null

export function fromAnotherSite(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || (demoAddress && origin === demoAddress)) return false
  const host = request.headers.get('host')
  const another = !URL.canParse(origin) || new URL(origin).host !== host
    // The demo's address has to match exactly, including https.
    || (!!demoAddress && host === new URL(demoAddress).host)
  // Without a laptop, the demo's log is the only way to see what the tunnel sent.
  if (another && demoAddress) console.warn('Refused a request from another website:', JSON.stringify({ origin, host }))
  return another
}

/** Reads a JSON request, refusing ones sent by another website. */
export async function readBody(request: Request): Promise<Record<string, unknown> | NextResponse> {
  if (fromAnotherSite(request)) {
    return problem(403, 'This request came from another website.')
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return problem(415, 'Expected JSON.')
  }
  const body = await request.json().catch(() => null)
  return body && typeof body === 'object' ? body : problem(400, 'Expected JSON.')
}

export async function signedIn(): Promise<Session | NextResponse> {
  return (await getSession()) ?? problem(401, 'Please sign in.')
}

export async function adminOnly(): Promise<Session | NextResponse> {
  const session = await signedIn()
  if (session instanceof NextResponse || isPersonalAdmin(session)) return session
  return problem(403, 'Only an admin using their own login can do this.')
}
