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
      <p className="brand"><span>{device ? device.storeName : 'AisleHive'}</span>{device && <span>Shared device</span>}</p>
      <DeviceWork signedOut />
      <WaitingNotice />
      {ownLogin && <div className="heading"><h1>Sign in</h1><p>Use your own email and password.</p></div>}
      {ownLogin ? <PasswordForm /> : <PinPad people={device.people} />}
      {device && (
        <Link href={ownLogin ? '/sign-in' : '/sign-in?own'} prefetch={false}>
          {ownLogin ? 'Back to names' : 'Use my own login'}
        </Link>
      )}
    </main>
  )
}
