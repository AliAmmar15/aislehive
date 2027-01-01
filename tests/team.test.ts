import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { hashToken, newToken } from '../lib/secrets.ts'
import type { DemoPerson, Role } from '../scripts/database.ts'
import { DirectBrowser, Uploader } from './direct-browser.ts'
import { madeUpDatabase, startWeb } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: Awaited<ReturnType<typeof startWeb>>
let admin: DirectBrowser

before(async () => {
  db = await madeUpDatabase()
  web = await startWeb(db.appUrl)
  admin = await signedIn(db.maple, 'admin')
})
after(async () => {
  await web?.stop()
  await db?.stop()
})

const visitor = (deviceOf?: string) => new DirectBrowser(web.site, deviceOf && db.deviceTokens[deviceOf])
async function signedIn(store: string, role: Role, kind: 'personal' | 'pin' = 'personal') {
  const browser = visitor(kind === 'pin' ? store : undefined)
  assert.equal((await browser[kind === 'pin' ? 'pin' : 'password'](db.person(store, role))).status, 200)
  return browser
}

const password = 'a long enough one'
let number = 0
/** Adds someone new, so each test can change them without touching the others. */
async function add(role: Role = 'team_member', pin = '', by = admin) {
  const name = `Dana Test ${++number}`
  const { status, json } = await by.request('/api/team', 'POST', { name, role, pin })
  assert.equal(status, 200)
  return { id: json.id as string, name, email: `dana${number}@maple.example`, pin }
}
async function invite(id: string, by = admin) {
  const { status, json } = await by.request(`/api/team/${id}/invite`, 'POST', {})
  assert.equal(status, 200)
  return (json.path as string).replace('/invite/', '')
}
const accept = (token: string, email: string, browser = visitor(), words = password) =>
  browser.request('/api/invite', 'POST', { token, email, password: words })
async function withLogin(role: Role = 'team_member', pin = '') {
  const person = await add(role, pin)
  const browser = visitor()
  assert.equal((await accept(await invite(person.id), person.email, browser)).status, 200)
  return { ...person, browser }
}
const logIn = (email: string, words = password) => visitor().password({ email } as DemoPerson, words)
const onTeam = async (id: string, by = admin) =>
  (await by.request('/api/team')).json.team.find((p: { id: string }) => p.id === id)

test('a new person uses a PIN right away, then their own login from a link', async () => {
  const person = await add('team_member', '2580')
  assert.equal((await visitor(db.maple).pin(person as never)).status, 200)
  assert.deepEqual(
    (({ pinState, email, invitedUntil }) => ({ pinState, email, invitedUntil }))(await onTeam(person.id)),
    { pinState: 'ok', email: null, invitedUntil: null },
  )
  const token = await invite(person.id)
  assert.ok((await onTeam(person.id)).invitedUntil)
  const page = await visitor().request(`/invite/${token}`)
  assert.match(page.text, /Hi (<!-- -->)?Dana Test/)
  assert.equal(page.cookies.length, 0)

  const phone = visitor()
  assert.equal((await accept(token, ` ${person.email.toUpperCase()} `, phone)).status, 200)
  const me = (await phone.request('/api/me')).json
  assert.deepEqual([me.name, me.role, me.kind, me.storeName, me.canSeeCosts], [person.name, 'team_member', 'personal', db.maple, false])
  assert.equal((await logIn(person.email)).status, 200)
  const after = await onTeam(person.id)
  assert.deepEqual([after.email, after.invitedUntil], [person.email, null])
})

test('someone added without a PIN isn’t listed on the shared device', async () => {
  const person = await add()
  assert.ok(!(await visitor(db.maple).request('/sign-in')).text.includes(person.name))
  assert.equal((await visitor(db.maple).pin({ ...person, pin: '2580' } as never)).status, 403)
})

test('names, roles and PINs are checked, and two people can’t share a name', async () => {
  const person = await add()
  for (const [body, status] of [
    [{ name: '', role: 'manager' }, 400], [{ name: '   ', role: 'manager' }, 400], [{ name: 'x'.repeat(61), role: 'manager' }, 400],
    [{ name: 'Hidden\u200bName', role: 'manager' }, 400], [{ name: 'Nul\u0000', role: 'manager' }, 400], [{ name: ['a'], role: 'manager' }, 400],
    [{ name: 'Good Name', role: 'owner' }, 400], [{ name: 'Good Name', role: 'toString' }, 400], [{ name: 'Good Name' }, 400],
    [{ name: 'Good Name', role: 'manager', pin: '1111' }, 400], [{ name: 'Good Name', role: 'manager', pin: 2580 }, 400],
    [{ name: person.name, role: 'manager' }, 409], [{ name: `  ${person.name.toUpperCase().replace(' ', '   ')} `, role: 'manager' }, 409],
  ] as const) {
    assert.equal((await admin.request('/api/team', 'POST', body)).status, status, JSON.stringify(body))
  }
  const results = await Promise.all([1, 2, 3, 4].map(() => admin.request('/api/team', 'POST', { name: 'Double Tap', role: 'manager' })))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409])
})

test('only an admin using their own login can change staff, on the server and in the database', async () => {
  const person = await add()
  const refused: [string, DirectBrowser, number][] = [
    ['manager', await signedIn(db.maple, 'manager'), 403], ['accounting', await signedIn(db.maple, 'accounting'), 403],
    ['team member', await signedIn(db.maple, 'team_member'), 403], ['admin with a PIN', await signedIn(db.maple, 'admin', 'pin'), 403],
    ['manager with a PIN', await signedIn(db.maple, 'manager', 'pin'), 403], ['nobody', visitor(), 401],
  ]
  for (const [who, browser, status] of refused) {
    for (const [url, method, body] of [
      ['/api/team', 'GET', undefined], ['/api/team', 'POST', { name: 'Sneaky', role: 'admin' }],
      [`/api/team/${person.id}`, 'PATCH', { role: 'admin' }], [`/api/team/${person.id}`, 'DELETE', {}],
      [`/api/team/${person.id}/invite`, 'POST', {}], [`/api/team/${person.id}/invite`, 'DELETE', {}],
    ] as const) assert.equal((await browser.request(url, method, body)).status, status, `${who}: ${method} ${url}`)
  }
  const page = await (await signedIn(db.maple, 'admin', 'pin')).request('/team')
  assert.match(page.text, /A PIN isn’t enough/)
  assert.ok(!page.text.includes(person.name))

  // The same again without the website in between.
  const app = new pg.Client(db.appUrl)
  await app.connect()
  try {
    for (const [role, kind] of [['manager', 'personal'], ['accounting', 'personal'], ['team_member', 'personal'], ['admin', 'pin'], ['manager', 'pin'], [null, null]] as const) {
      const token = hashToken(newToken())
      if (kind === 'pin') await app.query('select finish_pin_sign_in($1, $2, $3, 180)', [hashToken(db.deviceTokens[db.maple]), db.person(db.maple, role).id, token])
      if (kind === 'personal') await app.query('select finish_password_sign_in($1, $2, null, 180)', [db.person(db.maple, role).id, token])
      await app.query(`select set_config('app.session', $1, false)`, [token])
      const one = async (sql: string) => (await app.query(`select ${sql} as outcome`, [person.id])).rows[0].outcome
      const who = `${role} ${kind}`
      assert.equal(await one(`admin_change_role($1, 'admin')`), 'refused', who)
      assert.equal(await one('admin_remove_member($1)'), 'refused', who)
      assert.equal(await one(`admin_invite($1, 'x')`), 'refused', who)
      assert.equal(await one('admin_cancel_invite($1)'), 'refused', who)
      assert.equal(await one(`admin_reset_pin($1, 'x')`), false, who)
      assert.equal((await app.query(`select outcome from admin_add_member('Sneaky', 'admin', null)`)).rows[0].outcome, 'refused', who)
      assert.equal((await app.query('select * from team_access()')).rowCount, 0, who)
      assert.equal((await app.query('select * from access_history')).rowCount, 0, who)
    }
    for (const sql of ['select * from invites', 'delete from access_history', `select add_access_history('added', null)`, 'select begin_team_change()']) {
      await assert.rejects(app.query(sql), { code: '42501' }, sql)
    }
  } finally {
    await app.end()
  }
  assert.equal((await onTeam(person.id)).role, 'team_member')
})

test('one store can’t see, change, invite or remove another store’s people', async () => {
  const other = await signedIn(db.harbor, 'admin')
  const person = await withLogin()
  const waiting = await add()
  const token = await invite(waiting.id)
  for (const [url, method, body] of [
    [`/api/team/${person.id}`, 'PATCH', { role: 'admin' }], [`/api/team/${person.id}`, 'DELETE', {}],
    [`/api/team/${person.id}/invite`, 'POST', {}], [`/api/team/${waiting.id}/invite`, 'DELETE', {}],
  ] as const) assert.equal((await other.request(url, method, body)).status, 404, `${method} ${url}`)
  const seen = (await other.request('/api/team')).text + (await other.request('/team')).text
  for (const text of [person.name, person.email, waiting.name, person.id]) assert.ok(!seen.includes(text), text)
  assert.equal((await person.browser.request('/api/me')).status, 200)
  assert.equal((await visitor().request(`/invite/${token}`)).text.includes(waiting.name), true, 'the link still works')

  // The same name is fine in two stores. An email belongs to one login only.
  assert.equal((await other.request('/api/team', 'POST', { name: person.name, role: 'manager' })).status, 200)
  const theirs = await add('team_member', '', other)
  const link = await invite(theirs.id, other)
  const taken = await accept(link, person.email)
  assert.equal(taken.status, 409)
  assert.ok(!taken.text.includes(db.maple))
  assert.equal((await logIn(person.email)).status, 200, 'the first login is untouched')
  const fresh = visitor()
  assert.equal((await accept(link, theirs.email, fresh)).status, 200, 'a refused email doesn’t use the link up')
  assert.equal((await fresh.request('/api/me')).json.storeName, db.harbor)
})

test('a link works once, even when opened twice at the same moment', async () => {
  const person = await add()
  const token = await invite(person.id)
  for (let i = 0; i < 3; i++) assert.equal((await visitor().request(`/invite/${token}`)).status, 200)
  const results = await Promise.all([1, 2, 3, 4, 5].map((i) => accept(token, `first${i}@maple.example`)))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 410, 410, 410, 410])
  assert.equal((await accept(token, person.email)).status, 410)
  assert.match((await visitor().request(`/invite/${token}`)).text, /This link doesn’t work/)
})

test('old, replaced, cancelled and made-up links don’t work, and only a scrambled copy is kept', async () => {
  const person = await add()
  const first = await invite(person.id)
  const second = await invite(person.id)
  assert.equal((await accept(first, person.email)).status, 410, 'replaced')
  const { rows } = await db.owner.query('select token_hash from invites where member_id = $1', [person.id])
  assert.deepEqual(rows, [{ token_hash: hashToken(second) }])
  await db.owner.query(`update invites set expires_at = now() - interval '1 second' where member_id = $1`, [person.id])
  assert.equal((await accept(second, person.email)).status, 410, 'too old')
  assert.equal((await onTeam(person.id)).invitedUntil, null)
  const third = await invite(person.id)
  assert.equal((await admin.request(`/api/team/${person.id}/invite`, 'DELETE', {})).status, 200)
  assert.equal((await accept(third, person.email)).status, 410, 'cancelled')
  assert.equal((await admin.request(`/api/team/${person.id}/invite`, 'DELETE', {})).status, 404)
  for (const token of ['', 'nonsense', null, rows[0].token_hash]) {
    assert.equal((await accept(token as string, person.email)).status, 410, String(token))
  }
})

test('a new login needs a real email and a long enough password, and no other website can send it', async () => {
  const person = await add()
  const token = await invite(person.id)
  for (const email of ['', 'dana', 'dana@', 'a b@c.example', 'dana\u0000@maple.example', `${'x'.repeat(200)}@maple.example`]) {
    assert.equal((await accept(token, email)).status, 400, email)
  }
  for (const words of ['short', 'x'.repeat(201), 1234567890]) {
    assert.equal((await accept(token, person.email, visitor(), words as string)).status, 400)
  }
  const forged = await visitor().request('/api/invite', 'POST', { token, email: person.email, password }, { Origin: 'https://elsewhere.example' })
  assert.equal(forged.status, 403)
  assert.equal((await accept(token, person.email)).status, 200)
})

test('a link for someone with a login sets a new password and ends their old sign-ins', async () => {
  const person = await withLogin('team_member', '2580')
  const tablet = visitor(db.maple)
  assert.equal((await tablet.pin(person as never)).status, 200)
  for (let i = 0; i < 10; i++) await logIn(person.email, 'wrong')
  assert.equal((await logIn(person.email)).status, 401, 'locked')
  const token = await invite(person.id)
  assert.equal((await person.browser.request('/api/me')).status, 200, 'making a link signs nobody out')
  assert.equal((await accept(token, person.email, visitor(), 'another long one')).status, 200)
  assert.equal((await person.browser.request('/api/me')).status, 401)
  assert.equal((await tablet.request('/api/me')).status, 200, 'the PIN is separate')
  assert.equal((await logIn(person.email)).status, 401)
  assert.equal((await logIn(person.email, 'another long one')).status, 200)
})

test('a new role applies at once, and cancels a link made for the old one', async () => {
  const person = await withLogin()
  assert.equal((await person.browser.request('/api/items')).json.items[0].costCents, undefined)
  assert.equal((await admin.request(`/api/team/${person.id}`, 'PATCH', { role: 'manager' })).status, 200)
  assert.ok((await person.browser.request('/api/items')).json.items[0].costCents > 0)
  assert.equal((await admin.request(`/api/team/${person.id}`, 'PATCH', { role: 'team_member' })).status, 200)
  assert.equal((await person.browser.request('/api/items')).json.items[0].costCents, undefined)
  for (const role of ['owner', '', null]) assert.equal((await admin.request(`/api/team/${person.id}`, 'PATCH', { role })).status, 400)

  const waiting = await add()
  const token = await invite(waiting.id)
  await admin.request(`/api/team/${waiting.id}`, 'PATCH', { role: 'team_member' })
  assert.ok((await onTeam(waiting.id)).invitedUntil, 'choosing the same role changes nothing')
  await admin.request(`/api/team/${waiting.id}`, 'PATCH', { role: 'admin' })
  assert.equal((await accept(token, waiting.email)).status, 410)
})

test('removing someone ends every sign-in, their PIN, login and links, and frees their name and email', async () => {
  const person = await withLogin('team_member', '2580')
  const tablet = visitor(db.maple)
  assert.equal((await tablet.pin(person as never)).status, 200)
  const token = await invite(person.id)
  assert.equal((await admin.request(`/api/team/${person.id}`, 'DELETE', {})).status, 200)
  assert.equal((await person.browser.request('/api/me')).status, 401)
  assert.equal((await tablet.request('/api/me')).status, 401)
  assert.equal((await tablet.pin(person as never)).status, 403)
  assert.equal((await logIn(person.email)).status, 401)
  assert.equal((await accept(token, person.email)).status, 410)
  assert.equal(await onTeam(person.id), undefined)
  for (const [url, method, body] of [
    [`/api/team/${person.id}`, 'DELETE', {}], [`/api/team/${person.id}`, 'PATCH', { role: 'admin' }], [`/api/team/${person.id}/invite`, 'POST', {}],
    ['/api/team/pin', 'POST', { memberId: person.id, pin: '2580' }],
  ] as const) assert.equal((await admin.request(url, method, body)).status, 404, url)

  const again = await admin.request('/api/team', 'POST', { name: person.name, role: 'team_member' })
  assert.equal(again.status, 200)
  assert.notEqual(again.json.id, person.id)
  assert.equal((await accept(await invite(again.json.id), person.email)).status, 200)
})

test('a removed person’s past work stays, and work still on their phone is held', async () => {
  const person = await withLogin()
  const upload = new Uploader(person.browser)
  assert.equal(await upload.getPass(), 200)
  const delivery = randomUUID()
  const start = { kind: 'start', data: { vendorId: randomUUID(), vendor: 'Made Up Bakery' } } as never
  assert.equal((await upload.add(delivery, start)).json.held, false)
  assert.equal((await admin.request(`/api/team/${person.id}`, 'DELETE', {})).status, 200)
  const line = { kind: 'line', data: { lineId: randomUUID(), name: 'Rye loaf', billed: 4, unit: 'case' } } as never
  const late = await upload.add(delivery, line)
  assert.equal(late.json.held, true, JSON.stringify(late.json))
  const { text } = await admin.request(`/api/deliveries/${delivery}`)
  assert.ok(text.includes(person.name))
})

test('nobody can change or remove themselves, and two admins can’t remove each other', async () => {
  const me = db.person(db.maple, 'admin')
  for (const [url, method, body] of [
    [`/api/team/${me.id}`, 'PATCH', { role: 'manager' }], [`/api/team/${me.id}`, 'DELETE', {}], [`/api/team/${me.id}/invite`, 'POST', {}],
  ] as const) assert.equal((await admin.request(url, method, body)).status, 409, method)

  for (let round = 0; round < 5; round++) {
    const [one, two] = [await withLogin('admin'), await withLogin('admin')]
    const results = await Promise.all([
      one.browser.request(`/api/team/${two.id}`, 'DELETE', {}), two.browser.request(`/api/team/${one.id}`, 'DELETE', {}),
    ])
    const statuses = results.map((r) => r.status)
    assert.equal(statuses.filter((s) => s === 200).length, 1, String(statuses))
    assert.ok(statuses.every((s) => [200, 401, 403].includes(s)), String(statuses))
  }
})

test('links made by an admin stop working when that admin leaves or changes role', async () => {
  for (const method of ['DELETE', 'PATCH'] as const) {
    const leaving = await withLogin('admin')
    const friend = await add('admin')
    const token = await invite(friend.id, leaving.browser)
    assert.equal((await admin.request(`/api/team/${leaving.id}`, method, { role: 'manager' })).status, 200)
    assert.equal((await accept(token, friend.email)).status, 410, method)
  }
})

test('every change is kept with who made it, and can’t be edited', async () => {
  const person = await add('team_member', '2580')
  await accept(await invite(person.id), person.email)
  await accept(await invite(person.id), person.email)
  await invite(person.id)
  await admin.request(`/api/team/${person.id}/invite`, 'DELETE', {})
  await admin.request('/api/team/pin', 'POST', { memberId: person.id, pin: '7291' })
  await admin.request(`/api/team/${person.id}`, 'PATCH', { role: 'accounting' })
  await admin.request(`/api/team/${person.id}`, 'DELETE', {})
  const { rows } = await db.owner.query(
    `select h.action, h.role, a.name as by from access_history h join members a on a.id = h.actor_id where h.member_id = $1 order by h.seq`, [person.id])
  const rosa = db.person(db.maple, 'admin').name
  assert.deepEqual(rows.map((r) => [r.action, r.role, r.by]), [
    ['added', 'team_member', rosa], ['invited', null, rosa], ['login_created', null, person.name], ['invited', null, rosa],
    ['password_changed', null, person.name], ['invited', null, rosa], ['invite_cancelled', null, rosa], ['pin_set', null, rosa],
    ['role_changed', 'accounting', rosa], ['removed', null, rosa],
  ])
  for (const sql of ['update access_history set at = now()', 'delete from access_history']) await assert.rejects(db.owner.query(sql), /cannot be changed/)
  assert.match((await admin.request('/team')).text, new RegExp(`${rosa} removed ${person.name}`))
})
