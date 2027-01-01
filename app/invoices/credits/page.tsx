import { notFound, redirect } from 'next/navigation'
import { ApprovalWaiting } from '@/components/approval-waiting'
import { BackButton } from '@/components/back-button'
import { CreditsApp } from '@/components/credits/app'
import { SignedInShell } from '@/components/signed-in-shell'
import { approvalWaiting } from '@/lib/credit-records'
import { personFor } from '@/lib/delivery-records'
import { tabsFor } from '@/lib/roles'
import { getSession } from '@/lib/session'

export default async function Credits() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'invoices')) notFound()
  if (session.canSeeCosts) return <CreditsApp person={personFor(session)} />
  // With a PIN, nothing about claims leaves the server except whether one waits.
  return (
    <SignedInShell session={session} title="Credits" slug="invoices/credits" back={<BackButton fallback="/invoices" />}>
      {await approvalWaiting(session)
        ? <ApprovalWaiting />
        : <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>}
    </SignedInShell>
  )
}
