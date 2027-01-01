// Works out what a sales report says. It saves nothing. Ordinary code only, and everything in a file is data.
import { addDays, daysBetween } from './days.ts'
import { clean, type Headings, readBarcode, readDay, readQuantity, readSales, type Table } from './register-file.ts'

export const salesFields = {
  name: 'Name', size: 'Size', barcode: 'Barcode', code: 'Item number', department: 'Department',
  quantity: 'How many sold', amount: 'Sales amount', date: 'Date',
} as const
export type SalesField = keyof typeof salesFields
export const salesFieldNames = Object.keys(salesFields) as SalesField[]
export type SalesColumns = Partial<Record<SalesField, number>>

/**
 * GUESSES, best first, from register help pages (see docs/register-files.md). No real store file has been
 * collected yet. Net sales come before gross. "Last sold date" is left out on purpose: it isn't the day of these sales.
 */
export const salesHeadings: Headings<SalesField> = {
  name: ['itemname', 'productname', 'lineitemname', 'itemdescription', 'productdescription', 'name', 'description', 'item', 'product', 'desc', 'title'],
  size: ['size', 'itemsize', 'packsize', 'variationname', 'variation', 'itemvariation', 'sizedescription', 'pricepointname'],
  barcode: ['barcode', 'upc', 'upccode', 'upcean', 'gtin', 'ean', 'productcode', 'scancode', 'upcplu', 'pluupc', 'upcnumber', 'barcodenumber'],
  code: ['itemnumber', 'itemno', 'itemid', 'itemcode', 'sku', 'skunumber', 'productid', 'plu', 'plucode', 'plunumber', 'code'],
  department: ['department', 'departmentname', 'dept', 'deptname', 'category', 'categoryname', 'reportingcategory', 'group'],
  quantity: ['quantitysold', 'qtysold', 'itemssold', 'unitssold', 'netquantity', 'netqty', 'quantity', 'qty', 'units', 'sold', 'numbersold', 'count'],
  amount: [
    'netsales', 'netsale', 'netsalesamount', 'netamount', 'salesamount', 'saleamount', 'totalsales', 'salestotal', 'sales', 'extendedprice',
    'extprice', 'extendedamount', 'linetotal', 'totalamount', 'total', 'amount', 'revenue', 'grosssales', 'salesdollars', 'dollars',
  ],
  date: ['date', 'saledate', 'salesdate', 'businessdate', 'businessday', 'transactiondate', 'orderdate', 'datesold', 'solddate', 'datetime', 'day'],
}

/** Rows with one of these are left out of the totals. */
export const salesSkipped = {
  no_amount: 'No sales amount on this row.',
  bad_amount: 'The sales amount isn’t one clear number.',
  no_name: 'An amount without a name, number or department. It may be a total.',
  bad_date: 'The date couldn’t be read.',
  future_date: 'The date hasn’t happened yet.',
} as const
/** Rows with one of these still count. */
export const salesWarnings = {
  bad_quantity: 'How many were sold isn’t one clear number. The amount still counts.',
  bad_barcode: 'The barcode isn’t a whole number. A spreadsheet may have shortened it. The amount still counts.',
} as const
export const salesProblemText = { ...salesSkipped, ...salesWarnings }
export type SalesProblem = { row: number; name: string; kind: keyof typeof salesProblemText; skipped: boolean }

export type Period = { from: string; to: string }
export type SalesRow = {
  /** Its place in the plan's periods. */
  period: number
  row: number; name: string; code: string | null; barcode: string | null; department: string | null
  quantity: number | null; cents: number
  /** Rung under a general button, so nobody knows which item it was. */
  no_item: boolean
}
export type SalesPlan = {
  save: SalesRow[]
  periods: (Period & { cents: number })[]
  /** True when the file has no dates and nobody has said which days it covers. */
  needsDays: boolean
  totalCents: number; noItemCents: number
  notSold: number; rounded: number; skipped: number
  /** The register's own total, and whether it is the same as ours. */
  reportTotal: { row: number; cents: number; same: boolean } | null
  /** True when times are in UTC, so late sales can land on the next day. */
  utc: boolean
  problems: SalesProblem[]
}

const key = (name: string) => name.toLowerCase().trim()
/** Buttons for things without a barcode. Guesses, like the headings. */
const generalNames = new Set([
  'misc', 'miscellaneous', 'misc item', 'open item', 'open dept', 'open department', 'custom item', 'custom amount', 'manual item', 'manual entry',
  'general', 'general merchandise', 'non-scan', 'no scan', 'no barcode', 'department sale', 'taxable', 'non-taxable', 'nontaxable', 'non taxable',
])
const wholeTotal = /^((sub|grand|report|store|department|overall|net)[\s-]*)?totals?(\s+(sales|items?|net sales|units|amount))?:?$/i
const anyTotal = /^(grand |sub-?\s?|report |store )?totals?\b|\b(sub)?totals?:?$/i

/** The days a report says it covers in the lines above its headings, such as "Sales 12/25/2026 - 12/31/2026". */
export function findDays(rows: Table, headingRow: number | null): Period | null {
  const dates = /\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|[a-z]{3,9}\.? \d{1,2},? \d{4})\b/gi
  for (const row of rows.slice(0, headingRow ?? 0)) {
    const line = row.map(clean).join(' ')
    // The day a report was printed isn't the day it is about.
    if (/print|generat|creat|export|\brun\b/i.test(line)) continue
    const found = [...line.matchAll(dates)].flatMap((m) => readDay(m[0]) ?? [])
    if (found.length === 1 || found.length === 2) {
      const [from, to] = [found[0], found.at(-1)!].sort()
      return { from, to }
    }
  }
  return null
}

export function planSales(
  rows: Table, headingRow: number | null, columns: SalesColumns, days: Period | null,
  /** Lower-case department names, and products that have both a barcode and a department's name. */
  store: { departments: Set<string>; realItems: Set<string> }, today: string,
): SalesPlan {
  const problems: SalesProblem[] = []
  const plan: SalesPlan = {
    save: [], periods: [], needsDays: columns.date === undefined && !days, totalCents: 0, noItemCents: 0,
    notSold: 0, rounded: 0, skipped: 0, reportTotal: null, utc: false, problems,
  }
  const body = rows.map((cells, index) => ({ cells, row: index + 1 }))
    .filter(({ cells, row }) => (headingRow === null || row > headingRow + 1) && cells.some((cell) => clean(cell)))
  const read = (cells: string[], field: SalesField) => (columns[field] === undefined ? '' : clean(cells[columns[field]!]))
  const departments = new Set([...store.departments, ...body.map(({ cells }) => key(read(cells, 'department'))).filter(Boolean)])
  const hasNumbers = columns.code !== undefined || columns.barcode !== undefined
  const totals: { row: number; cents: number; whole: boolean }[] = []
  const periodOf = new Map<string, number>()
  const addPeriod = ({ from, to }: Period) => {
    const id = `${from} ${to}`
    if (!periodOf.has(id)) { periodOf.set(id, plan.periods.length); plan.periods.push({ from, to, cents: 0 }) }
    return periodOf.get(id)!
  }

  for (const { cells, row } of body) {
    const at = (field: SalesField) => read(cells, field)
    const size = at('size')
    const givenName = at('name')
    const fullName = givenName && size && !/^regular$/i.test(size) && !givenName.toLowerCase().includes(size.toLowerCase()) ? `${givenName}, ${size}` : givenName
    const code = /^0*$/.test(at('code')) || at('code').length > 60 ? null : at('code')
    const barcode = readBarcode(at('barcode'))
    const department = at('department').slice(0, 200) || null
    const name = (fullName || (code && `Item ${code}`) || (typeof barcode === 'string' && barcode !== 'damaged' && `Barcode ${barcode}`) || department || '').slice(0, 200)
    const note = (kind: SalesProblem['kind']) => problems.push({ row, name, kind, skipped: kind in salesSkipped })
    const amount = readSales(at('amount')), quantity = readQuantity(at('quantity'))

    // Totals are compared with ours, never added. A name like "Total yogurt" with a barcode is an item.
    const label = givenName || at('department') || at('date') || at('code') || at('barcode')
    const isTotal = !label || wholeTotal.test(label) || (hasNumbers && !at('code') && !at('barcode') && anyTotal.test(label)) || wholeTotal.test(at('code')) || wholeTotal.test(at('date'))
    if (isTotal) {
      if (typeof amount === 'object') totals.push({ row, cents: amount.cents, whole: /^(grand|report|store|overall)\b/i.test(label) })
      if (!label && typeof amount === 'object') note('no_name')
      continue
    }
    if (amount === 'none') {
      // A heading inside the list, or an item that didn't sell, has nothing to count.
      if (quantity === 'none' || quantity === 0) plan.notSold += quantity === 0 ? 1 : 0
      else note('no_amount')
      continue
    }
    if (amount === 'unclear') { note('bad_amount'); continue }
    if (!amount.cents && (quantity === 'none' || quantity === 0)) { plan.notSold++; continue }

    let period = -1
    if (columns.date !== undefined) {
      const day = readDay(at('date'))
      if (!day || day < addDays(today, -3650)) { note('bad_date'); continue }
      if (day > today) { note('future_date'); continue }
      if (/T[\d:.]+Z$/i.test(at('date'))) plan.utc = true
      period = addPeriod({ from: day, to: day })
    } else if (days) period = addPeriod(days)

    if (quantity === 'unclear') note('bad_quantity')
    if (barcode === 'damaged') note('bad_barcode')
    if (amount.rounded) plan.rounded++
    const realBarcode = barcode && barcode !== 'damaged' ? barcode : null
    const noItem = (!fullName && !code && !realBarcode)
      || ((realBarcode ?? '').length < 8 && !store.realItems.has(key(givenName)) && (departments.has(key(givenName)) || generalNames.has(key(givenName))))
    plan.save.push({
      period, row, name, code, barcode: realBarcode, department,
      quantity: typeof quantity === 'number' ? quantity / 1000 : null, cents: amount.cents, no_item: noItem,
    })
    plan.totalCents += amount.cents
    if (noItem) plan.noItemCents += amount.cents
    if (period >= 0) plan.periods[period].cents += amount.cents
  }

  if (totals.length) {
    // A report can have one total at the end, or one for each day or department. A grand total beats the others.
    const grand = totals.filter((t) => t.whole), from = grand.length ? grand : totals
    const match = from.find((t) => t.cents === plan.totalCents), { row, cents } = match ?? from.at(-1)!
    const together = from.reduce((sum, t) => sum + t.cents, 0) === plan.totalCents
    plan.reportTotal = { row, cents: !match && together ? plan.totalCents : cents, same: !!match || together }
    // The register's total is explained by the comparison, so it isn't also a problem.
    if (plan.reportTotal.same) plan.problems = problems.filter((p) => p.kind !== 'no_name')
  }
  plan.problems.sort((a, b) => Number(b.skipped) - Number(a.skipped) || a.row - b.row)
  plan.skipped = plan.problems.filter((p) => p.skipped).length
  return plan
}

/** Long enough for a year's report. */
export const LONGEST_PERIOD = 366
export const periodFits = ({ from, to }: Period, today: string) =>
  from <= to && to <= today && daysBetween(from, to) <= LONGEST_PERIOD
