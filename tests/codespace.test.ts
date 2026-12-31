import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { request as ask } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Page } from 'playwright-core'
import { codespaceAddress, startHere } from '../scripts/codespace.ts'
import { newSecrets, startDatabase } from '../scripts/database.ts'
import { chrome, freePort, madeUpDatabase, startWeb } from './setup.ts'

const name = 'made-up-space-123'
const address = codespaceAddress({ CODESPACES: 'true', CODESPACE_NAME: name } as unknown as NodeJS.ProcessEnv)!
const host = new URL(address).host
const inside = 'localhost:3000'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let demo: Awaited<ReturnType<typeof startWeb>>
let real: Awaited<ReturnType<typeof startWeb>>
before(async () => {
  db = await madeUpDatabase()
  ;[demo, real] = await Promise.all([
    startWeb(db.appUrl, undefined, { DEMO_ADDRESS: address }),
    // The real app, even if it happened to run in a codespace.
    startWeb(db.appUrl, undefined, { CODESPACES: 'true', CODESPACE_NAME: name, DEMO_ADDRESS: '' }),
  ])
})
after(async () => {
  await Promise.all([demo?.stop(), real?.stop()])
  await db?.stop()
})

/** Plain http, because fetch() won't let a test choose the Host header. */
const signIn = (site: string, headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
  const person = db.person(db.maple, 'admin')
  const request = ask(`${site}/api/sign-in/password`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (answer) => {
    answer.resume()
    resolve(answer.statusCode!)
  })
  request.on('error', reject)
  request.end(JSON.stringify({ email: person.email, password: person.password }))
})
const others = [
  'https://evil.example', 'https://other-space-3000.app.github.dev', `https://${name}-3001.app.github.dev`,
  `http://${host}`, `${address}.evil.example`, `https://x${host}`, 'null', 'not an address',
]

test('the demo accepts its own codespace address, however the tunnel changes the headers', async () => {
  assert.equal(address, 'https://made-up-space-123-3000.app.github.dev')
  assert.equal(await signIn(demo.site, { Host: inside, Origin: address }), 200, 'Host changed')
  assert.equal(await signIn(demo.site, { Host: host, Origin: address }), 200, 'nothing changed')
  assert.equal(await signIn(demo.site, { Host: inside, Origin: `http://${inside}` }), 200, 'both changed')
})

test('the demo refuses every other address', async () => {
  for (const origin of others) {
    for (const sentTo of [inside, host]) assert.equal(await signIn(demo.site, { Host: sentTo, Origin: origin }), 403, `${origin} to ${sentTo}`)
    assert.equal(await signIn(demo.site, { Host: inside, Origin: origin, 'X-Forwarded-Host': 'evil.example' }), 403)
  }
})

test('the real app refuses codespace addresses too, on sign-in and uploads', async () => {
  for (const origin of [address, ...others]) {
    assert.equal(await signIn(real.site, { Host: 'aislehive.example', Origin: origin }), 403, origin)
    assert.equal(await signIn(real.site, { Host: 'aislehive.example', Origin: origin, 'X-Forwarded-Host': host }), 403, origin)
  }
  assert.equal(await signIn(real.site, { Host: 'aislehive.example', Origin: 'https://aislehive.example' }), 200)
  // Even set by mistake, the setting can't name anything but a codespace.
  const mistaken = await startWeb(db.appUrl, undefined, { DEMO_ADDRESS: 'https://evil.example' })
  try {
    assert.equal(await signIn(mistaken.site, { Origin: 'https://evil.example' }), 403)
  } finally {
    await mistaken.stop()
  }

  const upload = async (site: string, origin: string) =>
    (await fetch(`${site}/api/upload`, { method: 'POST', headers: { Origin: origin }, body: 'x' })).status
  assert.equal(await upload(real.site, address), 403)
  assert.equal(await upload(demo.site, 'https://evil.example'), 403)
  assert.equal(await upload(demo.site, address), 400, 'past the check, then refused for being empty')
})

test('the start page lists every login, and only a codespace gets an address', () => {
  const people = (['admin', 'manager', 'accounting', 'team_member'] as const).flatMap((r) => [db.person(db.maple, r), db.person(db.harbor, r)])
  const page = startHere(address, people)
  assert.ok(page.includes(`(${address})`))
  for (const p of people) for (const value of [p.email, p.password, p.pin, p.name]) assert.ok(page.includes(value))
  assert.equal(codespaceAddress({ CODESPACE_NAME: name } as unknown as NodeJS.ProcessEnv), null)
})

test('the codespace is set up small, private and with the built demo', () => {
  const file = readFileSync(path.join(import.meta.dirname, '../.devcontainer/devcontainer.json'), 'utf8')
  const setup = JSON.parse(file.replace(/^\s*\/\/.*$/gm, ''))
  assert.equal(setup.hostRequirements.cpus, 2)
  assert.deepEqual(setup.forwardPorts, [3000])
  assert.doesNotMatch(file, /"public"|"org"/)
})

test('the database starts again after a sudden stop, even if its process number was reused', { skip: process.platform !== 'linux' }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aislehive-stop-'))
  execFileSync('chmod', ['755', folder])
  const dir = path.join(folder, 'database'), port = await freePort(), secrets = newSecrets()
  await (await startDatabase(dir, port, secrets)).stop()
  const { uid } = statSync(dir)
  // Something unrelated now has the number in the old lock file.
  const unrelated = spawn('sleep', ['60'], { uid, stdio: 'ignore' })
  try {
    writeFileSync(path.join(dir, 'postmaster.pid'), `${unrelated.pid}\n${dir}\n1\n${port}\n\nlocalhost\n`)
    await (await startDatabase(dir, port, secrets)).stop()
  } finally {
    unrelated.kill()
    await rm(folder, { recursive: true, force: true })
  }
})

/** Acts like GitHub's private tunnel: https, its own sign-in, and a changed Host header. */
async function startTunnel(folder: string) {
  const [key, cert] = ['key.pem', 'cert.pem'].map((file) => path.join(folder, file))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const tunnel = { stopped: false, port: await freePort(), stop: async () => {} }
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (from, to) => {
    const html = (status: number, text: string) => to.writeHead(status, { 'Content-Type': 'text/html' }).end(text)
    if (from.headers.host !== host) return html(200, '<h1>GitHub sign-in</h1>')
    if (tunnel.stopped) return html(404, '<h1>GitHub 404</h1>')
    if (from.url === '/tunnel-sign-in') return to.writeHead(302, { 'Set-Cookie': 'tunnel=1; Path=/; Secure; HttpOnly', Location: '/' }).end()
    if (!from.headers.cookie?.includes('tunnel=1')) return to.writeHead(302, { Location: 'https://github-sign-in.example/' }).end()
    const passed = ask(demo.site + from.url, { method: from.method, headers: { ...from.headers, host: inside, 'x-forwarded-host': host, 'x-forwarded-proto': 'https' } }, (answer) => {
      to.writeHead(answer.statusCode!, answer.rawHeaders)
      answer.pipe(to)
    })
    passed.on('error', () => to.destroy())
    from.pipe(passed)
  })
  await new Promise<void>((resolve) => server.listen(tunnel.port, '127.0.0.1', resolve))
  tunnel.stop = async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
  return tunnel
}
const hasOpenssl = () => { try { execFileSync('openssl', ['version']); return true } catch { return false } }

test('signing in, photos and working offline all work at the codespace’s address', { skip: chrome && hasOpenssl() ? false : 'Needs Chrome and openssl.' }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'aislehive-tunnel-'))
  const tunnel = await startTunnel(folder)
  const video = path.join(folder, 'camera.mjpeg')
  await cp(path.join(import.meta.dirname, '../samples/invoice-20-lines.jpg'), video)
  const browser = await chromium.launch({
    executablePath: chrome,
    args: [
      '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--ignore-certificate-errors', '--no-proxy-server',
      `--host-resolver-rules=MAP *.app.github.dev 127.0.0.1:${tunnel.port}, MAP github-sign-in.example 127.0.0.1:${tunnel.port}`,
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, permissions: ['camera'], ignoreHTTPSErrors: true })
    context.setDefaultTimeout(60_000)
    const page: Page = await context.newPage()
    const heading = (text: string) => page.getByRole('heading', { name: text }).waitFor()
    await page.goto(address)
    await heading('GitHub sign-in')
    await page.goto(`${address}/tunnel-sign-in`)
    const person = db.person(db.maple, 'manager')
    await page.getByLabel('Email').fill(person.email)
    await page.getByLabel('Password').fill(person.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await heading('Dashboard')
    assert.equal(new URL(page.url()).origin, address)

    await page.goto(`${address}/deliveries`)
    await page.getByRole('button', { name: 'Start a delivery' }).waitFor()
    await page.waitForFunction(async () => {
      const files = await caches.open('aislehive-files-1')
      const loaded = performance.getEntriesByType('resource').map((r) => r.name).filter((url) => url.includes('/_next/static/'))
      return (await Promise.all(['/deliveries', '/offline.html', ...loaded].map((url) => files.match(url)))).every(Boolean) && localStorage.getItem('aislehive_pass')
    })
    await page.getByRole('button', { name: 'Start a delivery' }).click()
    await page.getByLabel('New vendor').fill('Tunnel Farms')
    await page.getByRole('button', { name: 'Start with this vendor' }).click()
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Take photo' }).click()
    await page.getByRole('button', { name: 'Use photo' }).click()
    await page.getByRole('button', { name: 'Next: enter the lines' }).click()
    await page.getByLabel('Item').fill('Plums')
    await page.getByLabel('Billed').fill('3')
    await page.getByRole('button', { name: 'Add line' }).click()
    await page.locator('ol.list strong', { hasText: 'Plums' }).waitFor()
    await page.reload()
    await page.locator('ol.list strong', { hasText: 'Plums' }).waitFor()
    await page.goto(`${address}/`)
    await heading('No signal')
    await context.setOffline(false)
    await heading('Dashboard')
    const saved = async () => (await db.owner.query(
      `select 1 from delivery_photos p join deliveries d on d.id = p.delivery_id join vendors v on v.id = d.vendor_id where v.name = 'Tunnel Farms'`)).rowCount
    for (const end = Date.now() + 60_000; !(await saved());) {
      assert.ok(Date.now() < end, 'the photo never uploaded')
      await page.waitForTimeout(200)
    }

    // GitHub signs you out: its sign-in page shows, and is never kept as if it were ours.
    await context.clearCookies({ name: 'tunnel' })
    await page.goto(`${address}/deliveries`)
    await heading('GitHub sign-in')
    await page.goto(`${address}/tunnel-sign-in`)
    await heading('Dashboard')

    // The codespace stops, then starts again.
    tunnel.stopped = true
    await page.goto(`${address}/`)
    await heading('No signal')
    await page.goto(`${address}/deliveries`)
    await page.getByRole('button', { name: 'Start a delivery' }).waitFor()
    await page.goto(`${address}/`)
    await heading('No signal')
    tunnel.stopped = false
    await heading('Dashboard')
  } finally {
    await browser.close()
    await tunnel.stop()
    await rm(folder, { recursive: true, force: true })
  }
})
