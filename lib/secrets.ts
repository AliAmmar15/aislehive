import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

function derive(text: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(text, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  )
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`
}

export async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await derive(password, salt), key)
}

// A PIN has so few combinations that a stolen database could be guessed offline.
// Mixing in a secret kept outside the database prevents that.
function withPepper(pin: string) {
  const pepper = process.env.PIN_PEPPER
  if (!pepper) throw new Error('PIN_PEPPER is not set')
  return createHmac('sha256', pepper).update(pin).digest('hex')
}

export const hashPin = (pin: string) => hashPassword(withPepper(pin))
export const checkPin = (pin: string, stored: string) => checkPassword(withPepper(pin), stored)

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export const WEAK_PIN = 'Use 4 digits that aren’t all the same or in a row, like 1111 or 1234.'

export function isAcceptablePin(pin: unknown): pin is string {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return false
  const allSame = new Set(pin).size === 1
  return !allSame && !'0123456789'.includes(pin) && !'9876543210'.includes(pin)
}

export function randomPin(): string {
  const pin = String(randomInt(10000)).padStart(4, '0')
  return isAcceptablePin(pin) ? pin : randomPin()
}
