import { redirect } from 'next/navigation'
import { ApprovalWaiting } from '@/components/approval-waiting'
import { DeliveryAlerts } from '@/components/deliveries/alerts'
import { SignedInShell } from '@/components/signed-in-shell'
import { approvalWaiting } from '@/lib/credit-records'
import { deliveryAlerts } from '@/lib/delivery-records'
import { listItems } from '@/lib/items'
import { dollars } from '@/lib/money'
import { getSession } from '@/lib/session'

export default async function Dashboard() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  const [items, alerts, waiting] = await Promise.all([listItems(session), deliveryAlerts(session), approvalWaiting(session)])

  return (
    <SignedInShell session={session} title="Dashboard" slug="">
      {waiting && <ApprovalWaiting own={session.canSeeCosts} />}
      <DeliveryAlerts alerts={alerts} link />
      <p className="note">The daily briefing will go here. For now, this shows made-up items.</p>
      <section className="card">
        <h2>Sample items</h2>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              {session.role !== 'team_member' && <th>Price</th>}
              {session.canSeeCosts && <><th>Cost</th><th>Profit</th></>}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                {item.priceCents !== undefined && <td>{dollars(item.priceCents)}</td>}
                {item.costCents !== undefined && item.profitCents !== undefined && (
                  <><td>{dollars(item.costCents)}</td><td>{dollars(item.profitCents)}</td></>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {session.kind === 'pin' && session.role !== 'team_member' && (
          <p className="note">Costs and profit are hidden with a PIN. Use your own login to see them.</p>
        )}
      </section>
    </SignedInShell>
  )
}
