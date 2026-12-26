import type { ComponentProps } from 'react'
import { type Session, SHARED_DEVICE_IDLE_SECONDS } from '@/lib/session'
import { IdleSignOut } from './session-controls'
import { Shell } from './shell'

type Props = Omit<ComponentProps<typeof Shell>, 'person'> & { session: Session }

export function SignedInShell({ session, ...props }: Props) {
  return (
    <>
      <Shell person={session} {...props} />
      {session.sharedDevice && <IdleSignOut seconds={SHARED_DEVICE_IDLE_SECONDS} />}
    </>
  )
}
