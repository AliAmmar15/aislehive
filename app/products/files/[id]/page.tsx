import { notFound, redirect } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { Problems } from '@/components/products/parts'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { isId } from '@/lib/api'
import { getImport } from '@/lib/products'
import { tabsFor } from '@/lib/roles'
import { getSession } from '@/lib/session'

/** One uploaded item list: who saved it, when, and what it changed. */
export default async function ImportPage({ params }: PageProps<'/products/files/[id]'>) {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'products')) notFound()
  const { id } = await params
  const file = isId(id) ? await getImport(session, id) : null
  if (!file) notFound()
  const facts = [
    ['Saved by', file.by], ['Products added', file.added], ['Products changed', file.changed],
    ['Products the same', file.unchanged], ['Rows left out', file.skipped],
  ] as const
  return (
    <SignedInShell session={session} title={file.fileName} subtitle={<>Item list saved <When at={file.at} /></>} slug="products" back={<BackButton fallback="/products" />}>
      <section className="panel">
        <dl className="facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <p className="note">AisleHive keeps what it read, not the file. To see a row again, open the file on your computer or phone.</p>
      </section>
      <Problems problems={file.problems} />
    </SignedInShell>
  )
}
