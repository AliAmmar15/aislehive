import { notFound, redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { SignedInShell } from '@/components/signed-in-shell'
import { tabsFor } from '@/lib/roles'
import { getSession, type Session } from '@/lib/session'

/** Anyone whose role has Sales. With a PIN they get a note, because totals need a personal login. */
export async function salesSession(title: string): Promise<{ session: Session; locked: ReactNode | null }> {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'sales')) notFound()
  return {
    session,
    locked: session.canSeeCosts ? null : (
      <SignedInShell session={session} title={title} slug="sales">
        <div className="card"><p>Sales totals are hidden with a PIN. Use your own login to see them.</p></div>
      </SignedInShell>
    ),
  }
}
