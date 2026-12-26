import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { addMadeUpStores, type LocalSecrets, migrate, newSecrets, startDatabase } from './database.ts'

const root = path.join(import.meta.dirname, '..')
const local = path.join(root, '.local')
const secretsFile = path.join(local, 'secrets.json')
const loginsFile = path.join(local, 'demo-logins.txt')

mkdirSync(local, { recursive: true })
if (!existsSync(secretsFile)) {
  writeFileSync(secretsFile, JSON.stringify(newSecrets(), null, 2), { mode: 0o600 })
}
const secrets: LocalSecrets = JSON.parse(readFileSync(secretsFile, 'utf8'))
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

const web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', 'localhost', '-p', '3000'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: database.appUrl, NEXT_TELEMETRY_DISABLED: '1' },
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => web.kill(signal))
web.on('exit', async (code) => {
  await database.stop()
  process.exit(code ?? 0)
})
