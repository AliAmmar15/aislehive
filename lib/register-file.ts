// Turns the text of a register's export into rows, and guesses which column is which.
// Ordinary code only. Everything in a file is data, never instructions.

export type Table = string[][]

const delimiters = [',', '\t', ';', '|']

/** Reads one kind of separated text. Returns the row where a quote mark never closes, if there is one. */
function split(text: string, delimiter: string): { rows: Table; openQuote: number | null } {
  const rows: Table = []
  let row: string[] = [], cell = '', quoted = false, started = 0
  const endRow = () => { row.push(cell); rows.push(row); row = []; cell = '' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !cell) { quoted = true; started = rows.length + 1 }
    else if (c === delimiter) { row.push(cell); cell = '' }
    else if (c === '\n') endRow()
    else if (c === '\r') { if (text[i + 1] !== '\n') endRow() }
    else cell += c
  }
  if (cell || row.length) endRow()
  return { rows, openQuote: quoted ? started : null }
}

/** Picks the separator that gives the most rows the same number of columns. */
export function readTable(text: string) {
  const start = text.slice(0, 50_000)
  let best = { delimiter: ',', score: 0 }
  for (const delimiter of delimiters) {
    const widths = new Map<number, number>()
    for (const { length } of split(start, delimiter).rows.slice(0, 200)) if (length > 1) widths.set(length, (widths.get(length) ?? 0) + 1)
    const score = Math.max(0, ...widths.values())
    if (score > best.score) best = { delimiter, score }
  }
  return split(text, best.delimiter)
}

/** Decodes a text file, or returns null if it isn't text. */
export function decode(bytes: Uint8Array): string | null {
  const [a, b, c] = bytes
  let text: string
  if (a === 0xff && b === 0xfe) text = new TextDecoder('utf-16le').decode(bytes)
  else if (a === 0xfe && b === 0xff) text = new TextDecoder('utf-16be').decode(bytes)
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(a === 0xef && b === 0xbb && c === 0xbf ? bytes.subarray(3) : bytes)
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes)
    }
  }
  return text.includes('\0') ? null : text.replace(/^\uFEFF/, '')
}

// Columns ---------------------------------------------------------------------------

export const fields = {
  name: 'Name', size: 'Size', barcode: 'Barcode', code: 'Item number', department: 'Department',
  vendor: 'Vendor', price: 'Selling price', cost: 'Cost for one',
} as const
export type Field = keyof typeof fields
export const fieldNames = Object.keys(fields) as Field[]
/** The position of each matched column. A missing field isn't in the file. */
export type Columns = Partial<Record<Field, number>>

/**
 * GUESSES, best first. No real store file has been collected yet (see docs/register-files.md).
 * "Case cost" is left out on purpose: it isn't the cost of one.
 */
export const itemHeadings: Record<Field, string[]> = {
  name: ['itemname', 'productname', 'itemdescription', 'productdescription', 'name', 'description', 'item', 'product', 'desc', 'title'],
  size: ['size', 'itemsize', 'packsize', 'variationname', 'variation', 'sizedescription'],
  barcode: ['barcode', 'upc', 'upccode', 'upcean', 'gtin', 'ean', 'productcode', 'scancode', 'upcplu', 'pluupc', 'barcodes', 'upcnumber', 'barcodenumber'],
  code: ['itemnumber', 'itemno', 'itemid', 'itemcode', 'sku', 'skunumber', 'productid', 'plu', 'plucode', 'plunumber', 'cloverid', 'token', 'id', 'code'],
  department: ['department', 'departmentname', 'dept', 'deptname', 'category', 'categoryname', 'categories', 'reportingcategory', 'labels', 'group'],
  vendor: ['vendor', 'vendorname', 'supplier', 'suppliername', 'defaultvendorname', 'defaultvendor', 'distributor'],
  price: ['price', 'retail', 'retailprice', 'sellingprice', 'sellprice', 'unitprice', 'unitretail', 'regularprice', 'regprice', 'currentprice', 'saleprice', 'amount'],
  cost: ['cost', 'unitcost', 'itemcost', 'costprice', 'defaultunitcost', 'lastcost', 'averagecost', 'avgcost', 'costperunit'],
}
/** "Item #" is an item number, not an item. */
const plain = (heading: string) => heading.toLowerCase().replaceAll('#', 'number').replace(/[^a-z0-9]/g, '')

/** Headings to look for, best first, for each detail a kind of file can have. */
export type Headings<F extends string> = Record<F, string[]>

export function guessColumns<F extends string>(headings: string[], guesses: Headings<F>): Partial<Record<F, number>> {
  const names = headings.map(plain)
  const columns: Partial<Record<F, number>> = {}
  const used = new Set<number>()
  for (const field of Object.keys(guesses) as F[]) {
    for (const guess of guesses[field]) {
      const at = names.findIndex((name, i) => name === guess && !used.has(i))
      if (at < 0) continue
      columns[field] = at
      used.add(at)
      break
    }
  }
  return columns
}

/** Finds the headings, which can come after a few title lines. Null means the file has none we recognize. */
export function findHeadings<F extends string>(rows: Table, guesses: Headings<F>): number | null {
  let best = { at: null as number | null, found: 1 }
  rows.slice(0, 20).forEach((row, at) => {
    const found = Object.keys(guessColumns(row, guesses)).length
    if (found > best.found) best = { at, found }
  })
  return best.at
}

// Cells -----------------------------------------------------------------------------

/** Removes what spreadsheets add to keep a number as text, such as '0490 or ="0490". */
export const clean = (cell: string | undefined) =>
  (cell ?? '').replace(/^="(.*)"$/s, '$1').replace(/[\u0000-\u001f\u007f\u200b\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'(?=\d)/, '')

const LARGEST_AMOUNT = 10_000_00
export type Amount = { cents: number; rounded: boolean } | 'none' | 'unclear'

/** Reads one dollar amount without guessing. Anything with two meanings is unclear. */
export function readAmount(cell: string): Amount {
  const text = cell.replace(/\s/g, '').replace(/^\$/, '')
  if (!text || /^(-|n\/?a|variable|open|openprice)$/i.test(text)) return 'none'
  const read = centsIn(text)
  if (!read || read.cents > LARGEST_AMOUNT) return 'unclear'
  // Registers use $0.00 for "not set".
  if (!read.cents) return /[1-9]/.test(text) ? 'unclear' : 'none'
  return read
}

function centsIn(text: string) {
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/.test(text) || !/\d/.test(text)) return null
  const [whole, part = ''] = text.replaceAll(',', '').split('.')
  // Worked out from the digits, because 1.005 * 100 isn't exact.
  const cents = Number(whole || 0) * 100 + Number(part.slice(0, 2).padEnd(2, '0')) + (Number(part[2] ?? 0) >= 5 ? 1 : 0)
  return { cents, rounded: /[1-9]/.test(part.slice(2)) }
}

/** Splits off a minus sign, written as -1, (1) or 1-. Tiny leftovers from a spreadsheet's math are zero. */
function signed(cell: string) {
  const text = cell.replace(/\s/g, '').replace(/^[\u2212\u2013]/, '-')
  if (/^-?\d(\.\d+)?E-\d+$/i.test(text)) return { sign: 1, text: '0' }
  const minus = text.match(/^-\$?(.+)$|^\$-(.+)$|^\(\$?(.+)\)$|^\$?(.+)-$/)
  const inside = minus?.slice(1).find(Boolean)
  return inside ? { sign: -1, text: inside } : { sign: 1, text: text.replace(/^\$/, '') }
}

const LARGEST_SALES = 10_000_000_00
/** Reads a sales amount. Unlike a price, it can be zero, or negative for refunds. */
export function readSales(cell: string): Amount {
  const { sign, text } = signed(cell)
  if (!text || text === '-') return 'none'
  const read = centsIn(text)
  return !read || read.cents > LARGEST_SALES ? 'unclear' : { ...read, cents: sign * read.cents || 0 }
}

/** Reads how many were sold, in thousandths because some items sell by weight. */
export function readQuantity(cell: string): number | 'none' | 'unclear' {
  const { sign, text } = signed(cell.replace(/\s*(lbs?|ea|each|units?|pcs?|oz|kg)\.?$/i, ''))
  if (!text || text === '-') return 'none'
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/.test(text) || !/\d/.test(text)) return 'unclear'
  const value = Math.round(Number(text.replaceAll(',', '')) * 1000)
  return value > 999_999_999 ? 'unclear' : sign * value || 0
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const realDay = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 2000 && year < 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null
}

/** Reads a day as YYYY-MM-DD, or null. 3/4 is March 4, as in the US. Any time after the date is ignored. */
export function readDay(cell: string): string | null {
  const text = cell.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[,.]?\s+/i, '')
  const end = '(?=$|[\\sT,])'
  let m = text.match(new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${end}`)) ?? text.match(/^(20\d\d)(\d\d)(\d\d)$/)
  if (m) return realDay(+m[1], +m[2], +m[3])
  m = text.match(new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})${end}`))
  if (m) return realDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2])
  m = text.match(new RegExp(`^([a-z]{3,9})\\.?[\\s-]+(\\d{1,2})(?:st|nd|rd|th)?,?[\\s-]+(\\d{4})${end}`, 'i'))
  if (m) return realDay(+m[3], months.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2])
  m = text.match(new RegExp(`^(\\d{1,2})[\\s-]+([a-z]{3,9})\\.?,?[\\s-]+(\\d{4}|\\d{2})${end}`, 'i'))
  if (m) return realDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1])
  // Excel keeps a date as the number of days since the end of 1899.
  if (/^\d{5}(\.\d+)?$/.test(text) && +text >= 36526 && +text < 73051) return new Date(Date.UTC(1899, 11, 30 + Math.floor(+text))).toISOString().slice(0, 10)
  return null
}

/** A barcode's digits, null if there is none, or 'damaged' if it can't be one. */
export function readBarcode(cell: string): string | null | 'damaged' {
  const text = cell.replace(/[\s-]/g, '')
  if (!text || /^0+$/.test(text)) return null
  return /^\d{3,14}$/.test(text) ? text : 'damaged'
}
