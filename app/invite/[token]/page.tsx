import Link from 'next/link'
import { DeviceWork } from '@/components/device-work'
import { SignOutButton } from '@/components/session-controls'
import { InviteForm } from '@/components/team/invite-form'
import { getSession } from '@/lib/session'
import { findInvite } from '@/lib/team'

// Opening this page never uses the link up, because messaging apps open links to preview them.
export default async function InvitePage({ params }: PageProps<'/invite/[token]'>) {
  const { token } = await params
  const [invite, session] = await Promise.all([findInvite(token), getSession()])

  return (
    <main className="sign-in">
      <p className="brand"><span>{invite?.storeName ?? 'AisleHive'}</span></p>
      <DeviceWork signedOut={!session} />
      {!invite ? (
        <>
          <div className="heading"><h1>This link doesn’t work</h1><p>Links work once and last 7 days. Ask your store’s admin for a new one.</p></div>
          <Link href="/" prefetch={false}>Go to sign in</Link>
        </>
      ) : session ? (
        <>
          <div className="heading"><h1>This link is for {invite.name}</h1><p>This phone is signed in as {session.name}. Sign out first, then open the link again.</p></div>
          <SignOutButton />
          <Link href="/" prefetch={false}>Stay signed in</Link>
        </>
      ) : (
        <>
          <div className="heading">
            <h1>{invite.email ? 'Choose a new password' : `Hi ${invite.name}`}</h1>
            <p>{invite.email ? `For ${invite.name}. You’ll be signed out everywhere else.` : 'Choose the email and password you’ll sign in with.'}</p>
          </div>
          <InviteForm token={token} email={invite.email ?? ''} />
        </>
      )}
    </main>
  )
}
