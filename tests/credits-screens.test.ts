import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { before, test } from 'node:test'
import type { Page } from 'playwright-core'
import type { NewEvent } from '../lib/deliveries.ts'
import type { Role } from '../scripts/database.ts'
import { DirectBrowser, photoEntry, Uploader } from './direct-browser.ts'
import { db, ownLogin, phone as anyPhone, pin, shot, skip, web } from './phone.ts'

// Follows money through the real Credits screens. Deliveries are made directly, as a phone would upload them.

let invoice: Buffer
before(async () => { invoice = await readFile(path.join(import.meta.dirname, '../samples/invoice-20-lines.jpg')) })

const phone = async (options?: Parameters<typeof anyPhone>[0]) => {
  const made = await anyPhone(options)
  made.context.setDefaultTimeout(20_000)
  return made
}
const devices = new Map<string, Promise<Uploader>>()
const uploader = (store: string, role: Role) => {
  const key = `${store} ${role}`
  if (!devices.has(key)) {
    devices.set(key, (async () => {
      const device = new Uploader(new DirectBrowser(web.site))
      assert.equal((await device.browser.password(db.person(store, role))).status, 200)
      assert.equal(await device.getPass(), 200)
      return device
    })())
  }
  return devices.get(key)!
}
type Spec = { name: string; billed: number; received: number; damaged?: number }
async function deliver(vendor: string, specs: Spec[], store = db.maple) {
  const device = await uploader(store, 'team_member')
  const id = randomUUID(), lines = specs.map(() => randomUUID()), page = photoEntry(id, invoice)
  const add = async (event: NewEvent) => assert.equal((await device.add(id, event)).status, 200)
  await add({ kind: 'start', data: { vendorId: randomUUID(), vendor } })
  await add({ kind: 'page', data: { photoId: page.id, replaces: null } })
  for (const [i, { name, billed, received, damaged }] of specs.entries()) {
    await add({ kind: 'line', data: { lineId: lines[i], name, billed, unit: 'case' } })
    await add({ kind: 'count', data: { lineId: lines[i], received, settles: false } })
    if (damaged) await add({ kind: 'problem', data: { lineId: lines[i], type: 'damaged', quantity: damaged, note: 'Crushed', expires: null, photoId: null, removed: false } })
  }
  await add({ kind: 'driver', data: { answer: 'agreed' } })
  await add({ kind: 'finish', data: {} })
  await device.send(page)
  return { id, lines }
}
const count = async (id: string, lineId: string, received: number, role: Role = 'admin') =>
  assert.equal((await (await uploader(db.maple, role)).add(id, { kind: 'count', data: { lineId, received, settles: false } })).status, 200)
const call = async (url: string, body?: object) => {
  const { status, json, text } = await (await uploader(db.maple, 'manager')).browser.request(`/api/credits${url}`, body ? 'POST' : 'GET', body)
  assert.equal(status, 200, text)
  return json
}
/** A claim already at some step, for tests about what comes after. */
async function claimed(vendor: string, steps: string[], spec: Spec = { name: 'Rye Bread', billed: 12, received: 10 }, unitCostCents = 490) {
  const d = await deliver(vendor, [spec])
  const { claim } = await call('/claims', { deliveryId: d.id, lineId: d.lines[0], type: 'short', quantity: spec.billed - spec.received, unitCostCents })
  for (const action of steps) await call(`/claims/${claim}/step`, { action })
  return { ...d, claim: claim as string }
}
const creditFor = async (vendor: string, amountCents: number, number: string) => {
  const { vendors } = await call('')
  return (await call('/vendor-credits', { id: randomUUID(), vendorId: vendors.find((v: any) => v.name === vendor).id, kind: 'credit', number, dated: '2026-12-01', amountCents })).credit as string
}
const open = (page: Page, query = '') => page.goto(`${web.site}/invoices/credits${query}`)
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const badge = (page: Page, text: string) => page.locator('.pine-card .badge', { hasText: text }).waitFor()
const because = async (page: Page, why: string, confirm: string) => {
  await page.getByLabel('Why?').fill(why)
  await page.locator('dialog[open]').getByRole('button', { name: confirm, exact: true }).click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
}
/** The server saves it, and the answer never arrives. */
const loseReply = (page: Page, url: string) =>
  page.route(url, async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
const rows = async (sql: string, values: unknown[] = []) => (await db.owner.query(sql, values)).rows

test('a shortage goes from the delivery to paid, in two payments', { skip }, async () => {
  const vendor = 'Valley Bakery'
  const d = await deliver(vendor, [{ name: 'Country White Bread', billed: 12, received: 10 }])
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await page.goto(`${web.site}/deliveries?d=${d.id}`)
  await page.getByRole('link', { name: 'Start a claim' }).waitFor()
  await shot(page, 'credits-01-delivery')
  await page.getByRole('link', { name: 'Start a claim' }).click()
  await page.getByText('Choose the problem to claim.').waitFor()
  await page.getByRole('link', { name: /Country White Bread/ }).click()
  await page.getByText('Total').waitFor()
  assert.equal(await page.getByLabel('How many cases?').inputValue(), '2')
  await page.getByRole('button', { name: 'Invoice' }).click()
  await page.getByRole('img', { name: 'Invoice' }).waitFor()
  await button(page, 'Close').click()
  await button(page, 'Make the draft claim').click()
  await page.getByText('Enter the cost of one').waitFor()
  await page.getByLabel('Cost of one case').fill('4.90')
  await page.locator('.total', { hasText: '$9.80' }).waitFor()
  await shot(page, 'credits-02-make-claim')
  await button(page, 'Make the draft claim').click()
  await badge(page, 'Draft')
  await shot(page, 'credits-03-draft')
  await page.goto(web.site)
  await page.getByRole('heading', { name: 'Country White Bread: 2 cases short. $9.80 claim ready.' }).waitFor()
  await page.getByRole('link', { name: 'Open Credits', exact: true }).click()
  await page.getByText('Claim #1').waitFor()
  await shot(page, 'credits-04-home')
  await button(page, 'Check it first').click()
  await button(page, 'Approve').click()
  await badge(page, 'Approved')
  await page.getByText('AisleHive doesn’t send it.').waitFor()
  assert.equal(await page.getByRole('button', { name: /^Send/ }).count(), 0, 'the app never offers to send')
  await button(page, 'Mark as sent').click()
  await badge(page, 'Sent')
  await button(page, 'Vendor promised it').click()
  await badge(page, 'Promised')

  await button(page, 'Match a vendor credit').click()
  await page.getByRole('link', { name: 'Record a vendor credit' }).click()
  assert.equal(await page.getByRole('combobox', { name: 'Vendor' }).evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text), vendor)
  await page.getByLabel('Number on it, if it has one').fill('CM-104')
  await page.getByLabel('Date on it').fill('2026-12-20')
  await page.getByLabel('Amount', { exact: true }).fill('$5.00')
  await shot(page, 'credits-05-record')
  await button(page, 'Record it').click()
  await page.getByRole('heading', { name: 'Vendor credit CM-104' }).waitFor()
  await button(page, 'Match to a claim').click()
  assert.equal(await page.getByLabel('Amount to match').inputValue(), '5.00')
  await shot(page, 'credits-06-match')
  await button(page, 'Match it').click()
  await page.getByText('$5.00 matched, $0.00 left').waitFor()
  await shot(page, 'credits-07-credit')
  await page.getByRole('link', { name: 'Claim #1' }).click()
  await badge(page, 'Partly paid')
  await page.getByText('$5.00 recovered, $4.80 left').waitFor()
  await shot(page, 'credits-08-partly-paid')

  await creditFor(vendor, 1000, 'CM-105')
  await page.reload()
  await button(page, 'Match a vendor credit').click()
  assert.equal(await page.getByLabel('Amount to match').inputValue(), '4.80', 'never more than the claim is owed')
  await button(page, 'Match it').click()
  await badge(page, 'Paid')
  await shot(page, 'credits-09-paid')

  // A wrong match is taken back, with a reason.
  await button(page, 'Undo the match of $4.80').click()
  await button(page, 'Undo the match').click()
  await page.getByText('Say why, in a few words.').waitFor()
  await because(page, 'That was for another claim', 'Undo the match')
  await badge(page, 'Partly paid')
  await open(page)
  await page.locator('.sums', { hasText: 'Vendors still owe$4.80' }).waitFor()
  await page.locator('.sums', { hasText: 'Recovered$5.00' }).waitFor()
  await context.close()
})

test('a late count is shown before the claim, and the manager picks a count or goes ahead', { skip }, async () => {
  const d = await deliver('Lakeside Grocers', [{ name: 'Oat Milk', billed: 12, received: 10 }, { name: 'Rice Milk', billed: 6, received: 4 }])
  await count(d.id, d.lines[0], 11)
  await count(d.id, d.lines[1], 6)
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await open(page, '?show=problems')
  await page.getByRole('link', { name: /Oat Milk.*Late change/s }).waitFor()
  await shot(page, 'credits-10-problems')
  await page.getByRole('link', { name: /Oat Milk/ }).click()
  await page.getByText('A late count disagrees with this delivery').waitFor()
  await shot(page, 'credits-11-late-count')
  await button(page, `11 (${db.person(db.maple, 'admin').name})`).click()
  await page.getByText('A late count disagrees with this delivery').waitFor({ state: 'detached' })
  await page.getByText('Oat Milk: 1 case short').waitFor()
  assert.equal(await page.getByLabel('How many cases?').inputValue(), '1')

  await open(page, `?delivery=${d.id}&line=${d.lines[1]}&type=short`)
  await page.getByLabel('Cost of one case').fill('3')
  await button(page, 'Go ahead and make the draft').click()
  await page.getByText('Say why you’re going ahead.').waitFor()
  await page.getByLabel('Why go ahead without changing the delivery?').fill('I counted them myself')
  // Another late count arrives before the tap. The manager has to see that one too.
  await count(d.id, d.lines[1], 5, 'manager')
  await button(page, 'Go ahead and make the draft').click()
  await page.getByText('Look at it first.').waitFor()
  await page.getByText('Counted Rice Milk: 5 cases', { exact: false }).first().waitFor()
  await button(page, 'Go ahead and make the draft').click()
  await badge(page, 'Draft')
  await page.getByText('I counted them myself').waitFor()
  await context.close()
})

test('two counts that disagree are settled from Credits, even when the number on the delivery is right', { skip }, async () => {
  const staff = await uploader(db.maple, 'team_member'), id = randomUUID(), line = randomUUID()
  for (const event of [
    { kind: 'start', data: { vendorId: randomUUID(), vendor: 'Bay Produce' } }, { kind: 'line', data: { lineId: line, name: 'Romaine', billed: 12, unit: 'case' } },
  ] as NewEvent[]) await staff.add(id, event)
  await count(id, line, 11)
  await staff.add(id, { kind: 'count', data: { lineId: line, received: 10, settles: false } })
  await staff.add(id, { kind: 'finish', data: {} })
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await open(page, `?delivery=${id}`)
  await page.getByRole('link', { name: /Romaine.*Counts disagree/s }).click()
  await page.getByText('Two people counted this differently').waitFor()
  assert.equal(await page.getByLabel('Cost of one case').count(), 0, 'no claim until it is settled')
  await button(page, `10 (${db.person(db.maple, 'team_member').name})`).click()
  await page.getByText('Romaine: 2 cases short').waitFor()
  await page.getByLabel('Cost of one case').waitFor()
  await context.close()
})

test('a flagged claim shows what changed, and is kept, cancelled or closed', { skip }, async () => {
  const kept = await claimed('Two Rivers Foods', ['approve'])
  const paid = await claimed('Two Rivers Foods', ['approve', 'send'])
  const credit = await creditFor('Two Rivers Foods', 300, 'TR-1')
  await call('/matches', { id: randomUUID(), claimId: paid.claim, creditId: credit, amountCents: 300 })
  for (const d of [kept, paid]) await count(d.id, d.lines[0], 11)
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'admin')
  await open(page)
  await page.getByRole('heading', { name: 'Needs a check' }).waitFor()
  await open(page, `?claim=${kept.claim}`)
  await page.getByText('The delivery changed after this claim was made').waitFor()
  await page.getByText('Counted Rye Bread: 11 cases', { exact: false }).waitFor()
  assert.equal(await button(page, 'Mark as sent').count(), 0, 'not before somebody looks')
  await shot(page, 'credits-12-flagged')
  await button(page, 'Keep it').click()
  await because(page, 'Still two short', 'Keep the claim')
  await button(page, 'Mark as sent').waitFor()
  await button(page, 'Cancel claim').click()
  await because(page, 'Wrong cost', 'Cancel the claim')
  await badge(page, 'Cancelled')

  await open(page, `?claim=${paid.claim}`)
  assert.equal(await button(page, 'Cancel it').count(), 0, 'money is matched')
  await button(page, 'Close the rest').click()
  await page.getByText('$3.00 stays recovered. The other $6.80 is no longer expected.').waitFor()
  await because(page, 'Found one', 'Close the rest')
  await badge(page, 'Denied')
  await button(page, 'Reopen').click()
  await because(page, 'They will pay after all', 'Reopen it')
  await badge(page, 'Partly paid')
  await context.close()
})

test('a double tap or a lost reply never records anything twice', { skip }, async () => {
  const vendor = 'North Dairy'
  const d = await deliver(vendor, [{ name: 'Whole Milk', billed: 12, received: 10 }])
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await open(page, `?delivery=${d.id}&line=${d.lines[0]}&type=short`)
  await page.getByLabel('Cost of one case').fill('4.90')
  await loseReply(page, '**/api/credits/claims')
  await button(page, 'Make the draft claim').click()
  await page.getByText('this may not be saved').waitFor()
  assert.equal(await page.getByLabel('Cost of one case').inputValue(), '4.90', 'what was typed stays')
  await button(page, 'Make the draft claim').click()
  await badge(page, 'Draft')
  const claims = await rows('select id from claims where delivery_id = $1', [d.id])
  assert.equal(claims.length, 1)
  const id = claims[0].id

  await button(page, 'Approve').dblclick()
  await badge(page, 'Approved')
  await loseReply(page, '**/step')
  await button(page, 'Mark as sent').click()
  await badge(page, 'Sent')
  assert.equal(await page.getByText('this may not be saved').count(), 0, 'it looked, and it was saved')
  assert.deepEqual((await rows('select kind from claim_history where claim_id = $1 order by seq', [id])).map((r) => r.kind), ['created', 'approved', 'sent'])

  await open(page, '?show=record')
  const fill = async (amount: string) => {
    await page.getByRole('combobox', { name: 'Vendor' }).selectOption(vendor)
    await page.getByLabel('Date on it').fill('2026-12-21')
    await page.getByLabel('Amount', { exact: true }).fill(amount)
  }
  await fill('9.80')
  await loseReply(page, '**/api/credits/vendor-credits')
  await button(page, 'Record it').click()
  await page.getByText('this may not be saved').waitFor()
  await button(page, 'Record it').dblclick()
  await button(page, 'Match to a claim').waitFor()
  const credits = () => rows('select v.id from vendor_credits v join vendors n on n.id = v.vendor_id where n.name = $1', [vendor])
  assert.equal((await credits()).length, 1)

  // A look-alike asks first.
  await open(page, '?show=record')
  await fill('9.80')
  await button(page, 'Record it').click()
  await page.getByRole('heading', { name: 'Is this a different credit?' }).waitFor()
  await shot(page, 'credits-13-different')
  assert.equal((await credits()).length, 1)
  await button(page, 'Yes, record it too').click()
  await button(page, 'Void it').click()
  await because(page, 'It was the same one', 'Void the credit')
  await badge(page, 'Voided')

  // A lost match, tried again with a different amount, doesn't take the money twice.
  await open(page, `?claim=${id}`)
  await button(page, 'Match a vendor credit').click()
  await page.getByLabel('Amount to match').fill('4.00')
  await loseReply(page, '**/api/credits/matches')
  await button(page, 'Match it').click()
  await page.getByText('this may not be saved').waitFor()
  await page.getByLabel('Amount to match').fill('3.00')
  await button(page, 'Match it').click()
  await page.getByText('Your earlier try was saved').waitFor()
  await button(page, 'Close').click()
  await page.getByText('$4.00 recovered, $5.80 left').waitFor()
  assert.equal((await rows('select matched_cents::int as cents from claims where id = $1', [id]))[0].cents, 400)
  await context.close()
})

test('without a signal Credits says so, saves nothing and carries on by itself', { skip }, async () => {
  const { claim } = await claimed('Coast Dry Goods', [])
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await open(page, `?claim=${claim}`)
  await button(page, 'Approve').waitFor()
  await context.setOffline(true)
  await button(page, 'Approve').click()
  await page.getByText('this may not be saved').waitFor()
  await page.getByText('nothing new can be saved here').waitFor()
  assert.equal(await page.getByText('Saving to this device').count(), 0)
  await shot(page, 'credits-14-offline')
  await badge(page, 'Draft')
  assert.equal((await rows('select status from claims where id = $1', [claim]))[0].status, 'draft')
  await context.setOffline(false)
  await page.getByText('nothing new can be saved here').waitFor({ state: 'detached' })
  await button(page, 'Approve').click()
  await badge(page, 'Approved')
  await context.close()
})

test('damage reported after finishing is claimed once the report is accepted', { skip }, async () => {
  const d = await deliver('Hill Farms', [{ name: 'Large Eggs', billed: 8, received: 8 }])
  const staff = await uploader(db.maple, 'team_member'), manager = await uploader(db.maple, 'manager')
  await staff.add(d.id, { kind: 'report', data: { lineId: null, note: 'Two cases cracked inside', photoId: null } })
  const [{ id: reportId }] = await rows(`select id from delivery_events where delivery_id = $1 and kind = 'report'`, [d.id])
  assert.equal((await manager.browser.request('/api/deliveries/report', 'POST', { deliveryId: d.id, reportId, accept: true })).status, 200)
  const { context, page } = await phone()
  await ownLogin(page, db.maple, 'manager')
  await open(page, `?delivery=${d.id}`)
  await page.getByRole('link', { name: /Two cases cracked inside/ }).click()
  await page.getByLabel('Which item?').selectOption('Large Eggs')
  await page.getByText('Damaged', { exact: true }).click()
  await page.getByLabel('How many cases?').fill('2')
  await page.getByLabel('Cost of one case').fill('30')
  await button(page, 'Make the draft claim').click()
  await badge(page, 'Draft')
  await page.getByText('Two cases cracked inside').waitFor()
  await page.locator('.metric', { hasText: '$60.00' }).waitFor()
  await context.close()
})

const roles = ['admin', 'manager', 'accounting', 'team_member'] as const
test('an admin sets the managers’ limit, and a larger claim waits for the admin', { skip }, async () => {
  const d = await claimed('Limit Test Foods', [])
  const [admin, manager] = await Promise.all([phone(), phone()])
  await Promise.all([ownLogin(admin.page, db.maple, 'admin'), ownLogin(manager.page, db.maple, 'manager')])
  const page = admin.page
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto(`${web.site}/settings`)
  await page.getByText('Managers can approve a claim of any amount.').waitFor()
  await page.getByText('Set a limit', { exact: true }).click()
  await page.getByLabel('Limit for each claim').fill('five')
  await button(page, 'Save').click()
  await page.getByText('Enter an amount, such as 25.00.').waitFor()
  await page.getByLabel('Limit for each claim').fill('5')
  await button(page, 'Save').click()
  await page.getByText('Managers can approve claims up to $5.00.').waitFor()
  await page.getByText('Rosa Delgado set the limit to $5.00').waitFor()
  await page.getByText('Saved.', { exact: true }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'fits a small phone')
  await shot(page, 'limit-01-settings-320')
  await page.setViewportSize({ width: 390, height: 800 })
  await shot(page, 'limit-02-settings')

  await open(manager.page)
  const row = manager.page.getByRole('link', { name: /Limit Test Foods/ })
  await row.getByText('Needs an admin').waitFor()
  assert.equal(await manager.page.locator('.pine-card', { hasText: 'Limit Test Foods' }).count(), 0)
  await row.scrollIntoViewIfNeeded()
  await shot(manager.page, 'limit-03-manager-list')
  await row.click()
  await manager.page.getByText('Managers can approve claims up to $5.00, so an admin needs to approve this one.').waitFor()
  assert.equal(await button(manager.page, 'Approve').count(), 0)
  await shot(manager.page, 'limit-04-manager-claim')

  await open(page, `?claim=${d.claim}`)
  await badge(page, 'Needs an admin')
  await shot(page, 'limit-05-admin-claim')
  await button(page, 'Approve').click()
  await badge(page, 'Approved')

  // Back to no limit, for the tests that follow.
  await page.goto(`${web.site}/settings`)
  await page.getByText('Any amount', { exact: true }).click()
  await button(page, 'Save').click()
  await page.getByText('Managers can approve a claim of any amount.').waitFor()
  await page.getByText('Rosa Delgado removed the limit').waitFor()
  await Promise.all([admin.context.close(), manager.context.close()])
})

test('each role sees only its own Credits, with a PIN and with its own login', { skip }, async () => {
  const d = await claimed('Role Test Foods', [])
  const sent = await claimed('Role Test Foods', ['approve', 'send'])
  const fresh = await deliver('Role Test Foods', [{ name: 'Plain Bagels', billed: 9, received: 7 }])
  await Promise.all(roles.flatMap((role) => (['own', 'pin'] as const).map(async (kind) => {
    const who = `${role} with ${kind}`
    const { context, page } = await phone({ store: kind === 'pin' ? db.maple : undefined })
    const got: string[] = []
    page.on('response', (r) => { if (r.url().includes('/api/credits')) got.push(r.url()) })
    if (kind === 'pin') await pin(page, db.maple, role)
    else await ownLogin(page, db.maple, role)
    const manages = role === 'admin' || role === 'manager'
    const waits = page.getByText('Something needs your approval. Sign in with your own login to see it.')
    assert.equal(await waits.count(), manages && kind === 'pin' ? 1 : 0, who)
    const delivery = `${role === 'accounting' ? '/invoices/deliveries' : '/deliveries'}?d=${fresh.id}`
    await page.goto(web.site + delivery)
    await page.getByText('Billed and received').waitFor()
    assert.equal(await page.getByRole('link', { name: 'Start a claim' }).count(), manages && kind === 'own' ? 1 : 0, who)

    for (const query of ['', `?claim=${d.claim}`, `?claim=${sent.claim}`, '?show=problems', `?delivery=${fresh.id}`, `?delivery=${fresh.id}&line=${fresh.lines[0]}&type=short`, '?show=credits']) {
      const answer = await open(page, query)
      if (role === 'team_member') { assert.equal(answer!.status(), 404, who); continue }
      if (kind === 'pin') {
        await (manages ? waits : page.getByText('Use your own login to open this.')).waitFor()
        assert.doesNotMatch(await page.content(), /Role Test|\$\d[\d,]*\.\d\d|Rye Bread|#\d+ ·/, `${who} on ${query}`)
        continue
      }
      await page.locator('.shapes').waitFor({ state: 'detached' })
      if (manages) continue
      if (query.startsWith('?claim')) await page.getByText('Rye Bread').first().waitFor()
      for (const name of [/approve/i, /mark as sent/i, /cancel/i, /promised/i, /said no/i, /make the draft/i, /reopen/i]) {
        assert.equal(await page.getByRole('button', { name }).count(), 0, `${who} on ${query}: ${name}`)
      }
      assert.equal(await page.getByText('Problems to claim').count(), 0, `${who} on ${query}`)
      if (query === `?claim=${sent.claim}`) { await button(page, 'Match a vendor credit').waitFor(); await shot(page, 'credits-15-accounting') }
    }
    if (kind === 'pin' || role === 'team_member') assert.deepEqual(got, [], `${who} asked for nothing`)
    if (role === 'manager' && kind === 'pin') await shot(page, 'credits-16-pin')
    await context.close()
  })))
})

test('every Credits screen fits small phones and laptops, and works from a keyboard', { skip }, async () => {
  const vendor = 'The Old Northern Valley Family Bakery and Specialty Foods Wholesale Company of Westbrook'.slice(0, 80)
  const spec = { name: 'Organic Stone-Ground Whole Wheat Sandwich Bread, Extra Large Family Loaf 32 oz', billed: 9999, received: 0 }
  const long = await claimed(vendor, ['approve', 'send'], spec, 1_000_000)
  await claimed(vendor, [], { ...spec, billed: 9000 }, 999_999)
  const credit = await creditFor(vendor, 100_000_000, 'CREDIT-MEMO-2026-000000000000000000000000000000000001')
  await call('/matches', { id: randomUUID(), claimId: long.claim, creditId: credit, amountCents: 99_999_999 })
  const fresh = await deliver(vendor, [{ ...spec, damaged: 40 }])
  await count(fresh.id, fresh.lines[0], 12)
  const { context, page } = await phone()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await ownLogin(page, db.maple, 'manager')
  const screens: [string, string, string][] = [
    ['home', '', 'Vendors still owe'], ['claim', `?claim=${long.claim}`, 'Money from the vendor'], ['problems', '?show=problems', 'Problems to claim'],
    ['form', `?delivery=${fresh.id}&line=${fresh.lines[0]}&type=short`, 'Total'], ['credits', '?show=credits', 'CREDIT-MEMO'],
    ['credit', `?credit=${credit}`, 'Matched to'], ['record', '?show=record', 'Record it'],
  ]
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 700 })
    for (const [name, query, text] of screens) {
      await open(page, query)
      await page.getByText(text).first().waitFor()
      await shot(page, `credits-wide-${name}-${width}`)
      const wrong = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth > document.documentElement.clientWidth ? ['the page scrolls sideways'] : []
        for (const el of document.querySelectorAll('main :is(button, .button, input, select, p, dd, b, strong, h2, .badge)')) {
          const box = el.getBoundingClientRect()
          if (!box.width) continue
          if (box.right > innerWidth + 1 || box.left < -1) wide.push(`${el.tagName} "${el.textContent!.slice(0, 30)}" is off the screen`)
          if (el.matches('button, .button') && box.height < 40) wide.push(`"${el.textContent!.slice(0, 30)}" is too small`)
        }
        for (const li of document.querySelectorAll('.steps li')) if (li.scrollWidth > li.clientWidth + 1) wide.push(`step ${li.textContent} overflows`)
        return wide
      })
      assert.deepEqual(wrong, [], `${name} at ${width}px`)
    }
  }
  // From the list to a saved reason without a pointer.
  await page.setViewportSize({ width: 390, height: 700 })
  await open(page, `?claim=${long.claim}`)
  await button(page, 'Close the rest').focus()
  await page.keyboard.press('Enter')
  await page.getByLabel('Why?').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await button(page, 'Close the rest').focus()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4 && !(await page.getByLabel('Why?').evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  await page.keyboard.type('They sent a final answer')
  await page.keyboard.press('Enter')
  await badge(page, 'Denied')
  await context.close()
})
