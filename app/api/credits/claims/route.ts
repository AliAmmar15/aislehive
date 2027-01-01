import { NextResponse } from 'next/server'
import { isId, problem, readBody } from '@/lib/api'
import { change, isCents, managerLogin } from '@/lib/credit-records'
import { claimTypes } from '@/lib/credits'

/** Makes a draft claim. The database finds the quantity again and does the math itself. */
export async function POST(request: Request) {
  const body = await readBody(request)
  if (body instanceof NextResponse) return body
  const session = await managerLogin()
  if (session instanceof NextResponse) return session
  const { deliveryId, lineId = null, type, reportId = null, quantity, unitCostCents } = body
  if (!isId(deliveryId) || (lineId !== null && !isId(lineId)) || (reportId !== null && !isId(reportId))) {
    return problem(400, 'Choose a problem to claim.')
  }
  if (!claimTypes.includes(type as never)) return problem(400, 'Only short, damaged and wrong items can be claimed.')
  if (!isCents(quantity, 9999)) return problem(400, 'Enter how many to claim, as a whole number.')
  if (!isCents(unitCostCents, 1_000_000)) return problem(400, 'Enter the cost of one billed unit, from $0.01 to $10,000.')
  return change(session, 'select * from create_claim($1, $2, $3, $4, $5, $6)',
    [deliveryId, lineId, type, reportId, quantity, unitCostCents])
}
