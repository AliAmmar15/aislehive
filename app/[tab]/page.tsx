import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AddDevice, RemoveDevice } from '@/components/admin-forms'
import { ApprovalLimit } from '@/components/approval-limit'
import { SignedInShell } from '@/components/signed-in-shell'
import { listLimitChanges } from '@/lib/approval-limit'
import { menuFor, pagesUnder, tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin, type Session } from '@/lib/session'
import { listDevices } from '@/lib/team'

async function Settings({ session }: { session: Session }) {
  const [devices, limits] = await Promise.all([listDevices(session), listLimitChanges(session)])
  return (
    <>
      <ApprovalLimit changes={limits} />
      <section className="card">
        <h2>Shared devices</h2>
        <ul className="list">
          {devices.map((device) => (
            <li key={device.id}>
              <strong>{device.name}</strong>
              <RemoveDevice id={device.id} name={device.name} />
            </li>
          ))}
        </ul>
        {!devices.length && <p>None yet.</p>}
      </section>
      <section className="card">
        <h2>Set up this device</h2>
        <p>Staff will sign in here with their name and PIN. You will be signed out.</p>
        <AddDevice />
      </section>
    </>
  )
}

export default async function TabPage({ params }: PageProps<'/[tab]'>) {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  const { tab: slug } = await params

  if (slug === 'more') {
    const { more } = menuFor(session.role)
    if (!more.length) notFound()
    return (
      <SignedInShell session={session} title="More" slug="more">
        <ul className="list">
          {more.map((tab) => (
            <li key={tab.slug}><Link href={`/${tab.slug}`} prefetch={false}>{tab.name}</Link></li>
          ))}
        </ul>
      </SignedInShell>
    )
  }

  const tab = tabsFor(session.role).find((t) => t.slug === slug)
  if (!tab) notFound()

  const adminTab = slug === 'settings'
  return (
    <SignedInShell session={session} title={tab.name} slug={slug}>
      {!adminTab && <div className="card"><p>{tab.purpose}</p><p className="note">Not built yet.</p></div>}
      {slug === 'invoices' && (
        <ul className="list">
          {pagesUnder(slug, session.role).map((page) => (
            <li key={page.slug}><Link href={`/${page.slug}`} prefetch={false}>{page.name}</Link></li>
          ))}
        </ul>
      )}
      {adminTab && !isPersonalAdmin(session) && (
        <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>
      )}
      {slug === 'settings' && isPersonalAdmin(session) && <Settings session={session} />}
    </SignedInShell>
  )
}
