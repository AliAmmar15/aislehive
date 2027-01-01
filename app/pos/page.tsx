import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { some } from '@/components/products/count'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { daysName } from '@/lib/days'
import { money } from '@/lib/money'
import { listImports } from '@/lib/products'
import { tabsFor } from '@/lib/roles'
import { listSalesImports } from '@/lib/sales'
import { getSession, isPersonalAdmin } from '@/lib/session'

export default async function PosConnection() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'pos')) notFound()
  const own = isPersonalAdmin(session)
  const [imports, reports] = own ? await Promise.all([listImports(session), listSalesImports(session)]) : [[], []]
  const lastReport = reports.find((f) => f.counting > 0)
  return (
    <SignedInShell session={session} title="POS connection" subtitle="AisleHive reads files your register exports. It never changes the register." slug="pos">
      {!own && <div className="card"><p>Use your own login to open this. A PIN isn’t enough.</p></div>}
      {own && (
        <>
          <section className={`panel ${imports.length ? '' : 'suggested'}`}>
            <h2>Item list</h2>
            <p>
              {imports[0] ? <>Last updated <When at={imports[0].at} /> from {imports[0].fileName}.</>
                : 'Upload your register’s item list to fill the Products tab.'}
            </p>
            <Link className="button pine" href="/pos/upload" prefetch={false}>Upload an item list</Link>
          </section>
          <section className="panel">
            <h2>Sales reports</h2>
            <p>
              {lastReport ? <>Last updated <When at={lastReport.at} /> from {lastReport.fileName}, for {daysName(lastReport.from, lastReport.to)}.</>
                : 'Upload the register’s sales by item to fill the Sales tab.'}
            </p>
            <Link className="button pine" href="/pos/sales" prefetch={false}>Upload a sales report</Link>
          </section>
          <section className="panel">
            <h2>Clover</h2>
            <p className="note">Not built yet.</p>
          </section>
          {reports.length > 0 && (
            <section className="stack">
              <h2 className="section-title">Sales report uploads</h2>
              <ul className="list">
                {reports.map((f) => (
                  <li key={f.id}>
                    <Link className="row-link" href={`/sales/files/${f.id}`} prefetch={false}>
                      <span>
                        <strong>{f.fileName}</strong>
                        <span>{f.undoneAt ? 'Undone' : f.counting ? money(f.cents) : 'Replaced by a newer report'} · {daysName(f.from, f.to)} · {f.by.split(' ')[0]}</span>
                      </span>
                      <ChevronRight aria-hidden size={20} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {imports.length > 0 && (
            <section className="stack">
              <h2 className="section-title">Item list uploads</h2>
              <ul className="list">
                {imports.map((f) => (
                  <li key={f.id}>
                    <Link className="row-link" href={`/products/files/${f.id}`} prefetch={false}>
                      <span>
                        <strong>{f.fileName}</strong>
                        <span><When at={f.at} /> · {f.by.split(' ')[0]} · {some(f.added, 'product')} added, {f.changed} changed</span>
                      </span>
                      <ChevronRight aria-hidden size={20} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </SignedInShell>
  )
}
