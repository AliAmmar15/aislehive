import { NextResponse } from 'next/server'
import { adminOnly, ok, problem, readBody } from '@/lib/api'
import { asSession } from '@/lib/db'
import { isRole } from '@/lib/roles'
import { hashPin, isAcceptablePin, WEAK_PIN } from '@/lib/secrets'
import { listTeam, teamProblem } from '@/lib/team'

export async function GET() {
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  return ok({ team: await listTeam(session) })
}

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  const { role, pin } = body
  // Invisible characters could make two different people look the same.
  if (!name || name.length > 60 || /\p{C}/u.test(name)) return problem(400, 'Enter their name, up to 60 letters.')
  if (!isRole(role)) return problem(400, 'Choose a role.')
  // Someone who only uses their own phone doesn't need a PIN.
  const wantsPin = pin !== undefined && pin !== ''
  if (wantsPin && !isAcceptablePin(pin)) return problem(400, WEAK_PIN)
  const pinHash = wantsPin ? await hashPin(pin as string) : null
  const added = await asSession(
    session.tokenHash,
    async (db) => (await db.query('select * from admin_add_member($1, $2, $3)', [name, role, pinHash])).rows[0],
  )
  return teamProblem(added.outcome) ?? ok({ id: added.member_id })
}
