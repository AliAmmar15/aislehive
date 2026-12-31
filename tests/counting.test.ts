import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sampleLines } from '../samples/invoice-20-lines.ts'
import type { Role } from '../scripts/database.ts'
import { begin, db, enterLines, openDeliveries, ownLogin, phone, pin, shot, skip, takePhoto, uploaded, web } from './phone.ts'

/** The history a delivery left in the database, in order. */
const history = async (vendor: string) => (await db.owner.query(
  `select e.kind, e.data from delivery_events e join deliveries d on d.id = e.delivery_id join vendors v on v.id = d.vendor_id
   where v.name = $1 order by e.made_at`, [vendor])).rows as { kind: string; data: { lineId?: string; received?: number; name?: string } }[]

test('20 items counted out of order without a signal upload once', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  await pin(page, db.maple, 'team_member')
  await openDeliveries(page)
  await begin(page, 'Out of Order Foods')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines)
  await uploaded(page)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Next: count 20 lines' }).click()
  await page.getByText('0 of 20 counted').waitFor()

  // The last item first, then every other one. The odd ones are short by one.
  const order = [...sampleLines.keys()].sort((a, b) => (a % 2) - (b % 2) || b - a)
  for (const [turn, i] of order.entries()) {
    const [name, billed] = sampleLines[i]
    if (turn % 5 === 0) await page.getByLabel('Find an item').fill(name.toUpperCase())
    const row = page.locator('.count-rows .row-link', { hasText: name })
    await page.locator('.count-card').or(row).first().waitFor()
    if (await row.count()) await row.click()
    await page.getByRole('heading', { name, exact: true }).waitFor()
    if (i % 2) await page.getByLabel(`${name}, how many arrived`).fill(String(billed - 1))
    await page.locator('.count-card').getByRole('button', { name: i % 2 ? `Save ${billed - 1} · 1 short: ${name}` : `All here: ${name}` }).click()
    await page.getByText(`${turn + 1} of 20 counted`).waitFor()
  }
  // A second look at one item adds to its history.
  await page.getByRole('button', { name: `Change ${sampleLines[1][0]}` }).click()
  await page.getByRole('button', { name: `One more ${sampleLines[1][0]}` }).click()
  await page.getByRole('button', { name: `All here: ${sampleLines[1][0]}` }).click()
  await page.getByText('Counted 10').first().waitFor()
  // Opening an item and closing it unchanged adds nothing.
  await page.getByRole('button', { name: `Change ${sampleLines[2][0]}` }).click()
  await page.getByRole('button', { name: `All here: ${sampleLines[2][0]}` }).click()
  await page.getByRole('heading', { name: 'Every line is counted' }).waitFor()
  assert.equal((await history('Out of Order Foods')).filter((e) => e.kind === 'count').length, 0, 'nothing reached the server yet')

  // The reply to the first upload is lost, so the device sends the same work again.
  let lost = 0
  await context.route('**/api/upload', async (route) => {
    if (lost++) return route.continue()
    await route.fetch()
    await route.abort()
  })
  await context.setOffline(false)
  await uploaded(page)
  assert.ok(lost > 1, 'the first reply really was lost')
  const events = await history('Out of Order Foods')
  const names = new Map(events.filter((e) => e.kind === 'line').map((e) => [e.data.lineId, e.data.name]))
  const counts = events.filter((e) => e.kind === 'count').map((e) => [names.get(e.data.lineId), e.data.received])
  assert.deepEqual(counts, [...order.map((i) => [sampleLines[i][0], sampleLines[i][1] - (i % 2)]), [sampleLines[1][0], 10]])
  await context.close()
})

test('a number that was entered but not saved is kept when the person leaves', { skip }, async () => {
  const { context, page } = await phone()
  await ownLogin(page, db.harbor, 'manager')
  await openDeliveries(page)
  await begin(page, 'Half Counted Farm')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines.slice(0, 4))
  await page.getByRole('button', { name: 'Next: count 4 lines' }).click()
  const typed = (i: number) => page.getByLabel(`${sampleLines[i][0]}, how many arrived`)
  // Another item is opened.
  await typed(0).fill('7')
  await page.locator('.row-link', { hasText: sampleLines[1][0] }).click()
  await page.getByText('Counted 7').waitFor()
  // The app goes to the background.
  await typed(1).fill('8')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  await page.getByText('2 of 4 counted').waitFor()
  assert.equal(await typed(1).inputValue(), '8', 'the item stays open')
  // The person moves to review, comes back and signs out.
  await page.locator('.row-link', { hasText: sampleLines[2][0] }).click()
  await typed(2).fill('3')
  await page.getByRole('button', { name: 'Next: review' }).click()
  await page.getByRole('button', { name: 'Go back and count' }).click()
  await typed(3).fill('2')
  await page.locator('.person summary').click()
  await page.locator('.person').getByRole('button', { name: 'Sign out' }).click()
  await page.waitForFunction(() => location.pathname === '/sign-in' || !!document.querySelector('dialog[open]'))
  if (await page.getByRole('button', { name: 'Sign out anyway' }).count()) await page.getByRole('button', { name: 'Sign out anyway' }).click()
  await page.getByRole('heading', { name: 'Sign in' }).waitFor()
  await uploaded(page)
  assert.deepEqual((await history('Half Counted Farm')).filter((e) => e.kind === 'count').map((e) => e.data.received), [7, 8, 3, 2])
  await context.close()
})

test('a double tap on “All here” counts one item, not two', { skip }, async () => {
  const { context, page } = await phone()
  await ownLogin(page, db.harbor, 'admin')
  await openDeliveries(page)
  await begin(page, 'Double Tap Dairy')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines.slice(0, 3))
  await page.getByRole('button', { name: 'Next: count 3 lines' }).click()
  const box = (await page.getByRole('button', { name: `All here: ${sampleLines[0][0]}` }).boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 40 })
  await page.getByText('1 of 3 counted').waitFor()
  await page.waitForTimeout(700)
  assert.equal(await page.getByText('1 of 3 counted').count(), 1)
  await context.close()
})

test('only an office login gets an invoice arrow, link or photo', { skip }, async () => {
  const start = await phone()
  await ownLogin(start.page, db.maple, 'manager')
  await openDeliveries(start.page)
  await begin(start.page, 'Private Papers Bakery')
  await takePhoto(start.page)
  await start.page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(start.page, sampleLines.slice(0, 1))
  await start.page.getByRole('button', { name: 'Next: count 1 line' }).click()
  assert.equal(await start.page.locator('.proof-arrow').count(), 0, 'no invoice arrow while counting, for anyone')
  await start.page.getByRole('button', { name: `All here: ${sampleLines[0][0]}` }).click()
  await start.page.getByRole('button', { name: 'Next: review' }).click()
  await start.page.getByRole('button', { name: 'Finish delivery' }).click()
  await start.page.getByText('Finished by').waitFor()
  await uploaded(start.page)
  await start.context.close()
  const { id, photo } = (await db.owner.query(
    `select d.id, p.id as photo from deliveries d join vendors v on v.id = d.vendor_id join delivery_photos p on p.delivery_id = d.id where v.name = 'Private Papers Bakery'`)).rows[0]

  const look = async (role: Role, kind: 'pin' | 'own', store = db.maple) => {
    const { context, page } = await phone({ store: kind === 'pin' ? store : undefined })
    await (kind === 'pin' ? pin(page, store, role) : ownLogin(page, store, role))
    const base = role === 'accounting' ? '/invoices/deliveries' : '/deliveries'
    const asked: string[] = []
    page.on('request', (request) => { if (request.url().includes('/api/photos/')) asked.push(request.url()) })
    await page.goto(`${web.site}${base}?d=${id}`)
    return { context, page, base, asked, status: () => page.evaluate(async (url) => (await fetch(url)).status, `/api/photos/${photo}`) }
  }
  const locked = [['team_member', 'pin'], ['team_member', 'own'], ['admin', 'pin'], ['manager', 'pin'], ['accounting', 'pin']] as const
  await Promise.all(locked.map(async ([role, kind]) => {
    const who = `${role}, ${kind}`
    const { context, page, base, asked, status } = await look(role, kind)
    await page.getByRole('heading', { name: 'Private Papers Bakery' }).waitFor()
    await page.getByText('Invoice page 1').waitFor()
    assert.equal(await page.locator('.proof-arrow, main img, main a[href*="photo"], main button:has-text("Invoice")').count(), 0, who)
    assert.doesNotMatch(await page.locator('body').innerText(), /\$/, who)
    assert.equal(asked.length, 0, who)
    assert.equal(await status(), 404, who)
    // Even the photo page's own address shows nothing.
    await page.goto(`${web.site}${base}?d=${id}&photo=${photo}`)
    await page.getByText('Couldn’t open this photo').waitFor()
    assert.equal(await page.locator('main img').count(), 0, who)
    await context.close()
  }))
  await Promise.all((['admin', 'manager', 'accounting'] as const).map(async (role) => {
    const { context, page, status } = await look(role, 'own')
    await page.getByRole('button', { name: 'Open the Private Papers Bakery invoice' }).click()
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.photo img')!.naturalWidth > 2000)
    assert.equal(await status(), 200, role)
    await context.close()
  }))
  // Another store's manager can't see the delivery at all.
  const other = await look('manager', 'own', db.harbor)
  await other.page.getByText('Delivery not found').waitFor()
  assert.equal(await other.status(), 404)
  await other.context.close()
})

test('counting works by keyboard, with reduced motion, and with text at twice the size', { skip }, async () => {
  const { context, page } = await phone()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await ownLogin(page, db.harbor, 'manager')
  await openDeliveries(page)
  await begin(page, 'Keyboard and Long Name Wholesale Produce of Harbor County')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, [['Organic Extra Large Free Range Brown Eggs, 18 count carton', 9999, 'case', '0'], ...sampleLines.slice(0, 9)])
  await page.getByRole('button', { name: 'Next: count 10 lines' }).click()
  await page.getByText('0 of 10 counted').waitFor()

  // Tab to the number, type it, tab to the button and press Enter. The next item takes over.
  await page.getByRole('button', { name: /^One less/ }).focus()
  await page.keyboard.press('Tab')
  await page.keyboard.type('9998')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), 'Save 9998 · 1 short')
  await page.keyboard.press('Enter')
  await page.getByText('1 of 10 counted').waitFor()
  await page.waitForFunction((name) => document.activeElement?.textContent === name, sampleLines[0][0])
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.just-counted')!).animationDuration) === 0 || getComputedStyle(document.querySelector('.just-counted')!).animationName === 'none'))

  await page.getByRole('button', { name: /^Change Organic/ }).click()
  for (const [width, height, text] of [[320, 568, 16], [390, 800, 16], [320, 640, 32], [390, 800, 32], [1280, 800, 16]] as const) {
    await page.setViewportSize({ width, height })
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, text)
    const where = `${width}px, text ${text / 16}x`
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, where)
    const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main input, main h2')].filter((e) => {
      const box = e.getBoundingClientRect()
      return box.width > 1 && (box.right > innerWidth + 1 || box.left < -1 || e.scrollWidth > e.clientWidth + 2)
    }).map((e) => e.getAttribute('aria-label') ?? e.textContent))
    assert.deepEqual(cut, [], where)
    const [card, rows] = await page.evaluate(() => ['.count-card', '.count-rows'].map((s) => document.querySelector(s)!.getBoundingClientRect()).map((b) => [b.left, b.right]))
    assert.deepEqual(card, rows, `the counting card is as wide as the list, ${where}`)
    await page.evaluate(() => document.querySelector('.count-card')!.scrollIntoView({ block: 'start' }))
    await shot(page, `31-count-${width}-${text / 16}x`)
  }
  await context.close()
})

test('the PIN keys fit a small phone, and the bar names only the current tab', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  await page.setViewportSize({ width: 320, height: 568 })
  const person = db.person(db.maple, 'admin')
  await page.goto(`${web.site}/sign-in`)
  await page.getByRole('heading', { name: 'Who is signing in?' }).waitFor()
  assert.doesNotMatch(await page.locator('.names').innerText(), /Admin|Manager|Accounting|Team/, 'roles stay private until someone signs in')
  await shot(page, '32-names')
  await page.getByRole('button', { name: person.name }).click()
  const last = (await page.getByRole('button', { name: 'Delete' }).boundingBox())!
  assert.ok(last.y + last.height <= 568, 'every key is on screen')
  await page.getByText('Signs you out after 3 minutes without a tap, or 10 with a delivery open.').waitFor()
  await shot(page, '33-pin')
  await page.getByRole('button', { name: 'Not you?' }).click()
  await pin(page, db.maple, 'admin', true)
  const tabs = await page.locator('.bar a').evaluateAll((links) => links.map((a) => {
    const box = a.getBoundingClientRect()
    return { name: a.textContent, wide: Math.round(box.width), tall: Math.round(box.height), right: box.right, seen: a.querySelector('span')!.getBoundingClientRect().width > 1, cut: !!a.getAttribute('aria-current') && a.querySelector('span')!.scrollWidth > a.querySelector('span')!.clientWidth }
  }))
  assert.deepEqual(tabs.map((t) => t.name), ['Dashboard', 'Deliveries', 'Inventory', 'Ask', 'More'])
  assert.deepEqual(tabs.map((t) => t.seen), [true, false, false, false, false])
  assert.ok(tabs.every((t) => !t.cut), 'the current tab’s name isn’t cut short')
  assert.ok(tabs.every((t) => t.wide >= 48 && t.tall >= 48 && t.right <= 320), JSON.stringify(tabs))
  await context.close()
})
