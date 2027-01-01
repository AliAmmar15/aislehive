import { notFound, redirect } from 'next/navigation'
import { SignedInShell } from '@/components/signed-in-shell'
import { TeamScreen } from '@/components/team/screen'
import { tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin } from '@/lib/session'
import { listAccessChanges, listTeam } from '@/lib/team'

export default async function Team() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'team')) notFound()
  if (!isPersonalAdmin(session)) {
    return (
      <SignedInShell session={session} title="Team" slug="team">
        <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>
      </SignedInShell>
    )
  }
  const [team, changes] = await Promise.all([listTeam(session), listAccessChanges(session)])
  return (
    <SignedInShell session={session} title="Team" slug="team" subtitle="Who can use AisleHive at this store.">
      <TeamScreen team={team} changes={changes} me={session.memberId} storeName={session.storeName} />
    </SignedInShell>
  )
}
