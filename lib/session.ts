import 'server-only'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { asSession, query } from './db'
import { SHARED_DEVICE_IDLE_SECONDS } from './idle'
import type { Role } from './roles'
import { hashToken, newToken } from './secrets'


const SESSION = 'aislehive_session'
const DEVICE = 'aislehive_device'
const BROWSER = 'aislehive_browser'
const LEFT = 'aislehive_left'
const DAY = 60 * 60 * 24

async function setCookie(name: string, value: string, maxAge: number) {
  ;(await cookies()).set(name, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  })
}

async function cookieHash(name: string) {
  const value = (await cookies()).get(name)?.value
  return value ? hashToken(value) : null
}

export { SHARED_DEVICE_IDLE_SECONDS }

export type Session = {
  tokenHash: string
  memberId: string
  name: string
  role: Role
  storeName: string
  kind: 'personal' | 'pin'
  sharedDevice: boolean
  canSeeCosts: boolean
}

export const getSession = cache(async (): Promise<Session | null> => {
  // Someone who signs out with no signal can't tell the server, so their browser leaves this mark.
  if ((await cookies()).has(LEFT)) return null
  const tokenHash = await cookieHash(SESSION)
  if (!tokenHash) return null
  return asSession(tokenHash, async (db) => {
    const { rows } = await db.query(
      `select s.member_id as "memberId", s.member_name as name, s.role, st.name as "storeName",
              s.kind, s.device_id is not null as "sharedDevice", can_see_costs() as "canSeeCosts"
       from current_session() s join stores st on st.id = s.store_id`,
    )
    return rows[0] ? { tokenHash, ...rows[0] } : null
  })
})

export const isPersonalAdmin = (session: Session) =>
  session.role === 'admin' && session.kind === 'personal'

export async function startSession(create: (tokenHash: string) => Promise<unknown>) {
  await endSession()
  const token = newToken()
  await create(hashToken(token))
  await setCookie(SESSION, token, 30 * DAY)
  await setCookie(LEFT, '', 0)
}

export async function endSession() {
  const tokenHash = await cookieHash(SESSION)
  if (tokenHash) await asSession(tokenHash, (db) => db.query('select sign_out()'))
  await setCookie(SESSION, '', 0)
}

export const deviceTokenHash = () => cookieHash(DEVICE)
export const rememberDevice = (token: string) => setCookie(DEVICE, token, 365 * DAY)

/** Ties an upload pass to this browser. Scripts on the page can't read it. */
export const browserHash = () => cookieHash(BROWSER)
export async function rememberBrowser() {
  const known = await browserHash()
  if (known) return known
  const token = newToken()
  await setCookie(BROWSER, token, 365 * DAY)
  return hashToken(token)
}

export async function getSharedDevice() {
  const hash = await deviceTokenHash()
  if (!hash) return null
  const rows = await query<{
    store_name: string
    device_name: string
    member_id: string | null
    member_name: string
  }>('select * from device_sign_in_list($1)', [hash])
  if (!rows.length) return null
  return {
    storeName: rows[0].store_name,
    deviceName: rows[0].device_name,
    people: rows.flatMap((r) => (r.member_id ? [{ id: r.member_id, name: r.member_name }] : [])),
  }
}
