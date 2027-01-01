import 'server-only'
import type { PoolClient } from 'pg'
import { asSession } from './db'
import type { Session } from './session'

/** An empty amount means no limit. */
export type LimitChange = { seq: string; at: Date; by: string; limitCents: number | null }

const newestLimits = async (db: PoolClient, count: number): Promise<LimitChange[]> =>
  (await db.query(
    `select l.seq, l.at, m.name as by, l.limit_cents::float8 as "limitCents"
     from approval_limits l join members m on m.id = l.member_id order by l.seq desc limit $1`,
    [count],
  )).rows

/** The largest claim a manager can approve, in cents. Null means any. */
export const managerLimit = async (db: PoolClient) => (await newestLimits(db, 1))[0]?.limitCents ?? null

/** Newest first. The first one is the limit now. */
export const listLimitChanges = (session: Session) => asSession(session.tokenHash, (db) => newestLimits(db, 5))
