import { ChevronRight, Search, Tag } from 'lucide-react'
import Form from 'next/form'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { some } from '@/components/products/count'
import { SignedInShell } from '@/components/signed-in-shell'
import { dollars } from '@/lib/money'
import { findProducts, marginOf, PAGE, type Show, shows, showsFor } from '@/lib/products'
import { tabsFor } from '@/lib/roles'
import { getSession, isPersonalAdmin } from '@/lib/session'

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, 200) : '')

export default async function Products({ searchParams }: PageProps<'/products'>) {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'products')) notFound()
  const search = await searchParams
  const allowed = showsFor(session)
  const find = {
    text: one(search.find), department: one(search.department),
    show: allowed.find((show) => show === search.show) ?? 'all' as Show,
    page: Math.min(10_000, Math.max(1, Math.trunc(Number(one(search.page))) || 1)),
  }
  const { total, products, departments, any } = await findProducts(session, find)
  const link = (change: Partial<typeof find>) => {
    const next = { ...find, page: 1, ...change }
    return `/products?${new URLSearchParams({
      ...(next.text && { find: next.text }), ...(next.department && { department: next.department }),
      ...(next.show !== 'all' && { show: next.show }), ...(next.page > 1 && { page: String(next.page) }),
    })}`
  }
  const filtered = !!(find.text || find.department || find.show !== 'all')
  const pages = Math.max(1, Math.ceil(total / PAGE))

  return (
    <SignedInShell session={session} title="Products" subtitle={any ? some(total, filtered ? 'product found' : 'product', filtered ? 'products found' : 'products') : undefined} slug="products">
      {!any && (
        <section className="panel suggested empty">
          <Tag aria-hidden size={28} />
          <h2>No products yet</h2>
          <p>{session.role === 'admin' ? 'They come from your register’s item list.' : 'They appear once an admin uploads the register’s item list.'}</p>
          {isPersonalAdmin(session) && <Link className="button pine" href="/pos/upload" prefetch={false}>Upload an item list</Link>}
        </section>
      )}
      {any && (
        <>
          <Form action="/products" className="product-search" role="search" key={`${find.text}|${find.department}`}>
            <label>
              <span className="hidden-text">Search by name, barcode, item number or vendor</span>
              <input type="search" name="find" defaultValue={find.text} placeholder="Name, barcode or vendor" maxLength={200} enterKeyHint="search" />
            </label>
            {departments.length > 0 && (
              <label>
                <span className="hidden-text">Department</span>
                <select name="department" defaultValue={find.department}>
                  <option value="">All departments</option>
                  {departments.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            )}
            {find.show !== 'all' && <input type="hidden" name="show" value={find.show} />}
            <button className="primary"><Search aria-hidden size={20} className="in-button" />Search</button>
          </Form>
          <nav className="filters" aria-label="Filter products">
            {allowed.map((show) => (
              <Link key={show} href={link({ show })} prefetch={false} aria-current={find.show === show ? 'true' : undefined}>{shows[show]}</Link>
            ))}
          </nav>
          {!session.canSeeCosts && <p className="note">Costs and margins are hidden with a PIN. Use your own login to see them.</p>}
          {!products.length && (
            <section className="panel suggested empty">
              <h2>No products match</h2>
              <p>Check the spelling, or look through everything.</p>
              <Link className="button" href="/products" prefetch={false}>Show all products</Link>
            </section>
          )}
          <ul className="list">
            {products.map((p) => {
              const margin = marginOf(p)
              return (
                <li key={p.id}>
                  <Link className="row-link" href={`/products/${p.id}`} prefetch={false}>
                    <span><strong>{p.name}</strong><span>{[p.department, p.vendor].filter(Boolean).join(' · ') || (p.barcode ? `Barcode ${p.barcode}` : 'No department')}</span></span>
                    <span className="amounts">
                      <strong>{p.priceCents === null ? 'No price' : dollars(p.priceCents)}</strong>
                      {session.canSeeCosts && <span>{margin ? (margin.cents < 0 ? 'Below cost' : `${margin.percent}% margin`) : p.costCents === null ? 'No cost' : `Cost ${dollars(p.costCents)}`}</span>}
                    </span>
                    <ChevronRight aria-hidden size={20} />
                  </Link>
                </li>
              )
            })}
          </ul>
          {pages > 1 && (
            <nav className="pages" aria-label="Pages">
              {find.page > 1 ? <Link className="button" href={link({ page: find.page - 1 })} prefetch={false}>Previous</Link> : <span />}
              <span>Page {find.page} of {pages}</span>
              {find.page < pages ? <Link className="button" href={link({ page: find.page + 1 })} prefetch={false}>Next</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </SignedInShell>
  )
}
