import { NextResponse } from 'next/server'
import { ok, readBody } from '@/lib/api'
import { endSession } from '@/lib/session'

export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  await endSession()
  return ok()
}
