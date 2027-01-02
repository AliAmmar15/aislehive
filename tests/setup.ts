import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { createServer as createWebServer, request as ask } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import type { Page } from 'playwright-core'
import { addMadeUpStores, migrate, newSecrets, type Role, startDatabase } from '../scripts/database.ts'

/** Chrome, if this computer has it. */
export const chrome = [
  process.env.CHROME_PATH, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((file) => file && existsSync(file))

/** The Dashboard greets the person by name, and says more once it is running on their device. */
export const dashboard = (page: Page) => page.getByRole('heading', { level: 1, name: /^(Hello|Good (morning|afternoon|evening)), / }).waitFor()

export async function freePort() {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return port
}

/** Runs the built app against a test database. */
export async function startWeb(appUrl: string, port?: number, env: Record<string, string> = {}) {
  const at = port ?? await freePort()
  const site = `http://localhost:${at}`
  const web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', String(at)], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: appUrl, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const deadline = Date.now() + 90_000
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

/** Stands between a browser and the app, to lose the internet while the browser still thinks it's online. */
export async function startWeakLink(site: string) {
  const link = { down: false, pagesToLose: 0, pagesLost: 0, site: '', stop: async () => {} }
  const server = createWebServer((from, to) => {
    const page = !!from.headers.accept?.startsWith('text/html')
    if (link.down || (page && link.pagesToLose > 0)) {
      if (!link.down) { link.pagesToLose--; link.pagesLost++ }
      return from.socket.destroy()
    }
    const passed = ask(site + from.url, { method: from.method, headers: from.headers }, (answer) => {
      to.writeHead(answer.statusCode!, answer.rawHeaders)
      answer.pipe(to)
    })
    passed.on('error', () => to.destroy())
    from.pipe(passed)
  })
  const port = await freePort()
  await new Promise<void>((resolve) => server.listen(port, 'localhost', resolve))
  link.site = `http://localhost:${port}`
  link.stop = async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
  return link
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
