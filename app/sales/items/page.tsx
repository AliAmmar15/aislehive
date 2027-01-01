import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { some } from '@/components/products/count'
import { salesSession } from '@/components/sales/page'
import { units } from '@/components/sales/units'
import { SignedInShell } from '@/components/signed-in-shell'
import { daysName } from '@/lib/days'
import { money } from '@/lib/money'
import { tabsFor } from '@/lib/roles'
import { getItemSales, MOST_SALES } from '@/lib/sales'

/** Every counted sale of one item, with the report and row behind it. */
export default async function ItemSales({ searchParams }: PageProps<'/sales/items'>) {
  const { session, locked } = await salesSession('Sales')
  if (locked) return locked
  const { key } = await searchParams
  const item = typeof key === 'string' && key.length <= 300 && !key.includes('\0') ? await getItemSales(session, key) : null
  if (!item) notFound()
  const canOpenProduct = item.itemId && tabsFor(session.role).some((tab) => tab.slug === 'products')
  return (
    <SignedInShell session={session} title={item.name} subtitle={item.noItem ? 'Rung without an item' : item.department ?? undefined} slug="sales" back={<BackButton fallback="/sales" />}>
      <div className="pair">
        <section className="panel"><p>Sales in all reports</p><p className="metric">{money(item.cents)}</p></section>
        <section className="panel"><p>Sold</p><p className="metric">{item.units === null ? 'Not in the reports' : units(item.units)}</p></section>
      </div>
      {canOpenProduct && <Link className="button" href={`/products/${item.itemId}`} prefetch={false}>See price and details</Link>}
      {!item.itemId && !item.noItem && <p className="note">This item isn’t in your item list.</p>}
      <section className="stack">
        <h2 className="section-title">Sales by day</h2>
        <ul className="list">
          {item.sales.map((s) => (
            <li key={`${s.periodId}${s.row}`}>
              <Link className="row-link" href={`/sales/periods/${s.periodId}`} prefetch={false}>
                <span><strong>{daysName(s.from, s.to)}</strong><span>{s.fileName}, row {s.row}</span></span>
                <span className="amounts"><strong>{money(s.cents)}</strong>{s.units !== null && <span>{units(s.units)} sold</span>}</span>
                <ChevronRight aria-hidden size={20} />
              </Link>
            </li>
          ))}
        </ul>
        {item.rows > MOST_SALES && <p className="note">The newest {MOST_SALES} of {some(item.rows, 'row')} are shown. The totals cover all of them.</p>}
      </section>
    </SignedInShell>
  )
}
