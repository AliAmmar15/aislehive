import { notFound, redirect } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { UploadItems } from '@/components/products/upload'
import { SignedInShell } from '@/components/signed-in-shell'
import { tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin } from '@/lib/session'

export default async function Upload() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'pos')) notFound()
  return (
    <SignedInShell session={session} title="Upload an item list" slug="pos" back={<BackButton fallback="/pos" />}>
      {isPersonalAdmin(session) ? <UploadItems /> : <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>}
    </SignedInShell>
  )
}
