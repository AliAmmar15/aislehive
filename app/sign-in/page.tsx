import Link from 'next/link'
import { redirect } from 'next/navigation'
import { DeviceWork, WaitingNotice } from '@/components/device-work'
import { PasswordForm, PinPad } from '@/components/sign-in'
import { getSession, getSharedDevice } from '@/lib/session'

export default async function SignIn({ searchParams }: PageProps<'/sign-in'>) {
  if (await getSession()) redirect('/')
  const device = await getSharedDevice()
  const ownLogin = !device || (await searchParams).own !== undefined

  return (
    <main className="sign-in">
      <p className="brand">AisleHive</p>
      <h1>{device ? device.storeName : 'Sign in'}</h1>
      <DeviceWork signedOut />
      <WaitingNotice />
      {ownLogin ? <PasswordForm /> : <PinPad people={device.people} />}
      {device && (
        <Link href={ownLogin ? '/sign-in' : '/sign-in?own'} prefetch={false}>
          {ownLogin ? 'Back to names' : 'Use my own login'}
        </Link>
      )}
    </main>
  )
}
