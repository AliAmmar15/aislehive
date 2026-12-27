// Lets Deliveries open without a signal. It keeps the app's own files and the empty Deliveries page.
// It never keeps anything about a person, a delivery or a photo.
const FILES = 'aislehive-files-1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(FILES).then((files) => files.add(new Request('/offline.html', { cache: 'reload' }))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// The first visit loads before this file runs, so the page sends the list of what it loaded.
self.addEventListener('message', (event) => {
  if (!Array.isArray(event.data?.keep)) return
  const wanted = event.data.keep.filter((url) => new URL(url).origin === location.origin && new URL(url).pathname.startsWith('/_next/static/'))
  event.waitUntil(caches.open(FILES).then(async (files) => {
    await Promise.all(wanted.map(async (url) => { if (!(await files.match(url))) await files.add(url).catch(() => {}) }))
    // Drop files from older versions once this version is complete.
    if (event.data.all) {
      for (const request of await files.keys()) {
        if (request.url.includes('/_next/static/') && !wanted.includes(request.url)) await files.delete(request)
      }
    }
  }))
})

const inTime = (request, ms) => fetch(request, { signal: AbortSignal.timeout(ms) })

async function openPage(request) {
  const files = await caches.open(FILES)
  const isDeliveries = new URL(request.url).pathname === '/deliveries'
  try {
    const response = await inTime(request, 8000)
    if (isDeliveries && response.ok && !response.redirected && response.type === 'basic') {
      await files.put('/deliveries', response.clone())
    }
    return response
  } catch {
    return (isDeliveries && (await files.match('/deliveries'))) || files.match('/offline.html')
  }
}

async function openFile(request) {
  const files = await caches.open(FILES)
  const kept = await files.match(request)
  if (kept?.headers.get('cache-control')?.includes('immutable')) return kept
  try {
    const response = await fetch(request)
    if (response.ok) await files.put(request, response.clone())
    return response
  } catch (error) {
    if (kept) return kept
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  if (request.mode === 'navigate') event.respondWith(openPage(request))
  else if (url.pathname.startsWith('/_next/static/')) event.respondWith(openFile(request))
})
