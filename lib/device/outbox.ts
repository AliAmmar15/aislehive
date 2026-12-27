import type { NewEvent } from '../deliveries'
import type { Person } from '../delivery-types'
import { save, saved } from './person'
import { change, read, type Waiting } from './store'

export type Mine = NewEvent & { n?: number; id: string; deliveryId: string; memberId: string; by: string; madeAt: string }
export type OutboxState = {
  deliveries: number
  oldest: string | null
  /** Entries the server wouldn't take. They stay on the device. */
  stuck: number
  online: boolean
  ids: string[]
}

const listeners = new Set<(state: OutboxState) => void>()
/** Uploaded since the app opened, so the screen needn't wait to hear it back. */
export const sent = new Set<string>()
const stuck = new Map<string, 'pass' | 'refused'>()
let online = true

export async function outboxState(): Promise<OutboxState> {
  const all = await read<Waiting[]>('outbox', (s) => s.getAll())
  return {
    deliveries: new Set(all.map((w) => w.deliveryId)).size,
    oldest: all.map((w) => w.madeAt).sort()[0] ?? null,
    stuck: all.filter((w) => stuck.has(w.id)).length,
    online: online && navigator.onLine,
    ids: all.map((w) => w.id),
  }
}
export function watchOutbox(listener: (state: OutboxState) => void) {
  listeners.add(listener)
  outboxState().then(listener, () => {})
  return () => { listeners.delete(listener) }
}
async function tell() {
  const state = await outboxState()
  for (const listener of listeners) listener(state)
}
export function setOnline(value: boolean) {
  if (online === value) return
  online = value
  tell()
}

const base64 = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)))
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** Locks something with the server's public key. Not even this device can open it afterwards. */
async function lock(id: string, content: BufferSource, pass: string) {
  const key = saved('key')
  if (!key) throw new Error('This device needs a signal once before it can save deliveries.')
  const { subtle } = crypto
  const publicKey = await subtle.importKey('spki', bytes(key.publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
  const secret = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) }, secret, content)
  // The pass goes in with the secret. Left readable, the next person could use it.
  const inside = new Uint8Array([...new Uint8Array(await subtle.exportKey('raw', secret)), ...new TextEncoder().encode(pass)])
  const lockedKey = await subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, inside)
  return { keyId: key.id, lockedKey: base64(lockedKey), iv: base64(iv.buffer), sealed }
}

export const DEVICE_FULL = 'This device couldn’t save that. It may be out of space. Free some space and try again.'

async function put(person: Person, entry: Pick<Waiting, 'id' | 'deliveryId' | 'type'>, content: BufferSource, mine?: Mine) {
  const pass = saved('pass')
  if (pass?.memberId !== person.memberId) throw new Error('This device needs a signal once before it can save deliveries.')
  const waiting: Waiting = {
    ...entry, memberId: person.memberId,
    madeAt: mine?.madeAt ?? new Date().toISOString(), ...(await lock(entry.id, content, pass.pass)),
  }
  try {
    await change(['outbox', 'mine'], (store) => {
      store('outbox').add(waiting)
      if (mine) store('mine').add(mine)
    })
  } catch {
    throw new Error(DEVICE_FULL)
  }
  navigator.storage?.persist?.().catch(() => {})
  await tell()
  upload()
}

export async function addEvent(person: Person, deliveryId: string, event: NewEvent) {
  const mine = {
    ...event, id: crypto.randomUUID(), deliveryId, memberId: person.memberId, by: person.name,
    madeAt: new Date().toISOString(),
  } as Mine
  const { kind, data } = event
  await put(person, { id: mine.id, deliveryId, type: 'event' }, new TextEncoder().encode(JSON.stringify({ kind, data })), mine)
}

export async function addPhoto(person: Person, deliveryId: string, photo: Blob) {
  const id = crypto.randomUUID()
  await put(person, { id, deliveryId, type: 'photo' }, await photo.arrayBuffer())
  return id
}

export const myEvents = (person: Person) =>
  read<Mine[]>('mine', (s) => s.getAll()).then((all) => all.filter((e) => e.memberId === person.memberId))

/** Drops readable copies the server now has. */
export const forgetSaved = (events: Mine[]) =>
  events.length ? change(['mine'], (store) => { for (const e of events) store('mine').delete(e.n!) }) : undefined

/** Uses a fresh pass for this person's work if the server refused the old one. */
export async function renewPass(person: Person) {
  const current = saved('pass')
  const fresh = current?.memberId === person.memberId && Date.now() - current.issuedAt < 12 * 60 * 60 * 1000
  if (fresh && ![...stuck.values()].includes('pass')) return
  const response = await fetch('/api/deliveries/pass', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return
  const { pass, expiresAt } = await response.json()
  save('pass', { pass, expiresAt, memberId: person.memberId, issuedAt: Date.now() })
  const refused = (await read<Waiting[]>('outbox', (s) => s.getAll()))
    .filter((w) => w.memberId === person.memberId && stuck.get(w.id) === 'pass')
  await change(['outbox'], (store) => { for (const w of refused) store('outbox').put({ ...w, newPass: pass }) })
  for (const w of refused) stuck.delete(w.id)
  upload()
}

async function uploadOne({ sealed, n: _, memberId: __, ...about }: Waiting) {
  const response = await fetch('/api/upload', {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Upload': JSON.stringify(about) },
    body: sealed, signal: AbortSignal.timeout(60_000),
  })
  if (response.ok) return 'saved'
  if (response.status === 403 || response.status === 413) return 'pass'
  if (response.status === 400 || response.status === 409) return 'refused'
  throw new Error('The server is having trouble')
}

let again = false
/** Sends what's waiting, oldest first and photos last. Sending something twice is harmless. */
export async function upload() {
  again = true
  const work = async () => {
    while (again) {
      again = false
      const all = await read<Waiting[]>('outbox', (s) => s.getAll())
      if (!all.length) return
      const blocked = new Set<string>()
      for (const waiting of [...all.filter((w) => w.type === 'event'), ...all.filter((w) => w.type === 'photo')]) {
        if (stuck.has(waiting.id)) blocked.add(waiting.deliveryId)
        if (blocked.has(waiting.deliveryId)) continue
        try {
          const result = await uploadOne(waiting)
          online = true
          if (result === 'saved') {
            await change(['outbox'], (store) => store('outbox').delete(waiting.n!))
            sent.add(waiting.id)
          }
          else { stuck.set(waiting.id, result); blocked.add(waiting.deliveryId) }
        } catch {
          online = false
          again = false
          break
        }
        await tell()
      }
      await tell()
    }
  }
  if (navigator.locks) await navigator.locks.request('aislehive-upload', { ifAvailable: true }, (held) => held ? work() : undefined)
  else await work()
}

/** Keeps trying while the page is open. */
export function keepUploading() {
  const now = () => { if (document.visibilityState === 'visible') upload().catch(() => {}) }
  now()
  const timer = setInterval(now, 10_000)
  window.addEventListener('online', now)
  window.addEventListener('offline', tell)
  document.addEventListener('visibilitychange', now)
  return () => {
    clearInterval(timer)
    window.removeEventListener('online', now)
    window.removeEventListener('offline', tell)
    document.removeEventListener('visibilitychange', now)
  }
}
