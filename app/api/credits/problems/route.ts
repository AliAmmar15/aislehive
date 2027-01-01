import { NextResponse } from 'next/server'
import { isId, ok, problem } from '@/lib/api'
import { listProblems, managerLogin } from '@/lib/credit-records'

export async function GET(request: Request) {
  const session = await managerLogin()
  if (session instanceof NextResponse) return session
  const before = new URL(request.url).searchParams.get('before')
  if (before !== null && !isId(before)) return problem(400, 'Choose where to continue.')
  return ok(await listProblems(session, before))
}
