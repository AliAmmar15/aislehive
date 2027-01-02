import 'server-only'
import type { PoolClient } from 'pg'
import { asSession } from './db'
import { buildDelivery, type DeliveryEvent, finishedSummary } from './deliveries'
import type { DeliveryList, DeliveryRecord } from './delivery-types'
import { lockingKey } from './photo-keys'
import type { Session } from './session'

const ALERTS = 'select held, missing_photos as "missingPhotos", unfinished, reports from delivery_alerts()'
const eventColumns = `
  e.id, e.delivery_id as "deliveryId", e.kind, e.data, m.name as by, e.member_id as "memberId",
  e.made_at as "madeAt", e.status = 'held' as held
  from delivery_events e join members m on m.id = e.member_id`

type Row = DeliveryEvent & { deliveryId: string }

async function records(db: PoolClient, ids: string[]): Promise<DeliveryRecord[]> {
  const events = (await db.query(`select ${eventColumns} where e.delivery_id = any($1) order by e.seq`, [ids])).rows
    .map((row) => ({ ...row, madeAt: row.madeAt.toISOString() })) as Row[]
  const photos = (await db.query(
    `select p.id, p.delivery_id, p.status = 'held' as held, p.member_id, m.name as by
     from delivery_photos p join members m on m.id = p.member_id where p.delivery_id = any($1)`,
    [ids],
  )).rows
  const counting = (await db.query(
    `select p.delivery_id, m.name from delivery_presence p join members m on m.id = p.member_id
       join deliveries d on d.id = p.delivery_id and d.finished_at is null
     where p.delivery_id = any($1) and p.seen_at > now() - interval '40 seconds'
       and p.member_id <> (select member_id from current_session()) order by m.name`,
    [ids],
  )).rows

  return ids.map((id) => {
    const own = events.filter((e) => e.deliveryId === id).map(({ deliveryId: _, ...event }) => event as DeliveryEvent)
    const heldPhotos = photos.filter((p) => p.delivery_id === id && p.held)
    const heldBy = new Map<string, string>([
      ...own.filter((e) => e.held).map((e) => [e.memberId, e.by] as const),
      ...heldPhotos.map((p) => [p.member_id, p.by] as const),
    ])
    return {
      id,
      events: own.filter((e) => !e.held),
      savedPhotos: photos.filter((p) => p.delivery_id === id).map((p) => p.id),
      counting: counting.filter((c) => c.delivery_id === id).map((c) => c.name),
      held: [...heldBy].map(([memberId, by]) => ({
        memberId, by,
        events: own.filter((e) => e.held && e.memberId === memberId),
        photos: heldPhotos.filter((p) => p.member_id === memberId).length,
      })),
    }
  })
}

export const personFor = ({ memberId, name, role, storeName, kind, sharedDevice }: Session) =>
  ({ memberId, name, role, storeName, kind, sharedDevice })

/** Open deliveries come in full, so a device can carry on with them after losing its signal. */
export const listDeliveries = (session: Session): Promise<DeliveryList> =>
  asSession(session.tokenHash, async (db) => {
    const { rows } = await db.query(
      `(select id, finished_at, created_at from deliveries where finished_at is null
          order by created_at desc limit 40)
       union all
       (select id, finished_at, created_at from deliveries where finished_at is not null
          order by created_at desc limit 40)`,
    )
    const all = await records(db, rows.map((r) => r.id))
    const [alerts] = (await db.query(ALERTS)).rows
    const finished = []
    const held = []
    for (const record of all) {
      const delivery = buildDelivery(record.events)
      if (record.held.length) {
        const start = record.held.flatMap((h) => h.events).find((e) => e.kind === 'start')
        held.push({
          id: record.id, by: record.held.map((h) => h.by),
          vendor: delivery?.vendor ?? (start?.kind === 'start' ? start.data.vendor : 'A delivery'),
        })
      }
      if (!delivery || !rows.find((r) => r.id === record.id).finished_at) continue
      finished.push({ id: record.id, ...finishedSummary(delivery) })
    }
    const isOpen = new Set(rows.filter((r) => !r.finished_at).map((r) => r.id))
    return {
      person: personFor(session),
      vendors: (await db.query('select id, name from vendors order by lower(name)')).rows,
      open: all.filter((r) => isOpen.has(r.id) && r.events.some((e) => e.kind === 'start')),
      finished, held, alerts: alerts ?? null, lockingKey: lockingKey(),
    }
  })

export const getDelivery = (session: Session, id: string): Promise<DeliveryRecord | null> =>
  asSession(session.tokenHash, async (db) => {
    if (!(await db.query('select 1 from deliveries where id = $1', [id])).rowCount) return null
    const [record] = await records(db, [id])
    return record.events.length || record.held.length ? record : null
  })

/** How many deliveries are open, and the newest of them. */
export async function openDeliveries(db: PoolClient, most: number) {
  const { rows } = await db.query(
    `select d.id, (count(*) over ())::int as all from deliveries d where d.finished_at is null
       and exists (select 1 from delivery_events e where e.delivery_id = d.id and e.kind = 'start' and e.status = 'accepted')
     order by d.created_at desc limit $1`, [most],
  )
  const newest = (await records(db, rows.map((r) => r.id))).flatMap((record) => {
    const delivery = buildDelivery(record.events)
    return delivery ? [{ id: record.id, delivery, counting: record.counting }] : []
  })
  return { all: (rows[0]?.all ?? 0) as number, newest }
}
