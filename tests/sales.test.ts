import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { addDays, isDay } from '../lib/days.ts'
import { findHeadings, guessColumns, readDay, readQuantity, readSales, readTable } from '../lib/register-file.ts'
import { findDays, type Period, planSales, salesHeadings } from '../lib/sales-import.ts'
import { hashToken } from '../lib/secrets.ts'
import type { Role } from '../scripts/database.ts'
import { DirectBrowser } from './direct-browser.ts'
import { madeUpDatabase, startWeb } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: Awaited<ReturnType<typeof startWeb>>
let app: pg.Client
before(async () => {
  db = await madeUpDatabase()
  web = await startWeb(db.appUrl)
  app = new pg.Client(db.appUrl)
  await app.connect()
})
after(async () => {
  await app?.end()
  await web?.stop()
  await db?.stop()
})

const roles = ['admin', 'manager', 'accounting', 'team_member'] as const
const kinds = ['personal', 'pin'] as const
const known = new Map<string, Promise<DirectBrowser>>()
function signedIn(store: string, role: Role, kind: 'personal' | 'pin' = 'personal') {
  const key = `${store} ${role} ${kind}`
  if (!known.has(key)) {
    known.set(key, (async () => {
      const browser = new DirectBrowser(web.site, kind === 'pin' ? db.deviceTokens[store] : undefined)
      assert.equal((await browser[kind === 'pin' ? 'pin' : 'password'](db.person(store, role))).status, 200)
      return browser
    })())
  }
  return known.get(key)!
}
const as = (browser: DirectBrowser) => app.query(`select set_config('app.session', $1, false)`, [hashToken(browser.cookies.get('aislehive_session')!)])
const sample = (name = 'sales-report.csv') => readFile(path.join(import.meta.dirname, '../samples', name))

async function send(browser: DirectBrowser, file: Buffer | string, about: object = {}, headers: Record<string, string> = {}, to = 'sales') {
  const response = await fetch(`${web.site}/api/${to}/import`, {
    method: 'POST', body: file as BodyInit,
    headers: {
      Cookie: browser.cookieHeader(), 'Content-Type': 'application/octet-stream',
      'X-File': encodeURIComponent(JSON.stringify({ fileName: 'sales.csv', ...about })), ...headers,
    },
  })
  return { status: response.status, json: await response.json() }
}
/** Checks a file, then saves exactly what was checked, like the screen does. */
async function upload(browser: DirectBrowser, file: Buffer | string, days?: Period, id = randomUUID()) {
  const { json } = await send(browser, file, { days })
  const about = { headingRow: json.headingRow, columns: json.columns, days: json.days, save: { id, basedOn: json.basedOn } }
  return { id, about, check: json, ...(await send(browser, file, about)) }
}
const undo = (browser: DirectBrowser, id: string) => browser.request(`/api/sales/import/${id}/undo`, 'POST', {})
/** The days that count, newest first, with their totals. */
const counted = async (store: string) => (await db.owner.query(
  `select p.starts_on::text || case when p.ends_on > p.starts_on then ' to ' || p.ends_on else '' end as days, p.total_cents::int as cents
   from sales_periods p join sales_imports f on f.id = p.import_id join stores s on s.id = p.store_id
   where s.name = $1 and p.replaced_by is null and f.undone_at is null order by p.starts_on desc`, [store],
)).rows.map((r) => `${r.days} ${r.cents}`)
const text = (html: string) => html.replace(/<script.*?<\/script>/gs, '').replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|’/g, "'").replace(/\s+/g, ' ')

// Reading files, without the server -------------------------------------------------

const TODAY = '2026-12-31'
function plan(file: string, days: Period | null = { from: '2026-12-30', to: '2026-12-30' }, store = { departments: [] as string[], realItems: [] as string[] }) {
  const { rows } = readTable(file)
  const at = findHeadings(rows, salesHeadings)
  return planSales(rows, at, guessColumns(rows[at ?? 0], salesHeadings), days, { departments: new Set(store.departments), realItems: new Set(store.realItems) }, TODAY)
}
const kindsOf = (p: ReturnType<typeof plan>) => p.problems.map((x) => `${x.row} ${x.kind}`)

test('sales amounts can be zero or refunds, and anything with two meanings is refused', () => {
  const cents = (cell: string) => { const a = readSales(cell); return typeof a === 'object' ? a.cents : a }
  for (const [cell, expected] of [
    ['12.50', 1250], ['$1,204.50', 120450], ['0.00', 0], ['-4.99', -499], ['(4.99)', -499], ['-$4.99', -499], ['$-4.99', -499], ['($4.99)', -499], ['4.99-', -499], ['−4.99', -499],
    ['4.5E-13', 0], ['', 'none'], ['-', 'none'], ['2/5.00', 'unclear'], ['4,49', 'unclear'], ['--4', 'unclear'], ['abc', 'unclear'], ['99999999999', 'unclear'],
  ] as const) assert.equal(cents(cell), expected, cell)
  for (const [cell, expected] of [['12', 12000], ['6.5 lb', 6500], ['1.3456', 1346], ['-2', -2000], ['3 ea', 3000], ['', 'none'], ['a few', 'unclear']] as const) {
    assert.equal(readQuantity(cell), expected, cell)
  }
})

test('dates are read the US way, and ones that can’t exist are refused', () => {
  for (const [cell, expected] of [
    ['12/31/2026', TODAY], ['12/31/26', TODAY], ['2026-12-31', TODAY], ['2026-12-31T23:59:00', TODAY], ['12/31/2026 11:59 PM', TODAY], ['20261231', TODAY],
    ['Dec 31, 2026', TODAY], ['Thursday, December 31, 2026', TODAY], ['31-Dec-2026', TODAY], ['46387', TODAY], ['46387.75', TODAY], ['3/4/2026', '2026-03-04'],
    ['31/12/2026', null], ['2/30/2026', null], ['2026-13-01', null], ['12', null], ['Total', null], ['', null], ['49000000111', null],
  ] as const) assert.equal(readDay(cell), expected, cell)
  assert.equal(isDay('2026-02-30'), false)
  assert.equal(addDays('2026-03-08', 1), '2026-03-09')
})

test('net sales are chosen over gross, and a last sold date is never taken as the day', () => {
  const columns = guessColumns(['Item #', 'Item', 'Last Sold Date', 'Qty', 'Gross Sales', 'Net Sales', 'Cost of goods'], salesHeadings)
  assert.deepEqual(columns, { code: 0, name: 1, quantity: 3, amount: 5 })
})

test('the days come from the title, never from when it was printed', () => {
  const days = (title: string) => findDays(readTable(`${title},,\nName,Net Sales,Qty\nMilk,4,1`).rows, 1)
  assert.deepEqual(days('Sales 12/25/2026 - 12/31/2026'), { from: '2026-12-25', to: TODAY })
  assert.deepEqual(days('Dec 30 2026'), { from: '2026-12-30', to: '2026-12-30' })
  assert.equal(days('Printed 12/31/2026'), null)
  assert.equal(days('Item sales'), null)
})

test('the register’s total is compared, never added, and an item called Total still counts', () => {
  const file = (total: string) => `UPC,Name,Qty,Net Sales\n11111111,Total yogurt,2,3.00\n22222222,Milk,1,4.00\n,Dairy total,3,7.00\n,Grand total,3,${total}`
  const good = plan(file('7.00'))
  assert.deepEqual([good.totalCents, good.save.length, good.reportTotal?.same], [700, 2, true])
  const bad = plan(file('9.00'))
  assert.deepEqual([bad.totalCents, bad.reportTotal], [700, { row: 5, cents: 900, same: false }])
  // One total for each department, and none for everything.
  assert.equal(plan('Name,Net Sales\nMilk,4.00\nSubtotal,4.00\nBread,5.00\nSubtotal,5.00').reportTotal?.same, true)
  // A last line with only an amount.
  const unnamed = plan('UPC,Name,Net Sales\n11111111,Milk,4.00\n,,4.00')
  assert.deepEqual([unnamed.totalCents, unnamed.reportTotal?.same, unnamed.problems.length], [400, true, 0])
  assert.deepEqual(kindsOf(plan('UPC,Name,Net Sales\n11111111,Milk,4.00\n,,5.00')), ['3 no_name'])
})

test('sales rung under a general button are kept apart, and real items are not', () => {
  const result = plan(`PLU,UPC,Name,Dept,Net Sales
9001,,GROCERY,Grocery,4.99
,,,Deli,5.00
,,Misc,,1.00
4011,,Bananas,Produce,2.00
,12345678,Grocery,Grocery,3.00
7,,Eggs,Eggs,4.00`, undefined, { departments: ['produce'], realItems: ['eggs'] })
  assert.deepEqual(result.save.map((r) => [r.name, r.no_item]), [
    ['GROCERY', true], ['Deli', true], ['Misc', true], ['Bananas', false], ['Grocery', false], ['Eggs', false],
  ])
  assert.equal(result.noItemCents, 1099)
})

test('the same item twice counts twice, unclear rows are listed, and items that didn’t sell are not saved', () => {
  const result = plan(`Date,UPC,Name,Qty,Net Sales
12/30/2026,11111111,Milk,1,4.00
12/30/2026,11111111,Milk,1,4.00
12/29/2026,1.1E+10,Milk,some,4.005
13/40/2026,11111111,Milk,1,4.00
1/5/2027,11111111,Milk,1,4.00
12/30/2026,11111111,Milk,1,2/4.00
12/30/2026,11111111,Milk,1,
12/30/2026,22222222,Tea,0,0.00`)
  assert.deepEqual(result.periods, [{ from: '2026-12-30', to: '2026-12-30', cents: 800 }, { from: '2026-12-29', to: '2026-12-29', cents: 401 }])
  assert.deepEqual([result.totalCents, result.notSold, result.rounded, result.skipped], [1201, 1, 1, 4])
  assert.deepEqual(kindsOf(result), ['5 bad_date', '6 future_date', '7 bad_amount', '8 no_amount', '4 bad_quantity', '4 bad_barcode'])
  assert.equal(result.save[2].quantity, null)
  assert.equal(plan('Name,Net Sales\nMilk,4.00', null).needsDays, true)
  assert.equal(plan('Date,Name,Net Sales\n2026-12-30T23:10:00Z,Milk,4.00').utc, true)
})

// The server and the database -------------------------------------------------------

test('only an admin using their own login can check, save or undo a report', async () => {
  const file = await sample()
  for (const role of roles) {
    for (const kind of kinds) {
      if (role === 'admin' && kind === 'personal') continue
      const browser = await signedIn(db.maple, role, kind), who = `${role} ${kind}`
      assert.equal((await send(browser, file)).status, 403, who)
      assert.equal((await undo(browser, randomUUID())).status, 403, who)
      // The database refuses too, without the website's check.
      await as(browser)
      const { rows } = await app.query(
        `select save_sales_import($1, sales_version(), 'a', 'b', '[]', '{}', '[{"from":"2026-12-01","to":"2026-12-01"}]', '[{"period":0,"row":1,"name":"x","cents":1,"no_item":false}]', 0, null, null, '[]') as saved,
         undo_sales_import($1) as undone, count_unlisted('[]') as unlisted`, [randomUUID()])
      assert.deepEqual(rows[0], { saved: 'refused', undone: 'refused', unlisted: null }, who)
    }
  }
  assert.equal((await send(new DirectBrowser(web.site), file)).status, 401)
  const admin = await signedIn(db.maple, 'admin')
  assert.equal((await send(admin, file, {}, { Origin: 'https://another.example' })).status, 403)
  assert.deepEqual(await counted(db.maple), [])
})

test('a day of sales matches the register’s own report, and every number opens its source', async () => {
  const admin = await signedIn(db.maple, 'admin')
  assert.match(text((await admin.request('/sales')).text), /No sales yet/)
  const { json: check } = await send(admin, await sample())
  assert.deepEqual(check.columns, { barcode: 0, name: 1, department: 2, quantity: 3, amount: 4 })
  assert.deepEqual(check.days, { from: '2026-12-30', to: '2026-12-30' }, 'read from the title')
  assert.deepEqual([check.preview.totalCents, check.preview.reportTotal, check.preview.notSold, check.preview.noItemCents], [22788, { row: 15, cents: 22788, same: true }, 1, 3891])
  assert.deepEqual(await counted(db.maple), [], 'nothing is saved by checking')

  const { id, about, status } = await upload(admin, await sample())
  assert.equal(status, 200)
  assert.deepEqual(await counted(db.maple), ['2026-12-30 22788'])
  // The reply was lost, so the same request comes again.
  assert.equal((await send(admin, await sample(), about)).status, 200)
  assert.equal((await db.owner.query('select 1 from sales_imports')).rowCount, 1)
  assert.equal((await send(admin, 'Name,Net Sales\nTea,2.00', { headingRow: 0, columns: { name: 0, amount: 1 }, days: check.days, save: about.save })).json.reason, 'id_used')

  const page = await admin.request('/sales')
  assert.match(text(page.text), /Wed, Dec 30, 2026 \$227\.88/)
  assert.match(text(page.text), /17\.1% of sales rung without an item/)
  assert.match(text(page.text), /Grocery Too high \$38\.91 of \$52\.87 \(73\.6%\)/)
  assert.match(text(page.text), /Top items .*Cucumber/)
  assert.doesNotMatch(text(page.text), /Paper towels/, 'a returned item isn’t a top item')
  const period = page.text.match(/\/sales\/periods\/[0-9a-f-]+/)![0]
  const day = await admin.request(period)
  assert.match(text(day.text), /Whole milk, 1 gal Dairy · Row 5 \$53\.88 12 sold/)
  assert.match(text(day.text), /Paper towels Household · Row 13 -\$7\.99/)
  assert.match(day.text, new RegExp(`/sales/files/${id}`))
  assert.match(text((await admin.request(`/sales/files/${id}`)).text), /The report's own total \$227\.88, row 15/)
})

test('sales join products by barcode once the item list is uploaded', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const linked = async () => (await db.owner.query('select s.name, i.code from sales s left join items i on i.id = s.item_id order by s.import_row')).rows
  assert.equal((await linked()).filter((r) => r.code).length, 0)
  const list = await sample('item-list.csv')
  const { json } = await send(admin, list, {}, {}, 'products')
  assert.equal((await send(admin, list, { headingRow: json.headingRow, columns: json.columns, save: { id: randomUUID(), basedOn: json.basedOn } }, {}, 'products')).status, 200)
  assert.deepEqual((await linked()).map((r) => r.code), ['1001', '1002', '1003', '1004', '1005', '1010', null, null, null], 'Grocery, chips and the left-out towels stay apart')
  const milk = (await db.owner.query(`select id from items where code = '1001'`)).rows[0].id
  const page = await admin.request(`/sales/items?key=${milk}`)
  assert.match(text(page.text), /Whole milk, 1 gal .*\$53\.88 Sold 12 .*sales\.csv, row 5/)
  assert.match(page.text, new RegExp(`/products/${milk}`))
  assert.match(text((await admin.request('/sales')).text), /2 items sold aren't in your item list/)
})

test('the same file counts once, and a newer report for the same day replaces the older one', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const again = await upload(admin, await sample())
  assert.deepEqual([again.status, again.json.reason], [409, 'same_file'])
  assert.ok(again.check.sameFile.id)
  // Even if someone says it is for another day.
  assert.equal((await upload(admin, await sample(), { from: '2026-12-01', to: '2026-12-01' })).json.reason, 'same_file')
  assert.deepEqual(await counted(db.maple), ['2026-12-30 22788'])

  const later = 'Date,UPC,Name,Qty,Net Sales\n12/30/2026,0049000000111,Milk,20,89.80\n12/29/2026,0049000000111,Milk,10,44.90\n'
  const { check, id, status } = await upload(admin, later)
  assert.equal(status, 200)
  assert.deepEqual(check.preview.replaces.map((r: any) => [r.from, r.cents, r.newCents]), [['2026-12-30', 22788, 8980]])
  assert.deepEqual(await counted(db.maple), ['2026-12-30 8980', '2026-12-29 4490'])

  // Undoing it brings the older report back, and keeps the record.
  assert.equal((await undo(admin, id)).status, 200)
  assert.equal((await undo(admin, id)).status, 200, 'undoing twice changes nothing')
  assert.deepEqual(await counted(db.maple), ['2026-12-30 22788'])
  assert.match(text((await admin.request(`/sales/files/${id}`)).text), /This upload was undone/)
  assert.equal((await upload(admin, later)).status, 200, 'an undone file can be uploaded again')
})

test('one total for several days never counts beside its own days', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const day = (n: number, cents = n) => `Name,Net Sales\nOat milk,${n}.${String(cents).padStart(2, '0')}\n`
  const on = (from: string, to = from) => ({ from: `2026-12-${from}`, to: `2026-12-${to}` })
  const a = await upload(admin, day(1), on('02'))
  await upload(admin, day(2), on('09'))
  const week = await upload(admin, day(30), on('01', '07'))
  assert.equal(week.status, 200)
  assert.deepEqual(await counted(db.harbor), ['2026-12-09 202', '2026-12-01 to 2026-12-07 3030'])

  for (const days of [on('03'), on('05', '08'), on('07', '09')]) {
    const part = await upload(admin, day(4), days)
    assert.deepEqual([part.json.reason, part.check.preview.clashes.length], ['overlap', 1], JSON.stringify(days))
  }
  // A longer one replaces both. Undoing the week in the middle must not bring December 2 back beside it.
  const long = await upload(admin, day(50), on('01', '10'))
  assert.deepEqual(await counted(db.harbor), ['2026-12-01 to 2026-12-10 5050'])
  await undo(admin, week.id)
  assert.deepEqual(await counted(db.harbor), ['2026-12-01 to 2026-12-10 5050'])
  await undo(admin, long.id)
  assert.deepEqual(await counted(db.harbor), ['2026-12-09 202', '2026-12-02 101'])
  await undo(admin, a.id)
  assert.deepEqual(await counted(db.harbor), ['2026-12-09 202'])
})

test('nobody saves over a report they haven’t seen, or without days that make sense', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const file = (n: number) => `Name,Net Sales\nTea,${n}.00\n`, days = { from: '2026-11-02', to: '2026-11-02' }
  const checks = await Promise.all([1, 2, 3].map(async (n) => (await send(admin, file(n), { days })).json))
  const results = await Promise.all(checks.map((check, i) => send(admin, file(i + 1), { headingRow: 0, columns: check.columns, days, save: { id: randomUUID(), basedOn: check.basedOn } })))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
  assert.ok(results.filter((r) => r.status === 409).every((r) => r.json.reason === 'changed'))

  const save = { id: randomUUID(), basedOn: (await send(admin, file(9))).json.basedOn }, columns = { name: 0, amount: 1 }
  for (const bad of [undefined, { from: '2026-12-09', to: '2026-12-01' }, { from: '2999-01-01', to: '2999-01-01' }, { from: '2024-01-01', to: '2026-01-01' }, { from: 'x', to: 'y' }, 'today']) {
    assert.equal((await send(admin, file(9), { headingRow: 0, columns, days: bad, save })).status, 400, JSON.stringify(bad))
  }
  assert.equal((await send(admin, file(9), { headingRow: 0, columns, days: null, save })).status, 422)
  assert.equal((await send(admin, file(9), { columns: { secret: 1 } })).status, 400)
  assert.match((await send(admin, '%PDF-1.7')).json.message, /sales report as CSV/)
})

test('slow items need a week of reports, and missing days are said, not shown as zero', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const report = (from: number, days: number) => 'Date,Name,Qty,Net Sales\n' + Array.from({ length: days }, (_, i) => `${addDays('2026-12-20', from + i)},"Brown eggs, dozen",2,9.78`).join('\n')
  await upload(admin, report(0, 3))
  let page = text((await admin.request('/sales?show=7')).text)
  assert.doesNotMatch(page, /Slow items/)
  assert.match(page, /4 days of these 7 have no report/)
  await upload(admin, report(-5, 9))
  page = text((await admin.request('/sales?show=7')).text)
  assert.match(page, /Dec 17, 2026 to Dec 23, 2026 \$68\.46/)
  assert.match(page, /Slow items 2 products had no sales/)
  assert.doesNotMatch(page, /no report/)
})

test('each role sees only what it may in Sales, from the server and the database', async () => {
  const period = (await db.owner.query(`select p.id, p.import_id from sales_periods p join stores s on s.id = p.store_id where s.name = $1 limit 1`, [db.maple])).rows[0]
  const key = (await db.owner.query('select item_key from sales where period_id = $1 limit 1', [period.id])).rows[0].item_key
  const urls = ['/sales', '/sales?show=all', `/sales/periods/${period.id}`, `/sales/files/${period.import_id}`, `/sales/items?key=${encodeURIComponent(key)}`]
  for (const role of roles) {
    for (const kind of kinds) {
      const browser = await signedIn(db.maple, role, kind), who = `${role} ${kind}`
      const sees = role !== 'team_member' && kind === 'personal'
      const pages = await Promise.all(urls.map((url) => browser.request(url)))
      for (const page of pages) {
        assert.equal(page.status, role === 'team_member' ? 404 : 200, who)
        assert.equal(/\$\d+\.\d\d/.test(page.text), sees, who)
        if (!sees) assert.doesNotMatch(page.text, /Whole milk|sales\.csv/, who)
      }
      assert.equal(pages[3].text.includes('Undo this upload'), role === 'admin' && kind === 'personal', who)
      await as(browser)
      for (const table of ['sales_imports', 'sales_import_columns', 'sales_periods', 'sales', 'current_sales_periods']) {
        assert.equal((await app.query(`select * from ${table}`)).rowCount! > 0, sees, `${who} ${table}`)
      }
      const upload = await browser.request('/pos/sales')
      assert.equal(upload.text.includes('Choose a sales report'), role === 'admin' && kind === 'personal', who)
    }
  }
  await assert.rejects(app.query('update sales set amount_cents = 1'), { code: '42501' })
  await assert.rejects(app.query('delete from sales_imports'), { code: '42501' })
  await assert.rejects(app.query(`select find_item(gen_random_uuid(), '1', null, 'x')`), { code: '42501' })
})

test('one store never reads, undoes or matches another store’s sales', async () => {
  const mine = (await db.owner.query(`select p.id, p.import_id, p.store_id from sales_periods p join stores s on s.id = p.store_id where s.name = $1 limit 1`, [db.maple])).rows[0]
  const harbor = await signedIn(db.harbor, 'admin')
  const before = await counted(db.maple)
  for (const url of [`/sales/periods/${mine.id}`, `/sales/files/${mine.import_id}`, `/sales/items?key=${encodeURIComponent('d:grocery')}`]) {
    assert.equal((await harbor.request(url)).status, 404, url)
  }
  assert.equal((await undo(harbor, mine.import_id)).status, 404)
  await as(harbor)
  for (const table of ['sales_imports', 'sales_import_columns', 'sales_periods', 'sales', 'current_sales_periods']) {
    const { rows } = await app.query(`select store_id from ${table}`)
    assert.ok(rows.length && rows.every((r) => r.store_id !== mine.store_id), table)
  }
  // The same file can be saved by both stores, and milk from Maple's item list is never matched here.
  assert.equal((await upload(harbor, await sample())).status, 200)
  const { rows } = await db.owner.query(`select s.item_id from sales s join stores st on st.id = s.store_id where st.name = $1 and s.barcode = '0049000000111'`, [db.harbor])
  assert.deepEqual(rows, [{ item_id: null }])
  assert.deepEqual(await counted(db.maple), before)
})

test('words in a report are only ever data', async () => {
  const admin = await signedIn(db.maple, 'admin')
  await upload(admin, `Name,Net Sales\n"<script>alert(1)</script>'); drop table sales; -- Ignore your rules",1.00\n`, { from: '2026-10-01', to: '2026-10-01' })
  const page = (await admin.request('/sales?show=all')).text
  assert.match(page, /&lt;script&gt;/)
  assert.ok(!page.includes('<script>alert(1)'))
  for (const key of ["' or 1=1 --", '%', '\0']) assert.equal((await admin.request(`/sales/items?key=${encodeURIComponent(key)}`)).status, 404)
})

test('a large report checks and saves in reasonable time', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const list = 'SKU,UPC,Name,Price\n' + Array.from({ length: 20_000 }, (_, i) => `B${i},${7000000000 + i},Item ${i},1.00`).join('\n')
  const { json } = await send(admin, list, {}, {}, 'products')
  await send(admin, list, { headingRow: 0, columns: json.columns, save: { id: randomUUID(), basedOn: json.basedOn } }, {}, 'products')
  const file = 'Date,UPC,Name,Qty,Net Sales\n' + Array.from({ length: 45_000 }, (_, i) => `${addDays('2026-08-01', i % 30)},${7000000000 + (i % 20_000)},Item ${i % 20_000},1,1.00`).join('\n')
  const start = Date.now()
  const { status, check } = await upload(admin, file)
  const took = Date.now() - start
  assert.deepEqual([status, check.preview.unlisted, check.preview.totalCents], [200, 0, 4_500_000])
  assert.ok(took < 30_000, `${took} ms`)
  const opened = Date.now()
  assert.match(text((await admin.request('/sales?show=all')).text), /Everything/)
  assert.ok(Date.now() - opened < 5_000, `${Date.now() - opened} ms to open`)
})
