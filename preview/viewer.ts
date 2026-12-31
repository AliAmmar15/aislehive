import { notFound } from 'next/navigation'
import { type Role, roleNames, tabsFor } from '@/lib/roles'

const people: Record<Role, string> = {
  admin: 'Rosa Delgado',
  manager: 'Ben Carver',
  accounting: 'Priya Nair',
  team_member: 'Leo Park',
}

export type Viewer = {
  key: string
  name: string
  firstName: string
  role: Role
  kind: 'personal' | 'pin'
  /** Claim amounts give away unit costs, so they follow the same rule as costs. */
  canSeeCosts: boolean
  canApprove: boolean
  canOpen: (tab: string) => boolean
  caughtUp: boolean
  /** Shows how the Dashboard looks while loading, after an error or without a signal. */
  state: 'loading' | 'error' | 'offline' | null
  dark: boolean
  link: (path: string, extra?: Record<string, string>) => string
}

export const viewerKeys = (Object.keys(people) as Role[]).flatMap((role) => [
  { key: role, label: roleNames[role] },
  { key: `${role}-pin`, label: `${roleNames[role]} with a PIN` },
])

export type Search = Record<string, string | string[] | undefined>

/** The samples exist only while developing. The built app answers "not found". */
export const developmentOnly = () => {
  if (process.env.NODE_ENV !== 'development') notFound()
}

export function readViewer(search: Search): Viewer {
  developmentOnly()
  const key = viewerKeys.find((v) => v.key === search.as)?.key ?? 'admin'
  const role = key.replace('-pin', '') as Role
  const kind = key.endsWith('-pin') ? 'pin' : 'personal'
  const caughtUp = search.state === 'caught-up'
  const dark = search.theme === 'dark'
  const state = search.state === 'loading' || search.state === 'error' || search.state === 'offline' ? search.state : null
  const kept = { as: key, ...(caughtUp && { state: 'caught-up' }), ...(dark && { theme: 'dark' }) }
  return {
    key, role, kind, caughtUp, dark, state,
    name: people[role],
    firstName: people[role].split(' ')[0],
    canSeeCosts: kind === 'personal' && role !== 'team_member',
    canApprove: role === 'admin' || role === 'manager',
    canOpen: (tab) => tabsFor(role).some((t) => t.slug === tab),
    link: (path, extra) => `/preview/${path}?${new URLSearchParams({ ...kept, ...extra })}`,
  }
}
