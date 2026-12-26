import { redirect } from 'next/navigation'
import { Shell } from '@/components/shell'
import { listItems } from '@/lib/items'
import { getSession } from '@/lib/session'

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`

export default async function Dashboard() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  const items = await listItems(session)

  return (
    <Shell session={session} title="Dashboard" slug="">
      <p className="note">The daily briefing will go here. For now, this shows made-up items.</p>
      <section className="card">
        <h2>Sample items</h2>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Price</th>
              {session.canSeeCosts && <><th>Cost</th><th>Profit</th></>}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{dollars(item.priceCents)}</td>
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
    </Shell>
  )
}
