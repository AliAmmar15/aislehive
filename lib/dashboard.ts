import 'server-only'
import type { PoolClient } from 'pg'
import { cache } from 'react'
import { listCredits, listProblems } from './credit-records'
import { type Claim, needsAdmin, type Totals } from './credits'
import { asSession } from './db'
import { buildDelivery, DAY } from './deliveries'
import { getDelivery, openDeliveries } from './delivery-records'
import { money } from './money'
import type { Session } from './session'
import { type ChartDay, weekEnding } from './sales'

/** The plan allows seven cards at most. The rest wait their turn. */
const MOST_NEEDS = 7
const MOST_OPEN = 5
/** A problem nobody claimed in two weeks, and a claim nobody paid in two weeks. */
const TWO_WEEKS = 14 * DAY

/** One thing for this person to do. "href" always opens the records behind it. */
export type Need = {
  key: string
  look: 'check' | 'suggested' | 'approved' | 'waiting'
  text: string
  button: string
  href: string
}
export type OpenDelivery = { id: string; vendor: string; counted: number; lines: number; startedBy: string; startedAt: string; counting: string[] }
export type Handled = { key: string; at: string; href: string } & ({ kind: 'invoice'; vendor: string } | { kind: 'sales'; rows: number })
export type SalesCard = { id: string; from: string; to: string; cents: number; at: string; chart: ChartDay[] | null }
export type CreditsCard = Pick<Totals, 'openCents' | 'recoveredCents'> & { open: number; claimedCents: number }
export type ToApprove = { claim: Claim; photo: { id: string; deliveryId: string } | null; more: { count: number; cents: number } }

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const deliveryHref = (session: Session, id: string) => `${session.role === 'accounting' ? '/invoices/deliveries' : '/deliveries'}?d=${id}`

// Deliveries. Never any money, so a PIN may see these. ------------------------------

type Trouble = { kind: 'held' | 'report' | 'photo' | 'unfinished'; id: string; vendor: string }

/** Follows the same rules as delivery_alerts() in the database, and says which deliveries they are. */
const troubles = async (db: PoolClient): Promise<Trouble[]> =>
  (await db.query(
    `with found as (
       select 'held' as kind, delivery_id as id from delivery_events where status = 'held'
       union select 'held', delivery_id from delivery_photos where status = 'held'
       union select 'report', e.delivery_id from delivery_events e where e.status = 'accepted' and e.kind = 'report'
         and not exists (select 1 from delivery_events x where x.kind = 'report_decided' and x.data->>'reportId' = e.id::text)
       union select 'photo', e.delivery_id from delivery_events e
         where e.status = 'accepted' and e.kind in ('page', 'problem', 'report')
           and e.data->>'photoId' is not null and e.made_at < now() - interval '1 day'
           and not exists (select 1 from delivery_photos p where p.id = (e.data->>'photoId')::uuid)
       union select 'unfinished', d.id from deliveries d where d.finished_at is null and d.created_at < now() - interval '1 day'
         and exists (select 1 from delivery_events e where e.delivery_id = d.id and e.kind = 'start' and e.status = 'accepted')
     )
     select f.kind, d.id, v.name as vendor from found f join deliveries d on d.id = f.id join vendors v on v.id = d.vendor_id
     order by d.created_at, d.id`,
  )).rows

const troubleTexts: [Trouble['kind'], string, (vendor: string) => string, (n: number) => string][] = [
  ['held', 'Decide', (v) => `Work on the ${v} delivery is held for your decision.`, (n) => `${n} deliveries have work held for your decision.`],
  ['report', 'Check it', (v) => `Something was found after the ${v} delivery was finished.`, (n) => `${n} deliveries have something found after finishing to check.`],
  ['photo', 'Open it', (v) => `The ${v} delivery is missing a photo from more than a day ago.`, (n) => `${n} deliveries are missing photos from more than a day ago.`],
  ['unfinished', 'Open it', (v) => `The ${v} delivery has been open for more than a day.`, (n) => `${n} deliveries have been open for more than a day.`],
]
function troubleNeeds(found: Trouble[], kinds: Trouble['kind'][]): Need[] {
  return troubleTexts.filter(([kind]) => kinds.includes(kind)).flatMap(([kind, button, one, many]) => {
    const these = found.filter((t) => t.kind === kind)
    if (!these.length) return []
    const [first] = these
    return [{
      key: kind, look: 'check' as const,
      ...(these.length === 1 ? { text: one(first.vendor), button, href: `/deliveries?d=${first.id}` } : { text: many(these.length), button: 'Open Deliveries', href: '/deliveries' }),
    }]
  })
}

/** Invoice pages a manager asked to have photographed again, and nobody has yet. */
const photosWanted = async (db: PoolClient): Promise<Need[]> =>
  (await db.query(
    `select distinct d.id, v.name as vendor, d.created_at from delivery_events e join deliveries d on d.id = e.delivery_id join vendors v on v.id = d.vendor_id
     where e.status = 'accepted' and e.kind = 'retake' and not exists (
       select 1 from delivery_events p where p.delivery_id = e.delivery_id and p.status = 'accepted' and p.kind = 'page' and p.data->>'replaces' = e.data->>'photoId')
     order by d.created_at desc limit 3`,
  )).rows.map(({ id, vendor }) => ({
    key: `photo ${id}`, look: 'check', text: `The ${vendor} invoice needs a new photo.`, button: 'Open it', href: `/deliveries?d=${id}`,
  }))

/** Only what the app really did by itself in the last week. The database leaves out sales for a PIN. */
async function handledLately(db: PoolClient, session: Session): Promise<Handled[]> {
  const invoices = (await db.query(
    `select d.id, v.name as vendor, d.finished_at as at from deliveries d join vendors v on v.id = d.vendor_id
     where d.finished_at > now() - interval '7 days' and exists (
       select 1 from delivery_events e join delivery_photos p on p.id = (e.data->>'photoId')::uuid
       where e.delivery_id = d.id and e.kind = 'page' and e.status = 'accepted' and p.status = 'accepted')
     order by d.finished_at desc limit 3`,
  )).rows
  const sales = (await db.query(
    `select f.id, f.at, f.saved as rows from sales_imports f where f.undone_at is null and f.at > now() - interval '7 days' order by f.seq desc limit 1`,
  )).rows
  return [
    ...invoices.map((i): Handled => ({ key: i.id, kind: 'invoice', vendor: i.vendor, at: i.at.toISOString(), href: deliveryHref(session, i.id) })),
    ...sales.map((s): Handled => ({ key: s.id, kind: 'sales', rows: s.rows, at: s.at.toISOString(), href: `/sales/files/${s.id}` })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1))
}

// Money. Only with a personal login that may see costs. -----------------------------

/** The newest report, and the six days before it when it is for one day. */
async function newestSales(db: PoolClient): Promise<SalesCard | null> {
  const newest = (await db.query(
    `select p.id, p.starts_on::text as "from", p.ends_on::text as "to", p.total_cents::float8 as cents, f.at
     from current_sales_periods p join sales_imports f on f.id = p.import_id order by p.ends_on desc, p.starts_on desc limit 1`,
  )).rows[0]
  return newest ? { ...newest, at: newest.at.toISOString(), chart: newest.from === newest.to ? await weekEnding(db, newest.to) : null } : null
}

async function creditsFor(session: Session) {
  const manager = session.role !== 'accounting'
  const [{ claims, credits, totals, managerLimitCents }, found] = await Promise.all([listCredits(session), manager ? listProblems(session, null) : null])
  const claimLink = (id: string) => `/invoices/credits?claim=${id}`
  const owed = claims.filter((c) => c.state === 'sent' || c.state === 'promised' || c.state === 'partly_paid')
  const isOpen = (c: Claim) => c.state === 'draft' || c.state === 'approved' || owed.includes(c)
  const needs: Need[] = []

  // The same order as Credits: the oldest draft this person can approve, unless its delivery changed.
  const drafts = manager ? claims.filter((c) => c.state === 'draft' && !c.flagged && (session.role === 'admin' || !needsAdmin(c, managerLimitCents))) : []
  const first = drafts.at(-1)
  let approval: ToApprove | null = null
  if (first) {
    const record = await getDelivery(session, first.deliveryId)
    const page = record && buildDelivery(record.events)?.pages.find((p) => record.savedPhotos.includes(p.photoId))
    approval = {
      claim: first, photo: page ? { id: page.photoId, deliveryId: first.deliveryId } : null,
      more: { count: drafts.length - 1, cents: drafts.slice(0, -1).reduce((sum, c) => sum + c.amountCents, 0) },
    }
  }

  const changed = manager ? claims.filter((c) => c.flagged) : []
  if (changed.length) {
    const [one] = changed
    needs.push({
      key: 'changed', look: 'check', button: 'Check', href: changed.length === 1 ? claimLink(one.id) : '/invoices/credits',
      text: changed.length === 1 ? `The ${one.vendor} delivery changed after claim #${one.number} was made.` : `${changed.length} claims have a delivery that changed after they were made.`,
    })
  }
  if (found) {
    const since = Date.now() - TWO_WEEKS
    const recent = found.problems.filter((p) => Date.parse(p.finishedAt) > since)
    const deliveries = new Set(recent.map((p) => p.deliveryId))
    const [one] = recent
    if (recent.length) {
      needs.push({
        key: 'problems', look: 'suggested', button: 'Claim it',
        text: deliveries.size === 1 ? `${some(recent.length, 'problem', 'problems')} on the ${one.vendor} delivery can be claimed.` : `${recent.length} problems on ${deliveries.size} deliveries can be claimed.`,
        href: deliveries.size === 1 ? `/invoices/credits?delivery=${one.deliveryId}` : '/invoices/credits?show=problems',
      })
    }
  }
  const unsent = manager ? claims.filter((c) => c.state === 'approved' && !c.flagged) : []
  if (unsent.length) {
    const [one] = unsent
    needs.push({
      key: 'unsent', look: 'approved', button: 'Open', href: unsent.length === 1 ? claimLink(one.id) : '/invoices/credits',
      text: unsent.length === 1 ? `Claim #${one.number} is ready for you to send to ${one.vendor}.` : `${unsent.length} approved claims are ready for you to send.`,
    })
  }
  const old = owed.filter((c) => Date.parse(c.createdAt) < Date.now() - TWO_WEEKS)
  if (old.length) {
    const cents = old.reduce((sum, c) => sum + c.leftCents, 0)
    needs.push({
      key: 'old', look: 'waiting', button: 'Follow up', href: old.length === 1 ? claimLink(old[0].id) : '/invoices/credits',
      text: old.length === 1 ? `${old[0].vendor} still owes ${money(cents)} on a claim more than 14 days old.` : `${old.length} claims worth ${money(cents)} are more than 14 days old.`,
    })
  }
  const usable = credits.filter((c) => !c.voided && c.leftCents > 0 && owed.some((o) => o.vendorId === c.vendorId))
  if (usable.length) {
    needs.push({
      key: 'match', look: 'suggested', button: 'Match', href: usable.length === 1 ? `/invoices/credits?credit=${usable[0].id}` : '/invoices/credits?show=credits',
      text: usable.length === 1 ? `A credit from ${usable[0].vendor} may pay an open claim.` : `${usable.length} vendor credits may pay open claims.`,
    })
  }
  const card: CreditsCard = { openCents: totals.openCents, recoveredCents: totals.recoveredCents, claimedCents: totals.claimedCents, open: claims.filter(isOpen).length }
  return { approval, needs, card }
}

// Everything ------------------------------------------------------------------------

async function load(session: Session) {
  const office = session.role !== 'team_member', manager = office && session.role !== 'accounting'
  const [base, credits] = await Promise.all([
    asSession(session.tokenHash, async (db) => {
      const found = manager ? await troubles(db) : []
      const open = session.role === 'accounting' ? { all: 0, newest: [] } : await openDeliveries(db, MOST_OPEN)
      return {
        found,
        wanted: office ? [] : await photosWanted(db),
        open,
        handled: office ? await handledLately(db, session) : [],
        sales: session.canSeeCosts ? await newestSales(db) : null,
        // All that a PIN may learn about approvals.
        somethingWaits: manager && !session.canSeeCosts && (await db.query('select approval_waiting() as waiting')).rows[0].waiting as boolean,
      }
    }),
    session.canSeeCosts ? creditsFor(session) : null,
  ])
  const approval = credits?.approval ?? null
  const opened: OpenDelivery[] = base.open.newest.map(({ id, delivery, counting }) => ({
    id, vendor: delivery.vendor, counted: delivery.lines.filter((l) => l.received !== null).length, lines: delivery.lines.length,
    startedBy: delivery.startedBy.split(' ')[0], startedAt: delivery.startedAt, counting,
  }))
  // Most important first.
  const all = [...troubleNeeds(base.found, ['held', 'report']), ...(credits?.needs ?? []), ...troubleNeeds(base.found, ['photo', 'unfinished']), ...base.wanted]
  const before = (approval || base.somethingWaits ? 1 : 0) + (approval?.more.count ? 1 : 0) + (office ? 0 : opened.length)
  const needs = all.slice(0, Math.max(0, MOST_NEEDS - before))
  return {
    approval, somethingWaits: base.somethingWaits, needs, later: all.length - needs.length,
    /** Exactly the things on the screen that wait for this person. */
    count: before + needs.length,
    open: opened, openCount: base.open.all, handled: base.handled, sales: base.sales, credits: credits?.card ?? null,
  }
}
export type DashboardData = Awaited<ReturnType<typeof load>>

/** Loaded once for the whole screen. Null when it couldn't be, which the screen says instead of showing zeros. */
export const getDashboard = cache((session: Session): Promise<DashboardData | null> =>
  load(session).catch((error) => { console.error('The Dashboard could not load:', error); return null }))
