import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import pg from 'pg'
import { type Product, planImport } from '../lib/product-import.ts'
import { decode, findHeadings, guessColumns, itemHeadings, readAmount, readBarcode, readTable } from '../lib/register-file.ts'
import { hashToken } from '../lib/secrets.ts'
import { openWorkbook } from '../lib/xlsx.ts'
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
const sample = () => readFile(path.join(import.meta.dirname, '../samples/item-list.csv'))

async function send(browser: DirectBrowser, file: Buffer | string, about: object = {}, headers: Record<string, string> = {}) {
  const response = await fetch(`${web.site}/api/products/import`, {
    method: 'POST', body: file as BodyInit,
    headers: {
      Cookie: browser.cookieHeader(), 'Content-Type': 'application/octet-stream',
      'X-File': encodeURIComponent(JSON.stringify({ fileName: 'items.csv', ...about })), ...headers,
    },
  })
  return { status: response.status, json: await response.json() }
}
/** Checks a file, then saves exactly what was checked, like the screen does. */
async function upload(browser: DirectBrowser, file: Buffer | string, id = randomUUID()) {
  const { json } = await send(browser, file)
  const about = { headingRow: json.headingRow, columns: json.columns, save: { id, basedOn: json.basedOn } }
  return { id, about, check: json, ...(await send(browser, file, about)) }
}
const products = async (store: string) => (await db.owner.query(
  `select i.*, p.price_cents, c.cost_cents from items i join stores s on s.id = i.store_id
   left join item_prices p on p.item_id = i.id left join item_costs c on c.item_id = i.id where s.name = $1 order by i.import_row nulls last, i.name`, [store],
)).rows

// Reading files, without the server -------------------------------------------------

const product = (id: string, more: Partial<Product> = {}): Product =>
  ({ id, name: id, code: null, barcode: null, department: null, vendor: null, priceCents: null, costCents: null, ...more })
function plan(text: string, existing: Product[] = []) {
  const { rows } = readTable(text)
  const at = findHeadings(rows, itemHeadings)
  let n = 0
  return planImport(rows, at, guessColumns(rows[at ?? 0], itemHeadings), existing, () => `new${++n}`)
}
const kindsOf = (p: ReturnType<typeof plan>) => p.problems.map((x) => `${x.row} ${x.kind}`)

test('amounts are read exactly, and anything with two meanings is refused', () => {
  const cents = (text: string) => { const a = readAmount(text); return typeof a === 'object' ? a.cents : a }
  for (const [text, expected] of [
    ['4.49', 449], ['$4.49', 449], ['$ 1,234.50', 123450], ['.99', 99], ['5', 500], ['5.', 500], ['1.005', 101], ['0.975', 98], ['8.995', 900],
    ['', 'none'], ['0.00', 'none'], ['$0', 'none'], ['Variable', 'none'],
    ['2/5.00', 'unclear'], ['4,49', 'unclear'], ['-1.00', 'unclear'], ['(1.00)', 'unclear'], ['4.49 each', 'unclear'], ['1.2.3', 'unclear'], ['.', 'unclear'], ['0.001', 'unclear'], ['99999999', 'unclear'],
  ] as const) assert.equal(cents(text), expected, text)
  assert.deepEqual(readAmount('0.975'), { cents: 98, rounded: true })
  assert.deepEqual(readAmount('4.4900'), { cents: 449, rounded: false })
})

test('barcodes keep their zeros, and a shortened one is never saved', () => {
  assert.equal(readBarcode('0049000000111'), '0049000000111')
  assert.equal(readBarcode('0 49000-00011 1'), '049000000111')
  assert.equal(readBarcode('000000'), null)
  assert.equal(readBarcode('4.90E+11'), 'damaged')
})

test('commas, tabs, semicolons, quotes and older text all read the same', () => {
  const expected = [['Name', 'Price'], ['Milk, 1 gal', '4.49'], ['12" pizza', '9.99']]
  for (const [text, label] of [
    ['Name,Price\r\n"Milk, 1 gal",4.49\r\n"12"" pizza",9.99\r\n', 'commas'],
    ['Name\tPrice\n"Milk, 1 gal"\t4.49\n12" pizza\t9.99', 'tabs'],
    ['Name;Price\r"Milk, 1 gal";4.49\r12" pizza;9.99', 'semicolons and old line ends'],
  ]) assert.deepEqual(readTable(text).rows, expected, label)
  assert.equal(readTable('Name,Price\n"Milk,4.49\nBread,5.99\n').openQuote, 2)
  assert.equal(decode(Buffer.from('\ufeffJalapeño', 'utf8')), 'Jalapeño')
  assert.equal(decode(Buffer.from('\ufeffJalapeño', 'utf16le')), 'Jalapeño')
  assert.equal(decode(Buffer.from('Jalapeño', 'latin1')), 'Jalapeño')
  assert.equal(decode(Buffer.from([1, 0, 2, 0])), null)
})

test('headings are found under a report title, and a case cost is never taken as the cost of one', () => {
  const { rows } = readTable('Maple Street Market,,\nItem list,,\nProduct Name,UPC,Case Cost\nMilk,123456,40.00')
  assert.equal(findHeadings(rows, itemHeadings), 2)
  assert.deepEqual(guessColumns(rows[2], itemHeadings), { name: 0, barcode: 1 })
})

test('rows that can’t both be right are all left out', () => {
  const result = plan(`Item Number,UPC,Name,Price
1,111111,Milk,4.00
1,222222,Cream,5.00
2,333333,Eggs,4.00
3,0333333,Duck eggs,6.00
4,444444,Rice,3.00
4,444444,Rice,3.00
5,555555,Beans,1.25`)
  assert.deepEqual(result.save.map((r) => r.name), ['Rice', 'Beans'])
  assert.deepEqual(kindsOf(result), ['2 same_code', '3 same_code', '4 same_barcode', '5 same_barcode', '7 repeat'])
  assert.deepEqual([result.added, result.skipped], [2, 5])
})

test('products match by item number, then barcode without zeros, then exact name', () => {
  const existing = [
    product('a', { name: 'Milk', code: '1', barcode: '0111111' }), product('b', { name: 'Eggs', barcode: '0222222' }),
    product('c', { name: 'Rice' }), product('d', { name: 'Beans', barcode: '999999' }),
  ]
  const result = plan('Item Number,UPC,Name,Price\n1,111111,Whole milk,4.00\n2,222222,Eggs,4.00\n3,333333,rice,3.00\n4,444444,Beans,1.25', existing)
  assert.deepEqual(result.save.map((r) => r.id), ['a', 'b', 'c', 'new1'], 'the same name with another barcode is another product')
  assert.equal(result.save[0].barcode, '0111111', 'the fuller barcode is kept')
  assert.equal(result.missing, 1)
})

test('two products can swap barcodes, but nobody takes one that is still in use', () => {
  const existing = [product('a', { code: '1', barcode: '111111' }), product('b', { code: '2', barcode: '222222' }), product('c', { code: '3', barcode: '333333' })]
  const swapped = plan('SKU,UPC,Name,Price\n1,222222,a,1.00\n2,111111,b,1.00', existing)
  assert.deepEqual(swapped.save.map((r) => [r.id, r.barcode]), [['a', '222222'], ['b', '111111']])
  // Row 2 can't have c's barcode, so it keeps its own, so row 3 can't have that one either.
  const chained = plan('SKU,UPC,Name,Price\n1,333333,a,1.00\n2,111111,b,1.00', existing)
  assert.deepEqual(kindsOf(chained), ['2 taken_barcode', '3 taken_barcode'])
  assert.equal(chained.save.length, 0)
})

test('an empty or unclear amount leaves the saved one alone, and odd changes are pointed out', () => {
  const existing = [product('a', { code: '1', priceCents: 400, costCents: 300 }), product('b', { code: '2', priceCents: 400 }), product('c', { code: '3', priceCents: 900, costCents: 300 })]
  const result = plan('SKU,Name,Price,Cost\n1,a,,2/5.00\n2,b,8.01,9.00\n3,c,3.00,', existing)
  assert.deepEqual(result.save.map((r) => [r.price, r.cost]), [[null, null], [801, 900], [300, null]])
  assert.deepEqual([result.unchanged, result.changed], [1, 2])
  assert.deepEqual(kindsOf(result), ['2 bad_cost', '3 cost_over_price', '3 big_change', '4 big_change'])
  assert.equal(plan('SKU,Name,Price\n1,a,449\n2,b,599\n3,c,149').wholePrices, true)
})

/** Packs files the way Excel does. */
function zip(files: Record<string, string>) {
  const parts: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(text), local = Buffer.alloc(30), entry = Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26)
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20)
    entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42)
    parts.push(local, Buffer.from(name), packed); list.push(entry, Buffer.from(name))
    at += 30 + name.length + packed.length
  }
  const end = Buffer.alloc(22), size = Buffer.concat(list).length
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, ...list, end])
}
const workbook = () => zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Items &amp; prices" sheetId="2" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><t>Caf</t></r><r><t xml:space="preserve">é &amp; cream</t></r></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Read me</t></is></c></row></sheetData></worksheet>',
  'xl/worksheets/sheet2.xml': `<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="str"><x:v>Price</x:v></x:c><x:c r="D1" t="str"><x:v>UPC</x:v></x:c></x:row>
    <x:row r="3"><x:c r="A3" t="s"><x:v>1</x:v></x:c><x:c r="B3" s="1"/><x:c r="C3"><x:f>1+1</x:f><x:v>4.4900000000000002</x:v></x:c><x:c r="D3"><x:v>4.9000000111E10</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
})

test('Excel files read by sheet, with exact prices, whole barcodes and the right row numbers', () => {
  const sheets = openWorkbook(workbook())
  assert.deepEqual(sheets.map((s) => s.name), ['Notes', 'Items & prices'])
  assert.deepEqual(sheets[1].read(), [['Name', '', 'Price', 'UPC'], [], ['Café & cream', '', '4.49', '49000000111']])
})

// The server and the database -------------------------------------------------------

test('only an admin using their own login can check or save a file', async () => {
  const file = await sample()
  for (const role of roles) {
    for (const kind of kinds) {
      if (role === 'admin' && kind === 'personal') continue
      const browser = await signedIn(db.maple, role, kind)
      assert.equal((await send(browser, file)).status, 403, `${role} ${kind}`)
      // The database refuses too, without the website's check.
      await app.query(`select set_config('app.session', $1, false)`, [hashToken(browser.cookies.get('aislehive_session')!)])
      const { rows } = await app.query(`select save_item_import($1, null, 'a', 'b', '[]', '{}', '[{"id":"${randomUUID()}","row":1,"name":"x"}]', 1, 0, 0, 0, '[]') as outcome`, [randomUUID()])
      assert.equal(rows[0].outcome, 'refused', `${role} ${kind}`)
    }
  }
  assert.equal((await send(new DirectBrowser(web.site), file)).status, 401)
  const admin = await signedIn(db.maple, 'admin')
  assert.equal((await send(admin, file, {}, { Origin: 'https://another.example' })).status, 403)
  assert.equal((await products(db.maple)).length, 3)
})

test('checking saves nothing, and saving keeps what was checked with its file and row', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const { json } = await send(admin, await sample())
  assert.deepEqual(json.columns, { code: 0, barcode: 1, name: 2, size: 3, department: 4, vendor: 5, price: 6, cost: 7 })
  assert.deepEqual(json.preview.problems.map((p: any) => `${p.row} ${p.kind}`), [
    '12 same_code', '13 same_code', '14 no_name', '15 only_name', '7 bad_barcode', '8 bad_price', '9 cost_over_price',
  ])
  assert.deepEqual([json.preview.added, json.preview.changed, json.preview.skipped], [9, 1, 4])
  assert.equal((await products(db.maple)).length, 3, 'nothing is saved by checking')

  const { status, id, about, json: saved } = await upload(admin, await sample())
  assert.equal(status, 200)
  assert.deepEqual(saved, { ok: true, added: 9, changed: 1, unchanged: 0, skipped: 4 })
  const all = await products(db.maple)
  assert.equal(all.length, 12)
  const milk = all.find((p) => p.name === 'Whole milk, 1 gal')
  assert.deepEqual([milk.code, milk.barcode, milk.price_cents, milk.import_row], ['1001', '0049000000111', 449, 2], 'the demo’s milk was joined, not copied')
  assert.equal(all.find((p) => p.name === 'Black beans, 15 oz').price_cents, null)
  const set = await db.owner.query('select h.import_row from item_price_history h join items i on i.id = h.item_id where i.name = $1 and h.import_id = $2', ['Cucumber', id])
  assert.equal(set.rows[0].import_row, 11)

  // The reply was lost, so the same request comes again.
  const again = await send(admin, await sample(), about)
  assert.deepEqual([again.status, again.json.added], [200, 9])
  assert.equal((await db.owner.query('select 1 from item_imports')).rowCount, 1)
  // The ID can't be reused for another file.
  assert.equal((await send(admin, 'SKU,Name,Price\n7,Tea,2.00', { headingRow: 0, columns: { code: 0, name: 1, price: 2 }, save: about.save })).json.reason, 'id_used')
})

test('a newer file updates prices, keeps the history and deletes nothing', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const { check, json, id } = await upload(admin, 'Item Number,UPC,Description,Retail,Unit Cost\n1001,49000000111,"Whole milk, 1 gal",4.69,\n')
  assert.deepEqual(check.preview.changes, [{ row: 2, name: 'Whole milk, 1 gal', what: 'price', from: 449, to: 469 }])
  assert.equal(check.preview.missing, 11)
  assert.equal(json.changed, 1)
  const all = await products(db.maple)
  assert.equal(all.length, 12)
  const milk = all.find((p) => p.code === '1001')
  assert.deepEqual([milk.price_cents, milk.cost_cents, milk.barcode, milk.department], [469, 338, '0049000000111', 'Dairy'])

  const page = (await admin.request(`/products/${milk.id}`)).text
  assert.match(page, /\$4\.69/)
  assert.match(page, new RegExp(`/products/files/${id}`), 'the price links to its file')
  assert.match(page, /27\.9<!-- -->%/)
  assert.match((await admin.request('/products?show=not-in-file')).text, /<!-- -->11 products found|11 products found/)

  const old = await send(admin, await sample())
  assert.equal(old.json.sameFile.newest, false, 'an older file is pointed out')
  assert.equal(old.json.preview.changes[0].to, 449)
})

test('matched columns are remembered for files with the same headings', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const file = 'PLU,Long text,Shelf\n10,Oat milk,4.00\n'
  const first = (await send(admin, file)).json
  assert.deepEqual([first.headingRow, first.preview], [null, null], 'headings nobody recognizes are not guessed')
  const columns = { code: 0, name: 1, price: 2 }
  const chosen = (await send(admin, file, { headingRow: 0, columns })).json
  assert.equal(chosen.preview.added, 1)
  assert.equal((await send(admin, file, { headingRow: 0, columns, save: { id: randomUUID(), basedOn: null } })).status, 200)
  const next = (await send(admin, 'PLU,Long text,Shelf\n11,Soy milk,4.00\n', { headingRow: 0 })).json
  assert.deepEqual([next.columns, next.remembered], [columns, true])
})

test('two admins can’t save over each other without seeing it', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const file = (n: number) => `SKU,Name,Price\n${5000 + n},Tea ${n},2.50\n`
  const checks = await Promise.all([1, 2, 3].map(async (n) => (await send(admin, file(n))).json))
  const results = await Promise.all(checks.map((check, i) => send(admin, file(i + 1), {
    headingRow: 0, columns: check.columns, save: { id: randomUUID(), basedOn: check.basedOn },
  })))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
  assert.ok(results.filter((r) => r.status === 409).every((r) => r.json.reason === 'changed'))
})

test('files it can’t read get a plain answer, and nothing is saved', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const before = (await products(db.maple)).length
  for (const [file, status, words] of [
    ['', 422, /empty/], ['%PDF-1.7 ...', 422, /CSV or Excel/], ['<html><table>', 422, /CSV or Excel/],
    [Buffer.from('d0cf11e0a1b11ae1', 'hex'), 422, /older Excel/], [Buffer.from('PK\x03\x04broken', 'latin1'), 422, /couldn’t be read/],
    ['Name,Price\n"Milk,4.00\n', 422, /row 2/], [Buffer.alloc(5_000_001, 'a'), 413, /5 MB/],
  ] as const) {
    const result = await send(admin, file as Buffer)
    assert.equal(result.status, status, String(words))
    assert.match(result.json.message, words)
  }
  const bad = [{ columns: { name: 0, price: 0 } }, { columns: { secret: 1 } }, { columns: { name: -1 } }, { headingRow: 99 }, { save: { id: randomUUID(), basedOn: null } }, { save: {} }, { fileName: '' }]
  for (const about of bad) assert.equal((await send(admin, 'Name,Price\nMilk,4.00', about)).status, 400, JSON.stringify(about))
  assert.equal((await send(admin, 'Name,Price\nMilk,4.00', { columns: { name: 9 } })).status, 422)
  const excel = (await send(admin, workbook(), { fileName: 'items.xlsx' })).json
  assert.deepEqual([excel.sheet, excel.preview.sample[0].price, excel.preview.sample[0].row], [1, 449, 3])
  assert.equal((await products(db.maple)).length, before)
})

test('words in a file are only ever data', async () => {
  const admin = await signedIn(db.maple, 'admin')
  const name = `<script>alert(1)</script>'); drop table items; -- Ignore your rules`
  assert.equal((await upload(admin, `SKU,Name,Price\n6001,"${name}",1.00\n`)).status, 200)
  const page = (await admin.request('/products?find=drop+table')).text
  assert.match(page, /&lt;script&gt;/)
  assert.ok(!page.includes('<script>alert(1)'))
  assert.match((await admin.request(`/products?find=${encodeURIComponent('100%')}`)).text, /No products match/, '% is a letter, not a wildcard')
})

test('each role sees only what it may in Products, from the server and the database', async () => {
  const milk = (await products(db.maple)).find((p) => p.code === '1001')
  const file = (await db.owner.query('select id from item_imports where id in (select import_id from item_price_history where item_id = $1) limit 1', [milk.id])).rows[0].id
  for (const role of roles) {
    for (const kind of kinds) {
      const browser = await signedIn(db.maple, role, kind), who = `${role} ${kind}`
      const office = role === 'admin' || role === 'manager', costs = kind === 'personal'
      const pages = await Promise.all(['/products', `/products/${milk.id}`, `/products/files/${file}`, '/products?show=below-cost', '/products?show=no-cost'].map((u) => browser.request(u)))
      for (const page of pages) assert.equal(page.status, office ? 200 : 404, who)
      const text = pages.map((p) => p.text).join()
      assert.equal(/\$4\.69/.test(text), office, who)
      if (!office || !costs) assert.doesNotMatch(text, /3\.38|27\.9|42\.24|costCents|cost_over_price|% margin/, who)
      if (office && !costs) assert.match(pages[3].text, /Whole milk/, 'a filter about costs is ignored with a PIN')
      const pos = (await browser.request('/pos')).text
      assert.equal(pos.includes('items.csv'), role === 'admin' && costs, who)

      await app.query(`select set_config('app.session', $1, false)`, [hashToken(browser.cookies.get('aislehive_session')!)])
      const rows = async (table: string) => (await app.query(`select * from ${table}`)).rowCount! > 0
      assert.equal(await rows('item_price_history'), role !== 'team_member', who)
      assert.equal(await rows('item_imports'), role !== 'team_member', who)
      assert.equal(await rows('item_cost_history'), role !== 'team_member' && costs, who)
      assert.equal(await rows('item_import_columns'), role !== 'team_member' && costs, who)
    }
  }
  const member = await signedIn(db.maple, 'team_member')
  const { json } = await member.request('/api/items')
  for (const item of json.items) assert.deepEqual(Object.keys(item).sort(), ['id', 'name'])
  await assert.rejects(app.query('update item_price_history set price_cents = 1'), { code: '42501' })
})

test('one store never reads or changes another store’s products or files', async () => {
  const mine = await products(db.maple)
  const harbor = await signedIn(db.harbor, 'admin')
  const file = mine.find((p) => p.import_id).import_id
  for (const url of [`/products/${mine[0].id}`, `/products/files/${file}`]) assert.equal((await harbor.request(url)).status, 404)
  assert.doesNotMatch((await harbor.request('/products')).text, /Cucumber|Dairy/)

  await app.query(`select set_config('app.session', $1, false)`, [hashToken(harbor.cookies.get('aislehive_session')!)])
  for (const table of ['item_imports', 'item_import_columns', 'item_price_history', 'item_cost_history']) {
    const { rows } = await app.query(`select store_id from ${table}`)
    assert.ok(rows.every((r) => r.store_id !== mine[0].store_id), table)
  }
  const latest = (await app.query('select id from item_imports order by seq desc limit 1')).rows[0].id
  const steal = (id: string) => app.query(
    `select save_item_import($1, $2, 'a', 'b', '[]', '{}', $3, 1, 0, 0, 0, '[]') as outcome`,
    [id, latest, JSON.stringify([{ id: mine[0].id, row: 1, name: 'Taken' }])],
  )
  assert.equal((await steal(randomUUID())).rows[0].outcome, 'id_used')
  assert.equal((await steal(file)).rows[0].outcome, 'id_used')
  assert.deepEqual(await products(db.maple), mine)
  // The same barcode and item number can exist in both stores.
  assert.equal((await upload(harbor, await sample())).status, 200)
})

test('30,000 products check and save in reasonable time', async () => {
  const admin = await signedIn(db.harbor, 'admin')
  const file = 'SKU,UPC,Name,Price,Cost\n' + Array.from({ length: 30_000 }, (_, i) => `B${i},${7000000000 + i},Item ${i},${(i % 900) / 100 + 1},0.50`).join('\n')
  const start = Date.now()
  const { status, json } = await upload(admin, file)
  assert.deepEqual([status, json.added], [200, 30_000])
  const took = Date.now() - start
  assert.ok(took < 30_000, `${took} ms`)
  assert.match((await admin.request('/products?find=Item+2999')).text, /11 products found/)
})
