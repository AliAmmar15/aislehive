import type { LockingKey, Person } from '../delivery-types'

// Small facts kept on the device so the app can open without a signal.
type Saved = {
  person: Person
  pass: { pass: string; memberId: string; issuedAt: number; expiresAt: string }
  key: LockingKey
  active: number
}
const nameOf = (name: keyof Saved) => `aislehive_${name}`

export function saved<K extends keyof Saved>(name: K): Saved[K] | null {
  try {
    return JSON.parse(localStorage.getItem(nameOf(name)) ?? 'null')
  } catch {
    return null
  }
}
export function save<K extends keyof Saved>(name: K, value: Saved[K] | null) {
  if (value === null) localStorage.removeItem(nameOf(name))
  else localStorage.setItem(nameOf(name), JSON.stringify(value))
}
