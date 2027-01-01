export const NO_CONNECTION = 'No connection. Try again.'

type Answer<T> = { failed: string; body: null } | { failed: null; body: T }

/** Sends a request from the browser and returns the answer, or the message to show if it failed. */
export async function sendFor<T>(path: string, body: object = {}, method = 'POST'): Promise<Answer<T>> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) return { failed: null, body: await response.json() }
    const { message } = await response.json().catch(() => ({ message: null }))
    return { failed: (message as string) ?? 'Something went wrong. Try again.', body: null }
  } catch {
    return { failed: NO_CONNECTION, body: null }
  }
}

/** Sends a request from the browser and returns the message to show if it failed. */
export const send = async (path: string, body: object = {}, method = 'POST') => (await sendFor(path, body, method)).failed
