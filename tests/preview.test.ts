import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { chrome, freePort } from './setup.ts'

let web: ChildProcess
let site: string

before(async () => {
  const port = await freePort()
  site = `http://localhost:${port}/preview`
  web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', 'localhost', '-p', String(port)], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, NODE_ENV: 'development' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const deadline = Date.now() + 60_000
  while (!(await fetch(`${site}/dashboard`).catch(() => null))?.ok) {
    if (Date.now() > deadline || web.exitCode !== null) throw new Error('The preview did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
})
after(async () => {
  if (!web || web.exitCode !== null) return
  const stopped = new Promise((resolve) => web.once('exit', resolve))
  web.kill()
  await stopped
})

const get = async (screen: string, as: string, extra = '') => {
  const response = await fetch(`${site}/${screen}?as=${as}${extra}`)
  const html = await response.text()
  const main = html.match(/<main.*?<\/main>/s)?.[0] ?? ''
  const text = main.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  return { status: response.status, html, main, text }
}
const records = [
  'record/claim-104', 'record/claim-103', 'record/claim-102', 'record/claim-98', 'record/invoice-4812', 'record/invoice-771',
  'record/filed', 'record/sales-week', 'record/delivery-invoice-771', 'record/price-changes', 'record/stock-milk', 'record/stock-yogurt', 'record/sales-milk',
]
const screens = ['dashboard', 'ask', 'invoices/credits', 'inventory', 'invoices', 'more', ...records]

test('every screen agrees on $52.80 open and $42.00 recovered', async () => {
  const [home, credits, ask] = await Promise.all(['dashboard', 'invoices/credits', 'ask'].map((s) => get(s, 'admin')))
  assert.match(home.text, /Open credits \$52\.80/)
  assert.match(home.text, /\$42\.00 recovered of \$94\.80 claimed/)
  assert.doesNotMatch(home.text, /Metro Dry Goods|Paid/)
  assert.match(credits.text, /\$52\.80 open/)
  assert.match(credits.text, /\$42\.00 recovered/)
  assert.match(ask.text, /Three open claims total \$52\.80/)
  assert.match(ask.text, /Valley Bakery, \$9\.80 [^$]*still a draft/)
})

test('Ask counts exactly the sources it links to, and every link opens', async () => {
  const { main, text } = await get('ask', 'admin')
  const counts = [...text.matchAll(/· (\d+) sources/g)].map((m) => Number(m[1]))
  const lists = [...main.matchAll(/<ul class="sources">.*?<\/ul>/gs)].map((m) => [...m[0].matchAll(/href="\/preview\/([^?"]+)/g)].map((l) => l[1]))
  assert.deepEqual(counts, lists.map((l) => l.length))
  assert.deepEqual(lists[0], ['record/claim-104', 'record/claim-103', 'record/claim-102'])
  assert.doesNotMatch(text, /order/i)
  for (const link of lists.flat()) assert.equal((await get(link, 'admin')).status, 200, link)
})

test('with a PIN, no role receives costs, claim amounts or profit', async () => {
  for (const role of ['admin-pin', 'manager-pin', 'accounting-pin']) {
    for (const screen of screens) {
      const { html } = await get(screen, role)
      if (screen !== 'record/price-changes') assert.doesNotMatch(html, /\$\d+\.\d\d/, `${role} on ${screen}`)
      assert.doesNotMatch(html, /9\.80|52\.80|4\.90|3\.19|3\.38|CostCents|amountCents|Cost went up/, `${role} on ${screen}`)
      assert.doesNotMatch(html, /4,280|428000|Sales today/, `${role} on ${screen}`)
      assert.doesNotMatch(html, /open claim|Open credits|Claim #|trays short|damaged case/i, `${role} on ${screen}`)
      if (screen.startsWith('record/claim-')) assert.equal((await get(screen, role)).status, 404, `${role} on ${screen}`)
    }
  }
  assert.match((await get('record/price-changes', 'manager')).text, /\$3\.19/)
})

test('team members see no dollar amounts and no credits, with a PIN or their own login', async () => {
  for (const who of ['team_member', 'team_member-pin']) {
    for (const screen of screens) {
      const { html, status } = await get(screen, who)
      assert.doesNotMatch(html, /\$\d+\.\d\d|amountCents|CostCents|Open credits|Valley Bakery/, `${who} on ${screen}`)
      const allowed = ['dashboard', 'inventory', 'record/stock-milk', 'record/stock-yogurt'].includes(screen)
      assert.equal(status, allowed ? 200 : 404, `${who} on ${screen}`)
    }
  }
})

test('approvals show only to people who can approve, and "all caught up" replaces the card', async () => {
  for (const who of ['admin', 'manager']) assert.match((await get('dashboard', who)).main, /<section class="approval /)
  const calm = await get('dashboard', 'admin', '&state=caught-up')
  assert.doesNotMatch(calm.main, /<section class="approval /)
  assert.match(calm.text, /All clear, Rosa\./)
  assert.doesNotMatch((await get('dashboard', 'accounting')).main, /<section class="approval /)
  assert.doesNotMatch((await get('invoices/credits', 'accounting')).main, /<section class="approval /)
  assert.doesNotMatch((await get('invoices/credits', 'manager-pin')).text, /Approve & send/)
})

test('with a PIN, the approval card says only that something is waiting', async () => {
  for (const who of ['admin-pin', 'manager-pin']) {
    const { main } = await get('dashboard', who)
    const card = main.match(/<section class="approval .*?<\/section>/s)![0]
    assert.equal(card.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), 'Needs approval Something needs your approval. Sign in with your own login to see it.')
    assert.doesNotMatch(card, /href|<button|claim|amount/i)
  }
  assert.match((await get('dashboard', 'manager')).text, /2 trays short\. \$9\.80 claim ready\./)
})

test('every claim badge has its icon and its word', async () => {
  const html = (await (await fetch(site)).text()).replace(/<!--.*?-->/g, '')
  for (const [kind, icon, word] of [
    ['approved', 'check', 'Approved'], ['partly', 'contrast', 'Partly paid'], ['denied', 'x', 'Denied'],
    ['cancelled', 'x', 'Cancelled'], ['needs-check', 'triangle-alert', 'Needs a check'],
  ]) assert.match(html, new RegExp(`<span class="badge ${kind}"><svg[^>]*lucide-${icon}[ "][^>]*>(?:(?!</svg>).)*</svg>${word}</span>`), word)
})

test('the sales card shows a day’s amount only when another day is tapped', { skip: chrome ? false : 'Chrome isn’t installed.' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, args: process.getuid?.() === 0 ? ['--no-sandbox'] : [] })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
    await page.goto(`${site}/dashboard?as=admin`, { waitUntil: 'networkidle' })
    const line = page.locator('.sales > .note')
    const bars = page.locator('.sales-bars button')
    const top = async () => (await bars.first().boundingBox())!.y - (await page.locator('.sales').boundingBox())!.y
    assert.equal(await line.textContent(), '')
    const before = await top()
    await bars.nth(4).click()
    assert.equal(await line.textContent(), 'Sunday: $4,158')
    assert.equal(await top(), before, 'the bars stay still')
    await bars.last().click()
    assert.equal(await line.textContent(), '')
  } finally { await browser.close() }
})

test('stock appears only for counted items, never from a delivery alone', async () => {
  const { text } = await get('inventory', 'manager')
  assert.match(text, /Whole Milk, 1 gal About 14 gallons May run out Friday/)
  assert.match(text, /Country White Bread Not counted Count it once to see stock/)
  assert.doesNotMatch(text, /trays/)
})

test('a PIN or a team member gets no arrow, link or picture that leads to an invoice', async () => {
  for (const who of ['admin-pin', 'manager-pin', 'accounting-pin', 'team_member', 'team_member-pin']) {
    for (const screen of screens) {
      const { html, status } = await get(screen, who)
      // A "not found" page repeats its own address, so there the refusal itself is what counts.
      if (screen.startsWith('record/invoice')) assert.equal(status, 404, `${who} on ${screen}`)
      else assert.doesNotMatch(html, /record\/invoice-|Sample invoice|class="paper"/, `${who} on ${screen}`)
    }
    assert.equal((await get('record/sales-week', who)).status, 404, who)
  }
  assert.match((await get('dashboard', 'manager')).html, /record\/invoice-4812/)
})

test('every proof arrow has a name and opens a record this person may see', async () => {
  for (const who of ['admin', 'accounting', 'admin-pin', 'manager-pin', 'accounting-pin', 'team_member']) {
    for (const screen of ['dashboard', 'invoices/credits', 'inventory']) {
      const { main } = await get(screen, who)
      for (const [arrow] of main.matchAll(/<a[^>]*class="proof-arrow"[^>]*>/g)) {
        assert.match(arrow, /aria-label="Open [^"]+"/)
        const to = arrow.match(/href="\/preview\/([^?"]+)/)![1]
        assert.equal((await get(to, who)).status, 200, `${who}: ${screen} to ${to}`)
      }
    }
  }
})

test('the last bar of the sales chart is today, and the bars match the total', async () => {
  const { main, text } = await get('dashboard', 'admin')
  const bars = [...main.matchAll(/aria-label="([^"]+): \$([\d,]+)"/g)].map((m) => [m[1], m[2]])
  assert.equal(bars.length, 7)
  assert.deepEqual(bars.at(-1), ['Today', '4,280'])
  assert.equal(bars.filter(([day]) => day === 'Today').length, 1)
  assert.match(text, /Sales today \$4,280/)
})

test('loading never shows a number', async () => {
  const { text } = await get('dashboard', 'admin', '&state=loading')
  assert.doesNotMatch(text, /\d/)
})
