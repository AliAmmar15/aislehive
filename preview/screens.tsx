import { ArrowUpRight, Bell, Check, ChevronDown, CircleCheck, Clock, PencilLine, Send } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { BackButton } from '@/components/back-button'
import { Badge, Confidence } from '@/components/badges'
import { Shell } from '@/components/shell'
import { dollars } from '@/lib/money'
import { menuFor, tabsFor } from '@/lib/roles'
import { AskBox } from './ask-box'
import { DeliveryDrawing, InvoicePaper, InvoiceThumb } from './papers'
import {
  type Claim, claims, claimSource, dayName, estimate, invoices, openCents, openClaims,
  priceChanges, recoveredCents, type StockItem, stockItems, todayName,
} from './records'
import { SampleButtons } from './sample-button'
import type { Viewer } from './viewer'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const words = ['No', 'One', 'Two', 'Three', 'Four']
const linkTo = (viewer: Viewer) => (slug: string) => viewer.link(slug || 'dashboard')
const person = (viewer: Viewer) => ({ name: viewer.name, role: viewer.role, storeName: 'Maple Street Market' })

const draft = claims.find((c) => c.status === 'draft')!
const milk = stockItems.find((i) => i.id === 'milk')!
const milkNow = estimate(milk)!
const filedToday = invoices.filter((i) => i.daysAgo === 0)

const claimText = (claim: Claim) =>
  claim.problem === 'short'
    ? `${plural(claim.quantity, claimSource(claim).line.unit)} short`
    : `${claim.quantity} damaged ${claimSource(claim).line.unit}s`

function Proof({ viewer, record, children }: { viewer: Viewer; record: string; children: ReactNode }) {
  return <Link className="chip" href={viewer.link(`record/${record}`)} prefetch={false}>{children}</Link>
}

function SourceLinks({ viewer, sources }: { viewer: Viewer; sources: { record: string; label: string }[] }) {
  return (
    <ul className="sources">
      {sources.map(({ record, label }) => (
        <li key={record}>
          <Link href={viewer.link(`record/${record}`)} prefetch={false}>{label}<ArrowUpRight aria-hidden size={16} /></Link>
        </li>
      ))}
    </ul>
  )
}

/** Approving money needs the amount on screen, and a PIN never shows one. */
function ApproveButtons({ viewer, label }: { viewer: Viewer; label: string }) {
  if (!viewer.canSeeCosts) return <p>Use your own login to see the amount and approve.</p>
  return <SampleButtons buttons={[{ label, look: 'mint' }, { label: 'Edit', look: 'outline' }]} />
}

export function Dashboard({ viewer }: { viewer: Viewer }) {
  const cards: ReactNode[] = []
  if (viewer.canApprove && !viewer.caughtUp) {
    const { invoice, line, amountCents } = claimSource(draft)
    cards.push(
      <section key="claim" className="approval">
        <div className="approval-text">
          <Badge kind="approval" />
          <h2>
            {line.item} was <Proof viewer={viewer} record={draft.id}>{plural(draft.quantity, line.unit)}</Proof> short.{' '}
            {viewer.canSeeCosts ? <><Proof viewer={viewer} record={draft.invoiceId}>{dollars(amountCents)}</Proof> claim ready.</> : 'A claim is ready.'}
          </h2>
        </div>
        <Link className="approval-photo" href={viewer.link(`record/${invoice.id}`)} prefetch={false}><InvoiceThumb invoice={invoice} /></Link>
        <ApproveButtons viewer={viewer} label="Approve" />
      </section>,
    )
  }
  if (viewer.canOpen('review')) {
    const count = <Proof viewer={viewer} record="price-changes">{plural(priceChanges.length, viewer.canSeeCosts ? 'item' : 'shelf price')}</Proof>
    cards.push(
      <section key="prices" className="panel amber">
        <Badge kind="review" />
        <h2>{viewer.canSeeCosts ? <>Cost went up on {count}. New shelf prices are ready to review.</> : <>{count} are ready to review.</>}</h2>
        <div className="actions">
          <Link className="button pine" href={viewer.link('record/price-changes')} prefetch={false}>Review</Link>
        </div>
      </section>,
    )
  }
  if (viewer.canOpen('inventory')) {
    cards.push(
      <section key="milk" className="panel suggested">
        <Badge kind="suggested" />
        <h2><Proof viewer={viewer} record="stock-milk">Milk</Proof> may run out {milkNow.runsOut}. Count it to be sure.</h2>
        <SampleButtons buttons={[{ label: 'Start count' }]} />
      </section>,
    )
  }
  for (const item of stockItems.filter((i) => i.recountAskedOf === viewer.firstName)) {
    cards.push(
      <section key={item.id} className="panel suggested">
        <Badge kind="suggested" label="Asked of you" />
        <h2>Please recount <Proof viewer={viewer} record={`stock-${item.id}`}>{item.name}</Proof>.</h2>
        <SampleButtons buttons={[{ label: 'Start recount' }]} />
      </section>,
    )
  }

  const office = viewer.role !== 'team_member'
  const noApprovals = office && (viewer.caughtUp || !viewer.canApprove)
  const needs = cards.length ? `${words[cards.length]} ${cards.length === 1 ? 'thing needs' : 'things need'} you today.` : 'Nothing needs you right now.'

  return (
    <Shell
      person={person(viewer)} slug="" linkTo={linkTo(viewer)} dark={viewer.dark}
      day={`${todayName} morning`} title={`Good morning, ${viewer.firstName}.`} subtitle={needs}
      action={
        <a className="bell" href="#today" aria-label={needs}>
          <Bell aria-hidden size={22} />{cards.length > 0 && <i />}
        </a>
      }
    >
      <div className={office ? 'columns' : ''}>
        <div className="stack" id="today">
          {noApprovals && (
            <section className="panel calm">
              <CircleCheck aria-hidden size={26} />
              <div><h2>You’re all caught up</h2><p>No approvals are waiting.</p></div>
            </section>
          )}
          {cards}
        </div>
        {office && (
          <div className="stack">
            <section className="panel">
              <h2>Handled for you</h2>
              <ul className="rows">
                <li><CircleCheck aria-hidden className="done" size={22} /><span>Filed <Proof viewer={viewer} record="filed">{plural(filedToday.length, 'invoice')}</Proof></span></li>
                {viewer.canOpen('inventory') && stockItems.filter((i) => i.recountAskedOf).map((item) => (
                  <li key={item.id}><CircleCheck aria-hidden className="done" size={22} /><span>Asked {item.recountAskedOf} to recount <Proof viewer={viewer} record={`stock-${item.id}`}>yogurt</Proof></span></li>
                ))}
              </ul>
            </section>
            <section className="panel">
              <h2>Open credits{viewer.canSeeCosts && ` · ${dollars(openCents)}`}</h2>
              <ClaimRows viewer={viewer} list={openClaims} />
              {viewer.canSeeCosts && <p className="recovered">{dollars(recoveredCents)} recovered</p>}
            </section>
            <section className="panel ask-panel">
              <h2>Ask AisleHive</h2>
              <AskBox />
            </section>
          </div>
        )}
      </div>
    </Shell>
  )
}

function ClaimRows({ viewer, list }: { viewer: Viewer; list: Claim[] }) {
  return (
    <ul className="rows">
      {list.map((claim) => (
        <li key={claim.id}>
          <Link className="claim-row" href={viewer.link(`record/${claim.id}`)} prefetch={false}>
            <span>{claimSource(claim).invoice.vendor}</span>
            {viewer.canSeeCosts && <b>{dollars(claimSource(claim).amountCents)}</b>}
            <Badge kind={claim.status} />
          </Link>
        </li>
      ))}
    </ul>
  )
}

const steps = [['draft', PencilLine, 'Draft'], ['sent', Send, 'Sent'], ['promised', Clock, 'Promised'], ['paid', Check, 'Paid']] as const

function Steps({ claim }: { claim: Claim }) {
  const at = steps.findIndex(([status]) => status === claim.status)
  return (
    <ol className="steps">
      {steps.map(([status, Icon, name], i) => (
        <li key={status} className={i <= at ? 'reached' : ''} aria-current={i === at ? 'step' : undefined}>
          <span><Icon aria-hidden size={18} /></span>{name}
        </li>
      ))}
    </ol>
  )
}

function Proofs({ viewer, claim }: { viewer: Viewer; claim: Claim }) {
  const { invoice } = claimSource(claim)
  return (
    <div className="proofs">
      <Link href={viewer.link(`record/${invoice.id}`)} prefetch={false}><InvoiceThumb invoice={invoice} /><span>Invoice {invoice.number}</span></Link>
      <Link href={viewer.link(`record/${claim.id}`)} prefetch={false}><DeliveryDrawing claim={claim} /><span>Delivery drawing</span></Link>
    </div>
  )
}

export function Credits({ viewer }: { viewer: Viewer }) {
  const featured = viewer.canApprove && !viewer.caughtUp ? draft : null
  return (
    <Shell
      person={person(viewer)} slug="invoices/credits" linkTo={linkTo(viewer)} dark={viewer.dark}
      title="Credits & claims" back={<BackButton fallback={viewer.link('invoices')} />}
    >
      {viewer.canSeeCosts
        ? <dl className="totals">
            <div><dd>{dollars(openCents)}</dd><dt>open</dt></div>
            <div><dd>{dollars(recoveredCents)}</dd><dt>recovered</dt></div>
          </dl>
        : <p className="note">Amounts are hidden with a PIN. Use your own login to see them.</p>}
      {featured && (
        <section className="approval">
          <div className="approval-text">
            <Badge kind="approval" label="Draft · Needs approval" />
            <h2>{claimSource(featured).invoice.vendor} · Claim #{featured.number}</h2>
            <p>{featured.item} · {claimText(featured)}{viewer.canSeeCosts && <> <Proof viewer={viewer} record={featured.invoiceId}>{dollars(claimSource(featured).amountCents)}</Proof></>}</p>
          </div>
          <Proofs viewer={viewer} claim={featured} />
          <Steps claim={featured} />
          <ApproveButtons viewer={viewer} label="Approve & send" />
        </section>
      )}
      <section className="stack">
        <h2 className="section-title">{featured ? 'Other credits' : 'All credits'}</h2>
        <ClaimRows viewer={viewer} list={claims.filter((c) => c !== featured)} />
      </section>
    </Shell>
  )
}

const claimSentence: Record<Claim['status'], string> = {
  draft: 'This one is still a draft, so it hasn’t been sent.',
  sent: 'Sent, with no answer yet.',
  promised: 'The vendor promised a credit.',
  paid: 'Paid.',
}

export function Ask({ viewer }: { viewer: Viewer }) {
  const claimSources = openClaims.map((c) => ({ record: c.id, label: `${claimSource(c).invoice.vendor} claim #${c.number}` }))
  const milkSources = [
    { record: 'sales-milk', label: 'Register sales' },
    { record: milk.deliveredSinceCount!.invoiceId, label: 'Last delivery' },
    { record: 'stock-milk', label: 'Last count' },
  ]
  return (
    <Shell
      person={person(viewer)} slug="ask" linkTo={linkTo(viewer)} dark={viewer.dark}
      title="Ask" subtitle="Answers link straight to your records."
    >
      <div className="chat">
        <p className="question">What do vendors owe us right now?</p>
        <section className="panel answer">
          <p className="answer-kind">Verified · {plural(claimSources.length, 'source')}</p>
          <p>{words[openClaims.length]} open claims{viewer.canSeeCosts && ` total ${dollars(openCents)}`}.</p>
          <ul>
            {openClaims.map((c) => (
              <li key={c.id}>
                <b>{claimSource(c).invoice.vendor}{viewer.canSeeCosts && `, ${dollars(claimSource(c).amountCents)}`}</b> for {c.quantity} {c.problem} {claimSource(c).line.unit}s. {claimSentence[c.status]}
              </li>
            ))}
          </ul>
          <SourceLinks viewer={viewer} sources={claimSources} />
        </section>
        <p className="question">Why might milk run out?</p>
        <section className="panel suggested answer">
          <p className="answer-kind">Suggested · {plural(milkSources.length, 'source')}</p>
          <p>
            The last count was {milk.count!.quantity} gallons on {dayName(milk.count!.daysAgo)}. {milk.deliveredSinceCount!.quantity} more
            were delivered on {dayName(milk.deliveredSinceCount!.daysAgo)}, and {milkNow.sold} have sold since the count. That leaves
            about {milkNow.units}, and you sell about {milkNow.perDay} a day. Count the cooler to confirm.
          </p>
          <SourceLinks viewer={viewer} sources={milkSources} />
          {viewer.canOpen('inventory') && <SampleButtons buttons={[{ label: 'Start count', look: 'pine' }]} />}
        </section>
      </div>
      <AskBox />
    </Shell>
  )
}

const counted = (item: StockItem) => {
  const days = item.count!.daysAgo
  return days === 0 ? 'Counted today' : days === 1 ? 'Counted yesterday' : `Counted ${days} days ago`
}
const filters = { all: 'All', low: 'Low stock', soon: 'Count soon' } as const

export function Inventory({ viewer, show }: { viewer: Viewer; show?: string }) {
  const filter = show === 'low' || show === 'soon' ? show : 'all'
  const urgent = filter === 'all' ? stockItems.find((i) => estimate(i)?.runsOut) : undefined
  const rows = stockItems.filter((item) => {
    const now = estimate(item)
    if (filter === 'low') return now?.runsOut
    if (filter === 'soon') return !now || now.confidence !== 'high'
    return item !== urgent
  })
  const now = urgent && estimate(urgent)!
  return (
    <Shell
      person={person(viewer)} slug="inventory" linkTo={linkTo(viewer)} dark={viewer.dark}
      title="Inventory" subtitle="Estimated from counts, deliveries and register sales."
    >
      <nav className="filters" aria-label="Show">
        {Object.entries(filters).map(([key, name]) => (
          <Link key={key} href={viewer.link('inventory', { show: key })} prefetch={false} aria-current={key === filter ? 'true' : undefined}>{name}</Link>
        ))}
      </nav>
      {urgent && now && (
        <section className="panel suggested">
          <Badge kind="suggested" label="Count first" />
          <h2>{urgent.name}</h2>
          <p><Proof viewer={viewer} record={`stock-${urgent.id}`}>About {plural(now.units, urgent.unit)}</Proof> May run out {now.runsOut}.</p>
          <p className="meta"><Confidence level={now.confidence} /> · {counted(urgent)}</p>
          <SampleButtons buttons={[{ label: 'Quick count', look: 'pine' }, { label: 'Log waste', look: 'outline' }]} />
        </section>
      )}
      <div className="panel stock">
        {rows.map((item) => {
          const stock = estimate(item)
          return (
            <details key={item.id}>
              <summary>
                <span className="stock-name">{item.name}</span>
                <span className="stock-units">{stock ? `About ${stock.units}` : 'Not counted'}</span>
                <span className="meta">{stock ? <><Confidence level={stock.confidence} /> · {counted(item)}</> : 'Count it once to see stock'}</span>
                <ChevronDown aria-hidden size={20} />
              </summary>
              {stock && <p><Proof viewer={viewer} record={`stock-${item.id}`}>See how this was worked out</Proof></p>}
              <SampleButtons buttons={[{ label: 'Quick count', look: 'pine' }, { label: 'Log waste', look: 'outline' }]} />
            </details>
          )
        })}
      </div>
    </Shell>
  )
}

export function OtherTab({ viewer, slug }: { viewer: Viewer; slug: string }) {
  const { more } = menuFor(viewer.role)
  if (slug === 'more' && more.length) {
    return (
      <Shell person={person(viewer)} slug="more" title="More" linkTo={linkTo(viewer)} dark={viewer.dark}>
        <ul className="card list">
          {more.map((tab) => <li key={tab.slug}><Link href={viewer.link(tab.slug)} prefetch={false}>{tab.name}</Link></li>)}
        </ul>
      </Shell>
    )
  }
  const tab = tabsFor(viewer.role).find((t) => t.slug === slug)
  if (!tab) notFound()
  return (
    <Shell person={person(viewer)} slug={slug} title={tab.name} linkTo={linkTo(viewer)} dark={viewer.dark}>
      {slug === 'invoices' && (
        <ul className="card list"><li><Link href={viewer.link('invoices/credits')} prefetch={false}>Credits & claims</Link></li></ul>
      )}
      <div className="card"><p>{tab.purpose}</p><p className="note">No sample for this tab yet.</p></div>
    </Shell>
  )
}

export function SourceRecord({ viewer, id }: { viewer: Viewer; id: string }) {
  const show = (tab: string, slug: string, title: string, children: ReactNode, subtitle?: string) => {
    if (!viewer.canOpen(tab)) notFound()
    return (
      <Shell
        person={person(viewer)} slug={slug} title={title} subtitle={subtitle} linkTo={linkTo(viewer)} dark={viewer.dark}
        back={<BackButton fallback={viewer.link(slug)} />}
      >
        {children}
      </Shell>
    )
  }

  const invoice = invoices.find((i) => i.id === id)
  if (invoice) return show('invoices', 'invoices', `Invoice ${invoice.number}`, <InvoicePaper invoice={invoice} showCosts={viewer.canSeeCosts} />)

  if (id === 'filed') {
    return show('invoices', 'invoices', 'Filed today', (
      <ul className="card list">
        {filedToday.map((i) => <li key={i.id}><Link href={viewer.link(`record/${i.id}`)} prefetch={false}>{i.vendor} · Invoice {i.number}</Link></li>)}
      </ul>
    ))
  }

  const claim = claims.find((c) => c.id === id)
  if (claim) {
    const { invoice: bill, line, amountCents } = claimSource(claim)
    return show('invoices', 'invoices/credits', `Claim #${claim.number}`, (
      <>
        <section className="panel">
          <Badge kind={claim.status} />
          <p>{claim.item}: billed {line.quantity}, {claimText(claim)}.</p>
          {viewer.canSeeCosts && <p>{claim.quantity} × {dollars(line.unitCostCents)} = <b>{dollars(amountCents)}</b></p>}
          <div className="delivery"><DeliveryDrawing claim={claim} /></div>
        </section>
        <InvoicePaper invoice={bill} showCosts={viewer.canSeeCosts} />
      </>
    ), bill.vendor)
  }

  if (id === 'price-changes') {
    return show('review', 'review', 'Price review', (
      <section className="panel amber">
        <table>
          <thead><tr><th>Item</th>{viewer.canSeeCosts && <th>Cost</th>}<th>Shelf price</th></tr></thead>
          <tbody>
            {priceChanges.map((p) => (
              <tr key={p.item}>
                <td>{p.item}</td>
                {viewer.canSeeCosts && <td>{dollars(p.oldCostCents)} → {dollars(p.newCostCents)}</td>}
                <td>{dollars(p.priceCents)} → {dollars(p.newPriceCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    ))
  }

  const item = stockItems.find((i) => id === `stock-${i.id}` || id === `sales-${i.id}`)
  if (item?.count) {
    const stock = estimate(item)!
    const sales = id.startsWith('sales-')
    const days = item.soldSinceCount.map((sold, i) => ({ sold, day: dayName(item.count!.daysAgo - i) }))
    return show(sales || viewer.canOpen('ask') ? 'ask' : 'inventory', sales ? 'sales' : viewer.canOpen('inventory') ? 'inventory' : 'ask', item.name, (
      <section className="panel">
        <table>
          <tbody>
            {!sales && <tr><td>Counted {dayName(item.count.daysAgo)}</td><td>{item.count.quantity}</td></tr>}
            {!sales && item.deliveredSinceCount && <tr><td>Delivered {dayName(item.deliveredSinceCount.daysAgo)}</td><td>+ {item.deliveredSinceCount.quantity}</td></tr>}
            {sales && days.map(({ day, sold }) => <tr key={day}><td>{day}</td><td>{sold}</td></tr>)}
            <tr><td>Sold since the count</td><td>{sales ? stock.sold : `− ${stock.sold}`}</td></tr>
          </tbody>
          {!sales && <tfoot><tr><td>Estimate</td><td>About {stock.units}</td></tr></tfoot>}
        </table>
      </section>
    ), sales ? 'Register sales since the last count' : 'How the estimate was worked out')
  }
  notFound()
}
