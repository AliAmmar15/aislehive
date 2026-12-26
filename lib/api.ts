import 'server-only'
import { NextResponse } from 'next/server'
import { getSession, isPersonalAdmin, type Session } from './session'

export const problem = (status: number, message: string) =>
  NextResponse.json({ message }, { status })

export const ok = (body: object = { ok: true }) =>
  NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })

export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

/** Reads a JSON request, refusing ones sent by another website. */
export async function readBody(request: Request): Promise<Record<string, unknown> | NextResponse> {
  const origin = request.headers.get('origin')
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== request.headers.get('host'))) {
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
