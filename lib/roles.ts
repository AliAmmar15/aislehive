export type Role = 'admin' | 'manager' | 'accounting' | 'team_member'

export const roleNames: Record<Role, string> = {
  admin: 'Admin',
  manager: 'Manager',
  accounting: 'Accounting',
  team_member: 'Team member',
}

type Tab = { slug: string; name: string; purpose: string; roles: Role[] }

const office: Role[] = ['admin', 'manager', 'accounting']
const operations: Role[] = ['admin', 'manager']
const floor: Role[] = ['admin', 'manager', 'team_member']

export const tabs: Tab[] = [
  { slug: '', name: 'Dashboard', purpose: '', roles: [...office, 'team_member'] },
  { slug: 'deliveries', name: 'Deliveries', purpose: 'Check what arrived against the vendor’s invoice.', roles: floor },
  { slug: 'inventory', name: 'Inventory', purpose: 'Quick counts, stock estimates and waste.', roles: floor },
  { slug: 'invoices', name: 'Invoices', purpose: 'Vendor bills and the credits owed to the store.', roles: office },
  { slug: 'sales', name: 'Sales', purpose: 'Daily totals and item sales from the register.', roles: office },
  { slug: 'ask', name: 'Ask', purpose: 'Ask the AI manager about the store’s own data.', roles: office },
  { slug: 'review', name: 'Review', purpose: 'Fix unclear invoice lines and approve prices.', roles: operations },
  { slug: 'products', name: 'Products', purpose: 'Prices, vendors and item details.', roles: operations },
  { slug: 'reporting', name: 'Reporting', purpose: 'One weekly page of money found and recovered.', roles: office },
  { slug: 'team', name: 'Team', purpose: '', roles: ['admin'] },
  { slug: 'pos', name: 'POS connection', purpose: 'Link the register or upload its files.', roles: ['admin'] },
  { slug: 'settings', name: 'Settings', purpose: '', roles: ['admin'] },
]

export const tabsFor = (role: Role) => tabs.filter((tab) => tab.roles.includes(role))
