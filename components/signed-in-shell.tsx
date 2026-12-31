import type { ComponentProps } from 'react'
import { type Session, SHARED_DEVICE_IDLE_SECONDS } from '@/lib/session'
import { DeviceWork, WaitingNotice } from './device-work'
import { IdleSignOut } from './session-controls'
import { Shell } from './shell'

type Props = Omit<ComponentProps<typeof Shell>, 'person'> & { session: Session }

export function SignedInShell({ session, children, ...props }: Props) {
  return (
    <>
      <Shell person={{ name: session.name, role: session.role, storeName: session.storeName }} banner={<WaitingNotice />} {...props}>{children}</Shell>
      <DeviceWork />
      {session.sharedDevice && <IdleSignOut seconds={SHARED_DEVICE_IDLE_SECONDS} />}
    </>
  )
}
