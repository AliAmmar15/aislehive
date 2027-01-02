import 'server-only'
import type { PoolClient } from 'pg'
import { addDays, daysBetween, weekday } from './days'
import { asSession } from './db'
import { guessColumns } from './register-file'
import {
  findDays, type Period, periodFits, planSales, type SalesColumns, salesHeadings, type SalesPlan, type SalesProblem, type SalesRow,
} from './sales-import'
import type { Session } from './session'
import { type FileChoices, FileProblem, type FileView, openFile, viewOf } from './uploaded-file'

// Reading an uploaded report --------------------------------------------------------

const KEPT_PROBLEMS = 200
/** The store's clock isn't known. UTC is ahead of every US time zone, so no real sale is refused. */
export const latestDay = () => new Date().toISOString().slice(0, 10)
/** "days" is only for reports without dates. Left out, the app looks for them in the lines above the headings. */
export type SalesChoices = FileChoices & { columns?: SalesColumns; days?: Period | null }

async function prepare(db: PoolClient, bytes: Buffer, choices: SalesChoices) {
  const open = openFile(bytes, choices, salesHeadings, 'sales report')
  // Read before everything else. If a report is saved or undone in between, saving is refused.
  const version = (await db.query('select sales_version() as version')).rows[0].version as string
  const same = (await db.query(
    `select f.id, f.at, f.file_name as "fileName" from sales_imports f
     where f.file_hash = $1 and exists (select 1 from current_sales_periods p where p.import_id = f.id) order by f.seq desc limit 1`, [open.fileHash],
  )).rows[0]
  const remembered = open.headings.some(Boolean) && !choices.columns
    ? (await db.query(
      `select m.columns from sales_import_columns m join sales_imports f on f.id = m.import_id
       where m.headings = $1::jsonb and f.undone_at is null order by f.seq desc limit 1`, [JSON.stringify(open.headings)],
    )).rows[0]?.columns as SalesColumns | undefined
    : undefined
  const columns = choices.columns ?? remembered ?? guessColumns(open.headings, salesHeadings)
  if (Object.values(columns).some((at) => at >= open.width)) throw new FileProblem('That column isn’t in the file.')

  const departments = (await db.query('select distinct lower(department) as name from items where department is not null')).rows.map((r) => r.name as string)
  const realItems = (await db.query(
    `select lower(name) as name from items where length(barcode) >= 8 and lower(name) in (select lower(department) from items)`,
  )).rows.map((r) => r.name as string)
  const today = latestDay()
  const found = choices.days === undefined ? findDays(open.rows, open.headingRow) : null
  const days = columns.date !== undefined ? null : choices.days ?? (found && periodFits(found, today) ? found : null)
  const plan = columns.name === undefined || columns.amount === undefined ? null
    : planSales(open.rows, open.headingRow, columns, days, { departments: new Set(departments), realItems: new Set(realItems) }, today)
  return {
    open, version, columns, remembered: !!remembered, days, plan,
    sameFile: same ? { id: same.id as string, at: same.at.toISOString() as string, fileName: same.fileName as string } : null,
  }
}

export type OldPeriod = Period & { cents: number; importId: string; fileName: string }
export type SalesPreview = Pick<SalesPlan, 'needsDays' | 'totalCents' | 'noItemCents' | 'notSold' | 'rounded' | 'skipped' | 'reportTotal' | 'utc'> & {
  ready: number; unlisted: number; hasProducts: boolean
  from: string | null; to: string | null; periods: SalesPlan['periods']; periodCount: number
  sample: SalesRow[]
  problems: SalesProblem[]; problemCount: number
  /** Saved days this report would replace, with the new amount. */
  replaces: (OldPeriod & { newCents: number })[]; replaceCount: number
  /** Saved totals for several days that this report covers only partly. They stop it from being saved. */
  clashes: OldPeriod[]
}
export type SalesCheck = FileView & {
  columns: SalesColumns; remembered: boolean; days: Period | null; basedOn: string
  sameFile: { id: string; at: string; fileName: string } | null
  preview: SalesPreview | null
}

const periodColumns = `p.id, p.starts_on::text as "from", p.ends_on::text as "to", p.total_cents::float8 as cents,
  p.import_id as "importId", f.file_name as "fileName"`

/** Reads the report and says what saving it would do. Saves nothing. */
export const checkSales = (session: Session, bytes: Buffer, choices: SalesChoices): Promise<SalesCheck> =>
  asSession(session.tokenHash, async (db) => {
    const { open, version, columns, remembered, days, plan, sameFile } = await prepare(db, bytes, choices)
    const base = { ...viewOf(open), columns, remembered, days, basedOn: version, sameFile }
    if (!plan) return { ...base, preview: null }

    const periods = [...plan.periods].sort((a, b) => (a.from < b.from ? 1 : -1))
    const from = periods.at(-1)?.from ?? null, to = periods.reduce((last, p) => (p.to > last ? p.to : last), '') || null
    const old = from ? (await db.query(
      `select ${periodColumns} from current_sales_periods p join sales_imports f on f.id = p.import_id
       where p.starts_on <= $2 and p.ends_on >= $1 order by p.starts_on desc`, [from, to],
    )).rows as OldPeriod[] : []
    const replaces: SalesPreview['replaces'] = [], clashes: OldPeriod[] = []
    for (const was of old) {
      const around = periods.find((p) => p.from <= was.from && was.to <= p.to)
      if (around) replaces.push({ ...was, newCents: around.cents })
      else if (periods.some((p) => p.from <= was.to && was.from <= p.to)) clashes.push(was)
    }
    const { unlisted } = (await db.query('select count_unlisted($1) as unlisted', [JSON.stringify(plan.save)])).rows[0]
    const { any } = (await db.query('select exists (select 1 from items) as any')).rows[0]
    return {
      ...base,
      preview: {
        needsDays: plan.needsDays, totalCents: plan.totalCents, noItemCents: plan.noItemCents, notSold: plan.notSold,
        rounded: plan.rounded, skipped: plan.skipped, reportTotal: plan.reportTotal, utc: plan.utc,
        ready: plan.save.length, unlisted, hasProducts: any, from, to, periods: periods.slice(0, 40), periodCount: periods.length,
        sample: plan.save.slice(0, 3), problems: plan.problems.slice(0, 100), problemCount: plan.problems.length,
        replaces: replaces.slice(0, 40), replaceCount: replaces.length, clashes: clashes.slice(0, 5),
      },
    }
  })

export type SalesOutcome = 'done' | 'refused' | 'id_used' | 'changed' | 'empty' | 'same_file' | 'bad_dates' | 'overlap'

/** Saves the report the way it was checked. The database checks the rules again. */
export const saveSales = (session: Session, bytes: Buffer, fileName: string, choices: SalesChoices, id: string, version: string) =>
  asSession(session.tokenHash, async (db) => {
    const { open, columns, plan } = await prepare(db, bytes, choices)
    if (!plan) throw new FileProblem('Choose which columns are the name and the sales amount.')
    if (plan.needsDays) throw new FileProblem('Choose which days this report covers.')
    const { rows } = await db.query(
      'select save_sales_import($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as outcome',
      [
        id, version, fileName, open.fileHash, JSON.stringify(open.headings), JSON.stringify(columns),
        JSON.stringify(plan.periods), JSON.stringify(plan.save), plan.skipped,
        plan.reportTotal?.row ?? null, plan.reportTotal?.cents ?? null, JSON.stringify(plan.problems.slice(0, KEPT_PROBLEMS)),
      ],
    )
    return rows[0].outcome as SalesOutcome
  })

export const undoSales = (session: Session, id: string) =>
  asSession(session.tokenHash, async (db) =>
    (await db.query('select undo_sales_import($1) as outcome', [id])).rows[0].outcome as 'done' | 'refused' | 'missing')

// Uploads ---------------------------------------------------------------------------

export type SalesImport = {
  id: string; fileName: string; at: string; by: string; saved: number; skipped: number; cents: number
  from: string; to: string; undoneAt: string | null
  /** How many of its periods still count, out of all of them. */
  counting: number; periods: number
}
const importQuery = (where: string) => `
  select f.id, f.file_name as "fileName", f.at, m.name as by, f.saved, f.skipped, f.total_cents::float8 as cents, f.undone_at as "undoneAt",
    u.name as "undoneBy", f.report_row as "reportRow", f.report_cents::float8 as "reportCents", f.problems,
    p.from, p.to, p.counting, p.periods
  from sales_imports f join members m on m.id = f.member_id left join members u on u.id = f.undone_by
  cross join lateral (
    select min(starts_on)::text as "from", max(ends_on)::text as "to", count(*)::int as periods,
      (count(*) filter (where replaced_by is null and f.undone_at is null))::int as counting
    from sales_periods where import_id = f.id
  ) p ${where}`
const importFrom = (row: any) => ({ ...row, at: row.at.toISOString(), undoneAt: row.undoneAt?.toISOString() ?? null })

export const listSalesImports = (session: Session): Promise<SalesImport[]> =>
  asSession(session.tokenHash, async (db) => (await db.query(importQuery('order by f.seq desc limit 50'))).rows.map(importFrom))

export const getSalesImport = (session: Session, id: string) =>
  asSession(session.tokenHash, async (db) => {
    const row = (await db.query(importQuery('where f.id = $1'), [id])).rows[0]
    if (!row) return null
    const days = (await db.query(
      `select p.id, p.starts_on::text as "from", p.ends_on::text as "to", p.total_cents::float8 as cents,
         p.replaced_by as "replacedBy", r.file_name as "replacedByName"
       from sales_periods p left join sales_imports r on r.id = p.replaced_by where p.import_id = $1 order by p.starts_on desc limit 400`, [id],
    )).rows as (Period & { id: string; cents: number; replacedBy: string | null; replacedByName: string | null })[]
    return {
      ...importFrom(row) as SalesImport & { undoneBy: string | null; reportRow: number | null; reportCents: number | null; problems: SalesProblem[] },
      days,
    }
  })

// Reading sales ---------------------------------------------------------------------

export const spans = { latest: 'Newest', 7: '7 days', 28: '28 days', all: 'Everything' } as const
export type Span = keyof typeof spans
/** A general-button share from the plan: a starting guess to adjust with real stores. */
export const TOO_MUCH_WITHOUT_ITEM = 10
/** Fewer days than this say little about what sells slowly. */
const ENOUGH_DAYS = 7
export const MOST_PERIODS = 62
const SHOWN = 10

export type Sold = { key: string; name: string; department: string | null; listed: boolean; units: number | null; cents: number }
export type Slow = { id: string; name: string; units: number | null; cents: number | null; last: string | null }

const shareOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null)

export type ChartDay = { date: string; day: string; cents: number | null }
/** The seven days ending on one. A day without its own total is unknown, never zero. Null with fewer than two totals. */
export async function weekEnding(db: PoolClient, to: string): Promise<ChartDay[] | null> {
  const days = (await db.query(
    `select starts_on::text as day, total_cents::float8 as cents from current_sales_periods where starts_on = ends_on and starts_on > $1 and starts_on <= $2`, [addDays(to, -7), to],
  )).rows as { day: string; cents: number }[]
  const byDay = new Map(days.map((d) => [d.day, d.cents]))
  return days.length > 1
    ? Array.from({ length: 7 }, (_, i) => addDays(to, i - 6)).map((date) => ({ date, day: weekday(date), cents: byDay.get(date) ?? null }))
    : null
}

/** Everything on the Sales screen. Null until a report is saved. The database refuses anyone who may not see sales. */
export const getSales = (session: Session, wanted: Span | null) =>
  asSession(session.tokenHash, async (db) => {
    const newest = (await db.query(
      `select ${periodColumns}, f.at from current_sales_periods p join sales_imports f on f.id = p.import_id order by p.ends_on desc, p.starts_on desc limit 1`,
    )).rows[0] as (OldPeriod & { id: string; at: Date }) | undefined
    if (!newest) return null
    // A report for several days has no daily totals, so it opens as a whole.
    const span = wanted ?? (newest.from === newest.to ? 7 : 'latest')
    const to = newest.to
    const from = span === 'latest' ? newest.from : span === 'all' ? '2000-01-01' : addDays(to, 1 - span)
    const periods = (await db.query(
      `select ${periodColumns} from current_sales_periods p join sales_imports f on f.id = p.import_id
       where p.starts_on >= $1 order by p.starts_on desc`, [from],
    )).rows as (OldPeriod & { id: string })[]
    const cut = (await db.query(
      `select ${periodColumns} from current_sales_periods p join sales_imports f on f.id = p.import_id where p.starts_on < $1 and p.ends_on >= $1`, [from],
    )).rows as (OldPeriod & { id: string })[]
    const first = periods.at(-1)?.from ?? from
    const reported = periods.reduce((days, p) => days + daysBetween(p.from, p.to), 0)
    const totalCents = periods.reduce((sum, p) => sum + p.cents, 0)

    const sold = `from current_sales_periods p join sales s on s.period_id = p.id left join items i on i.id = s.item_id where p.starts_on >= $1`
    const top = (await db.query(
      `select s.item_key as key, coalesce(max(i.name), max(s.name)) as name, coalesce(max(i.department), max(s.department)) as department,
         bool_or(s.item_id is not null) as listed, sum(s.quantity)::float8 as units, sum(s.amount_cents)::float8 as cents
       ${sold} and not s.no_item group by s.item_key order by cents desc, name limit ${SHOWN}`, [from],
    )).rows as Sold[]
    const departments = ((await db.query(
      `select coalesce(s.department, i.department) as name, sum(s.amount_cents)::float8 as cents,
         coalesce(sum(s.amount_cents) filter (where s.no_item), 0)::float8 as "noItemCents"
       ${sold} group by 1 order by cents desc, name`, [from],
    )).rows as { name: string | null; cents: number; noItemCents: number }[]).map((d) => ({ ...d, percent: shareOf(d.noItemCents, d.cents) }))
    const unlisted = (await db.query(
      `select count(distinct s.item_key)::int as items, coalesce(sum(s.amount_cents), 0)::float8 as cents ${sold} and not s.no_item and s.item_id is null`, [from],
    )).rows[0] as { items: number; cents: number }

    let slow: { items: Slow[]; none: number } | null = null
    const anyLinked = (await db.query(`select exists (select 1 ${sold} and s.item_id is not null) as any`, [from])).rows[0].any as boolean
    if (reported >= ENOUGH_DAYS && anyLinked) {
      const rows = (await db.query(
        // One pass over both lists. Joining them took 20 seconds for a large store.
        `select id, max(name) as name, sum(units)::float8 as units, sum(cents)::float8 as cents, max(last)::text as last,
           (sum(case when sum(cents) is null then 1 else 0 end) over ())::int as none
         from (
           select id, name, null::numeric as units, null::int as cents, null::date as last from items
           union all
           select s.item_id, null, case when p.starts_on >= $1 then s.quantity end, case when p.starts_on >= $1 then s.amount_cents end, p.ends_on
           from current_sales_periods p join sales s on s.period_id = p.id where s.item_id is not null
         ) x group by id
         order by sum(cents) is not null, sum(units) nulls last, sum(cents), max(last) desc nulls last, lower(max(name)), id limit ${SHOWN}`, [from],
      )).rows as (Slow & { none: number })[]
      slow = { items: rows.map(({ none, ...item }) => item), none: rows[0]?.none ?? 0 }
    }

    // The chart's days end on the newest one. Shown only beside the same seven days' total.
    const chart = span === 7 && newest.from === newest.to ? await weekEnding(db, to) : null
    const noItemCents = departments.reduce((sum, d) => sum + d.noItemCents, 0)
    const hasProducts = (await db.query('select exists (select 1 from items) as any')).rows[0].any as boolean
    return {
      span, from: first, to, newest: { ...newest, at: newest.at.toISOString() }, reported, possible: daysBetween(span === 'all' ? first : from, to),
      totalCents, periods: periods.slice(0, MOST_PERIODS), periodCount: periods.length, cut, top, slow, unlisted, hasProducts, chart,
      noItem: { cents: noItemCents, percent: shareOf(noItemCents, totalCents), departments },
    }
  })

export const SALES_PAGE = 50
/** One day, or one report that covers several days at once. */
export const getPeriod = (session: Session, id: string, page: number) =>
  asSession(session.tokenHash, async (db) => {
    const period = (await db.query(
      `select ${periodColumns}, f.at, m.name as by, f.undone_at is not null as undone, p.replaced_by as "replacedBy",
         (select count(*) from sales s where s.period_id = p.id)::int as rows
       from sales_periods p join sales_imports f on f.id = p.import_id join members m on m.id = f.member_id where p.id = $1`, [id],
    )).rows[0]
    if (!period) return null
    const rows = (await db.query(
      `select s.import_row as row, s.item_key as key, coalesce(i.name, s.name) as name, coalesce(s.department, i.department) as department,
         s.quantity::float8 as units, s.amount_cents as cents, s.no_item as "noItem"
       from sales s left join items i on i.id = s.item_id where s.period_id = $1
       order by s.amount_cents desc, s.import_row limit ${SALES_PAGE} offset $2`, [id, (page - 1) * SALES_PAGE],
    )).rows as { row: number; key: string; name: string; department: string | null; units: number | null; cents: number; noItem: boolean }[]
    return {
      ...period as OldPeriod & { id: string; by: string; undone: boolean; replacedBy: string | null; rows: number },
      at: period.at.toISOString() as string, sales: rows,
    }
  })

export const MOST_SALES = 200
/** Every counted sale of one item, with the file and row behind it. */
export const getItemSales = (session: Session, key: string) =>
  asSession(session.tokenHash, async (db) => {
    const sums = (await db.query(
      `select count(*)::int as rows, sum(s.quantity)::float8 as units, sum(s.amount_cents)::float8 as cents, max(s.item_id::text) as "itemId",
         coalesce(max(i.name), max(s.name)) as name, coalesce(max(i.department), max(s.department)) as department, bool_or(s.no_item) as "noItem"
       from sales s join current_sales_periods p on p.id = s.period_id left join items i on i.id = s.item_id where s.item_key = $1`, [key],
    )).rows[0]
    if (!sums.rows) return null
    const sales = (await db.query(
      `select p.id as "periodId", p.starts_on::text as "from", p.ends_on::text as "to", s.import_row as row, s.quantity::float8 as units,
         s.amount_cents as cents, f.id as "importId", f.file_name as "fileName"
       from sales s join current_sales_periods p on p.id = s.period_id join sales_imports f on f.id = p.import_id
       where s.item_key = $1 order by p.starts_on desc, s.import_row limit ${MOST_SALES}`, [key],
    )).rows as (Period & { periodId: string; row: number; units: number | null; cents: number; importId: string; fileName: string })[]
    return { ...sums as { rows: number; units: number | null; cents: number; itemId: string | null; name: string; department: string | null; noItem: boolean }, sales }
  })
