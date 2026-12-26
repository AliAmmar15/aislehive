import { send } from '../send'
import { save } from './person'
import { change } from './store'

/** Screens with something typed but not yet saved add themselves here. */
export const beforeLeaving = new Set<() => Promise<unknown>>()
const LEFT = 'aislehive_left'

/** Removes everything readable. Locked work stays in the outbox until it uploads. */
export async function wipe() {
  save('person', null)
  save('pass', null)
  save('active', null)
  await change(['mine', 'cache'], (store) => { store('mine').clear(); store('cache').clear() }).catch(() => {})
}

export async function leave() {
  await Promise.allSettled([...beforeLeaving].map((finish) => finish()))
  // With no signal the server can't end the sign-in, so this mark makes it refuse it from now on.
  document.cookie = `${LEFT}=1; path=/; max-age=2592000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`
  await wipe()
  await Promise.race([send('/api/sign-out'), new Promise((resolve) => setTimeout(resolve, 4000))])
  window.location.replace('/sign-in')
}

/** Ends a sign-in that someone left while there was no signal. */
export const finishLeaving = () => (document.cookie.includes(`${LEFT}=`) ? send('/api/sign-out') : null)
