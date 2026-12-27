import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { sampleLines, sampleVendor } from '../samples/invoice-20-lines.ts'
import type { Role } from '../scripts/database.ts'
import { madeUpDatabase, startWeakLink, startWeb } from './setup.ts'

// Uses the real screens in Chrome, with a pretend camera pointed at the made-up invoice.
const chrome = [
  process.env.CHROME_PATH, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((file) => file && existsSync(file))
const skip = chrome ? false : 'Chrome isn’t installed. Install it or set CHROME_PATH.'
const shots = process.env.SCREENSHOTS

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: Awaited<ReturnType<typeof startWeb>>
let clear: Browser, blurry: Browser
let folder: string

before(async () => {
  if (skip) return
  folder = await mkdtemp(path.join(tmpdir(), 'aislehive-camera-'))
  const root = path.join(import.meta.dirname, '..')
  const open = async (picture: string, name: string) => {
    const video = path.join(folder, `${name}.mjpeg`)
    await cp(path.join(root, picture), video)
    return chromium.launch({
      executablePath: chrome,
      args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])],
    })
  }
  ;[db, clear, blurry] = await Promise.all([
    madeUpDatabase(), open('samples/invoice-20-lines.jpg', 'clear'), open('tests/blurry-invoice.jpg', 'blurry'),
  ])
  web = await startWeb(db.appUrl)
})
after(async () => {
  if (skip) return
  await Promise.all([clear?.close(), blurry?.close(), web?.stop()])
  await db?.stop()
  await rm(folder, { recursive: true, force: true })
})

async function phone(options: { store?: string; camera?: boolean; browser?: Browser } = {}) {
  const context = await (options.browser ?? clear).newContext({
    viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, permissions: options.camera === false ? [] : ['camera'],
  })
  context.setDefaultTimeout(60_000)
  if (options.store) {
    await context.addCookies([{ name: 'aislehive_device', value: db.deviceTokens[options.store], url: web.site, httpOnly: true }])
  }
  const page = await context.newPage()
  page.on('pageerror', (error) => assert.fail(error))
  return { context, page }
}
async function pin(page: Page, store: string, role: Role, alreadyThere = false) {
  const person = db.person(store, role)
  if (!alreadyThere) await page.goto(`${web.site}/sign-in`)
  await page.getByRole('button', { name: person.name }).click()
  for (const digit of person.pin) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
}
async function ownLogin(page: Page, store: string, role: Role) {
  const person = db.person(store, role)
  await page.goto(`${web.site}/sign-in?own`)
  await page.getByLabel('Email').fill(person.email)
  await page.getByLabel('Password').fill(person.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
}
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) })
}
/** Opens Deliveries and waits until this device can open it without a signal. */
async function openDeliveries(page: Page, site = web.site) {
  await page.goto(`${site}/deliveries`)
  await page.getByRole('button', { name: 'Start a delivery' }).waitFor()
  await page.waitForFunction(async () => {
    const files = await caches.open('aislehive-files-1')
    const loaded = performance.getEntriesByType('resource').map((r) => r.name).filter((url) => url.includes('/_next/static/'))
    const kept = await Promise.all(['/deliveries', ...loaded].map((url) => files.match(url)))
    return kept.every(Boolean) && localStorage.getItem('aislehive_pass')
  })
}
async function begin(page: Page, vendor: string) {
  await page.getByRole('button', { name: 'Start a delivery' }).click()
  await page.getByRole('heading', { name: 'Who’s delivering?' }).waitFor()
  await shot(page, '02-vendor')
  const known = page.getByRole('button', { name: vendor, exact: true })
  if (await known.count()) return known.click()
  const add = page.getByRole('button', { name: 'Add a new vendor' })
  if (await add.count()) await add.click()
  await page.getByLabel('New vendor').fill(vendor)
  await page.getByRole('button', { name: 'Start with this vendor' }).click()
}
async function takePhoto(page: Page, names: string[] = []) {
  await page.getByRole('button', { name: 'Take photo' }).waitFor()
  if (names[0]) await shot(page, names[0])
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Use photo' }).waitFor()
  if (names[1]) await shot(page, names[1])
  await page.getByRole('button', { name: 'Use photo' }).click()
  await page.locator('dialog.camera').waitFor({ state: 'detached' })
}
async function enterLines(page: Page, lines: typeof sampleLines) {
  for (const [name, billed, unit] of lines) {
    await page.getByLabel('Item').fill(name)
    await page.getByLabel('Billed').fill(String(billed))
    await page.getByText(unit === 'case' ? 'Case' : 'Single', { exact: true }).click()
    await page.getByRole('button', { name: 'Add line' }).click()
    await page.locator('ol.list strong', { hasText: name }).waitFor()
  }
}
const waiting = (page: Page) => page.evaluate(() => new Promise<{ id: string; deliveryId: string; type: string }[]>((resolve) => {
  const request = indexedDB.open('aislehive')
  request.onsuccess = () => {
    const all = request.result.transaction('outbox').objectStore('outbox').getAll()
    all.onsuccess = () => { request.result.close(); resolve(all.result) }
  }
}))
const uploaded = async (page: Page) => {
  const deadline = Date.now() + 60_000
  while ((await waiting(page)).length) {
    if (Date.now() > deadline) throw new Error('Work never uploaded')
    await page.waitForTimeout(100)
  }
}

test('a 20-line delivery, losing the signal halfway, on a shared device', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  await pin(page, db.maple, 'team_member')
  await openDeliveries(page)
  await shot(page, '01-empty')
  await begin(page, sampleVendor)
  await takePhoto(page, ['03-camera', '04-check-photo'])
  await page.getByText('Page 1').waitFor()
  await uploaded(page)
  await shot(page, '05-photos')
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines.slice(0, 9))
  await shot(page, '06-lines')

  await context.setOffline(true)
  await enterLines(page, sampleLines.slice(9))
  await page.getByText('Offline. Saving to this device.').waitFor()
  await page.getByRole('button', { name: 'Next: count 20 lines' }).click()
  await page.getByRole('heading', { name: 'Count what arrived' }).waitFor()
  assert.equal(await page.getByText('Not counted').count(), 20, 'nothing is counted for you')
  await shot(page, '07-count-offline')

  // The phone closes the app halfway through. It opens again without a signal, with the work still there.
  const one = page.getByRole('listitem').filter({ hasText: sampleLines[0][0] })
  await one.getByRole('button', { name: /^All here/ }).click()
  await one.getByRole('button', { name: /^One less/ }).click()
  await one.getByRole('button', { name: /^One less/ }).click()
  await page.getByText('19 of 20 left to count').waitFor()
  await page.reload()
  await page.getByText('19 of 20 left to count').waitFor()
  assert.equal(await one.getByLabel(/how many arrived/).inputValue(), '10')
  await one.getByRole('button', { name: 'Add a photo, note or date' }).click()
  await one.getByRole('button', { name: 'Add a photo (optional)' }).click()
  await takePhoto(page)
  await one.getByLabel('Note (optional)').fill('Two trays missing from the rack')
  await shot(page, '08-problem')
  await one.getByRole('button', { name: 'Save problem' }).click()
  await one.getByText('Saved.', { exact: true }).waitFor()
  await one.getByRole('button', { name: 'Done' }).click()
  for (const [name] of sampleLines.slice(1)) {
    await page.getByRole('button', { name: `All here: ${name}` }).click()
  }
  await page.getByText('Every line is counted.').waitFor()
  await page.getByRole('button', { name: 'Next: review' }).click()
  const finish = page.getByRole('button', { name: 'Finish delivery' })
  assert.equal(await finish.isDisabled(), true, 'the driver’s answer comes first')
  await page.getByText('Ask the driver to write this on the invoice').waitFor()
  await page.getByRole('button', { name: 'Driver agreed' }).click()
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.footer-action button')!.disabled)
  await shot(page, '09-review')
  await finish.click()
  await page.getByText('Finished by').waitFor()
  await shot(page, '10-finished-offline')

  const pass = await page.evaluate(() => JSON.parse(localStorage.getItem('aislehive_pass')!).pass as string)
  // Signing out offline warns first, and leaves nothing for the next person to read.
  await page.locator('.person summary').click()
  await page.locator('.person').getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('heading', { name: '1 delivery waiting to upload' }).waitFor()
  await shot(page, '11-sign-out-warning')
  await page.getByRole('button', { name: 'Sign out anyway' }).click()
  await page.getByRole('heading', { name: 'No signal' }).waitFor()
  await page.getByText('1 delivery is saved on this device').waitFor()
  await shot(page, '12-signed-out-offline')
  await page.goto(`${web.site}/deliveries`)
  await page.getByRole('heading', { name: 'No signal' }).waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /Bread|Leo|Valley/)
  const left = await page.evaluate(async () => {
    const all: unknown[] = [JSON.stringify(localStorage)]
    const open = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open('aislehive'); r.onsuccess = () => resolve(r.result) })
    for (const name of ['mine', 'cache', 'outbox']) {
      const rows = await new Promise<Record<string, unknown>[]>((resolve) => { const r = open.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result) })
      for (const row of rows) {
        const { sealed, ...rest } = row
        all.push(JSON.stringify(rest), new TextDecoder('latin1').decode(sealed as ArrayBuffer))
      }
    }
    return all.join('\n')
  })
  assert.doesNotMatch(left, /Bread|Valley|received|Leo Park|JFIF/)
  assert.ok(!left.includes(pass), 'the upload pass isn’t left readable')

  // The next person signs in. The first person's work uploads under their own name, once.
  await context.setOffline(false)
  await pin(page, db.maple, 'manager', true)
  await uploaded(page)
  await page.goto(`${web.site}/deliveries`)
  await page.getByRole('button', { name: /Valley Bakery.*20 lines · Leo/s }).waitFor()
  await shot(page, '24-list')
  await page.getByRole('button', { name: /Valley Bakery.*20 lines · Leo/s }).click()
  await page.getByText('Two trays missing from the rack').waitFor()
  await page.getByText('Photos can show costs. Use your own login to open them.').waitFor()
  assert.equal(await page.getByText('counting this now').count(), 0, 'nobody counts a finished delivery')
  await shot(page, '13-manager-pin')
  const { rows } = await db.owner.query(
    `select e.kind, count(*)::int as n, count(distinct e.member_id)::int as people from delivery_events e
     join stores s on s.id = e.store_id where s.name = $1 group by e.kind`, [db.maple],
  )
  const found = Object.fromEntries(rows.map((r) => [r.kind, r.n]))
  assert.deepEqual([found.start, found.page, found.line, found.finish], [1, 1, 20, 1])
  assert.ok(rows.every((r) => r.people === 1))
  assert.equal((await db.owner.query('select 1 from delivery_photos')).rowCount, 2)
  await context.close()

  // A manager's own login opens the photo and asks for a better one.
  const own = await phone()
  await ownLogin(own.page, db.maple, 'manager')
  await own.page.goto(`${web.site}/deliveries`)
  await own.page.getByRole('button', { name: /Valley Bakery/ }).click()
  await own.page.getByRole('button', { name: /Invoice page 1/ }).click()
  await own.page.waitForFunction(() => document.querySelector<HTMLImageElement>('.photo img')!.naturalWidth > 2000)
  await shot(own.page, '14-manager-photo')
  await own.page.getByRole('button', { name: 'Ask for a new photo' }).click()
  await own.page.getByLabel('What’s hard to read?').fill('The bottom lines are cut off')
  await own.page.getByRole('button', { name: 'Ask for a new photo' }).click()
  await own.page.getByText('asked for a new photo: The bottom lines are cut off').waitFor()
  await own.page.goBack()
  await own.page.getByRole('heading', { name: 'Page 1 is hard to read' }).waitFor()
  await shot(own.page, '15-manager-detail')
  await own.page.getByRole('button', { name: `Correct ${sampleLines[0][0]}` }).click()
  await own.page.getByLabel('Received').fill('11')
  await own.page.getByLabel('Why?').fill('Found one on the truck')
  await shot(own.page, '16-correct')
  await own.page.getByRole('button', { name: 'Save correction' }).click()
  await own.page.getByText('When finished: billed 12, received 10.').waitFor()
  await own.context.close()

  // Accounting can look, but not change anything.
  const accounting = await phone()
  await ownLogin(accounting.page, db.maple, 'accounting')
  await accounting.page.goto(`${web.site}/invoices/deliveries`)
  await accounting.page.getByRole('button', { name: /Valley Bakery/ }).click()
  await accounting.page.getByRole('button', { name: /Invoice page 1/ }).waitFor()
  assert.equal(await accounting.page.getByRole('button', { name: /Correct|Take a new photo|Start/ }).count(), 0)
  await shot(accounting.page, '17-accounting')
  await accounting.context.close()
})

test('“No signal” opens by itself after a failed retry, and when the browser never notices', { skip }, async () => {
  const link = await startWeakLink(web.site)
  const { context, page } = await phone()
  try {
    // Keeps the count of "online" events through reloads.
    await page.addInitScript(() => addEventListener('online', () => sessionStorage.setItem('online', String(Number(sessionStorage.getItem('online')) + 1))))
    const heard = () => page.evaluate(() => Number(sessionStorage.getItem('online')))
    const noSignal = () => page.getByRole('heading', { name: 'No signal' }).waitFor()
    const signIn = () => page.getByRole('button', { name: 'Sign in' }).waitFor()
    const person = db.person(db.harbor, 'team_member')
    await page.goto(`${link.site}/sign-in?own`)
    await page.getByLabel('Email').fill(person.email)
    await page.getByLabel('Password').fill(person.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
    await openDeliveries(page, link.site)
    await context.clearCookies()

    // Wi-Fi works but the internet doesn't: the browser stays "online" and never says it's back.
    link.down = true
    await page.goto(`${link.site}/sign-in?own`)
    await noSignal()
    await page.waitForTimeout(4000)
    await noSignal()
    assert.equal(await page.evaluate(() => navigator.onLine), true)
    link.down = false
    await signIn()
    assert.equal(await heard(), 0, 'nothing announced the signal')

    // The signal comes back, but the first two reloads fail.
    await context.setOffline(true)
    await page.goto(`${link.site}/sign-in?own`)
    await noSignal()
    link.pagesToLose = 2
    await context.setOffline(false)
    await signIn()
    assert.equal(link.pagesLost, 2, 'both early reloads really failed')
    assert.ok(await heard() > 0)

    // The kept Deliveries page has its own "No signal" screen.
    await page.evaluate(async () => { localStorage.clear() })
    link.down = true
    await page.goto(`${link.site}/deliveries`)
    await page.getByText('Signing in needs a signal.').waitFor()
    link.pagesToLose = 1
    link.pagesLost = 0
    link.down = false
    await signIn().catch(async () => assert.fail(await page.locator('body').innerText()))
    assert.equal(link.pagesLost, 1)
  } finally {
    await context.close()
    await link.stop()
  }
})

test('a report after finishing goes from a team member to a manager', { skip }, async () => {
  const { context, page } = await phone({ store: db.harbor })
  await pin(page, db.harbor, 'team_member')
  await openDeliveries(page)
  await begin(page, 'Lakeside Grocers')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines.slice(0, 1))
  await page.getByRole('button', { name: 'Next: count 1 line' }).click()
  await page.getByRole('button', { name: `All here: ${sampleLines[0][0]}` }).click()
  await page.getByRole('button', { name: 'Next: review' }).click()
  await page.getByRole('button', { name: 'Finish delivery' }).click()
  await page.getByText('Finished by').waitFor()
  assert.equal(await page.getByRole('button', { name: /^Correct/ }).count(), 0, 'a team member can’t correct')
  await uploaded(page)

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Report something found later' }).click()
  await page.getByLabel('Item').selectOption(sampleLines[0][0])
  await page.getByLabel('Note').fill('4.90 worth of bread crushed')
  await page.getByRole('button', { name: 'Send to a manager' }).click()
  await page.getByText('numbers that look like one').waitFor()
  await page.getByLabel('Note').fill('Three loaves crushed inside the case')
  await page.getByRole('button', { name: 'Add a photo' }).click()
  await takePhoto(page)
  await page.getByText('Photo added.').waitFor()
  await shot(page, '25-report')
  await page.getByRole('button', { name: 'Send to a manager' }).click()
  await page.getByText('Waiting for a manager.').waitFor()
  await page.getByText('Not uploaded yet').first().waitFor()
  await context.setOffline(false)
  await uploaded(page)
  await page.getByText('Not uploaded yet').first().waitFor({ state: 'detached' })
  await shot(page, '26-report-sent')
  await context.close()

  // Another phone finished a short delivery without a driver answer.
  await db.owner.query(`
    with d as (insert into deliveries (id, store_id, vendor_id, finished_at)
      select gen_random_uuid(), store_id, id, now() from vendors where name = 'Lakeside Grocers' returning *),
    m as (select id, store_id from members where store_id = (select store_id from d) and role = 'team_member' limit 1),
    l as (select gen_random_uuid() as id)
    insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
    select gen_random_uuid(), d.store_id, d.id, m.id, e.kind, e.data, now() from d, m, l, lateral (values
      (1, 'start', jsonb_build_object('vendorId', d.vendor_id, 'vendor', 'Lakeside Grocers')),
      (2, 'line', jsonb_build_object('lineId', l.id, 'name', 'Oat Milk 1.25 L', 'billed', 4, 'unit', 'case')),
      (3, 'count', jsonb_build_object('lineId', l.id, 'received', 3, 'settles', false)),
      (4, 'finish', '{}'::jsonb)) e (n, kind, data) order by e.n`)
  const manager = await phone()
  await ownLogin(manager.page, db.harbor, 'manager')
  await manager.page.getByText('something found after finishing to check').waitFor()
  await manager.page.goto(`${web.site}/deliveries`)
  await manager.page.getByRole('button', { name: /Lakeside.*Driver’s answer missing/s }).waitFor()
  await shot(manager.page, '27-list')
  await manager.page.getByRole('button', { name: /Lakeside.*1 report waiting for a manager/s }).click()
  await manager.page.getByText('Three loaves crushed inside the case').first().waitFor()
  await shot(manager.page, '28-manager-report')
  await manager.page.getByRole('button', { name: 'Accept', exact: true }).click()
  await manager.page.getByText(`Accepted by ${db.person(db.harbor, 'manager').name}`).waitFor()
  await shot(manager.page, '29-accepted')
  await manager.page.goto(`${web.site}/deliveries`)
  await manager.page.getByRole('button', { name: /Driver’s answer missing/ }).click()
  await manager.page.locator('.badge', { hasText: 'Driver’s answer missing' }).waitFor()
  await shot(manager.page, '30-driver-missing')
  await manager.context.close()

  // The team member sees the decision, but not the mark for managers.
  const again = await phone({ store: db.harbor })
  await pin(again.page, db.harbor, 'team_member')
  await openDeliveries(again.page)
  await again.page.getByRole('button', { name: /Lakeside/ }).nth(1).waitFor()
  assert.equal(await again.page.getByText('Driver’s answer missing').count(), 0)
  await again.context.close()
})

test('a blurry or dark photo gets a warning before it is accepted', { skip }, async () => {
  const { context, page } = await phone({ browser: blurry })
  await ownLogin(page, db.harbor, 'team_member')
  await openDeliveries(page)
  await begin(page, 'Bay Produce')
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByText('This looks blurry.').waitFor()
  await page.getByText('This looks dark.').waitFor()
  await shot(page, '18-blurry')
  await page.getByRole('button', { name: 'Retake' }).click()
  await page.getByRole('button', { name: 'Take photo' }).waitFor()
  await context.close()
})

test('a blocked camera explains how to allow it, and only own devices offer a file', { skip }, async () => {
  for (const shared of [true, false]) {
    const { context, page } = await phone({ store: shared ? db.harbor : undefined, camera: false })
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Blocked', 'NotAllowedError'))
    })
    if (shared) await pin(page, db.harbor, 'manager')
    else await ownLogin(page, db.harbor, 'admin')
    await openDeliveries(page)
    await begin(page, shared ? 'North Dairy' : 'Coast Dry Goods')
    await page.getByRole('heading', { name: 'The camera is blocked' }).waitFor()
    assert.equal(await page.getByText('Choose a photo file').count(), shared ? 0 : 1)
    assert.equal(await page.locator('input[type=file]').count(), shared ? 0 : 1)
    await shot(page, shared ? '19-blocked-shared' : '20-blocked-own')
    await page.getByRole('button', { name: 'Continue without a photo' }).click()
    await page.getByRole('heading', { name: 'Enter the lines' }).waitFor()
    await context.close()
  }
})

test('two people on one delivery see each other and settle a different count', { skip }, async () => {
  const [a, b] = await Promise.all([phone({ store: db.harbor }), phone()])
  await Promise.all([pin(a.page, db.harbor, 'team_member'), ownLogin(b.page, db.harbor, 'manager')])
  await Promise.all([openDeliveries(a.page), openDeliveries(b.page)])
  await begin(a.page, 'Two Rivers Foods')
  await takePhoto(a.page)
  await a.page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(a.page, sampleLines.slice(0, 2))
  await a.page.getByRole('button', { name: 'Next: count 2 lines' }).click()
  await a.page.getByRole('button', { name: `All here: ${sampleLines[0][0]}` }).click()
  await a.page.getByText('1 of 2 left to count').waitFor()
  await uploaded(a.page)

  await b.page.reload()
  await b.page.getByText('Mia is counting this now').waitFor()
  await b.page.getByRole('button', { name: /Two Rivers Foods/ }).click()
  await b.page.getByRole('button', { name: 'Join and help count' }).click()
  await b.page.getByText('Mia is counting this now').waitFor()
  await b.page.getByRole('button', { name: `One less ${sampleLines[0][0]}` }).click()
  await b.page.getByText('Two people counted this differently. Which is right?').waitFor()
  await shot(b.page, '21-two-counts')
  await b.page.getByRole('button', { name: '12 (Mia)' }).click()
  await b.page.getByText('Two people counted this differently').waitFor({ state: 'detached' })
  await Promise.all([a.context.close(), b.context.close()])
})

test('counting goes on after the server signs someone out, and a manager decides on held work', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  await pin(page, db.maple, 'team_member')
  await openDeliveries(page)
  await begin(page, 'Green Valley Dairy')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, sampleLines.slice(0, 2))
  await page.getByRole('button', { name: 'Next: count 2 lines' }).click()
  await uploaded(page)
  await db.owner.query('delete from sessions')
  await db.owner.query('update upload_passes set expires_at = now()')
  await page.getByRole('button', { name: `One more ${sampleLines[1][0]}` }).click()
  await page.getByText('You were signed out while the signal was gone.').waitFor()
  await page.getByText('1 of 2 left to count').waitFor()
  await uploaded(page)
  await context.close()

  const manager = await phone()
  await ownLogin(manager.page, db.maple, 'manager')
  await manager.page.goto(`${web.site}/deliveries`)
  await manager.page.getByRole('button', { name: /Green Valley Dairy.*Accept or reject/ }).click()
  await manager.page.getByText(`Counted ${sampleLines[1][0]}: 1 case`).waitFor()
  await shot(manager.page, '23-held')
  await manager.page.getByRole('button', { name: 'Accept', exact: true }).click()
  await manager.page.getByText('Held for you').waitFor({ state: 'detached' })
  await manager.page.getByText('1 case', { exact: true }).waitFor()
  await manager.context.close()
})

test('old waiting work asks for a manager, on every screen', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  await pin(page, db.maple, 'team_member')
  await openDeliveries(page)
  await context.route('**/api/upload', (route) => route.abort())
  await begin(page, 'Hill Farm Eggs')
  await page.getByRole('button', { name: 'Take photo' }).waitFor()
  await page.evaluate(() => new Promise<void>((resolve) => {
    const request = indexedDB.open('aislehive')
    request.onsuccess = () => {
      const store = request.result.transaction('outbox', 'readwrite').objectStore('outbox')
      store.getAll().onsuccess = (event) => {
        for (const row of (event.target as IDBRequest).result) store.put({ ...row, madeAt: new Date(Date.now() - 50 * 3600_000).toISOString() })
        store.transaction.oncomplete = () => { request.result.close(); resolve() }
      }
    }
  }))
  await page.goto(`${web.site}/`)
  await page.getByText('Show this to a manager').waitFor()
  await page.getByText('2 days ago').waitFor()
  await shot(page, '22-waiting-too-long')
  await context.close()
})

test('offline screens fit small phones and nothing sits under the bottom action', { skip }, async () => {
  const { context, page } = await phone()
  await page.setViewportSize({ width: 320, height: 640 })
  await ownLogin(page, db.maple, 'admin')
  await openDeliveries(page)
  await begin(page, 'Long Name Wholesale Produce and Dairy')
  await takePhoto(page)
  await page.getByRole('button', { name: 'Next: enter the lines' }).click()
  await enterLines(page, [['Organic Extra Large Free Range Brown Eggs, 18 count carton', 9999, 'case', '0'], ['Milk', 2, 'single', '0']])
  const fits = async (where: string, heading: string) => {
    await page.getByRole('heading', { name: heading }).first().waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, where)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const covered = await page.evaluate(() => {
      const last = [...document.querySelectorAll('main > :not(.footer-action)')].at(-1)!.getBoundingClientRect()
      const bar = document.querySelector('.footer-action, .bar')!.getBoundingClientRect()
      return last.bottom > bar.top
    })
    assert.equal(covered, false, where)
  }
  await fits('lines', 'Enter the lines')
  await page.getByRole('button', { name: 'Next: count 2 lines' }).click()
  await page.getByRole('button', { name: 'One less Milk' }).click()
  await page.getByText('1 of 2 left to count').waitFor()
  await fits('count', 'Count what arrived')
  await page.getByRole('button', { name: 'Next: review' }).click()
  await fits('review', 'Review and finish')
  await page.getByRole('button', { name: 'Driver already left' }).click()
  await page.getByRole('button', { name: 'Finish with 1 not counted' }).click()
  await page.getByText('Finished by').waitFor()
  await fits('finished', 'Billed and received')
  await context.close()
})
