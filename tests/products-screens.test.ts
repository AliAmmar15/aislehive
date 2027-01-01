import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import { db, ownLogin, phone, pin, shot, skip, web } from './phone.ts'

const sample = path.join(import.meta.dirname, '../samples/item-list.csv')
const choose = (page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) => page.locator('input[type=file]').setInputFiles(file)
const csv = (text: string, name = 'items.csv') => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
const fits = async (page: Page, where: string) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} scrolls sideways`)
const imports = async () => (await db.owner.query('select 1 from item_imports')).rowCount

test('an admin uploads an item list, corrects a column, survives a lost reply and opens the proof', { skip }, async () => {
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.maple, 'admin')
  await page.goto(`${web.site}/pos`)
  await shot(page, 'products-01-pos')
  await page.getByRole('link', { name: 'Upload an item list' }).click()
  await page.getByText('Choose a file').waitFor()
  await shot(page, 'products-02-choose')
  await choose(page, sample)
  await page.getByRole('button', { name: 'Save 10 products' }).waitFor()
  await fits(page, 'checking')
  if (process.env.SCREENSHOTS) await page.screenshot({ path: path.join(process.env.SCREENSHOTS, 'products-03-check.png'), fullPage: true })

  // Swapping the price for the cost column is seen right away, then put back.
  await page.getByLabel('Selling price').selectOption({ label: 'Unit Cost' })
  await page.getByText('Cost $').first().waitFor({ state: 'detached' })
  assert.equal(await page.getByLabel('Cost for one').inputValue(), '', 'one column is never used twice')
  await page.getByLabel('Selling price').selectOption({ label: 'Retail' })
  await page.getByLabel('Cost for one').selectOption({ label: 'Unit Cost' })
  await page.getByText('Cost $3.38').waitFor()

  // The server saves it, but the reply never arrives.
  await page.route('**/api/products/import', async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
  await page.getByRole('button', { name: 'Save 10 products' }).click()
  await page.getByText('It won’t be saved twice.').waitFor()
  assert.equal(await imports(), 1)
  await page.getByRole('button', { name: 'Save 10 products' }).click()
  await page.getByRole('heading', { name: 'Item list saved' }).waitFor()
  await page.getByText('9 products added, 1 changed').waitFor()
  assert.equal(await imports(), 1, 'saved once')
  await shot(page, 'products-04-saved')

  await page.getByRole('link', { name: 'See products' }).click()
  await page.getByText('12 products', { exact: true }).waitFor()
  await fits(page, 'products')
  await shot(page, 'products-05-list')
  await page.getByPlaceholder('Name, barcode or vendor').fill('49000000111')
  await page.keyboard.press('Enter')
  await page.getByText('1 product found').waitFor()
  await page.getByRole('link', { name: /Whole milk/ }).click()
  await page.getByRole('heading', { name: 'Whole milk, 1 gal' }).waitFor()
  await page.getByText('24.7%').waitFor()
  await shot(page, 'products-06-product')
  await page.getByRole('link', { name: 'Open the file this cost came from' }).click()
  await page.getByRole('heading', { name: 'item-list.csv' }).waitFor()
  await page.getByText('Row 12: Paper towels').waitFor()
  await shot(page, 'products-07-file')

  // Small phones and laptops.
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const url of ['/products', '/pos', '/pos/upload']) {
      await page.goto(web.site + url)
      await page.getByRole('heading', { level: 1 }).waitFor()
      await fits(page, `${url} at ${width}`)
      await shot(page, `products-${width}${url.replaceAll('/', '-')}`)
    }
  }
  await context.close()
})

test('a file without headings, a bad file and no signal are explained, and nothing is saved', { skip }, async () => {
  const { context, page } = await phone()
  context.setDefaultTimeout(15_000)
  await ownLogin(page, db.harbor, 'admin')
  const before = await imports()
  await page.goto(`${web.site}/pos/upload`)
  await page.getByText('Choose a file').waitFor()
  await choose(page, csv('%PDF-1.7', 'list.pdf'))
  await page.getByText('This isn’t a file AisleHive can read').waitFor()
  await shot(page, 'products-08-bad-file')
  await choose(page, csv('10,Oat milk,4.00\n11,Soy milk,4.50\n'))
  await page.getByRole('heading', { name: 'Which column is the name?' }).waitFor()
  await page.getByLabel(/^Name/).selectOption('1')
  await page.getByLabel('Selling price').selectOption('2')
  await page.getByRole('button', { name: 'Save 2 products' }).waitFor()

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Save 2 products' }).click()
  await page.getByText('we don’t know if this was saved').waitFor()
  await shot(page, 'products-09-no-signal')
  assert.equal(await imports(), before)
  await context.setOffline(false)

  // Another admin saves first.
  await db.owner.query(`insert into item_imports (id, store_id, member_id, file_name, file_hash, added, changed, unchanged, skipped, problems)
    values (gen_random_uuid(), (select id from stores where name = $1), $2, 'other.csv', 'x', 0, 0, 0, 0, '[]')`, [db.harbor, db.person(db.harbor, 'admin').id])
  await page.getByRole('button', { name: 'Save 2 products' }).click()
  await page.getByText('Another file was saved since you checked').waitFor()
  await page.getByRole('button', { name: 'Save 2 products' }).click()
  await page.getByRole('heading', { name: 'Item list saved' }).waitFor()
  await context.close()
})

test('with a PIN, a manager sees prices and never costs', { skip }, async () => {
  const { context, page } = await phone({ store: db.maple })
  context.setDefaultTimeout(15_000)
  await pin(page, db.maple, 'manager')
  await page.goto(`${web.site}/products`)
  await page.getByText('Costs and margins are hidden with a PIN').waitFor()
  await page.getByText('$4.49').waitFor()
  assert.equal(await page.getByText('Priced below cost').count(), 0)
  await shot(page, 'products-10-pin')
  await page.getByRole('link', { name: /Whole milk/ }).click()
  await page.getByText('Selling price').first().waitFor()
  assert.doesNotMatch(await page.content(), /3\.38|24\.7/)
  await context.close()
})
