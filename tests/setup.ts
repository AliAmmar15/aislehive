import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { addMadeUpStores, migrate, newSecrets, type Role, startDatabase } from '../scripts/database.ts'

export async function freePort() {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return port
}

export async function madeUpDatabase() {
  const folder = await mkdtemp(path.join(tmpdir(), 'aislehive-test-'))
  await chmod(folder, 0o755)
  const secrets = newSecrets()
  process.env.PIN_PEPPER = secrets.pinPepper
  const database = await startDatabase(path.join(folder, 'database'), await freePort(), secrets)
  const owner = new pg.Client(database.ownerUrl)
  await owner.connect()
  await migrate(owner, secrets.appPassword)
  const { people, deviceTokens } = await addMadeUpStores(owner)

  return {
    owner,
    appUrl: database.appUrl,
    maple: 'Maple Street Market',
    harbor: 'Harbor Corner Grocery',
    deviceTokens,
    person: (store: string, role: Role) => people.find((p) => p.store === store && p.role === role)!,
    async stop() {
      await owner.end()
      await database.stop()
      await rm(folder, { recursive: true, force: true })
    },
  }
}
