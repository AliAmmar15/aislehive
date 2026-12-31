import type { Metadata } from 'next'
import Link from 'next/link'
import { Badge, Confidence } from '@/components/badges'
import { tabsFor, type Role } from '@/lib/roles'
import { developmentOnly, viewerKeys } from '@/preview/viewer'

export const metadata: Metadata = { title: 'AisleHive samples' }

const screens = [
  { path: 'dashboard', name: 'Dashboard', tab: '' },
  { path: 'ask', name: 'Ask', tab: 'ask' },
  { path: 'invoices/credits', name: 'Credits', tab: 'invoices' },
  { path: 'inventory', name: 'Inventory', tab: 'inventory' },
]

export default function PreviewIndex() {
  developmentOnly()
  return (
    <main className="samples">
      <div className="heading">
        <h1>Sample screens</h1>
        <p>Made-up records, only visible while developing. Nothing here is saved or sent.</p>
      </div>
      {screens.map((screen) => (
        <section key={screen.path} className="panel">
          <h2>{screen.name}</h2>
          <ul className="sources">
            {viewerKeys
              .filter(({ key }) => tabsFor(key.replace('-pin', '') as Role).some((t) => t.slug === screen.tab))
              .map(({ key, label }) => <li key={key}><Link href={`/preview/${screen.path}?as=${key}`} prefetch={false}>{label}</Link></li>)}
            <li><Link href={`/preview/${screen.path}?theme=dark&as=${screen.path === 'inventory' ? 'manager' : 'admin'}`} prefetch={false}>Dark</Link></li>
            {screen.path === 'dashboard' && <li><Link href="/preview/dashboard?as=admin&state=caught-up" prefetch={false}>No approvals waiting</Link></li>}
            {screen.path === 'dashboard' && (['loading', 'error', 'offline'] as const).map((state) => <li key={state}><Link href={`/preview/dashboard?as=admin&state=${state}`} prefetch={false}>{state[0].toUpperCase() + state.slice(1)}</Link></li>)}
          </ul>
        </section>
      ))}
      <section className="panel">
        <h2>Badges and buttons</h2>
        <p className="badge-row">
          {(['approval', 'review', 'suggested', 'count', 'draft', 'sent', 'promised', 'approved', 'partly', 'paid', 'denied', 'cancelled', 'needs-check'] as const).map((kind) => <Badge key={kind} kind={kind} />)}
        </p>
        <p className="badge-row"><Confidence level="low" /><Confidence level="medium" /><Confidence level="high" /></p>
        <div className="actions"><button className="mint">Approve</button><button className="pine">Review</button><button className="outline">Edit</button></div>
      </section>
    </main>
  )
}
