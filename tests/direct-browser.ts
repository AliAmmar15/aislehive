import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes, randomUUID } from 'node:crypto'
import type { NewEvent } from '../lib/deliveries.ts'
import type { DemoPerson } from '../scripts/database.ts'

/** A browser with its own cookies, talking to the server directly instead of using the screens. */
export class DirectBrowser {
  cookies = new Map<string, string>()
  site: string

  constructor(site: string, deviceToken?: string) {
    this.site = site
    if (deviceToken) this.cookies.set('aislehive_device', deviceToken)
  }

  cookieHeader = () => [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')

  async request(url: string, method = 'GET', body?: object, headers: Record<string, string> = {}) {
    const response = await fetch(this.site + url, {
      method,
      redirect: 'manual',
      headers: {
        Cookie: this.cookieHeader(),
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/)!
      if (value) this.cookies.set(name, value)
      else this.cookies.delete(name)
    }
    const text = await response.text()
    const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
    return { status: response.status, text, json, cookies: response.headers.getSetCookie() }
  }

  password = (p: DemoPerson, password = p.password) =>
    this.request('/api/sign-in/password', 'POST', { email: p.email, password })
  pin = (p: DemoPerson, pin = p.pin) => this.request('/api/sign-in/pin', 'POST', { memberId: p.id, pin })
}

export type Entry = { id: string; deliveryId: string; type: 'event' | 'photo'; content: Buffer; madeAt?: string }
export const eventEntry = (deliveryId: string, event: NewEvent, madeAt?: string): Entry =>
  ({ id: randomUUID(), deliveryId, type: 'event', content: Buffer.from(JSON.stringify(event)), madeAt })
export const photoEntry = (deliveryId: string, content: Buffer): Entry =>
  ({ id: randomUUID(), deliveryId, type: 'photo', content })

/** Locks and uploads work the way a device does. */
export class Uploader {
  browser: DirectBrowser
  pass = ''
  key = { id: '', publicKey: '' }

  constructor(browser: DirectBrowser) {
    this.browser = browser
  }
  async getPass() {
    const { status, json } = await this.browser.request('/api/deliveries/pass', 'POST', {})
    if (status === 200) this.pass = json.pass
    this.key = (await this.browser.request('/api/deliveries')).json.lockingKey
    return status
  }
  /** `changed` overwrites details after everything is locked, the way a forger would. */
  async send(entry: Entry, pass = this.pass, cookies = this.browser.cookieHeader(), changed: object = {}) {
    const secret = randomBytes(32), iv = randomBytes(12)
    const lock = createCipheriv('aes-256-gcm', secret, iv).setAAD(Buffer.from(entry.id))
    const sealed = Buffer.concat([lock.update(entry.content), lock.final(), lock.getAuthTag()])
    const lockedKey = publicEncrypt({
      key: createPublicKey({ key: Buffer.from(this.key.publicKey, 'base64'), format: 'der', type: 'spki' }),
      padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
    }, Buffer.concat([secret, Buffer.from(pass)]))
    const response = await fetch(`${this.browser.site}/api/upload`, {
      method: 'POST', body: sealed,
      headers: {
        Cookie: cookies,
        'X-Upload': JSON.stringify({
          id: entry.id, deliveryId: entry.deliveryId, type: entry.type, keyId: this.key.id,
          lockedKey: lockedKey.toString('base64'), iv: iv.toString('base64'), madeAt: entry.madeAt ?? new Date().toISOString(),
          ...changed,
        }),
      },
    })
    return { status: response.status, json: await response.json() }
  }
  add = (deliveryId: string, event: NewEvent, madeAt?: string) => this.send(eventEntry(deliveryId, event, madeAt))
}
