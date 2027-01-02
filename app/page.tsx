import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Cards, CardShapes, summaryOf } from '@/components/dashboard/cards'
import { DashboardBanner, DayAndTime, Greeting, KeepFresh, TodayBell } from '@/components/dashboard/live'
import { SignedInShell } from '@/components/signed-in-shell'
import { getDashboard } from '@/lib/dashboard'
import { getSession, type Session } from '@/lib/session'

type Props = { session: Session }
// All three share one load, so the line at the top always matches the cards.
const Summary = async ({ session }: Props) => summaryOf(await getDashboard(session), session)
async function Today({ session }: Props) {
  const data = await getDashboard(session)
  return <TodayBell text={summaryOf(data, session)} dot={!!data?.count} />
}
const Body = async ({ session }: Props) => <Cards data={await getDashboard(session)} session={session} />

export default async function Dashboard() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  return (
    <SignedInShell
      session={session} slug="" title={<Greeting name={session.name.split(' ')[0]} />} day={<DayAndTime />}
      subtitle={<Suspense fallback="Getting today’s news…"><Summary session={session} /></Suspense>}
      action={<Suspense fallback={<TodayBell text="Today" dot={false} />}><Today session={session} /></Suspense>}
      banner={<DashboardBanner />}
    >
      <Suspense fallback={<CardShapes session={session} />}><Body session={session} /></Suspense>
      <KeepFresh />
    </SignedInShell>
  )
}
