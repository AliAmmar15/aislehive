import { NextResponse } from 'next/server'
import { adminOnly, isId, ok, problem, readBody } from '@/lib/api'
import { undoSales } from '@/lib/sales'

/** Takes a saved report out of the totals. Its record stays. */
export async function POST(request: Request, { params }: RouteContext<'/api/sales/import/[id]/undo'>) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await adminOnly()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const outcome = isId(id) ? await undoSales(session, id) : 'missing'
  if (outcome === 'done') return ok()
  return outcome === 'missing' ? problem(404, 'This upload wasn’t found.') : problem(403, 'Only an admin using their own login can do this.')
}
