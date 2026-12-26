import { NextResponse } from 'next/server'
import { adminOnly, ok } from '@/lib/api'
import { listTeam } from '@/lib/team'

export async function GET() {
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  return ok({ team: await listTeam(session) })
}
