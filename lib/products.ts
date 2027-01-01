import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { asSession } from './db'
import { aboutCosts, type Plan, planImport, type Problem, type Product, type SaveRow } from './product-import'
import {
  clean, type Columns, decode, findHeadings, guessColumns, readTable, type Table,
} from './register-file'
import type { Session } from './session'
import { isZip, openWorkbook } from './xlsx'

// Reading an uploaded file ----------------------------------------------------------

export const LARGEST_FILE = 5_000_000
const MOST_ROWS = 50_000
const MOST_COLUMNS = 200
const KEPT_PROBLEMS = 200

/** A message for the person, saying why a file can't be used. */
export class FileProblem extends Error {}

function readFile(bytes: Buffer, wantedSheet: number | null): { rows: Table; sheets: string[]; sheet: number } {
  if (!bytes.length) throw new FileProblem('This file is empty.')
  if (isZip(bytes)) {
    let sheets, tables: Table[]
    try {
      sheets = openWorkbook(bytes)
      if (wantedSheet !== null && !sheets[wantedSheet]) throw new FileProblem('That sheet isn’t in the file.')
      tables = wantedSheet !== null ? [sheets[wantedSheet].read()] : sheets.slice(0, 20).map((sheet) => sheet.read())
    } catch (error) {
      if (error instanceof FileProblem) throw error
      throw new FileProblem('This Excel file couldn’t be read. Open it in Excel or Google Sheets, save it as CSV and choose that file.')
    }
    // The item list is the sheet with the most headings we recognize.
    const found = tables.map((rows) => {
      const at = findHeadings(rows)
      return at === null ? 0 : Object.keys(guessColumns(rows[at])).length
    })
    const best = found.indexOf(Math.max(...found))
    return { rows: tables[best], sheets: sheets.map((s) => s.name.slice(0, 100)), sheet: wantedSheet ?? best }
  }
  const start = bytes.subarray(0, 2000).toString('latin1')
  if (start.startsWith('\xd0\xcf\x11\xe0')) {
    throw new FileProblem('This is an older Excel file (.xls). Open it in Excel or Google Sheets, save it as CSV or .xlsx and choose that file.')
  }
  const text = start.startsWith('%PDF') || /^\s*<(!doctype|html|table|\?xml)/i.test(start.replace(/^\xef\xbb\xbf/, '')) ? null : decode(bytes)
  if (text === null) throw new FileProblem('This isn’t a file AisleHive can read. Export the item list as CSV or Excel (.xlsx).')
  const { rows, openQuote } = readTable(text)
  if (openQuote) throw new FileProblem(`A quote mark that starts on row ${openQuote} never ends, so the rows after it can’t be read safely. Fix that row and choose the file again.`)
  return { rows, sheets: [], sheet: 0 }
}

export type Choices = { sheet: number | null; headingRow?: number | null; columns?: Columns }

const productColumns = `
  i.id, i.name, i.code, i.barcode, i.department, i.vendor_name as vendor,
  p.price_cents as "priceCents", c.cost_cents as "costCents"
  from items i left join item_prices p on p.item_id = i.id left join item_costs c on c.item_id = i.id`

async function prepare(db: PoolClient, bytes: Buffer, choices: Choices) {
  const { rows, sheets, sheet } = readFile(bytes, choices.sheet)
  if (rows.length > MOST_ROWS) throw new FileProblem('This file has more than 50,000 rows. Split it into smaller files.')
  const headingRow = choices.headingRow === undefined ? findHeadings(rows) : choices.headingRow
  const width = Math.min(MOST_COLUMNS, rows.reduce((most, row) => Math.max(most, row.length), 0))
  const headings = headingRow === null ? [] : Array.from({ length: width }, (_, i) => clean(rows[headingRow]?.[i]).slice(0, 100))

  // The newest upload is read before the products. If another one lands in between, saving is refused.
  const latest = (await db.query('select id from item_imports order by seq desc limit 1')).rows[0]?.id as string | undefined
  const fileHash = createHash('sha256').update(bytes).digest('hex')
  const same = (await db.query(
    'select id, at from item_imports where file_hash = $1 order by seq desc limit 1', [fileHash],
  )).rows[0]
  const remembered = headings.some(Boolean) && !choices.columns
    ? (await db.query(
      `select m.columns from item_import_columns m join item_imports f on f.id = m.import_id
       where m.headings = $1::jsonb order by f.seq desc limit 1`, [JSON.stringify(headings)],
    )).rows[0]?.columns as Columns | undefined
    : undefined
  const columns = choices.columns ?? remembered ?? guessColumns(headings)
  if (Object.values(columns).some((at) => at >= width)) throw new FileProblem('That column isn’t in the file.')
  const existing = (await db.query(`select ${productColumns}`)).rows as Product[]
  const plan = columns.name === undefined ? null : planImport(rows, headingRow, columns, existing, randomUUID)
  return {
    rows, sheets, sheet, headingRow, width, headings, latest: latest ?? null, fileHash, columns, plan,
    remembered: !!remembered,
    sameFile: same ? { at: same.at.toISOString() as string, newest: same.id === latest } : null,
  }
}

export type Preview = Omit<Plan, 'save' | 'problems' | 'changes'> & {
  ready: number
  sample: SaveRow[]
  problems: Problem[]; problemCount: number
  changes: Plan['changes']; changeCount: number
}
export type FileCheck = {
  sheets: string[]; sheet: number; headingRow: number | null
  /** The first rows, for choosing where the headings are. */
  firstRows: string[]
  columnChoices: { heading: string; examples: string[] }[]
  columns: Columns; remembered: boolean
  basedOn: string | null
  sameFile: { at: string; newest: boolean } | null
  preview: Preview | null
}

/** Reads the file and says what it would change. Saves nothing. */
export async function checkFile(session: Session, bytes: Buffer, choices: Choices): Promise<FileCheck> {
  const { rows, width, headings, plan, latest, sheets, sheet, headingRow, columns, remembered, sameFile } =
    await asSession(session.tokenHash, (db) => prepare(db, bytes, choices))
  const body = rows.slice(headingRow === null ? 0 : headingRow + 1, 200)
  return {
    sheets, sheet, headingRow, columns, remembered, sameFile, basedOn: latest,
    firstRows: rows.slice(0, 20).map((row) => row.map(clean).filter(Boolean).join(' · ').slice(0, 80)),
    columnChoices: Array.from({ length: width }, (_, i) => ({
      heading: headings[i] ?? '',
      examples: body.map((row) => clean(row[i]).slice(0, 40)).filter(Boolean).slice(0, 3),
    })),
    preview: plan && {
      added: plan.added, changed: plan.changed, unchanged: plan.unchanged, skipped: plan.skipped, missing: plan.missing,
      rounded: plan.rounded, noPrice: plan.noPrice, wholePrices: plan.wholePrices, ready: plan.save.length,
      sample: plan.save.slice(0, 3),
      problems: plan.problems.slice(0, 100), problemCount: plan.problems.length,
      changes: plan.changes.slice(0, 50), changeCount: plan.changes.length,
    },
  }
}

/** Saves the file the way it was checked. The database refuses it if another file was saved since. */
export async function saveFile(session: Session, bytes: Buffer, fileName: string, choices: Choices, id: string, basedOn: string | null) {
  return asSession(session.tokenHash, async (db) => {
    const saved = async () => (await db.query(
      'select added, changed, unchanged, skipped from item_imports where id = $1', [id],
    )).rows[0]
    const ready = await prepare(db, bytes, choices)
    if (!ready.plan) throw new FileProblem('Choose which column is the name.')
    const { plan } = ready
    const { rows } = await db.query(
      'select save_item_import($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as outcome',
      [
        id, basedOn, fileName, ready.fileHash, JSON.stringify(ready.headings), JSON.stringify(ready.columns),
        JSON.stringify(plan.save), plan.added, plan.changed, plan.unchanged, plan.skipped,
        // Problems about costs stay out of the record, because people using a PIN can read it.
        JSON.stringify(plan.problems.filter((p) => !aboutCosts.includes(p.kind)).slice(0, KEPT_PROBLEMS)),
      ],
    )
    const outcome = rows[0].outcome as 'done' | 'refused' | 'id_used' | 'changed' | 'empty'
    return { outcome, counts: outcome === 'done' ? await saved() as Counts : null }
  })
}

// Reading products ------------------------------------------------------------------

type Counts = { added: number; changed: number; unchanged: number; skipped: number }
export type ImportRecord = Counts & { id: string; fileName: string; at: string; by: string }
const importColumns = `
  f.id, f.file_name as "fileName", f.at, m.name as by, f.added, f.changed, f.unchanged, f.skipped
  from item_imports f join members m on m.id = f.member_id`
const importFrom = (row: any): ImportRecord => ({ ...row, at: row.at.toISOString() })

export const listImports = (session: Session): Promise<ImportRecord[]> =>
  asSession(session.tokenHash, async (db) =>
    (await db.query(`select ${importColumns} order by f.seq desc limit 50`)).rows.map(importFrom))

export const getImport = (session: Session, id: string) =>
  asSession(session.tokenHash, async (db) => {
    const row = (await db.query(`select ${importColumns.replace('f.skipped', 'f.skipped, f.problems')} where f.id = $1`, [id])).rows[0]
    return row ? importFrom(row) as ImportRecord & { problems: Problem[] } : null
  })

export const PAGE = 50
export const shows = {
  all: 'All', 'no-price': 'No price', 'no-cost': 'No cost', 'below-cost': 'Priced below cost', 'not-in-file': 'Not in the newest file',
} as const
export type Show = keyof typeof shows
const conditions: Record<Show, string> = {
  all: 'true', 'no-price': 'p.price_cents is null', 'no-cost': 'c.cost_cents is null', 'below-cost': 'p.price_cents < c.cost_cents',
  'not-in-file': `exists (select 1 from item_imports) and i.import_id is distinct from (select id from item_imports order by seq desc limit 1)`,
}
/** Without costs, these filters would say something untrue. */
export const showsFor = (session: Session) =>
  (Object.keys(shows) as Show[]).filter((show) => session.canSeeCosts || (show !== 'no-cost' && show !== 'below-cost'))

/** Costs and prices are null unless this sign-in may see them. The database decides. */
export const findProducts = (session: Session, find: { text: string; department: string; show: Show; page: number }) =>
  asSession(session.tokenHash, async (db) => {
    const like = `%${find.text.replace(/[\\%_]/g, '\\$&')}%`
    const digits = find.text.replace(/[\s-]/g, '')
    const where = `where (i.name ilike $1 or i.code ilike $1 or i.vendor_name ilike $1 or i.barcode_key like $2)
      and ($3 = '' or i.department = $3) and ${conditions[find.show]}`
    const values = [like, /^\d+$/.test(digits) ? `${digits.replace(/^0+/, '')}%` : null, find.department]
    const from = `from items i left join item_prices p on p.item_id = i.id left join item_costs c on c.item_id = i.id`
    const { total } = (await db.query(`select count(*)::int as total ${from} ${where}`, values)).rows[0] as { total: number }
    const products = (await db.query(
      `select ${productColumns} ${where} order by lower(i.name), i.id limit ${PAGE} offset $4`, [...values, (find.page - 1) * PAGE],
    )).rows as Product[]
    const departments = (await db.query(
      'select distinct department from items where department is not null order by 1 limit 300',
    )).rows.map((r) => r.department as string)
    const any = (await db.query('select exists (select 1 from items) as any')).rows[0].any as boolean
    return { total, products, departments, any }
  })

export type AmountSet = { what: 'price' | 'cost'; cents: number; importId: string; row: number; fileName: string; at: string; by: string }

export const getProduct = (session: Session, id: string) =>
  asSession(session.tokenHash, async (db) => {
    const product = (await db.query(`select ${productColumns} where i.id = $1`, [id])).rows[0] as Product | undefined
    if (!product) return null
    const history = (await db.query(
      `select h.what, h.cents, h.import_row as row, f.id as "importId", f.file_name as "fileName", f.at, m.name as by
       from (
         select 'price' as what, price_cents as cents, import_id, import_row from item_price_history where item_id = $1
         union all select 'cost', cost_cents, import_id, import_row from item_cost_history where item_id = $1
       ) h join item_imports f on f.id = h.import_id join members m on m.id = f.member_id
       order by f.seq desc, h.what desc limit 100`, [id],
    )).rows.map((row) => ({ ...row, at: row.at.toISOString() })) as AmountSet[]
    const lastSeen = (await db.query(
      `select f.id, f.file_name as "fileName", f.at, i.import_row as row,
              f.seq = (select max(seq) from item_imports) as newest
       from items i join item_imports f on f.id = i.import_id where i.id = $1`, [id],
    )).rows[0]
    return {
      product, history,
      lastSeen: lastSeen ? { ...lastSeen, at: lastSeen.at.toISOString() } as { id: string; fileName: string; at: string; row: number; newest: boolean } : null,
    }
  })

/** What is kept of each sale, as a share of the price. */
export const marginOf = ({ priceCents, costCents }: Product) =>
  priceCents && costCents !== null ? { cents: priceCents - costCents, percent: Math.round(((priceCents - costCents) / priceCents) * 1000) / 10 } : null

