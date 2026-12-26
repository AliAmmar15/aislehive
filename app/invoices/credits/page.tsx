import { notFound, redirect } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { SignedInShell } from '@/components/signed-in-shell'
import { tabsFor } from '@/lib/roles'
import { getSession } from '@/lib/session'

export default async function Credits() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'invoices')) notFound()
  return (
    <SignedInShell session={session} title="Credits & claims" slug="invoices/credits" back={<BackButton fallback="/invoices" />}>
      <div className="card"><p>What vendors owe the store, from claim to credit.</p><p className="note">Not built yet.</p></div>
    </SignedInShell>
  )
}
