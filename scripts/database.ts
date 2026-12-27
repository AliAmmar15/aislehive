import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { newPhotoKey, type PhotoKey } from '../lib/photo-keys.ts'
import { hashPassword, hashPin, hashToken, newToken, randomPin } from '../lib/secrets.ts'

const root = path.join(import.meta.dirname, '..')

export type LocalSecrets = {
  ownerPassword: string
  appPassword: string
  pinPepper: string
  photoKeys: PhotoKey[]
}

export const newSecrets = (): LocalSecrets => ({
  ownerPassword: randomBytes(24).toString('hex'),
  appPassword: randomBytes(24).toString('hex'),
  pinPepper: randomBytes(32).toString('hex'),
  photoKeys: [newPhotoKey()],
})

/**
 * A codespace stops without warning and leaves the database's lock file behind. After a restart its
 * process number can belong to something else, and the database would refuse to start.
 */
function clearOldLock(dir: string) {
  const lock = path.join(dir, 'postmaster.pid')
  if (process.platform !== 'linux' || !existsSync(lock)) return
  const pid = readFileSync(lock, 'utf8').split('\n')[0]
  const running = existsSync(`/proc/${pid}/cmdline`) ? readFileSync(`/proc/${pid}/cmdline`, 'utf8') : ''
  if (!running.includes('postgres')) rmSync(lock)
}

export async function startDatabase(dir: string, port: number, secrets: LocalSecrets) {
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: 'aislehive_owner',
    password: secrets.ownerPassword,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    createPostgresUser: process.getuid?.() === 0,
    autoRehydrateSymlinks: true,
    onLog: () => {},
    onError: () => {},
  })
  if (!existsSync(path.join(dir, 'PG_VERSION'))) await server.initialise()
  clearOldLock(dir)
  await server.start().catch(() => {
    throw new Error(`The database could not start. Is AisleHive already running, or port ${port} in use?`)
  })
  return {
    ownerUrl: `postgres://aislehive_owner:${secrets.ownerPassword}@localhost:${port}/postgres`,
    appUrl: `postgres://aislehive_app:${secrets.appPassword}@localhost:${port}/postgres`,
    stop: () => server.stop(),
  }
}

export async function migrate(owner: pg.Client, appPassword: string) {
  const { rowCount } = await owner.query(`select 1 from pg_roles where rolname = 'aislehive_app'`)
  if (!rowCount) {
    await owner.query(`create role aislehive_app login password ${pg.escapeLiteral(appPassword)}`)
  }
  await owner.query('create table if not exists migrations (name text primary key)')
  const folder = path.join(root, 'db/migrations')
  for (const name of (await readdir(folder)).sort()) {
    const done = await owner.query('select 1 from migrations where name = $1', [name])
    if (done.rowCount) continue
    await owner.query('begin')
    try {
      await owner.query(await readFile(path.join(folder, name), 'utf8'))
      await owner.query('insert into migrations values ($1)', [name])
      await owner.query('commit')
    } catch (error) {
      await owner.query('rollback')
      throw error
    }
  }
}

const roles = ['admin', 'manager', 'accounting', 'team_member'] as const
export type Role = (typeof roles)[number]

const madeUpStores = [
  {
    name: 'Maple Street Market',
    slug: 'maple',
    people: ['Rosa Delgado', 'Ben Carver', 'Priya Nair', 'Leo Park'],
    items: [
      ['Whole milk, 1 gal', 449, 338],
      ['Sourdough loaf', 599, 390],
      ['Strawberry yogurt', 149, 98],
    ],
  },
  {
    name: 'Harbor Corner Grocery',
    slug: 'harbor',
    people: ['Omar Haddad', 'Grace Lind', 'Tom Okafor', 'Mia Santos'],
    items: [
      ['Orange juice, 52 oz', 529, 371],
      ['Brown eggs, dozen', 489, 352],
      ['Black beans, 15 oz', 139, 84],
    ],
  },
] as const

export type DemoPerson = {
  id: string
  store: string
  name: string
  role: Role
  email: string
  password: string
  pin: string
}

export async function addMadeUpStores(owner: pg.Client) {
  const people: DemoPerson[] = []
  const deviceTokens: Record<string, string> = {}
  await owner.query('begin')
  for (const store of madeUpStores) {
    const storeId = (
      await owner.query('insert into stores (name) values ($1) returning id', [store.name])
    ).rows[0].id
    for (const [index, role] of roles.entries()) {
      const name = store.people[index]
      const email = `${name.split(' ')[0].toLowerCase()}@${store.slug}.example`
      const password = randomBytes(6).toString('hex')
      const pin = randomPin()
      const { rows } = await owner.query(
        'insert into members (store_id, name, role, pin_hash) values ($1, $2, $3, $4) returning id',
        [storeId, name, role, await hashPin(pin)],
      )
      await owner.query('insert into logins (email, member_id, password_hash) values ($1, $2, $3)', [
        email,
        rows[0].id,
        await hashPassword(password),
      ])
      people.push({ id: rows[0].id, store: store.name, name, role, email, password, pin })
    }
    for (const [name, price, cost] of store.items) {
      await owner.query(
        `with item as (
           insert into items (store_id, name) values ($1, $2) returning id, store_id
         ), price as (
           insert into item_prices (item_id, store_id, price_cents) select id, store_id, $3 from item
         ) insert into item_costs (item_id, store_id, cost_cents) select id, store_id, $4 from item`,
        [storeId, name, price, cost],
      )
    }
    deviceTokens[store.name] = newToken()
    await owner.query('insert into devices (store_id, name, token_hash) values ($1, $2, $3)', [
      storeId,
      'Back door tablet',
      hashToken(deviceTokens[store.name]),
    ])
  }
  await owner.query('commit')
  return { people, deviceTokens }
}
