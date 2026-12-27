/** Sends a request from the browser and returns the message to show if it failed. */
export async function send(path: string, body: object = {}, method = 'POST') {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) return null
    const { message } = await response.json().catch(() => ({ message: null }))
    return (message as string) ?? 'Something went wrong. Try again.'
  } catch {
    return 'No connection. Try again.'
  }
}
