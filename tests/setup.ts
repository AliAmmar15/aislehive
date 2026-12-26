import { spawn } from 'node:child_process'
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

/** Runs the built app against a test database. */
export async function startWeb(appUrl: string, port?: number) {
  const at = port ?? await freePort()
  const site = `http://localhost:${at}`
  const web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', String(at)], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: appUrl },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const deadline = Date.now() + 30_000
  while (!(await fetch(`${site}/sign-in`).catch(() => null))?.ok) {
    if (Date.now() > deadline || web.exitCode !== null) throw new Error('The web server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return {
    site,
    async stop() {
      if (web.exitCode !== null) return
      const stopped = new Promise((resolve) => web.once('exit', resolve))
      web.kill()
      await stopped
    },
  }
}

export async function madeUpDatabase() {
  const folder = await mkdtemp(path.join(tmpdir(), 'aislehive-test-'))
  await chmod(folder, 0o755)
  const secrets = newSecrets()
  process.env.PIN_PEPPER = secrets.pinPepper
  process.env.PHOTO_KEYS = JSON.stringify(secrets.photoKeys)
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
