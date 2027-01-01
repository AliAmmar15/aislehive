import { NextResponse } from 'next/server'
import { ok } from '@/lib/api'
import { listCredits, officeLogin } from '@/lib/credit-records'

export async function GET() {
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  return ok(await listCredits(session))
}
