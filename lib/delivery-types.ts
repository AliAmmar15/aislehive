import type { DeliveryEvent } from './deliveries'
import type { Role } from './roles'

export type Person = {
  memberId: string
  name: string
  role: Role
  storeName: string
  kind: 'personal' | 'pin'
  sharedDevice: boolean
}
export type HeldWork = { memberId: string; by: string; events: DeliveryEvent[]; photos: number }
export type DeliveryRecord = {
  id: string
  events: DeliveryEvent[]
  savedPhotos: string[]
  /** Other people counting right now. */
  counting: string[]
  held: HeldWork[]
}
export type FinishedDelivery = {
  id: string
  vendor: string
  finishedAt: string
  finishedBy: string
  lines: number
  problems: number
  photoWanted: boolean
}
export type LockingKey = { id: string; publicKey: string }
export type DeliveryList = {
  person: Person
  vendors: { id: string; name: string }[]
  open: DeliveryRecord[]
  finished: FinishedDelivery[]
  held: { id: string; vendor: string; by: string[] }[]
  alerts: { held: number; missingPhotos: number; unfinished: number } | null
  lockingKey: LockingKey
}
/** Invoice and problem photos can show costs, so a PIN is never enough. */
export const canOpenPhotos = (p: Person) => p.kind === 'personal' && p.role !== 'team_member'
export const canManage = (p: Person) => p.kind === 'personal' && (p.role === 'admin' || p.role === 'manager')
export const canReceive = (p: Person) => p.role !== 'accounting'
