export type Role = 'admin' | 'manager' | 'accounting' | 'team_member'

export const roleNames: Record<Role, string> = {
  admin: 'Admin',
  manager: 'Manager',
  accounting: 'Accounting',
  team_member: 'Team member',
}

export const isRole = (role: unknown): role is Role => typeof role === 'string' && Object.hasOwn(roleNames, role)

type Tab = { slug: string; name: string; purpose: string; roles: Role[]; adminTool?: true }

const office: Role[] = ['admin', 'manager', 'accounting']
const operations: Role[] = ['admin', 'manager']
const floor: Role[] = ['admin', 'manager', 'team_member']

export const tabs: Tab[] = [
  { slug: '', name: 'Dashboard', purpose: '', roles: [...office, 'team_member'] },
  { slug: 'deliveries', name: 'Deliveries', purpose: 'Check what arrived against the vendor’s invoice.', roles: floor },
  { slug: 'inventory', name: 'Inventory', purpose: 'Quick counts, stock estimates and waste.', roles: floor },
  { slug: 'ask', name: 'Ask', purpose: 'Ask the AI manager about the store’s own data.', roles: office },
  { slug: 'invoices', name: 'Invoices', purpose: 'Vendor bills and the credits owed to the store.', roles: office },
  { slug: 'sales', name: 'Sales', purpose: 'Daily totals and item sales from the register.', roles: office },
  { slug: 'review', name: 'Review', purpose: 'Fix unclear invoice lines and approve prices.', roles: operations },
  { slug: 'products', name: 'Products', purpose: 'Prices, vendors and item details.', roles: operations },
  { slug: 'reporting', name: 'Reporting', purpose: 'One weekly page of money found and recovered.', roles: office },
  { slug: 'team', name: 'Team', purpose: '', roles: ['admin'], adminTool: true },
  { slug: 'pos', name: 'POS connection', purpose: 'Link the register or upload its files.', roles: ['admin'], adminTool: true },
  { slug: 'settings', name: 'Settings', purpose: '', roles: ['admin'], adminTool: true },
]

/** Pages that sit under a tab in the sidebar. */
export const pagesUnder = (slug: string, role: Role) =>
  slug !== 'invoices' ? [] : [
    { slug: 'invoices/credits', name: 'Credits' },
    ...(role === 'accounting' ? [{ slug: 'invoices/deliveries', name: 'Deliveries' }] : []),
  ]

export const tabsFor = (role: Role) => tabs.filter((tab) => tab.roles.includes(role))

/** Up to five tabs fit in the bottom bar. Beyond that, the fifth place opens the rest. */
export function menuFor(role: Role) {
  const allowed = tabsFor(role)
  const inBar = allowed.length > 5 ? 4 : 5
  return { bar: allowed.slice(0, inBar), more: allowed.slice(inBar) }
}
