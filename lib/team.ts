import 'server-only'
import { asSession } from './db'
import type { Role } from './roles'
import type { Session } from './session'

export type TeamMember = {
  id: string
  name: string
  role: Role
  pinState: 'none' | 'ok' | 'locked' | 'needs_reset'
}

export const listTeam = (session: Session): Promise<TeamMember[]> =>
  asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          `select m.id, m.name, m.role, p.pin_state as "pinState"
           from members m join team_pin_status() p on p.member_id = m.id
           where m.active order by m.role, m.name`,
        )
      ).rows,
  )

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
