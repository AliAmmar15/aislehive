// Works out what an item list would change. It saves nothing. Ordinary code only.
import { clean, type Columns, readAmount, readBarcode, type Table } from './register-file.ts'

export type Product = {
  id: string
  name: string
  code: string | null
  barcode: string | null
  department: string | null
  vendor: string | null
  priceCents: number | null
  costCents: number | null
}

/** Rows with one of these are left out. */
export const skipReasons = {
  no_name: 'No name on this row.',
  only_name: 'Only a name on this row. It may be a heading or a total.',
  long_text: 'The name or item number is too long.',
  repeat: 'The same as an earlier row, so it counts once.',
  same_code: 'Another row has the same item number but different details.',
  same_barcode: 'Another row has the same barcode.',
  same_name: 'Another row has the same name, and neither has a barcode or item number.',
  several_match: 'More than one of your products has this name.',
  taken_barcode: 'This barcode already belongs to another of your products.',
} as const
/** Rows with one of these are still saved. */
export const warnings = {
  bad_price: 'The price isn’t one clear amount, so the price is left as it was.',
  bad_cost: 'The cost isn’t one clear amount, so the cost is left as it was.',
  bad_barcode: 'The barcode isn’t a whole number. A spreadsheet may have shortened it. It’s left out.',
  different: 'This item number had a different name and barcode before. Check that it’s the same product.',
  big_change: 'The price changes by more than half.',
  cost_over_price: 'The cost is higher than the price. It may be the cost of a whole case.',
} as const
export const problemText = { ...skipReasons, ...warnings }
export type ProblemKind = keyof typeof problemText
export type Problem = { row: number; name: string; kind: ProblemKind; skipped: boolean }
/** These say something about a cost, so they follow the rules for costs. */
export const aboutCosts: readonly string[] = ['bad_cost', 'cost_over_price']

/** One row as it would be saved. An empty price or cost is left as it was. */
export type SaveRow = {
  id: string; row: number; name: string; code: string | null; barcode: string | null
  department: string | null; vendor: string | null; price: number | null; cost: number | null
}
export type Change = { row: number; name: string; what: 'price' | 'cost'; from: number | null; to: number }
export type Plan = {
  save: SaveRow[]
  added: number; changed: number; unchanged: number; skipped: number
  /** Products already saved that this file doesn't mention. They are never deleted. */
  missing: number
  problems: Problem[]
  changes: Change[]
  rounded: number
  noPrice: number
  /** True when no price has cents, which can mean the file counts in cents. */
  wholePrices: boolean
}

type Read = Omit<SaveRow, 'id'>

const barcodeKey = (barcode: string) => barcode.replace(/^0+/, '')
const nameKey = (name: string) => name.toLowerCase()
const short = (text: string) => text.slice(0, 200) || null

const nameWithSize = (name: string, size: string) =>
  !size || !name || /^regular$/i.test(size) || name.toLowerCase().includes(size.toLowerCase()) ? name : `${name}, ${size}`

export function planImport(rows: Table, headingRow: number | null, columns: Columns, existing: Product[], newId: () => string): Plan {
  const problems: Problem[] = []
  const note = (r: { row: number; name: string }, kind: ProblemKind) =>
    problems.push({ row: r.row, name: r.name.slice(0, 200), kind, skipped: kind in skipReasons })
  let rounded = 0, noPrice = 0, priced = 0, withCents = 0

  // Read each row on its own. ------------------------------------------------------
  let reads: Read[] = []
  const seen = new Set<string>()
  const warned = new Map<number, ProblemKind[]>()
  const details = (['code', 'barcode', 'price', 'cost'] as const).filter((f) => columns[f] !== undefined)
  rows.forEach((cells, index) => {
    if (headingRow !== null && index <= headingRow) return
    if (!cells.some((cell) => clean(cell))) return
    const at = (field: keyof Columns) => (columns[field] === undefined ? '' : clean(cells[columns[field]]))
    const name = nameWithSize(at('name'), at('size'))
    const code = /^0*$/.test(at('code')) ? null : at('code')
    const row = index + 1
    if (!name) return note({ row, name: '' }, 'no_name')
    if (details.length && details.every((field) => !at(field))) return note({ row, name }, 'only_name')
    if (name.length > 200 || (code && code.length > 60)) return note({ row, name }, 'long_text')

    const kinds: ProblemKind[] = []
    const barcode = readBarcode(at('barcode'))
    if (barcode === 'damaged') kinds.push('bad_barcode')
    const price = readAmount(at('price')), cost = readAmount(at('cost'))
    if (price === 'unclear') kinds.push('bad_price')
    if (cost === 'unclear') kinds.push('bad_cost')
    const read: Read = {
      row, name, code, barcode: barcode === 'damaged' ? null : barcode,
      department: short(at('department')), vendor: short(at('vendor')),
      price: typeof price === 'object' ? price.cents : null, cost: typeof cost === 'object' ? cost.cents : null,
    }
    const same = JSON.stringify({ ...read, row: 0, kinds })
    if (seen.has(same)) return note(read, 'repeat')
    seen.add(same)
    if (read.price !== null) { priced++; if (at('price').includes('.')) withCents++ }
    if (price === 'none') noPrice++
    for (const amount of [price, cost]) if (typeof amount === 'object' && amount.rounded) rounded++
    warned.set(row, kinds)
    reads.push(read)
  })

  // Rows in the file that can't both be right are all left out. -------------------
  const dropShared = (key: (r: Read) => string | null, kind: ProblemKind) => {
    const times = new Map<string, number>()
    for (const r of reads) { const k = key(r); if (k !== null) times.set(k, (times.get(k) ?? 0) + 1) }
    reads = reads.filter((r) => {
      const k = key(r)
      if (k === null || times.get(k) === 1) return true
      note(r, kind)
      return false
    })
  }
  dropShared((r) => r.code, 'same_code')
  dropShared((r) => r.barcode && barcodeKey(r.barcode), 'same_barcode')
  dropShared((r) => (r.code || r.barcode ? null : nameKey(r.name)), 'same_name')

  // Match rows to saved products: item number, then barcode, then exact name. ------
  const byCode = new Map(existing.filter((p) => p.code).map((p) => [p.code!, p]))
  const byBarcode = new Map(existing.filter((p) => p.barcode).map((p) => [barcodeKey(p.barcode!), p]))
  const byName = new Map<string, Product[]>()
  for (const p of existing) byName.set(nameKey(p.name), [...(byName.get(nameKey(p.name)) ?? []), p])
  const match = new Map<Read, Product>()
  const claimed = new Set<Product>()
  const claim = (r: Read, product: Product | undefined) => {
    if (!product || match.has(r) || claimed.has(product)) return
    match.set(r, product)
    claimed.add(product)
  }
  for (const r of reads) if (r.code) claim(r, byCode.get(r.code))
  for (const r of reads) if (r.barcode) claim(r, byBarcode.get(barcodeKey(r.barcode)))
  const sharedNames = new Map<string, number>()
  for (const r of reads) if (!match.has(r)) sharedNames.set(nameKey(r.name), (sharedNames.get(nameKey(r.name)) ?? 0) + 1)
  reads = reads.filter((r) => {
    if (match.has(r)) return true
    const named = (byName.get(nameKey(r.name)) ?? []).filter((p) => !claimed.has(p))
    // With a number of its own, a row only joins a product that has none yet.
    const possible = r.code || r.barcode ? named.filter((p) => !p.code && !p.barcode) : named
    if (possible.length === 1 && sharedNames.get(nameKey(r.name)) === 1) claim(r, possible[0])
    else if (possible.length && !(r.code || r.barcode)) { note(r, 'several_match'); return false }
    return true
  })

  // A barcode can belong to one product. Leaving a row out can free or hold another, so repeat until settled.
  const finalBarcode = (r: Read) => r.barcode ?? match.get(r)?.barcode ?? null
  for (let settled = false; !settled;) {
    const holders = new Map<string, number>()
    const add = (barcode: string | null) => { if (barcode) holders.set(barcodeKey(barcode), (holders.get(barcodeKey(barcode)) ?? 0) + 1) }
    const updating = new Set(reads.flatMap((r) => match.get(r) ?? []))
    for (const r of reads) add(finalBarcode(r))
    for (const p of existing) if (!updating.has(p)) add(p.barcode)
    const before = reads.length
    reads = reads.filter((r) => {
      const barcode = finalBarcode(r)
      if (!barcode || holders.get(barcodeKey(barcode)) === 1) return true
      note(r, 'taken_barcode')
      return false
    })
    settled = reads.length === before
  }

  // What would change. -------------------------------------------------------------
  const plan: Plan = {
    save: [], added: 0, changed: 0, unchanged: 0, skipped: 0, missing: 0, problems, changes: [], rounded, noPrice,
    wholePrices: priced >= 3 && !withCents,
  }
  for (const r of reads) {
    const old = match.get(r)
    // The saved barcode stays when only its starting zeros differ, unless the file has more of them.
    const barcode = r.barcode && old?.barcode && barcodeKey(r.barcode) === barcodeKey(old.barcode) && old.barcode.length > r.barcode.length
      ? old.barcode : finalBarcode(r)
    const save: SaveRow = {
      ...r, id: old?.id ?? newId(), barcode, code: r.code ?? old?.code ?? null,
      department: r.department ?? old?.department ?? null, vendor: r.vendor ?? old?.vendor ?? null,
    }
    plan.save.push(save)
    for (const kind of warned.get(r.row)!) note(r, kind)
    const price = r.price ?? old?.priceCents ?? null, cost = r.cost ?? old?.costCents ?? null
    if (price !== null && cost !== null && cost > price) note(r, 'cost_over_price')
    if (!old) { plan.added++; continue }
    if (old.barcode && r.barcode && barcodeKey(old.barcode) !== barcodeKey(r.barcode) && nameKey(old.name) !== nameKey(r.name)) note(r, 'different')
    const newPrice = r.price !== null && r.price !== old.priceCents, newCost = r.cost !== null && r.cost !== old.costCents
    if (newPrice) {
      plan.changes.push({ row: r.row, name: r.name, what: 'price', from: old.priceCents, to: r.price! })
      if (old.priceCents && Math.abs(r.price! - old.priceCents) * 2 > old.priceCents) note(r, 'big_change')
    }
    if (newCost) plan.changes.push({ row: r.row, name: r.name, what: 'cost', from: old.costCents, to: r.cost! })
    const sameDetails = (['name', 'code', 'barcode', 'department', 'vendor'] as const).every((f) => save[f] === old[f])
    if (newPrice || newCost || !sameDetails) plan.changed++
    else plan.unchanged++
  }
  problems.sort((a, b) => Number(b.skipped) - Number(a.skipped) || a.row - b.row)
  plan.skipped = problems.filter((p) => p.skipped).length
  plan.missing = existing.length - plan.changed - plan.unchanged
  return plan
}
