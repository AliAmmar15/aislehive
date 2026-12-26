import { NextResponse } from 'next/server'
import { ok, signedIn } from '@/lib/api'
import { tabsFor } from '@/lib/roles'

export async function GET() {
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { tokenHash: _, ...me } = session
  return ok({ ...me, tabs: tabsFor(session.role).map((tab) => tab.name) })
}
