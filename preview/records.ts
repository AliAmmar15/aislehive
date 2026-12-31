// One made-up set of records. Every sample screen works its numbers out from here.

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const TODAY = 2

export const dayName = (daysAgo: number) =>
  daysAgo === 0 ? 'today' : WEEK[(((TODAY - daysAgo) % 7) + 7) % 7]
export const todayName = WEEK[TODAY]

export type Invoice = {
  id: string
  vendor: string
  number: string
  daysAgo: number
  lines: { item: string; quantity: number; unit: string; unitCostCents: number }[]
}

export const invoices: Invoice[] = [
  {
    id: 'invoice-4812', vendor: 'Valley Bakery', number: '4812', daysAgo: 0,
    lines: [
      { item: 'Country White Bread', quantity: 12, unit: 'tray', unitCostCents: 490 },
      { item: 'Dinner Rolls', quantity: 4, unit: 'tray', unitCostCents: 525 },
    ],
  },
  {
    id: 'invoice-2207', vendor: 'Sunrise Beverage', number: '2207', daysAgo: 0,
    lines: [{ item: 'Sparkling Water, 12 pack', quantity: 10, unit: 'case', unitCostCents: 385 }],
  },
  {
    id: 'invoice-3391', vendor: 'Metro Dry Goods', number: '3391', daysAgo: 0,
    lines: [{ item: 'Long Grain Rice, 2 lb', quantity: 6, unit: 'case', unitCostCents: 1140 }],
  },
  {
    id: 'invoice-771', vendor: 'Oak Dairy', number: '771', daysAgo: 4,
    lines: [
      { item: 'Whole Milk, 1 gal', quantity: 24, unit: 'gallon', unitCostCents: 338 },
      { item: 'Cottage Cheese, 16 oz', quantity: 10, unit: 'case', unitCostCents: 610 },
    ],
  },
  {
    id: 'invoice-1530', vendor: 'Harbor Produce', number: '1530', daysAgo: 5,
    lines: [{ item: 'Romaine Lettuce', quantity: 8, unit: 'crate', unitCostCents: 620 }],
  },
  {
    id: 'invoice-3318', vendor: 'Metro Dry Goods', number: '3318', daysAgo: 13,
    lines: [{ item: 'Olive Oil, 17 oz', quantity: 5, unit: 'case', unitCostCents: 2100 }],
  },
]

/** Register sales for the last seven days, oldest first. Today is always the last one. */
export const salesDays = [361200, 398500, 344900, 372400, 415800, 402100, 428000].map((cents, i, all) => ({ day: dayName(all.length - 1 - i), cents }))
salesDays[salesDays.length - 1].day = todayName

export type ClaimStatus = 'draft' | 'sent' | 'promised' | 'paid'
export type Claim = {
  id: string
  number: string
  invoiceId: string
  item: string
  problem: 'short' | 'damaged'
  quantity: number
  status: ClaimStatus
}

export const claims: Claim[] = [
  { id: 'claim-104', number: '104', invoiceId: 'invoice-4812', item: 'Country White Bread', problem: 'short', quantity: 2, status: 'draft' },
  { id: 'claim-103', number: '103', invoiceId: 'invoice-771', item: 'Cottage Cheese, 16 oz', problem: 'damaged', quantity: 4, status: 'sent' },
  { id: 'claim-102', number: '102', invoiceId: 'invoice-1530', item: 'Romaine Lettuce', problem: 'short', quantity: 3, status: 'promised' },
  { id: 'claim-98', number: '98', invoiceId: 'invoice-3318', item: 'Olive Oil, 17 oz', problem: 'damaged', quantity: 2, status: 'paid' },
]

export const claimSource = (claim: Claim) => {
  const invoice = invoices.find((i) => i.id === claim.invoiceId)!
  const line = invoice.lines.find((l) => l.item === claim.item)!
  return { invoice, line, amountCents: claim.quantity * line.unitCostCents }
}

const total = (list: Claim[]) => list.reduce((sum, c) => sum + claimSource(c).amountCents, 0)
export const openClaims = claims.filter((c) => c.status !== 'paid')
export const openCents = total(openClaims)
export const claimedCents = total(claims)
export const recoveredCents = total(claims.filter((c) => c.status === 'paid'))

export const priceChanges = [
  { item: 'Whole Milk, 1 gal', oldCostCents: 319, newCostCents: 338, priceCents: 449, newPriceCents: 469 },
  { item: 'Dinner Rolls', oldCostCents: 495, newCostCents: 525, priceCents: 699, newPriceCents: 749 },
  { item: 'Romaine Lettuce', oldCostCents: 575, newCostCents: 620, priceCents: 799, newPriceCents: 859 },
  { item: 'Olive Oil, 17 oz', oldCostCents: 1980, newCostCents: 2100, priceCents: 2799, newPriceCents: 2949 },
]

export type StockItem = {
  id: string
  name: string
  unit: string
  count: { quantity: number; daysAgo: number } | null
  deliveredSinceCount: { quantity: number; daysAgo: number; invoiceId: string } | null
  /** Units sold each full day since the count, oldest first. */
  soldSinceCount: number[]
  recountAskedOf?: string
}

export const stockItems: StockItem[] = [
  {
    id: 'milk', name: 'Whole Milk, 1 gal', unit: 'gallon',
    count: { quantity: 14, daysAgo: 6 },
    deliveredSinceCount: { quantity: 24, daysAgo: 4, invoiceId: 'invoice-771' },
    soldSinceCount: [3, 4, 4, 5, 4, 4],
  },
  {
    id: 'yogurt', name: 'Greek Yogurt, 32 oz', unit: 'tub',
    count: { quantity: 32, daysAgo: 3 }, deliveredSinceCount: null,
    soldSinceCount: [2, 2, 2], recountAskedOf: 'Leo',
  },
  {
    id: 'eggs', name: 'Brown Eggs, dozen', unit: 'carton',
    count: { quantity: 18, daysAgo: 0 }, deliveredSinceCount: null, soldSinceCount: [],
  },
  {
    id: 'rice', name: 'Long Grain Rice, 2 lb', unit: 'bag',
    count: { quantity: 41, daysAgo: 1 }, deliveredSinceCount: null, soldSinceCount: [3],
  },
  { id: 'bread', name: 'Country White Bread', unit: 'loaf', count: null, deliveredSinceCount: null, soldSinceCount: [] },
]

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

/** Stock is worked out only from a count. A delivery alone never becomes stock. */
export function estimate(item: StockItem) {
  if (!item.count) return null
  const sold = sum(item.soldSinceCount)
  const units = item.count.quantity + (item.deliveredSinceCount?.quantity ?? 0) - sold
  const perDay = item.soldSinceCount.length ? sold / item.soldSinceCount.length : 0
  const daysLeft = perDay ? Math.ceil(units / perDay) - 1 : Infinity
  const age = item.count.daysAgo
  return {
    units, sold, perDay,
    confidence: age <= 1 ? ('high' as const) : age <= 3 ? ('medium' as const) : ('low' as const),
    runsOut: daysLeft <= 3 ? dayName(-daysLeft) : null,
  }
}
