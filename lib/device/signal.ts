/**
 * Asks the server every few seconds and reloads once it answers. The browser's "online" event
 * isn't enough: it never comes when the Wi-Fi works but the internet doesn't. If the reload fails,
 * the "No signal" page opens again and starts over. public/offline.html has its own copy.
 */
export function reloadWhenBack() {
  let timer: ReturnType<typeof setTimeout>
  let asking = false
  let stopped = false
  const ask = async () => {
    clearTimeout(timer)
    if (asking || stopped) return
    asking = true
    const alive = await fetch('/api/alive', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then(async (r) => r.ok && (await r.json()).alive === true).catch(() => false)
    asking = false
    if (stopped) return
    if (alive) window.location.reload()
    timer = setTimeout(ask, 3000)
  }
  ask()
  window.addEventListener('online', ask)
  return () => {
    stopped = true
    clearTimeout(timer)
    window.removeEventListener('online', ask)
  }
}
