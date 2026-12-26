// The browser's own storage. The outbox holds locked work waiting to upload, which nobody on this
// device can open. The other two hold readable copies for the signed-in person, wiped on sign-out.

export type Waiting = {
  n?: number
  id: string
  deliveryId: string
  memberId: string
  type: 'event' | 'photo'
  /** Only set when a new pass has to replace the one locked inside. */
  newPass?: string
  madeAt: string
  keyId: string
  lockedKey: string
  iv: string
  sealed: ArrayBuffer
}
type Name = 'outbox' | 'mine' | 'cache'

let opening: Promise<IDBDatabase> | null = null
function open() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('aislehive', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('outbox', { keyPath: 'n', autoIncrement: true })
      request.result.createObjectStore('mine', { keyPath: 'n', autoIncrement: true })
      request.result.createObjectStore('cache')
    }
    request.onsuccess = () => {
      // Phones close this while the app is in the background, so open it again when needed.
      request.result.onclose = () => { opening = null }
      resolve(request.result)
    }
    request.onerror = () => { opening = null; reject(request.error) }
  }))
}

/** Everything done inside one call is saved together or not at all. */
export async function change(names: Name[], work: (store: (name: Name) => IDBObjectStore) => void) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(names, 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
    work((name) => transaction.objectStore(name))
  })
}

export async function read<T>(name: Name, get: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const request = get(db.transaction(name).objectStore(name))
    request.onsuccess = () => resolve(request.result as T)
    request.onerror = () => reject(request.error)
  })
}
