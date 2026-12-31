import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before } from 'node:test'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { sampleLines, sampleVendor } from '../samples/invoice-20-lines.ts'
import type { Role } from '../scripts/database.ts'
import { chrome, madeUpDatabase, startWeb } from './setup.ts'

// Uses the real screens in Chrome, with a pretend camera pointed at the made-up invoice.
// Each test file that imports this gets its own database, web server and browsers.
export const skip = chrome ? false : 'Chrome isn’t installed. Install it or set CHROME_PATH.'
const shots = process.env.SCREENSHOTS

export let db: Awaited<ReturnType<typeof madeUpDatabase>>
export let web: Awaited<ReturnType<typeof startWeb>>
export let clear: Browser, blurry: Browser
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

export async function phone(options: { store?: string; camera?: boolean; browser?: Browser } = {}) {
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
export async function pin(page: Page, store: string, role: Role, alreadyThere = false) {
  const person = db.person(store, role)
  if (!alreadyThere) await page.goto(`${web.site}/sign-in`)
  await page.getByRole('button', { name: person.name }).click()
  for (const digit of person.pin) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
}
export async function ownLogin(page: Page, store: string, role: Role) {
  const person = db.person(store, role)
  await page.goto(`${web.site}/sign-in?own`)
  await page.getByLabel('Email').fill(person.email)
  await page.getByLabel('Password').fill(person.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
}
export const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) })
}
/** Opens Deliveries and waits until this device can open it without a signal. */
export async function openDeliveries(page: Page, site = web.site) {
  await page.goto(`${site}/deliveries`)
  await page.getByRole('button', { name: 'Start a delivery' }).waitFor()
  await page.waitForFunction(async () => {
    const files = await caches.open('aislehive-files-1')
    const loaded = performance.getEntriesByType('resource').map((r) => r.name).filter((url) => url.includes('/_next/static/'))
    const kept = await Promise.all(['/deliveries', ...loaded].map((url) => files.match(url)))
    return kept.every(Boolean) && localStorage.getItem('aislehive_pass')
  })
}
export async function begin(page: Page, vendor: string) {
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
export async function takePhoto(page: Page, names: string[] = []) {
  await page.getByRole('button', { name: 'Take photo' }).waitFor()
  if (names[0]) await shot(page, names[0])
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Use photo' }).waitFor()
  if (names[1]) await shot(page, names[1])
  await page.getByRole('button', { name: 'Use photo' }).click()
  await page.locator('dialog.camera').waitFor({ state: 'detached' })
}
export async function enterLines(page: Page, lines: typeof sampleLines) {
  for (const [name, billed, unit] of lines) {
    await page.getByLabel('Item').fill(name)
    await page.getByLabel('Billed').fill(String(billed))
    await page.getByText(unit === 'case' ? 'Case' : 'Single', { exact: true }).click()
    await page.getByRole('button', { name: 'Add line' }).click()
    await page.locator('ol.list strong', { hasText: name }).waitFor()
  }
}
export const waiting = (page: Page) => page.evaluate(() => new Promise<{ id: string; deliveryId: string; type: string }[]>((resolve) => {
  const request = indexedDB.open('aislehive')
  request.onsuccess = () => {
    const all = request.result.transaction('outbox').objectStore('outbox').getAll()
    all.onsuccess = () => { request.result.close(); resolve(all.result) }
  }
}))
export const uploaded = async (page: Page) => {
  const deadline = Date.now() + 60_000
  while ((await waiting(page)).length) {
    if (Date.now() > deadline) throw new Error('Work never uploaded')
    await page.waitForTimeout(100)
  }
}
