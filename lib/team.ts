import 'server-only'
import { problem } from './api'
import { asSession, query } from './db'
import type { Role } from './roles'
import { hashToken } from './secrets'
import type { Session } from './session'

export type TeamMember = {
  id: string
  name: string
  role: Role
  pinState: 'none' | 'ok' | 'locked' | 'needs_reset'
  /** The email of their own login, once they have one. */
  email: string | null
  /** When their waiting invite link stops working. */
  invitedUntil: Date | null
}

export type AccessAction =
  | 'added' | 'role_changed' | 'pin_set' | 'invited' | 'invite_cancelled' | 'login_created' | 'password_changed' | 'removed'
export type AccessChange = { seq: string; at: Date; action: AccessAction; role: Role | null; by: string; name: string }

export const listTeam = (session: Session): Promise<TeamMember[]> =>
  asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          `select m.id, m.name, m.role, a.pin_state as "pinState", a.email, a.invited_until as "invitedUntil"
           from members m join team_access() a on a.member_id = m.id
           where m.active order by m.role, m.name`,
        )
      ).rows,
  )

export const listAccessChanges = (session: Session): Promise<AccessChange[]> =>
  asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          `select h.seq, h.at, h.action, h.role, a.name as by, m.name
           from access_history h join members a on a.id = h.actor_id join members m on m.id = h.member_id
           order by h.seq desc limit 20`,
        )
      ).rows,
  )

const teamProblems: Record<string, [number, string]> = {
  refused: [403, 'Only an admin using their own login can do this.'],
  self: [409, 'You can’t change your own access. Ask another admin.'],
  name_taken: [409, 'Someone on your team already has that name. Add a last name or initial, so they can tell who is who.'],
  invalid: [400, 'Enter a name and choose a role.'],
  unknown: [404, 'That person isn’t on your team.'],
}
/** The answer to send when the database didn't make a change, or null when it did. */
export const teamProblem = (outcome: string) =>
  outcome === 'ok' ? null : problem(...(teamProblems[outcome] ?? [500, 'Something went wrong. Try again.'] as [number, string]))

/** Runs one of the admin functions in 008_team.sql that answer with a single word. */
export const changeTeam = (session: Session, sql: string, values: unknown[]): Promise<string> =>
  asSession(session.tokenHash, async (db) => (await db.query(`select ${sql} as outcome`, values)).rows[0].outcome)

export type Invite = { name: string; storeName: string; email: string | null }

/** Who a link is for, or null when it was used, replaced, cancelled or is too old. */
export async function findInvite(token: string): Promise<Invite | null> {
  const [invite] = await query<Invite>(
    'select member_name as name, store_name as "storeName", email from invite_info($1)', [hashToken(token)],
  )
  return invite ?? null
}

export const listDevices = (session: Session): Promise<{ id: string; name: string }[]> =>
  asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          'select id, name from devices where removed_at is null order by created_at',
        )
      ).rows,
  )
