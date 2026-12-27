import {
  constants, createDecipheriv, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, randomBytes,
} from 'node:crypto'

// Devices lock photos and counts with the newest public key. Only the server holds the private
// keys, in PHOTO_KEYS. To change the key, put a new one first and keep the old ones after it,
// so work still waiting on a device and photos already saved can be opened.

export type PhotoKey = { id: string; privateKey: string }

export function newPhotoKey(): PhotoKey {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
  return {
    id: randomBytes(6).toString('hex'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  }
}

function photoKeys(): PhotoKey[] {
  const keys = JSON.parse(process.env.PHOTO_KEYS || '[]')
  if (!Array.isArray(keys) || !keys.length) throw new Error('PHOTO_KEYS is not set')
  return keys
}

const open = (key: PhotoKey) =>
  createPrivateKey({ key: Buffer.from(key.privateKey, 'base64'), format: 'der', type: 'pkcs8' })

export function lockingKey() {
  const [current] = photoKeys()
  return {
    id: current.id,
    publicKey: createPublicKey(open(current)).export({ type: 'spki', format: 'der' }).toString('base64'),
  }
}

export type Sealed = { keyId: string; lockedKey: Buffer; iv: Buffer; sealed: Buffer }

export const knowsKey = (keyId: string) => photoKeys().some((k) => k.id === keyId)

/**
 * Opens something sealed for this record with one of our keys, or returns null. The upload pass is
 * locked in with the secret, so nobody using the device later can take it and send something else.
 */
export function unseal({ keyId, lockedKey, iv, sealed }: Sealed, recordId: string): { content: Buffer; pass: string } | null {
  const key = photoKeys().find((k) => k.id === keyId)
  if (!key) return null
  try {
    const lock = privateDecrypt(
      { key: open(key), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      lockedKey,
    )
    const opener = createDecipheriv('aes-256-gcm', lock.subarray(0, 32), iv)
    opener.setAAD(Buffer.from(recordId))
    opener.setAuthTag(sealed.subarray(-16))
    const content = Buffer.concat([opener.update(sealed.subarray(0, -16)), opener.final()])
    return { content, pass: lock.subarray(32).toString() }
  } catch {
    return null
  }
}
