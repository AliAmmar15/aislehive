import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { after, test } from 'node:test'
import type { Page } from 'playwright-core'
import { addDays } from '../lib/days.ts'
import type { NewEvent } from '../lib/deliveries.ts'
import type { Role } from '../scripts/database.ts'
import { DirectBrowser, photoEntry, Uploader } from './direct-browser.ts'
import { db, ownLogin, phone, pin, shot, skip, web } from './phone.ts'

const roles = ['admin', 'manager', 'accounting', 'team_member'] as const
const invoice = await readFile(path.join(import.meta.dirname, '../samples/invoice-20-lines.jpg'))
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
const home = async (store: string, role: Role, kind: 'personal' | 'pin' = 'personal') => {
  const { status, text } = await (await signedIn(store, role, kind)).request('/')
  assert.equal(status, 200)
  return text.replace(/<!--.*?-->/g, '')
}
type Spec = { name: string; billed: number; received: number | null; unit?: 'case' | 'single' }
async function deliver(store: string, vendor: string, specs: Spec[], { finish = true, page = true } = {}) {
  const device = new Uploader(await signedIn(store, 'team_member'))
  assert.equal(await device.getPass(), 200)
  const id = randomUUID(), lines = specs.map(() => randomUUID()), photo = photoEntry(id, invoice)
  const add = async (event: NewEvent) => assert.equal((await device.add(id, event)).status, 200)
  await add({ kind: 'start', data: { vendorId: randomUUID(), vendor } })
  if (page) await add({ kind: 'page', data: { photoId: photo.id, replaces: null } })
  for (const [i, { name, billed, received }] of specs.entries()) {
    await add({ kind: 'line', data: { lineId: lines[i], name, billed, unit: 'case' } })
    if (received !== null) await add({ kind: 'count', data: { lineId: lines[i], received, settles: false } })
  }
  if (finish) await add({ kind: 'finish', data: {} })
  if (page) assert.equal((await device.send(photo)).status, 200)
  return { id, lines, add, photo: photo.id }
}
const credits = async (store: string, url = '', body?: object, role: Role = 'manager') => {
  const { status, json, text } = await (await signedIn(store, role)).request(`/api/credits${url}`, body ? 'POST' : 'GET', body)
  assert.equal(status, 200, text)
  return json
}
async function claimed(store: string, vendor: string, steps: string[], [name, billed, received]: [string, number, number], unitCostCents: number) {
  const d = await deliver(store, vendor, [{ name, billed, received }])
  const { claim } = await credits(store, '/claims', { deliveryId: d.id, lineId: d.lines[0], type: 'short', quantity: billed - received, unitCostCents })
  for (const action of steps) await credits(store, `/claims/${claim}/step`, { action })
  return { ...d, claim: claim as string }
}
async function sales(store: string, csv: string) {
  const browser = await signedIn(store, 'admin')
  const send = async (about: object) => {
    const response = await fetch(`${web.site}/api/sales/import`, {
      method: 'POST', body: csv,
      headers: { Cookie: browser.cookieHeader(), 'Content-Type': 'application/octet-stream', 'X-File': encodeURIComponent(JSON.stringify({ fileName: 'sales.csv', ...about })) },
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const { headingRow, columns, days, basedOn } = await send({})
  await send({ headingRow, columns, days, save: { id: randomUUID(), basedOn } })
}
const today = new Date().toLocaleDateString('en-CA')
const week = (amounts: (number | null)[]) => 'Date,Description,Net Sales\n' + amounts
  .flatMap((amount, i) => (amount === null ? [] : [`${addDays(today, i - amounts.length + 1)},Whole milk,${amount}`])).join('\n')
/** What the line at the top says, and how many things really are on the screen. */
async function counted(page: Page) {
  const words = ['All', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']
  const first = (await page.locator('.heading p').innerText()).split(' ')[0]
  const said = first === 'No' ? 0 : words.indexOf(first)
  const shown = await page.locator('#today .pine-card, #today .needs > *, #today .approval-said ~ .list > li').count()
  return { said, shown }
}
const whole = async (page: Page, name: string) => {
  if (process.env.SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SCREENSHOTS, `${name}.png`), fullPage: true })
}
/** Says what was found, without printing the whole page. */
const has = (text: string, what: RegExp, why = '') => assert.ok(what.test(text), `${why} is missing ${what}`)
const hasNot = (text: string, what: RegExp, why = '') => assert.equal(text.match(what)?.[0], undefined, why)
const status = async (id: string) => (await db.owner.query('select status from claims where id = $1', [id])).rows[0].status
const ready = (page: Page) => page.locator('#today').waitFor()

test('a new store sees no made-up numbers, and what to do first', { skip }, async () => {
  const admin = await home(db.maple, 'admin')
  has(admin, /All clear, Rosa\./)
  has(admin, /No sales yet.*Upload a sales report/s)
  has(admin, /Nothing has been claimed yet/)
  hasNot(admin, /Handled for you|Open deliveries/)
  hasNot(await home(db.maple, 'manager'), /Upload a sales report/)
  has(await home(db.maple, 'team_member'), /No delivery is waiting to be counted.*Start a delivery/s)
})

test('the owner sees what needs them, opens every proof and approves from the Dashboard', { skip }, async () => {
  const bread = await claimed(db.maple, 'Valley Bakery', [], ['Country White Bread', 12, 10], 490)
  const second = await claimed(db.maple, 'Oak Dairy', [], ['Cottage Cheese, 16 oz', 10, 6], 610)
  const old = await claimed(db.maple, 'Harbor Produce', ['approve', 'send'], ['Romaine Lettuce', 8, 5], 620)
  // Claims can't be changed, even by the owner of the database, so the rule is off for a moment.
  await db.owner.query('alter table claims disable trigger user')
  await db.owner.query(`update claims set created_at = now() - interval '20 days' where id = $1`, [old.claim])
  await db.owner.query('alter table claims enable trigger user')
  await deliver(db.maple, 'Metro Dry Goods', [{ name: 'Olive Oil, 17 oz', billed: 5, received: 3 }])
  await deliver(db.maple, 'Sunrise Beverage', [{ name: 'Sparkling Water', billed: 10, received: 10 }, { name: 'Cola', billed: 4, received: null }], { finish: false })
  await sales(db.maple, week([3612, 3985, null, 3724, 4158, 4021, 4280]))

  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'admin')
  await page.getByRole('heading', { name: 'Country White Bread: 2 cases short. $9.80 claim ready.' }).waitFor()
  await page.getByRole('heading', { name: /^Good (morning|afternoon|evening), Rosa\.$/ }).waitFor()
  await page.getByRole('heading', { name: 'Sales today' }).waitFor()
  assert.equal(await page.locator('.panel[aria-label=Sales] .metric').innerText(), '$4,280.00')
  await page.getByText('1 more claim needs approval').waitFor()
  await page.getByText('Harbor Produce still owes $18.60 on a claim more than 14 days old.').waitFor()
  await page.getByText('1 problem on the Metro Dry Goods delivery can be claimed.').waitFor()
  await page.getByText('1 of 2 counted').waitFor()
  assert.deepEqual(await counted(page), { said: 4, shown: 4 })
  const { totals } = await credits(db.maple)
  assert.equal(totals.openCents, 980 + 2440 + 1860)
  assert.match(await page.locator('[aria-label="Open credits"]').innerText(), /\$52\.80 3 open claims[\s\S]*\$0\.00 recovered of \$52\.80 claimed/)
  await whole(page, 'dashboard-390')

  // Every arrow, link and button on the cards opens something real.
  const links = await page.locator('main a[href^="/"]').evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute('href')!))])
  assert.ok(links.length >= 9, links.join())
  for (const link of links) {
    await page.goto(web.site + link)
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.waitForLoadState('networkidle')
    assert.equal(await page.locator('.trouble, [role=alert]:not([id*=next])').count(), 0, link)
    assert.doesNotMatch(await page.locator('main').innerText(), /isn.t here|Not found|Not built/, link)
  }

  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(web.site)
    await ready(page)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${width}`)
    if (width === 1280) await page.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>('.approval-photo img'); return i?.complete && i.naturalWidth > 0 })
    await whole(page, `dashboard-${width}`)
  }

  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByText('Claim #1 is approved. Send it to Valley Bakery, then mark it as sent.').waitFor()
  await page.getByRole('heading', { name: 'Cottage Cheese, 16 oz: 4 cases short. $24.40 claim ready.' }).waitFor()
  await page.getByText('Claim #1 is ready for you to send to Valley Bakery.').waitFor()
  assert.equal(await status(bread.claim), 'approved')
  assert.equal(await status(second.claim), 'draft', 'one tap approves one claim')
  assert.deepEqual(await counted(page), { said: 4, shown: 4 })
  await whole(page, 'dashboard-approved')

  // The server saves it, but the answer never arrives. The page looks again and shows the truth.
  await page.route('**/step', async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByText('No reply from AisleHive').waitFor()
  await page.getByText('2 approved claims are ready for you to send.').waitFor()
  await page.getByRole('button', { name: 'Approve' }).waitFor({ state: 'detached' })
  assert.equal(await status(second.claim), 'approved')
  const history = await db.owner.query(`select 1 from claim_history where kind = 'approved' and claim_id = $1`, [second.claim])
  assert.equal(history.rowCount, 1)
  await context.close()
})

test('without a signal it says so, keeps the cards and comes back by itself', { skip }, async () => {
  const draft = await claimed(db.maple, 'Valley Bakery', [], ['Dinner Rolls', 4, 3], 525)
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'manager')
  await page.getByRole('heading', { name: /Dinner Rolls/ }).waitFor()
  await context.setOffline(true)
  await page.getByText('What you see may be out of date').waitFor()
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByText('this may not be saved').waitFor()
  assert.equal(await status(draft.claim), 'draft')
  await page.getByRole('heading', { name: /Dinner Rolls/ }).waitFor()
  await shot(page, 'dashboard-offline')
  await context.setOffline(false)
  await page.getByText('What you see may be out of date').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByText('is approved').waitFor()
  assert.equal(await status(draft.claim), 'approved')
  await context.close()
})

test('if the records can’t be read it says so, and never shows a zero', { skip }, async () => {
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'admin')
  await ready(page)
  await db.owner.query('revoke select on vendors from aislehive_app')
  try {
    await page.reload()
    await page.getByText('Couldn’t load today’s cards').waitFor()
    assert.doesNotMatch(await page.locator('main').innerText(), /\$|\d/)
    await shot(page, 'dashboard-error')
  } finally {
    await db.owner.query('grant select on vendors to aislehive_app')
  }
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.locator('[aria-label="Open credits"]').waitFor()
  await context.close()
})

test('a manager is never offered a claim over the limit, and an admin is', { skip }, async () => {
  const big = await claimed(db.maple, 'Oak Dairy', [], ['Butter', 20, 10], 5000)
  const admin = await signedIn(db.maple, 'admin')
  const limit = async (limitCents: number | null) => assert.equal((await admin.request('/api/approval-limit', 'POST', { limitCents })).status, 200)
  await limit(2500)
  hasNot(await home(db.maple, 'manager'), /Butter/)
  hasNot(await home(db.maple, 'manager', 'pin'), /Something needs your approval/)
  has(await home(db.maple, 'admin'), /Butter: 10 cases short\. \$500\.00 claim ready/)
  await limit(null)
  has(await home(db.maple, 'manager'), /Butter: 10 cases short/)
  await credits(db.maple, `/claims/${big.claim}/step`, { action: 'cancel', note: 'Made up' })
})

test('each role receives only what it may see, in everything the server sends', { skip }, async () => {
  const draft = await claimed(db.maple, 'Valley Bakery', [], ['Rye Bread', 12, 10], 777)
  const money = /\$[\d,]+\.\d\d|15\.54|1554|4,?280|openCents|amountCents|claimedCents|Rye Bread/
  for (const role of roles) {
    const pinned = await home(db.maple, role, 'pin')
    hasNot(pinned, money, `${role} with a PIN`)
    hasNot(pinned, /claim/i, `${role} with a PIN`)
    hasNot(pinned, /api\/photos|Open credits|Sales today|sales\/periods|sales\/files/, `${role} with a PIN`)
    assert.equal(/Something needs your approval/.test(pinned), role === 'admin' || role === 'manager', role)
  }
  const member = await home(db.maple, 'team_member')
  hasNot(member, money)
  hasNot(member, /claim|cost|profit|margin|approv|Open credits|sales|api\/photos|Handled/i)
  has(member, /Sunrise Beverage.*1 of 2 counted.*Carry on/s)

  const accounting = await home(db.maple, 'accounting')
  has(accounting, /Open credits/)
  has(accounting, /still owes \$18\.60/)
  hasNot(accounting, /Rye Bread|>Approve<|can be claimed|ready for you to send|href="\/deliveries/, 'accounting doesn’t approve or receive')
  for (const role of ['admin', 'manager'] as const) has(await home(db.maple, role), /Rye Bread: 2 cases short\. \$15\.54 claim ready/)
  await credits(db.maple, `/claims/${draft.claim}/step`, { action: 'cancel', note: 'Made up' })

  for (const [role, kind] of [['manager', 'pin'], ['team_member', 'pin'], ['accounting', 'personal']] as const) {
    const { context, page } = await phone(kind === 'pin' ? { store: db.maple } : {})
    await (kind === 'pin' ? pin : ownLogin)(page, db.maple, role)
    await ready(page)
    const { said, shown } = await counted(page)
    assert.equal(said, shown, `${role} ${kind}`)
    await whole(page, `dashboard-${role}-${kind}`)
    await context.close()
  }
})

test('one store never receives anything from another', { skip }, async () => {
  for (const role of roles) {
    const theirs = await home(db.harbor, role)
    hasNot(theirs, /Valley Bakery|Oak Dairy|Harbor Produce|Metro Dry|Sunrise|Maple|52\.80|4,280/, role)
  }
  has(await home(db.harbor, 'admin'), /All clear, Omar\./)
})

test('deliveries that need a manager are named, and agree with the database’s own alerts', { skip }, async () => {
  const late = await deliver(db.harbor, 'Bay Produce', [{ name: 'Limes', billed: 3, received: null }], { finish: false })
  await late.add({ kind: 'page', data: { photoId: randomUUID(), replaces: null } })
  await db.owner.query(`alter table delivery_events disable trigger user`)
  await db.owner.query(`update delivery_events set made_at = now() - interval '2 days' where delivery_id = $1`, [late.id])
  await db.owner.query(`alter table delivery_events enable trigger user`)
  await db.owner.query(`update deliveries set created_at = now() - interval '2 days' where id = $1`, [late.id])
  const found = await deliver(db.harbor, 'Pier Foods', [{ name: 'Rice', billed: 3, received: 3 }])
  await found.add({ kind: 'report', data: { lineId: found.lines[0], note: 'Two bags were open', photoId: null } })
  for (const kind of ['personal', 'pin'] as const) {
    const text = await home(db.harbor, 'manager', kind)
    has(text, /Three things need you today/)
    has(text, /Something was found after the Pier Foods delivery was finished/)
    has(text, /The Bay Produce delivery is missing a photo from more than a day ago/)
    has(text, /The Bay Produce delivery has been open for more than a day/)
    const { alerts } = (await (await signedIn(db.harbor, 'manager', kind)).request('/api/deliveries')).json
    assert.deepEqual(alerts, { held: 0, missingPhotos: 1, unfinished: 1, reports: 1 })
  }
  // A new invoice photo is asked for, and whoever receives deliveries sees it until it is taken.
  const asked = await (await signedIn(db.harbor, 'manager')).request('/api/deliveries/new-photo', 'POST', { deliveryId: found.id, photoId: found.photo, reason: 'Blurry' })
  assert.equal(asked.status, 200, asked.text)
  has(await home(db.harbor, 'team_member'), /The Pier Foods invoice needs a new photo/)
  await found.add({ kind: 'page', data: { photoId: randomUUID(), replaces: found.photo } })
  hasNot(await home(db.harbor, 'team_member'), /needs a new photo/)
})

test('a busy store still sees seven things at most, and the line at the top agrees', { skip }, async () => {
  for (const [vendor, name] of [['Valley Bakery', 'Bagels'], ['Oak Dairy', 'Cream'], ['Metro Dry Goods', 'Flour']]) await claimed(db.maple, vendor, [], [name, 9, 8], 300)
  const changed = await claimed(db.maple, 'Valley Bakery', [], ['Wraps', 9, 8], 300)
  await changed.add({ kind: 'count', data: { lineId: changed.lines[0], received: 9, settles: false } })
  await changed.add({ kind: 'report', data: { lineId: null, note: 'Torn bags', photoId: null } })
  const stuck = await deliver(db.maple, 'Oak Dairy', [{ name: 'Eggs', billed: 3, received: null }], { finish: false })
  await db.owner.query(`update deliveries set created_at = now() - interval '2 days' where id = $1`, [stuck.id])
  const { vendors } = await credits(db.maple)
  const vendorId = vendors.find((v: { name: string }) => v.name === 'Harbor Produce').id
  await credits(db.maple, '/vendor-credits', { id: randomUUID(), vendorId, kind: 'credit', number: 'CM-9', dated: today, amountCents: 500 })
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'manager')
  await ready(page)
  assert.deepEqual(await counted(page), { said: 7, shown: 7 })
  await page.getByText('more will show here as these are done').waitFor()
  await whole(page, 'dashboard-busy')
  await page.setViewportSize({ width: 1280, height: 900 })
  await whole(page, 'dashboard-busy-1280')

  // Long names and large amounts still fit.
  const long = 'The Old Northern Valley Family Bakery and Specialty Foods Wholesale Company of Westbrook'.slice(0, 80)
  await db.owner.query('alter table claims disable trigger user')
  await db.owner.query(`update claims set status = 'cancelled' where status = 'draft'`)
  await db.owner.query('alter table claims enable trigger user')
  await claimed(db.maple, long, [], ['Organic Stone-Ground Whole Wheat Sandwich Bread, Extra Large Family Loaf 32 oz', 9999, 0], 1_000_000)
  await deliver(db.maple, long, [{ name: 'Rolls', billed: 9, received: 8 }])
  await deliver(db.maple, long, [{ name: 'Rolls', billed: 9, received: null }], { finish: false })
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(web.site)
    await page.getByRole('heading', { name: /\$99,990,000\.00 claim ready/ }).waitFor()
    const off = await page.evaluate(() => [...document.querySelectorAll('main :is(button, .button, p, h2, strong, .badge, .chip, small)')]
      .filter((el) => { const box = el.getBoundingClientRect(); return box.width && (box.right > innerWidth + 1 || box.left < -1) }).map((el) => el.textContent))
    assert.deepEqual(off, [], `at ${width}`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `scrolls sideways at ${width}`)
    await whole(page, `dashboard-long-${width}`)
  }
  await context.close()
})
after(() => known.clear())
