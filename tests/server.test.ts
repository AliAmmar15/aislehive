import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { hashToken } from '../lib/secrets.ts'
import type { DemoPerson, Role } from '../scripts/database.ts'
import { freePort, madeUpDatabase } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: ChildProcess
let site: string

before(async () => {
  db = await madeUpDatabase()
  const port = await freePort()
  site = `http://localhost:${port}`
  web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', String(port)], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: db.appUrl },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const deadline = Date.now() + 30_000
  while (!(await fetch(`${site}/sign-in`).catch(() => null))?.ok) {
    if (Date.now() > deadline || web.exitCode !== null) throw new Error('The web server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
})
after(async () => {
  if (web && web.exitCode === null) {
    const stopped = new Promise((resolve) => web.once('exit', resolve))
    web.kill()
    await stopped
  }
  await db?.stop()
})

/** A browser with its own cookies, talking to the server directly instead of using the screens. */
class Browser {
  cookies = new Map<string, string>()

  constructor(sharedDeviceOf?: string) {
    if (sharedDeviceOf) this.cookies.set('aislehive_device', db.deviceTokens[sharedDeviceOf])
  }

  async request(url: string, method = 'GET', body?: object, headers: Record<string, string> = {}) {
    const response = await fetch(site + url, {
      method,
      redirect: 'manual',
      headers: {
        Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/)!
      if (value) this.cookies.set(name, value)
      else this.cookies.delete(name)
    }
    const text = await response.text()
    const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
    return { status: response.status, text, json, cookies: response.headers.getSetCookie() }
  }

  password = (p: DemoPerson, password = p.password) =>
    this.request('/api/sign-in/password', 'POST', { email: p.email, password })
  pin = (p: DemoPerson, pin = p.pin) => this.request('/api/sign-in/pin', 'POST', { memberId: p.id, pin })
}

async function signedIn(store: string, role: Role, kind: 'personal' | 'pin' = 'personal') {
  const browser = new Browser(kind === 'pin' ? store : undefined)
  const result = await browser[kind === 'pin' ? 'pin' : 'password'](db.person(store, role))
  assert.equal(result.status, 200)
  return browser
}

const wrongPin = (p: DemoPerson) => (p.pin === '2580' ? '2581' : '2580')
const costWords = /cost|profit|margin/i

test('signed-out visitors get no data and are sent to sign in', async () => {
  const visitor = new Browser()
  for (const url of ['/api/me', '/api/items', '/api/team']) assert.equal((await visitor.request(url)).status, 401, url)
  for (const url of ['/', '/team', '/more']) assert.equal((await visitor.request(url)).status, 307, url)
})

test('each role opens only its own tabs', async () => {
  const all = ['deliveries', 'inventory', 'invoices', 'sales', 'ask', 'review', 'products', 'reporting', 'team', 'pos', 'settings']
  const allowed: Record<Role, string[]> = {
    admin: all,
    manager: ['deliveries', 'inventory', 'invoices', 'sales', 'ask', 'review', 'products', 'reporting'],
    accounting: ['invoices', 'sales', 'ask', 'reporting'],
    team_member: ['deliveries', 'inventory'],
  }
  for (const role of Object.keys(allowed) as Role[]) {
    const browser = await signedIn(db.maple, role)
    for (const tab of all) {
      const { status } = await browser.request(`/${tab}`)
      assert.equal(status, allowed[role].includes(tab) ? 200 : 404, `${role} opening ${tab}`)
    }
  }
})

test('the bottom bar, More and the laptop sidebar show the right tabs for each role', async () => {
  const menus: Record<Role, { bar: string[]; more: string[]; side: string[] }> = {
    admin: {
      bar: ['', 'deliveries', 'inventory', 'ask', 'more'],
      more: ['invoices', 'sales', 'review', 'products', 'reporting', 'team', 'pos', 'settings'],
      side: ['', 'deliveries', 'inventory', 'ask', 'invoices', 'invoices/credits', 'sales', 'review', 'products', 'reporting', 'team', 'pos', 'settings'],
    },
    manager: {
      bar: ['', 'deliveries', 'inventory', 'ask', 'more'],
      more: ['invoices', 'sales', 'review', 'products', 'reporting'],
      side: ['', 'deliveries', 'inventory', 'ask', 'invoices', 'invoices/credits', 'sales', 'review', 'products', 'reporting'],
    },
    accounting: {
      bar: ['', 'ask', 'invoices', 'sales', 'reporting'],
      more: [],
      side: ['', 'ask', 'invoices', 'invoices/credits', 'sales', 'reporting'],
    },
    team_member: { bar: ['', 'deliveries', 'inventory'], more: [], side: ['', 'deliveries', 'inventory'] },
  }
  const links = (html = '') => [...html.matchAll(/<a[^>]* href="\/([^"]*)"/g)].map((m) => m[1])
  for (const [role, { bar, more, side }] of Object.entries(menus) as [Role, (typeof menus)[Role]][]) {
    const browser = await signedIn(db.maple, role)
    const home = (await browser.request('/')).text
    assert.deepEqual(links(home.match(/<nav class="bar".*?<\/nav>/s)?.[0]), bar, role)
    assert.deepEqual(links(home.match(/<aside.*?<\/aside>/s)?.[0]), side, role)
    const page = await browser.request('/more')
    assert.equal(page.status, more.length ? 200 : 404, role)
    if (more.length) assert.deepEqual(links(page.text.match(/<main.*?<\/main>/s)?.[0]), more, role)
  }
})

test('the finished app has no sample screens, and Credits follows Invoices access', async () => {
  const admin = await signedIn(db.maple, 'admin')
  for (const url of ['/preview', '/preview/dashboard', '/preview/ask', '/preview/record/claim-104']) {
    const { status, text } = await admin.request(url)
    assert.equal(status, 404, url)
    assert.doesNotMatch(text, /Valley Bakery/, url)
  }
  assert.equal((await admin.request('/invoices/credits')).status, 200)
  assert.equal((await (await signedIn(db.maple, 'team_member')).request('/invoices/credits')).status, 404)
})

test('with their own login, office roles get costs and team members do not', async () => {
  for (const role of ['admin', 'manager', 'accounting'] as const) {
    const { json } = await (await signedIn(db.maple, role)).request('/api/items')
    const milk = json.items.find((i: { name: string }) => i.name.startsWith('Whole milk'))
    assert.equal(milk.costCents, 338, role)
    assert.equal(milk.profitCents, 111, role)
  }
  const member = await signedIn(db.maple, 'team_member')
  const { json, text } = await member.request('/api/items')
  assert.equal(json.items.length, 3)
  assert.doesNotMatch(text, costWords)
  assert.doesNotMatch((await member.request('/')).text, costWords)
})

test('team members receive no dollar amounts anywhere in the real app', async () => {
  const prices = [449, 599, 149, 529, 489, 139]
  for (const store of [db.maple, db.harbor]) {
    for (const kind of ['personal', 'pin'] as const) {
      const member = await signedIn(store, 'team_member', kind)
      const { json } = await member.request('/api/items')
      assert.equal(json.items.length, 3)
      for (const item of json.items) assert.deepEqual(Object.keys(item).sort(), ['id', 'name'])
      for (const url of ['/', '/deliveries', '/inventory', '/api/items', '/api/me']) {
        const { status, text } = await member.request(url)
        assert.equal(status, 200, url)
        assert.doesNotMatch(text, /\$\d+\.\d\d|priceCents|costCents|profitCents|>Price</, `${kind} on ${url}`)
        for (const cents of prices) assert.ok(!text.includes((cents / 100).toFixed(2)), `${kind} on ${url}`)
      }
    }
  }
  const manager = await signedIn(db.maple, 'manager', 'pin')
  assert.match((await manager.request('/')).text, /\$4\.49/)
})

test('with a PIN on a shared device, nobody gets costs, not even a manager or admin', async () => {
  for (const role of ['admin', 'manager', 'accounting', 'team_member'] as const) {
    const browser = await signedIn(db.maple, role, 'pin')
    const { json, text } = await browser.request('/api/items')
    assert.equal(json.items.length, 3)
    assert.doesNotMatch(text, costWords, role)
    const page = (await browser.request('/')).text
    assert.doesNotMatch(page, /\$3\.38|\$1\.11|costCents/, role)
  }
})

test('a manager’s own login on a shared device shows costs and still signs out when idle', async () => {
  const browser = new Browser(db.maple)
  await browser.password(db.person(db.maple, 'manager'))
  assert.equal((await browser.request('/api/items')).json.items[0].costCents > 0, true)
  await leaveIdle(browser, 181)
  assert.equal((await browser.request('/api/items')).status, 401)
})

test('one store’s people never receive the other store’s items, staff or name', async () => {
  for (const [store, other] of [[db.maple, db.harbor], [db.harbor, db.maple]]) {
    const browser = await signedIn(store, 'admin')
    const seen = (await Promise.all(['/', '/team', '/settings', '/api/items', '/api/team', '/api/me'].map((u) => browser.request(u))))
      .map((r) => r.text).join()
    const { rows } = await db.owner.query(
      `select s.name from stores s where s.name = $1
       union all select i.name from items i join stores s on s.id = i.store_id where s.name = $1
       union all select m.name from members m join stores s on s.id = m.store_id where s.name = $1`,
      [other],
    )
    assert.equal(rows.length, 8)
    for (const { name } of rows) assert.ok(!seen.includes(name), `${store} saw ${name}`)
  }
})

test('a PIN works only on a registered device in the same store', async () => {
  const person = db.person(db.maple, 'team_member')
  assert.equal((await new Browser().pin(person)).status, 403)
  assert.equal((await new Browser(db.harbor).pin(person)).status, 403)
  assert.equal((await new Browser(db.maple).pin(person)).status, 200)
})

test('only an admin using their own login can manage PINs and devices', async () => {
  const target = db.person(db.maple, 'team_member')
  const others = [
    await signedIn(db.maple, 'manager'), await signedIn(db.maple, 'accounting'),
    await signedIn(db.maple, 'team_member'), await signedIn(db.maple, 'admin', 'pin'),
  ]
  for (const browser of others) {
    assert.equal((await browser.request('/api/team')).status, 403)
    assert.equal((await browser.request('/api/team/pin', 'POST', { memberId: target.id, pin: '2580' })).status, 403)
    assert.equal((await browser.request('/api/devices', 'POST', { name: 'Sneaky' })).status, 403)
    assert.equal((await browser.request('/api/devices', 'DELETE', { id: target.id })).status, 403)
  }
  const otherAdmin = await signedIn(db.harbor, 'admin')
  assert.equal((await otherAdmin.request('/api/team/pin', 'POST', { memberId: target.id, pin: '2580' })).status, 404)
})

test('five wrong PINs lock a person out, ten need an admin, and a new PIN unlocks', async () => {
  const person = db.person(db.harbor, 'accounting')
  const browser = new Browser(db.harbor)
  const wrong = wrongPin(person)
  const waitOver = () =>
    db.owner.query(`update members set pin_locked_until = now() - interval '1 second' where id = $1`, [person.id])

  for (let i = 0; i < 5; i++) assert.equal((await browser.pin(person, wrong)).status, 401)
  assert.equal((await browser.pin(person)).status, 429, 'the right PIN is refused while locked')
  await waitOver()
  for (let i = 0; i < 5; i++) assert.equal((await browser.pin(person, wrong)).status, 401)
  await waitOver()
  assert.equal((await browser.pin(person)).status, 429, 'waiting no longer helps after ten')

  const admin = await signedIn(db.harbor, 'admin')
  for (const weak of ['1111', '1234', '4321', '12', 'abcd']) {
    assert.equal((await admin.request('/api/team/pin', 'POST', { memberId: person.id, pin: weak })).status, 400, weak)
  }
  assert.equal((await admin.request('/api/team/pin', 'POST', { memberId: person.id, pin: '7291' })).status, 200)
  assert.equal((await browser.pin(person, '7291')).status, 200)
})

test('sending many PIN guesses at once does not get around the lock', async () => {
  const person = db.person(db.harbor, 'manager')
  const wrong = wrongPin(person)
  const results = await Promise.all(Array.from({ length: 25 }, () => new Browser(db.harbor).pin(person, wrong)))
  assert.equal(results.filter((r) => r.status === 401).length, 5)
  assert.equal(results.filter((r) => r.status === 429).length, 20)
})

test('ten wrong passwords lock a login for a while', async () => {
  const person = db.person(db.harbor, 'team_member')
  const browser = new Browser()
  for (let i = 0; i < 10; i++) assert.equal((await browser.password(person, 'wrong')).status, 401)
  assert.equal((await browser.password(person)).status, 401)
  await db.owner.query(`update logins set locked_until = now() - interval '1 second' where email = $1`, [person.email])
  assert.equal((await browser.password(person)).status, 200)
})

async function leaveIdle(browser: Browser, seconds: number) {
  const { rowCount } = await db.owner.query(
    'update sessions set last_active_at = now() - make_interval(secs => $2) where token_hash = $1',
    [hashToken(browser.cookies.get('aislehive_session')!), seconds],
  )
  assert.equal(rowCount, 1)
}

test('shared devices sign out after 3 idle minutes; personal phones stay signed in', async () => {
  const shared = await signedIn(db.maple, 'team_member', 'pin')
  await leaveIdle(shared, 170)
  assert.equal((await shared.request('/api/activity', 'POST', {})).status, 200)
  await leaveIdle(shared, 170)
  assert.equal((await shared.request('/api/items')).status, 200)
  await leaveIdle(shared, 181)
  assert.equal((await shared.request('/api/items')).status, 401)
  assert.equal((await shared.request('/api/activity', 'POST', {})).status, 401, 'activity cannot revive it')

  const phone = await signedIn(db.maple, 'team_member')
  await leaveIdle(phone, 60 * 60 * 24)
  assert.equal((await phone.request('/api/items')).status, 200)
})

test('after signing out, the old sign-in no longer works', async () => {
  const browser = await signedIn(db.maple, 'manager')
  const copied = new Browser()
  copied.cookies = new Map(browser.cookies)
  assert.equal((await browser.request('/api/sign-out', 'POST', {})).status, 200)
  assert.equal((await copied.request('/api/items')).status, 401)
})

test('an admin can set up a shared device and remove it', async () => {
  const browser = await signedIn(db.maple, 'admin')
  assert.equal((await browser.request('/api/devices', 'POST', { name: 'Front counter' })).status, 200)
  assert.equal((await browser.request('/api/me')).status, 401, 'the admin is signed out of the shared device')
  assert.equal((await browser.pin(db.person(db.maple, 'team_member'))).status, 200)

  const admin = await signedIn(db.maple, 'admin')
  const { rows } = await db.owner.query(`select id from devices where name = 'Front counter'`)
  assert.equal((await admin.request('/api/devices', 'DELETE', { id: rows[0].id })).status, 200)
  assert.equal((await browser.request('/api/items')).status, 401)
  assert.equal((await browser.pin(db.person(db.maple, 'team_member'))).status, 403)
})

test('sign-in cookies are protected and other websites cannot send requests', async () => {
  const browser = new Browser()
  const { cookies } = await browser.password(db.person(db.maple, 'manager'))
  const session = cookies.find((c) => c.startsWith('aislehive_session=') && !c.startsWith('aislehive_session=;'))!
  assert.match(session, /HttpOnly/i)
  assert.match(session, /Secure/i)
  assert.match(session, /SameSite=lax/i)
  const forged = await browser.request('/api/sign-out', 'POST', {}, { Origin: 'https://elsewhere.example' })
  assert.equal(forged.status, 403)
  assert.equal((await browser.request('/api/me')).status, 200)
})
