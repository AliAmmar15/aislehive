import { ChevronRight, Receipt } from 'lucide-react'
import Link from 'next/link'
import { Badge } from '@/components/badges'
import { NotchedCard } from '@/components/notched'
import { some } from '@/components/products/count'
import { SalesChart } from '@/components/sales-chart'
import { salesSession } from '@/components/sales/page'
import { salesOf, units } from '@/components/sales/units'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { daysName } from '@/lib/days'
import { money } from '@/lib/money'
import { getSales, MOST_PERIODS, type Span, spans, TOO_MUCH_WITHOUT_ITEM } from '@/lib/sales'
import { isPersonalAdmin } from '@/lib/session'

const order: Span[] = ['latest', 7, 28, 'all']

export default async function Sales({ searchParams }: PageProps<'/sales'>) {
  const { session, locked } = await salesSession('Sales')
  if (locked) return locked
  const { show } = await searchParams
  const sales = await getSales(session, order.find((span) => String(span) === show) ?? null)
  const admin = isPersonalAdmin(session)

  if (!sales) {
    return (
      <SignedInShell session={session} title="Sales" slug="sales">
        <section className="panel suggested empty">
          <Receipt aria-hidden size={28} />
          <h2>No sales yet</h2>
          <p>{admin ? 'They come from the sales report your register exports.' : 'They appear once an admin uploads a sales report from the register.'}</p>
          {admin && <Link className="button pine" href="/pos/sales" prefetch={false}>Upload a sales report</Link>}
        </section>
      </SignedInShell>
    )
  }

  const { span, newest, periods, top, slow, unlisted, noItem, chart, cut } = sales
  const missing = sales.possible - sales.reported
  const high = noItem.departments.filter((d) => d.percent !== null && d.percent >= TOO_MUCH_WITHOUT_ITEM)
  const withoutItem = noItem.departments.filter((d) => d.noItemCents)
  return (
    <SignedInShell session={session} title="Sales" subtitle={<>From your register’s reports. Last updated <When at={newest.at} />.</>} slug="sales">
      <nav className="filters" aria-label="Days to show">
        {order.map((option) => (
          <Link key={option} href={`/sales?show=${option}`} prefetch={false} aria-current={span === option ? 'true' : undefined}>{spans[option]}</Link>
        ))}
      </nav>
      <NotchedCard
        className="panel suggested" aria-label="Sales total"
        proof={periods.length === 1 ? { name: `Open the sales for ${daysName(periods[0].from, periods[0].to)}`, href: `/sales/periods/${periods[0].id}` } : null}
      >
        <div className="beside-notch">
          <h2>{periods.length ? daysName(sales.from, sales.to) : 'No totals for these days'}</h2>
          {periods.length > 0 && <p className="metric">{money(sales.totalCents)}</p>}
        </div>
        {chart && <SalesChart days={chart} />}
        {missing > 0 && <p className="note">{some(missing, 'day')} of these {sales.possible} {missing === 1 ? 'has' : 'have'} no report, so {missing === 1 ? 'it isn’t' : 'they aren’t'} in the total.</p>}
        {cut.map((p) => (
          <p key={p.id} className="note">The report for {daysName(p.from, p.to)} starts earlier, so it isn’t included. <Link href="/sales?show=all" prefetch={false}>Show everything</Link></p>
        ))}
      </NotchedCard>
      {admin && <Link className="button" href="/pos/sales" prefetch={false}>Upload a sales report</Link>}

      {top.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Top items</h2>
          <ul className="list">
            {top.map((item) => (
              <li key={item.key}>
                <Link className="row-link" href={salesOf(item.key)} prefetch={false}>
                  <span><strong>{item.name}</strong><span>{[item.department, !item.listed && sales.hasProducts && 'Not in your item list'].filter(Boolean).join(' · ') || 'No department'}</span></span>
                  <span className="amounts"><strong>{money(item.cents)}</strong>{item.units !== null && <span>{units(item.units)} sold</span>}</span>
                  <ChevronRight aria-hidden size={20} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {periods.length > 0 && (
        <section className={`panel ${high.length ? 'amber' : ''}`}>
          <h2>{noItem.cents ? `${noItem.percent === null ? money(noItem.cents) : `${noItem.percent}% of sales`} rung without an item` : 'Every sale has an item'}</h2>
          <p>
            {noItem.cents ? 'These were rung under a general button, such as “Grocery”, so nobody knows which item sold.'
              : 'Nothing was rung under a general button, such as “Grocery”.'}
            {high.length > 0 && ` From ${TOO_MUCH_WITHOUT_ITEM}% up, stock estimates for that department can’t be trusted.`}
          </p>
          {withoutItem.length > 0 && (
            <dl className="facts">
              {withoutItem.map((d) => (
                <div key={d.name ?? ''}>
                  <dt>{d.name ?? 'No department'}{high.includes(d) && <> <Badge kind="problem" label="Too high" /></>}</dt>
                  <dd>{money(d.noItemCents)} of {money(d.cents)}{d.percent !== null && ` (${d.percent}%)`}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {unlisted.items > 0 && (
        <section className="panel">
          <h2>{sales.hasProducts ? `${some(unlisted.items, 'item')} sold ${unlisted.items === 1 ? 'isn’t' : 'aren’t'} in your item list` : 'You have no item list yet'}</h2>
          <p>{money(unlisted.cents)} of these sales {sales.hasProducts ? 'can’t be matched to a product. A newer item list may fix it.' : 'can’t be matched to products until an admin uploads the register’s item list.'}</p>
          {admin && <Link className="button" href="/pos/upload" prefetch={false}>Upload an item list</Link>}
        </section>
      )}

      {slow && slow.items.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Slow items</h2>
          {slow.none > 0 && <p className="note">{some(slow.none, 'product')} had no sales in the reports for these days.{noItem.cents > 0 && ' Some may have been rung without an item.'}</p>}
          <ul className="list">
            {slow.items.map((item) => {
              const inside = (
                <span>
                  <strong>{item.name}</strong>
                  <span>{item.cents !== null ? `${item.units === null ? '' : `${units(item.units)} sold, `}${money(item.cents)}` : item.last ? `None sold. Last sold ${daysName(item.last, item.last)}` : 'Not in any sales report'}</span>
                </span>
              )
              return (
                <li key={item.id}>
                  {item.last ? <Link className="row-link" href={salesOf(item.id)} prefetch={false}>{inside}<ChevronRight aria-hidden size={20} /></Link> : <div className="row-link">{inside}</div>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {periods.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Daily totals</h2>
          <ul className="list">
            {periods.map((p) => (
              <li key={p.id}>
                <Link className="row-link" href={`/sales/periods/${p.id}`} prefetch={false}>
                  <span><strong>{daysName(p.from, p.to)}</strong><span>{p.from !== p.to && 'One total for all of these days · '}{p.fileName}</span></span>
                  <span className="amounts"><strong>{money(p.cents)}</strong></span>
                  <ChevronRight aria-hidden size={20} />
                </Link>
              </li>
            ))}
          </ul>
          {sales.periodCount > MOST_PERIODS && <p className="note">The newest {MOST_PERIODS} are shown.</p>}
        </section>
      )}
    </SignedInShell>
  )
}
