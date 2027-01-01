import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { NotchedCard } from '@/components/notched'
import { salesSession } from '@/components/sales/page'
import { salesOf, units } from '@/components/sales/units'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { isId } from '@/lib/api'
import { daysName } from '@/lib/days'
import { money } from '@/lib/money'
import { getPeriod, SALES_PAGE } from '@/lib/sales'

/** The rows behind one day's total, or behind one report that covers several days. */
export default async function PeriodPage({ params, searchParams }: PageProps<'/sales/periods/[id]'>) {
  const { session, locked } = await salesSession('Sales')
  if (locked) return locked
  const { id } = await params
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1))
  const period = isId(id) ? await getPeriod(session, id, page) : null
  if (!period) notFound()
  const pages = Math.max(1, Math.ceil(period.rows / SALES_PAGE))
  const counts = !period.undone && !period.replacedBy
  return (
    <SignedInShell session={session} title={daysName(period.from, period.to)} subtitle={period.from === period.to ? undefined : 'One total for all of these days'} slug="sales" back={<BackButton fallback="/sales" />}>
      {!counts && (
        <section className="panel amber">
          <h2>This isn’t counted any more</h2>
          <p>{period.undone ? 'An admin undid this upload.' : 'A newer report covers these days.'}</p>
          {!period.undone && <Link className="button" href={`/sales/files/${period.replacedBy}`} prefetch={false}>See the newer report</Link>}
        </section>
      )}
      <NotchedCard className="panel suggested" aria-label="Sales total" proof={{ name: 'Open the report this total came from', href: `/sales/files/${period.importId}` }}>
        <div className="beside-notch"><p>Sales</p><p className="metric">{money(period.cents)}</p></div>
        <p className="note">{period.fileName}, saved <When at={period.at} /> by {period.by.split(' ')[0]}</p>
      </NotchedCard>
      <section className="stack">
        <h2 className="section-title">What sold</h2>
        <ul className="list">
          {period.sales.map((s) => {
            const inside = (
              <>
                <span><strong>{s.name}</strong><span>{[s.noItem ? 'Rung without an item' : s.department, `Row ${s.row}`].filter(Boolean).join(' · ')}</span></span>
                <span className="amounts"><strong>{money(s.cents)}</strong>{s.units !== null && <span>{units(s.units)} sold</span>}</span>
              </>
            )
            // Only counted sales are listed on the item's own page.
            return (
              <li key={s.row}>
                {counts ? <Link className="row-link" href={salesOf(s.key)} prefetch={false}>{inside}<ChevronRight aria-hidden size={20} /></Link> : <div className="row-link">{inside}</div>}
              </li>
            )
          })}
        </ul>
      </section>
      {pages > 1 && (
        <nav className="pages" aria-label="Pages">
          {page > 1 ? <Link className="button" href={`/sales/periods/${id}?page=${page - 1}`} prefetch={false}>Previous</Link> : <span />}
          <span>Page {page} of {pages}</span>
          {page < pages ? <Link className="button" href={`/sales/periods/${id}?page=${page + 1}`} prefetch={false}>Next</Link> : <span />}
        </nav>
      )}
    </SignedInShell>
  )
}
