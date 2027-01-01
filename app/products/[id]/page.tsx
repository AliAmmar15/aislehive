import { notFound, redirect } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { NotchedCard } from '@/components/notched'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { isId } from '@/lib/api'
import { dollars } from '@/lib/money'
import { type AmountSet, getProduct, marginOf } from '@/lib/products'
import { tabsFor } from '@/lib/roles'
import { getSession } from '@/lib/session'

const source = (set: AmountSet | undefined, what: string) =>
  set && { name: `Open the file this ${what} came from`, href: `/products/files/${set.importId}` }

export default async function ProductPage({ params }: PageProps<'/products/[id]'>) {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'products')) notFound()
  const { id } = await params
  const found = isId(id) ? await getProduct(session, id) : null
  if (!found) notFound()
  const { product, history, lastSeen } = found
  const margin = marginOf(product)
  const price = history.find((h) => h.what === 'price'), cost = history.find((h) => h.what === 'cost')
  const from = (set: AmountSet | undefined) =>
    set ? <p className="note">{set.fileName}, row {set.row}, <When at={set.at} /></p> : <p className="note">No file is saved for this.</p>
  const facts = [
    ['Department', product.department], ['Vendor', product.vendor], ['Barcode', product.barcode], ['Item number', product.code],
  ] as const

  return (
    <SignedInShell session={session} title={product.name} slug="products" back={<BackButton fallback="/products" />}>
      {lastSeen && !lastSeen.newest && (
        <section className="panel amber">
          <h2>Not in the newest item list</h2>
          <p>It was last in {lastSeen.fileName}. The register may not sell it any more, or the newest file covers only some items.</p>
        </section>
      )}
      <div className="pair">
        <NotchedCard className="panel" proof={product.priceCents !== null ? source(price, 'price') : null} aria-label="Selling price">
          <div className="beside-notch"><p>Selling price</p><p className="metric">{product.priceCents === null ? 'No price' : dollars(product.priceCents)}</p></div>
          {product.priceCents !== null && from(price)}
        </NotchedCard>
        {session.canSeeCosts && (
          <NotchedCard className="panel" proof={product.costCents !== null ? source(cost, 'cost') : null} aria-label="Cost for one">
            <div className="beside-notch"><p>Cost for one</p><p className="metric">{product.costCents === null ? 'No cost' : dollars(product.costCents)}</p></div>
            {product.costCents !== null && from(cost)}
          </NotchedCard>
        )}
      </div>
      {margin && (
        <section className={`panel ${margin.cents < 0 ? 'amber' : 'suggested'}`}>
          <p>{margin.cents < 0 ? 'Priced below cost' : 'Margin'}</p>
          <p className="metric">{margin.percent}%</p>
          <p className="note">
            {dollars(product.priceCents!)} price − {dollars(product.costCents!)} cost = {margin.cents < 0 ? `a loss of ${dollars(-margin.cents)}` : dollars(margin.cents)} on each one.
            {margin.cents < 0 && ' If the cost is for a whole case, fix it in the register’s file.'}
          </p>
        </section>
      )}
      {!session.canSeeCosts && <p className="note">Costs and margins are hidden with a PIN. Use your own login to see them.</p>}
      <section className="panel">
        <h2>Details</h2>
        <dl className="facts">
          {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ?? 'Not in the file'}</dd></div>)}
        </dl>
      </section>
      {history.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Price{session.canSeeCosts && ' and cost'} history</h2>
          <ul className="list">
            {history.map((h) => (
              <li key={`${h.importId}${h.what}`}>
                <div><strong>{h.what === 'price' ? 'Selling price' : 'Cost'} {dollars(h.cents)}</strong><span><When at={h.at} /> · {h.fileName}, row {h.row} · {h.by.split(' ')[0]}</span></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </SignedInShell>
  )
}
