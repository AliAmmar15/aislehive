import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AddDevice, RemoveDevice, ResetPin } from '@/components/admin-forms'
import { SignedInShell } from '@/components/signed-in-shell'
import { menuFor, pagesUnder, roleNames, tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin, type Session } from '@/lib/session'
import { listDevices, listTeam } from '@/lib/team'

const pinStates = {
  none: 'No PIN',
  ok: 'PIN set',
  locked: 'PIN locked for 15 minutes',
  needs_reset: 'PIN locked until you set a new one',
}

async function Team({ session }: { session: Session }) {
  const team = await listTeam(session)
  return (
    <ul className="card list">
      {team.map((person) => (
        <li key={person.id}>
          <div>
            <strong>{person.name}</strong>
            <span>{roleNames[person.role]} · {pinStates[person.pinState]}</span>
          </div>
          <ResetPin memberId={person.id} name={person.name} />
        </li>
      ))}
    </ul>
  )
}

async function Settings({ session }: { session: Session }) {
  const devices = await listDevices(session)
  return (
    <>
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
        <ul className="card list">
          {more.map((tab) => (
            <li key={tab.slug}><Link href={`/${tab.slug}`} prefetch={false}>{tab.name}</Link></li>
          ))}
        </ul>
      </SignedInShell>
    )
  }

  const tab = tabsFor(session.role).find((t) => t.slug === slug)
  if (!tab) notFound()

  const adminTab = slug === 'team' || slug === 'settings'
  return (
    <SignedInShell session={session} title={tab.name} slug={slug}>
      {!adminTab && <div className="card"><p>{tab.purpose}</p><p className="note">Not built yet.</p></div>}
      {slug === 'invoices' && (
        <ul className="card list">
          {pagesUnder(slug, session.role).map((page) => (
            <li key={page.slug}><Link href={`/${page.slug}`} prefetch={false}>{page.name}</Link></li>
          ))}
        </ul>
      )}
      {adminTab && !isPersonalAdmin(session) && (
        <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>
      )}
      {slug === 'team' && isPersonalAdmin(session) && <Team session={session} />}
      {slug === 'settings' && isPersonalAdmin(session) && <Settings session={session} />}
    </SignedInShell>
  )
}
