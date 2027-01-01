import { notFound, redirect } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { UploadSales } from '@/components/sales/upload'
import { SignedInShell } from '@/components/signed-in-shell'
import { tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin } from '@/lib/session'

export default async function UploadSalesPage() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'pos')) notFound()
  return (
    <SignedInShell session={session} title="Upload a sales report" slug="pos" back={<BackButton fallback="/pos" />}>
      {isPersonalAdmin(session) ? <UploadSales /> : <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>}
    </SignedInShell>
  )
}
