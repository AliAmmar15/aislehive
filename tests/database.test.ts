import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { hashToken, newToken } from '../lib/secrets.ts'
import type { Role } from '../scripts/database.ts'
import { madeUpDatabase } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let app: pg.Client

before(async () => {
  db = await madeUpDatabase()
  app = new pg.Client(db.appUrl)
  await app.connect()
})
after(async () => {
  await app?.end()
  await db?.stop()
})

async function signIn(store: string, role: Role, kind: 'personal' | 'pin' = 'personal') {
  const token = hashToken(newToken())
  const device = hashToken(db.deviceTokens[store])
  const { id } = db.person(store, role)
  if (kind === 'pin') await app.query('select finish_pin_sign_in($1, $2, $3, 180)', [device, id, token])
  else await app.query('select finish_password_sign_in($1, $2, null, 180)', [id, token])
  await app.query(`select set_config('app.session', $1, false)`, [token])
  return token
}

const count = async (table: string) => (await app.query(`select id from ${table}`)).rowCount
const costRows = async () => (await app.query('select * from item_costs')).rowCount
const priceRows = async () => (await app.query('select * from item_prices')).rowCount
const refused = { code: '42501' }

test('the website’s database account cannot switch the separation rules off', async () => {
  const { rows } = await db.owner.query(
    `select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = 'aislehive_app'`,
  )
  assert.deepEqual(rows, [{ rolsuper: false, rolbypassrls: false, rolcreaterole: false }])
  const open = await db.owner.query(
    `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
       and not relrowsecurity and has_any_column_privilege('aislehive_app', oid, 'select')`,
  )
  assert.deepEqual(open.rows, [])
})

test('without a sign-in, the database returns nothing', async () => {
  await app.query(`select set_config('app.session', '', false)`)
  for (const table of ['stores', 'members', 'items', 'devices']) assert.equal(await count(table), 0, table)
  assert.equal(await costRows(), 0)
  assert.equal(await priceRows(), 0)
})

test('each store sees only its own records, even when it asks for everything', async () => {
  for (const store of [db.maple, db.harbor]) {
    await signIn(store, 'admin')
    const stores = await app.query('select id, name from stores')
    assert.deepEqual(stores.rows.map((r) => r.name), [store])
    for (const [table, expected] of [['members', 4], ['items', 3], ['item_prices', 3], ['item_costs', 3], ['devices', 1]] as const) {
      const { rows } = await app.query(`select store_id from ${table}`)
      assert.equal(rows.length, expected, table)
      assert.ok(rows.every((r) => r.store_id === stores.rows[0].id), table)
    }
  }
})

test('asking for another store’s records by their exact ID returns nothing', async () => {
  const theirs = await db.owner.query(
    'select i.id from items i join stores s on s.id = i.store_id where s.name = $1',
    [db.harbor],
  )
  const ids = theirs.rows.map((r) => r.id)
  assert.equal(ids.length, 3)
  await signIn(db.maple, 'admin')
  assert.equal((await app.query('select id from items where id = any($1)', [ids])).rowCount, 0)
  assert.equal((await app.query('select item_id from item_prices where item_id = any($1)', [ids])).rowCount, 0)
  assert.equal((await app.query('select item_id from item_costs where item_id = any($1)', [ids])).rowCount, 0)
})

test('the database gives costs only to office roles using their own login', async () => {
  for (const [role, kind, expected] of [
    ['admin', 'personal', 3], ['manager', 'personal', 3], ['accounting', 'personal', 3],
    ['team_member', 'personal', 0],
    ['admin', 'pin', 0], ['manager', 'pin', 0], ['accounting', 'pin', 0], ['team_member', 'pin', 0],
  ] as const) {
    await signIn(db.maple, role, kind)
    assert.equal(await count('items'), 3)
    assert.equal(await costRows(), expected, `${role} with ${kind}`)
  }
})

test('the database never gives a team member a price or a cost', async () => {
  for (const store of [db.maple, db.harbor]) {
    for (const kind of ['personal', 'pin'] as const) {
      await signIn(store, 'team_member', kind)
      assert.equal(await count('items'), 3)
      assert.equal(await priceRows(), 0, kind)
      assert.equal(await costRows(), 0, kind)
      await assert.rejects(app.query('select price_cents from items'), { code: '42703' })
    }
    for (const role of ['admin', 'manager', 'accounting'] as const) {
      for (const kind of ['personal', 'pin'] as const) {
        await signIn(store, role, kind)
        assert.equal(await priceRows(), 3, `${role} with ${kind}`)
      }
    }
  }
})

test('the website cannot read stored PINs, passwords or sign-ins, or edit tables directly', async () => {
  await signIn(db.maple, 'admin')
  for (const sql of [
    'select pin_hash from members', 'select * from logins', 'select * from sessions',
    'select token_hash from devices', `update members set role = 'admin'`,
    'update item_costs set cost_cents = 0', 'update item_prices set price_cents = 0', 'delete from items',
  ]) await assert.rejects(app.query(sql), refused, sql)
})

test('an admin cannot change another store’s PINs or devices', async () => {
  await signIn(db.maple, 'admin')
  const them = db.person(db.harbor, 'team_member')
  const pin = await app.query('select admin_reset_pin($1, $2) as done', [them.id, 'x'])
  assert.equal(pin.rows[0].done, false)
  const { rows } = await db.owner.query(
    'select d.id from devices d join stores s on s.id = d.store_id where s.name = $1', [db.harbor],
  )
  const device = await app.query('select admin_remove_device($1) as done', [rows[0].id])
  assert.equal(device.rows[0].done, false)
})

test('stored PINs and passwords are scrambled, never readable', async () => {
  const { rows } = await db.owner.query(
    'select m.pin_hash, l.password_hash from members m join logins l on l.member_id = m.id',
  )
  assert.equal(rows.length, 8)
  for (const row of rows) {
    assert.match(row.pin_hash, /^[0-9a-f]{32}:[0-9a-f]{64}$/)
    assert.match(row.password_hash, /^[0-9a-f]{32}:[0-9a-f]{64}$/)
  }
})

test('removing a person or a shared device ends their sign-in at once', async () => {
  await signIn(db.harbor, 'team_member', 'pin')
  assert.equal(await count('items'), 3)
  await db.owner.query('update devices set removed_at = now() where token_hash = $1', [
    hashToken(db.deviceTokens[db.harbor]),
  ])
  assert.equal(await count('items'), 0)

  await signIn(db.harbor, 'manager')
  assert.equal(await count('items'), 3)
  await db.owner.query('update members set active = false where id = $1', [db.person(db.harbor, 'manager').id])
  assert.equal(await count('items'), 0)
})
