import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { newPhotoKey } from '../lib/photo-keys.ts'
import { addMadeUpStores, type LocalSecrets, migrate, newSecrets, startDatabase } from './database.ts'

const root = path.join(import.meta.dirname, '..')
const local = path.join(root, '.local')
const secretsFile = path.join(local, 'secrets.json')
const loginsFile = path.join(local, 'demo-logins.txt')

mkdirSync(local, { recursive: true })
const saved: Partial<LocalSecrets> = existsSync(secretsFile) ? JSON.parse(readFileSync(secretsFile, 'utf8')) : {}
const secrets: LocalSecrets = { ...newSecrets(), ...saved }
// The old photo keys stay behind the new one, so waiting and saved photos still open.
if (process.argv.includes('--new-photo-key')) secrets.photoKeys = [newPhotoKey(), ...secrets.photoKeys]
writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 })
process.env.PHOTO_KEYS = JSON.stringify(secrets.photoKeys)
process.env.PIN_PEPPER = secrets.pinPepper

console.log('Starting the database...')
const database = await startDatabase(path.join(local, 'database'), 54329, secrets)
const owner = new pg.Client(database.ownerUrl)
await owner.connect()
await migrate(owner, secrets.appPassword)

if (!(await owner.query('select 1 from stores limit 1')).rowCount) {
  const { people } = await addMadeUpStores(owner)
  const lines = people.map(
    (p) =>
      `${p.store.padEnd(23)}${p.role.padEnd(13)}${p.name.padEnd(14)}${p.email.padEnd(24)}${p.password}  PIN ${p.pin}`,
  )
  writeFileSync(loginsFile, lines.join('\n') + '\n', { mode: 0o600 })
}
await owner.end()

console.log(`\nMade-up people you can sign in as (also saved in .local/demo-logins.txt):\n`)
console.log(readFileSync(loginsFile, 'utf8'))
console.log('Open http://localhost:3000 once it says Ready. Press Ctrl+C to stop.\n')

// The built app is closest to the real thing. Use it to try losing the signal.
const built = process.argv.includes('--built')
const next = 'node_modules/next/dist/bin/next'
if (built) execFileSync(process.execPath, [next, 'build'], { cwd: root, stdio: 'inherit' })
const web = spawn(process.execPath, [next, built ? 'start' : 'dev', '-H', 'localhost', '-p', '3000'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: database.appUrl, NEXT_TELEMETRY_DISABLED: '1' },
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => web.kill(signal))
web.on('exit', async (code) => {
  await database.stop()
  process.exit(code ?? 0)
})
