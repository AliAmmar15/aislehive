import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import { db, ownLogin, phone, pin, shot, skip, web } from './phone.ts'

const sample = path.join(import.meta.dirname, '../samples/sales-report.csv')
const choose = (page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) => page.locator('input[type=file]').setInputFiles(file)
const csv = (text: string, name = 'sales.csv') => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
const fits = async (page: Page, where: string) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} scrolls sideways`)
const whole = async (page: Page, name: string) => {
  if (process.env.SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SCREENSHOTS, `${name}.png`), fullPage: true })
}
const reports = async () => (await db.owner.query('select 1 from sales_imports')).rowCount

test('an admin uploads a sales report, survives a lost reply, follows a number to its row and undoes it', { skip }, async () => {
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'admin')
  await page.goto(`${web.site}/sales`)
  await page.getByRole('heading', { name: 'No sales yet' }).waitFor()
  await page.getByRole('link', { name: 'Upload a sales report' }).click()
  await page.getByText('Choose a file').waitFor()
  await choose(page, sample)
  await page.getByText('The same as the report’s own total on row 15.').waitFor()
  assert.equal(await page.getByLabel('First day').inputValue(), '2026-12-30')
  await fits(page, 'checking')
  await whole(page, 'sales-01-check')

  // The server saves it, but the reply never arrives.
  await page.route('**/api/sales/import', async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
  await page.getByRole('button', { name: 'Save these sales' }).click()
  await page.getByText('It won’t be saved twice.').waitFor()
  await page.getByRole('button', { name: 'Save these sales' }).click()
  await page.getByRole('heading', { name: 'Sales saved' }).waitFor()
  assert.equal(await reports(), 1, 'saved once')

  // Six more days, with one missing, so the chart has something to show.
  await page.goto(`${web.site}/pos/sales`)
  await choose(page, csv('Date,UPC,Description,Department,Qty,Net Sales\n' + [[24, 180], [25, 90.5], [26, 241], [28, 205.25], [29, 219]]
    .map(([day, amount]) => `12/${day}/2026,0049000000111,"Whole milk, 1 gal",Dairy,40,${amount}`).join('\n'), 'december.csv'))
  await page.getByText('5 days, each with its own total.').waitFor()
  assert.equal(await page.getByLabel('First day').count(), 0, 'a file with dates never asks for them')
  await page.getByRole('button', { name: 'Save these sales' }).click()
  await page.getByRole('link', { name: 'See sales' }).click()
  await page.getByText('$1,163.63').waitFor()
  await page.getByText('1 day of these 7 has no report').waitFor()
  await page.getByRole('button', { name: 'Sunday: No report' }).click()
  await page.locator('.sales > .note', { hasText: 'Sunday: No report' }).waitFor()
  await fits(page, 'sales')
  await whole(page, 'sales-02-sales')

  await page.goto(`${web.site}/sales?show=28`)
  await page.getByText('$1,163.63').waitFor()
  assert.equal(await page.locator('.sales-bars').count(), 0, 'the chart is only beside its own seven days')
  await page.getByRole('link', { name: /Wed, Dec 30, 2026/ }).click()
  await page.getByRole('heading', { name: 'Wed, Dec 30, 2026', level: 1 }).waitFor()
  await whole(page, 'sales-03-day')
  await page.getByRole('link', { name: /Whole milk/ }).click()
  await page.getByText('sales-report.csv, row 5').waitFor()
  await shot(page, 'sales-04-item')
  await page.goBack()
  await page.getByRole('link', { name: 'Open the report this total came from' }).click()
  await page.getByText('$227.88, row 15').waitFor()
  await page.getByRole('button', { name: 'Undo this upload' }).click()
  await whole(page, 'sales-05-undo')
  const fileUrl = page.url()

  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const url of ['/sales', '/pos', '/pos/sales', new URL(fileUrl).pathname]) {
      await page.goto(web.site + url)
      await page.getByRole('heading', { level: 1 }).waitFor()
      await fits(page, `${url} at ${width}`)
      if (url === '/sales') await whole(page, `sales-${width}`)
    }
  }
  await page.getByRole('button', { name: 'Undo this upload' }).click()
  await page.getByRole('button', { name: 'Yes, undo' }).click()
  await page.getByRole('heading', { name: 'This upload was undone' }).waitFor()
  await context.close()
})

test('a report without dates asks for them, and repeats, overlaps and wrong totals are explained', { skip }, async () => {
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.harbor, 'admin')
  const before = await reports()
  await page.goto(`${web.site}/pos/sales`)
  await choose(page, csv('Name,Net Sales\nOat milk,40.00\nTotal,45.00\n', 'week.csv'))
  await page.getByRole('heading', { name: 'The totals don’t match' }).waitFor()
  const wait = page.getByRole('button', { name: 'Choose the days first' })
  await wait.waitFor()
  assert.ok(await wait.isDisabled())
  await whole(page, 'sales-06-days')
  await page.getByLabel('First day').fill('2026-12-07')
  await page.getByLabel('Last day').fill('2026-12-13')
  await page.getByRole('heading', { name: 'Dec 7, 2026 to Dec 13, 2026' }).waitFor()
  await page.getByRole('button', { name: 'Save these sales' }).click()
  await page.getByText('$40.00 for Dec 7, 2026 to Dec 13, 2026.').waitFor()

  await page.goto(`${web.site}/pos/sales`)
  await choose(page, csv('Name,Net Sales\nOat milk,40.00\nTotal,45.00\n', 'copy.csv'))
  await page.getByRole('heading', { name: 'You already saved this file' }).waitFor()
  await choose(page, csv('Date,Name,Net Sales\n12/9/2026,Oat milk,9.00\n'))
  await page.getByRole('heading', { name: 'These days overlap an earlier report' }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Save these sales' }).isDisabled())
  await whole(page, 'sales-07-overlap')
  assert.equal(await reports(), before! + 1)

  // A report for several days opens as one total, without pretending to have daily ones.
  await page.goto(`${web.site}/sales`)
  await page.getByText('One total for all of these days').waitFor()
  assert.equal(await page.locator('.sales-bars').count(), 0)
  await context.close()
})

test('with a PIN, a manager sees no sales totals', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  context.setDefaultTimeout(15_000)
  await pin(page, db.maple, 'manager')
  await page.goto(`${web.site}/sales`)
  await page.getByText('Sales totals are hidden with a PIN').waitFor()
  assert.doesNotMatch(await page.content(), /\$\d+\.\d\d/)
  await shot(page, 'sales-08-pin')
  await context.close()
})
