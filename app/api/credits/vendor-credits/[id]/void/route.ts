import { NextResponse } from 'next/server'
import { isId, problem, readBody } from '@/lib/api'
import { change, noteFrom, officeLogin } from '@/lib/credit-records'

export async function POST(request: Request, { params }: RouteContext<'/api/credits/vendor-credits/[id]/void'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await officeLogin()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const note = noteFrom(body.note)
  if (!isId(id)) return problem(400, 'Choose a credit.')
  if (!note) return problem(400, 'Give a short reason, up to 300 characters.')
  return change(session, 'select void_vendor_credit($1, $2) as outcome', [id, note])
}
