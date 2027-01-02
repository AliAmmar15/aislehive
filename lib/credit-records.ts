import 'server-only'
import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { ok, problem, signedIn } from './api'
import {
  type Claim, type Claimable, type ClaimableReport, type ClaimDetail, claimState, type DeliveryProblems,
  type HistoryEntry, type LineCount, type Totals, type VendorCredit,
} from './credits'
import { asSession } from './db'
import { buildDelivery, type Delivery } from './deliveries'
import type { DeliveryRecord } from './delivery-types'
import { getDelivery } from './delivery-records'
import { managerLimit } from './approval-limit'
import type { Session } from './session'

// Who may ask. The database checks the same rules again. ----------------------------

export async function officeLogin(): Promise<Session | NextResponse> {
  const session = await signedIn()
  if (session instanceof NextResponse || session.canSeeCosts) return session
  return problem(403, 'This isn’t available with this sign-in.')
}
export async function managerLogin(): Promise<Session | NextResponse> {
  const session = await officeLogin()
  if (session instanceof NextResponse || session.role !== 'accounting') return session
  return problem(403, 'Only a manager or admin using their own login can do this.')
}

const answers: Record<string, [number, string]> = {
  refused: [403, 'This isn’t available with this sign-in.'],
  missing: [404, 'That isn’t in your store.'],
  missing_vendor: [404, 'That vendor isn’t in your store.'],
  needs_reason: [400, 'Give a short reason.'],
  id_used: [409, 'That ID was already used for something else.'],
  unfinished: [409, 'Finish the delivery first.'],
  not_claimable: [400, 'Only short, damaged and wrong items can be claimed.'],
  report_not_accepted: [409, 'Accept this report first.'],
  correct_the_count: [409, 'Something is missing? Correct the delivery’s count, then claim the shortage.'],
  other_item: [409, 'This report is about another item.'],
  pick_item: [400, 'Pick the item this is about.'],
  claimed: [409, 'This problem already has a claim.'],
  disputed: [409, 'Two people counted this differently. Choose the right count first.'],
  late_change: [409, 'Something came in after this delivery was finished and disagrees with it. Look at it first.'],
  no_problem: [409, 'This delivery doesn’t show that problem.'],
  too_many: [409, 'That is more than the delivery shows.'],
  over_billed: [409, 'Claims on this item would be more than was billed.'],
  wrong_step: [409, 'This claim isn’t at the right step for that.'],
  over_limit: [403, 'This claim is over the amount managers can approve. An admin needs to approve it.'],
  flagged: [409, 'The delivery changed after this claim was made. Keep or cancel the claim first.'],
  not_flagged: [409, 'Nothing changed, so there is nothing to check.'],
  changed_again: [409, 'The delivery changed again. Look at the newest change first.'],
  has_money: [409, 'Money is matched to this claim, so it can’t be cancelled. Keep it, or close the rest.'],
  duplicate: [409, 'This vendor’s credit with that number is already recorded.'],
  similar: [409, 'A credit from this vendor with the same date and amount is already recorded. Is this a different one?'],
  voided: [409, 'This credit was voided.'],
  in_use: [409, 'This credit is matched to a claim. Undo the match first.'],
  other_vendor: [409, 'This credit is from another vendor.'],
  not_waiting: [409, 'Only a sent claim that is still owed money can be matched.'],
  over_claim: [409, 'That is more than is left on the claim.'],
  over_credit: [409, 'That is more than is left on the credit.'],
  undone: [409, 'This match was already undone.'],
}

/** Runs one database function that checks the session and says how it went. */
export async function change(session: Session, sql: string, values: unknown[]) {
  const row = await asSession(session.tokenHash, async (db) => (await db.query(sql, values)).rows[0])
  const { outcome, ...ids } = row as { outcome: string; claim?: string | null; credit?: string | null }
  if (outcome === 'done') return ok({ ok: true, ...ids })
  const [status, message] = answers[outcome]
  // "reason" lets a screen tell a warning it can confirm ("similar") from a refusal.
  return NextResponse.json({ message, reason: outcome, ...ids }, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** A note as typed, null if it was left out, or false if it can't be used. */
export function noteFrom(value: unknown): string | null | false {
  if (value === undefined || value === null) return null
  const note = typeof value === 'string' ? value.trim() : ''
  return note.length > 0 && note.length <= 300 && !note.includes('\0') ? note : false
}
export const isCents = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= most

// Reading ---------------------------------------------------------------------------

// Amounts are cast because pg returns bigint as text. They stay exact far past any real total.
const claimColumns = `
  c.id, c.number, c.status, c.vendor_id as "vendorId", v.name as vendor, c.delivery_id as "deliveryId",
  c.line_id as "lineId", c.report_id as "reportId", c.type, c.item, c.unit, c.billed, c.received, c.found,
  c.quantity, c.unit_cost_cents as "unitCostCents", c.amount_cents::float8 as "amountCents",
  c.matched_cents::float8 as "matchedCents", c.created_at as "createdAt", m.name as "createdBy",
  exists (select 1 from claim_changes(c.id)) as flagged
  from claims c join vendors v on v.id = c.vendor_id
  join claim_history h on h.claim_id = c.id and h.kind = 'created'
  join members m on m.id = h.member_id`
const claimFrom = ({ status, createdAt, ...row }: any): Claim => ({
  ...row, createdAt: createdAt.toISOString(),
  state: claimState(status, row.amountCents, row.matchedCents), leftCents: row.amountCents - row.matchedCents,
})

const creditColumns = `
  c.id, c.vendor_id as "vendorId", v.name as vendor, c.kind, c.number, c.dated::text as dated,
  c.amount_cents::float8 as "amountCents", c.matched_cents::float8 as "matchedCents",
  (c.amount_cents - c.matched_cents)::float8 as "leftCents", c.voided
  from vendor_credits c join vendors v on v.id = c.vendor_id`

const historyOf = async (db: PoolClient, column: 'claim_id' | 'credit_id', id: string): Promise<HistoryEntry[]> =>
  (await db.query(
    `select h.id, h.kind, h.at, m.name as by, h.claim_id as "claimId", c.number as "claimNumber",
            h.credit_id as "creditId", v.number as "creditNumber",
            h.amount_cents::float8 as "amountCents", h.note,
            exists (select 1 from claim_history u where u.undoes = h.id) as undone
     from claim_history h join members m on m.id = h.member_id
       left join claims c on c.id = h.claim_id left join vendor_credits v on v.id = h.credit_id where h.${column} = $1 order by h.seq`,
    [id],
  )).rows.map((row) => ({ ...row, at: row.at.toISOString() }))

/** Everything still open, plus the newest 100 of the rest. The totals always cover everything. */
export const listCredits = (session: Session) =>
  asSession(session.tokenHash, async (db) => {
    const open = `c.status in ('draft', 'approved', 'sent', 'promised') and c.matched_cents < c.amount_cents`
    const claims = (await db.query(
      `select ${claimColumns} where (${open}) or c.id in (
         select c.id from claims c where not (${open}) order by c.number desc limit 100
       ) order by c.number desc`,
    )).rows.map(claimFrom)
    const usable = 'not c.voided and c.matched_cents < c.amount_cents'
    const credits: VendorCredit[] = (await db.query(
      `select ${creditColumns} where (${usable}) or c.id in (
         select c.id from vendor_credits c where not (${usable}) order by c.created_at desc limit 100
       ) order by c.created_at desc`,
    )).rows
    const [totals] = (await db.query<Totals>(
      `select t."notSent"::float8 as "notSentCents", t.waiting::float8 as "waitingCents",
              (t."notSent" + t.waiting)::float8 as "openCents", t.recovered::float8 as "recoveredCents", t.claimed::float8 as "claimedCents"
       from (select
         coalesce(sum(amount_cents) filter (where status in ('draft', 'approved')), 0) as "notSent",
         coalesce(sum(amount_cents - matched_cents) filter (where status in ('sent', 'promised')), 0) as waiting,
         coalesce(sum(matched_cents), 0) as recovered,
         coalesce(sum(amount_cents) filter (where status <> 'cancelled'), 0) as claimed
       from claims) t`,
    )).rows
    const vendors: { id: string; name: string }[] =
      (await db.query('select id, name from vendors order by lower(name)')).rows
    return { totals, claims, credits, vendors, managerLimitCents: await managerLimit(db) }
  })

const countsOf = (record: DeliveryRecord, lineId: string): LineCount[] => {
  const finished = record.events.findIndex((e) => e.kind === 'finish')
  return record.events.flatMap((e, i) => e.kind === 'count' && e.data.lineId === lineId
    ? [{ id: e.id, at: e.madeAt, by: e.by, received: e.data.received, late: finished >= 0 && i > finished }] : [])
}
const changesFrom = (delivery: Delivery, ids: string[]) =>
  delivery.history.filter((h) => ids.includes(h.id)).map(({ id, at, by, text }) => ({ id, at, by, text }))

export async function getClaim(session: Session, id: string): Promise<ClaimDetail | null> {
  const found = await asSession(session.tokenHash, async (db) => {
    const [row] = (await db.query(`select ${claimColumns} where c.id = $1`, [id])).rows
    if (!row) return null
    return {
      claim: claimFrom(row), managerLimitCents: await managerLimit(db), history: await historyOf(db, 'claim_id', id),
      changed: (await db.query('select event_id from claim_changes($1) order by seq', [id])).rows.map((r) => r.event_id as string),
    }
  })
  const record = found && await getDelivery(session, found.claim.deliveryId)
  const delivery = record && buildDelivery(record.events)
  if (!delivery) return null
  const { claim, managerLimitCents, history, changed } = found
  const line = delivery.lines.find((l) => l.id === claim.lineId)
  const report = delivery.reports.find((r) => r.id === claim.reportId)
  const photo = (photoId: string | null | undefined, of: 'problem' | 'report' | 'invoice') =>
    photoId ? [{ id: photoId, of, saved: record.savedPhotos.includes(photoId) }] : []
  return {
    claim, managerLimitCents, history,
    changes: changesFrom(delivery, changed),
    source: {
      deliveryId: record.id, startedAt: delivery.startedAt, finishedAt: delivery.finishedAt,
      finishedBy: delivery.finishedBy, driver: delivery.driver,
      billed: line?.billed ?? null, received: line?.received ?? null,
      counts: countsOf(record, claim.lineId),
      report: report ? { by: report.by, at: report.at, note: report.note } : null,
      photos: [
        ...(claim.reportId ? photo(report?.photoId, 'report')
          : photo(line?.problems.find((p) => p.type === claim.type)?.photoId, 'problem')),
        ...delivery.pages.flatMap((page) => photo(page.photoId, 'invoice')),
      ],
    },
  }
}

export const getVendorCredit = (session: Session, id: string) =>
  asSession(session.tokenHash, async (db) => {
    const [credit] = (await db.query<VendorCredit>(`select ${creditColumns} where c.id = $1`, [id])).rows
    return credit ? { credit, history: await historyOf(db, 'credit_id', id) } : null
  })

const claimableIn = async (db: PoolClient, deliveries: string[]) => {
  const problems: Claimable[] = (await db.query(
    `select d.id as "deliveryId", v.name as vendor, d.finished_at as "finishedAt", p.line_id as "lineId",
            p.item, p.unit, p.type, p.found, p.billed, p.received, p.can_claim as "canClaim", p.disputed,
            p.other_problems as "otherProblems",
            exists (select 1 from late_changes(d.id) x where x.line_id = p.line_id) as late, p.note, p.photo_id as "photoId"
     from deliveries d join vendors v on v.id = d.vendor_id, claimable_problems(d.id) p
     where d.id = any($1) order by d.finished_at desc, d.id, p.item, p.line_id, p.type`,
    [deliveries],
  )).rows.map((row) => ({ ...row, finishedAt: row.finishedAt.toISOString() }))
  const reports: ClaimableReport[] = (await db.query(
    `select r.id, r.delivery_id as "deliveryId", v.name as vendor, r.data->>'lineId' as "lineId",
            r.data->>'note' as note, r.data->>'photoId' as "photoId", n.claims,
            exists (select 1 from late_changes(d.id) x where x.line_id = r.data->>'lineId') as late
     from delivery_events r join deliveries d on d.id = r.delivery_id join vendors v on v.id = d.vendor_id
     join delivery_events x on x.kind = 'report_decided' and x.data->>'reportId' = r.id::text
       and (x.data->>'accepted')::boolean,
     lateral (select count(*)::int as claims from claims c where c.report_id = r.id and c.status <> 'cancelled') n
     where r.delivery_id = any($1) and r.kind = 'report'
       -- A report about the whole delivery can cover several items, so it stays.
       and (n.claims = 0 or r.data->>'lineId' is null)
     order by r.seq desc`,
    [deliveries],
  )).rows
  return { problems, reports }
}

const PAGE = 40
/** What could be claimed, 40 finished deliveries at a time, newest first. "before" continues the list. */
export const listProblems = (session: Session, before: string | null) =>
  asSession(session.tokenHash, async (db) => {
    const deliveries = (await db.query(
      `select id from deliveries where finished_at is not null
         and ($1::uuid is null or (finished_at, id) < (select finished_at, id from deliveries where id = $1))
       order by finished_at desc, id desc limit ${PAGE + 1}`,
      [before],
    )).rows.map((r) => r.id as string)
    const shown = deliveries.slice(0, PAGE)
    const { problems, reports } = await claimableIn(db, shown)
    return { problems, reports, next: deliveries.length > PAGE ? shown.at(-1)! : null }
  })

/** What can be claimed from one delivery, with the counts, late changes and photos to check first. */
export async function getDeliveryProblems(session: Session, id: string): Promise<DeliveryProblems | null> {
  const record = await getDelivery(session, id)
  const delivery = record && buildDelivery(record.events)
  if (!delivery) return null
  return asSession(session.tokenHash, async (db) => {
    const found = await claimableIn(db, [id])
    const late = (await db.query('select line_id as line, event_id as id from late_changes($1) order by seq', [id])).rows
    const claims = (await db.query(
      `select id, number, item, status, amount_cents::float8 as amount, matched_cents::float8 as matched
       from claims where delivery_id = $1 and status <> 'cancelled' order by number`, [id],
    )).rows
    const photo = (photoId: string | null, of: 'problem' | 'report' | 'invoice') =>
      photoId ? [{ id: photoId, of, saved: record.savedPhotos.includes(photoId) }] : []
    return {
      deliveryId: id, vendor: delivery.vendor, finishedAt: delivery.finishedAt, ...found,
      lines: delivery.lines.map((line) => {
        const lateIds: string[] = late.filter((l) => l.line === line.id).map((l) => l.id)
        const lateCounts = record.events.flatMap((e) =>
          e.kind === 'count' && lateIds.includes(e.id) ? [{ by: e.by, received: e.data.received }] : [])
        const now = line.conflict ?? (line.received === null ? [] : [{ by: line.countedBy!, received: line.received }])
        return {
          id: line.id, item: line.name, unit: line.unit, billed: line.billed, received: line.received,
          disputed: !!line.conflict, counts: countsOf(record, line.id),
          choices: line.conflict || lateCounts.length ? [...now, ...lateCounts] : [],
          late: changesFrom(delivery, lateIds),
        }
      }),
      photos: [
        ...delivery.lines.flatMap((line) => line.problems.flatMap((p) => photo(p.photoId, 'problem'))),
        ...delivery.reports.flatMap((r) => photo(r.photoId, 'report')),
        ...delivery.pages.flatMap((page) => photo(page.photoId, 'invoice')),
      ],
      claims: claims.map((c) => ({ id: c.id, number: c.number, item: c.item, state: claimState(c.status, c.amount, c.matched) })),
    }
  })
}

/** For admins and managers, with a PIN too. Only whether something waits, never what or how many. */
export const approvalWaiting = (session: Session): Promise<boolean> =>
  asSession(session.tokenHash, async (db) => (await db.query('select approval_waiting() as waiting')).rows[0].waiting)
