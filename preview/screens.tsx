import { ArrowUpRight, Bell, Check, ChevronDown, Clock, PencilLine, Send, TriangleAlert, WifiOff } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { BackButton } from '@/components/back-button'
import { Badge, Confidence } from '@/components/badges'
import { Meter } from '@/components/meter'
import { NotchedCard } from '@/components/notched'
import { SalesChart } from '@/components/sales-chart'
import { Shell } from '@/components/shell'
import { dollars, wholeDollars } from '@/lib/money'
import { menuFor, tabsFor } from '@/lib/roles'
import { AskBox } from './ask-box'
import { DeliveryDrawing, InvoicePaper, InvoiceThumb } from './papers'
import {
  type Claim, claimedCents, claims, claimSource, dayName, estimate, invoices, openCents, openClaims,
  priceChanges, recoveredCents, salesDays, type StockItem, stockItems, todayName,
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
  return <SampleButtons buttons={[{ label, look: 'mint' }, { label: 'Edit' }]} />
}

const Done = () => <span className="check"><Check aria-hidden size={15} strokeWidth={3} /></span>

/** Recovered against everything claimed, with the numbers written out. */
function Recovered() {
  return (
    <div className="progress">
      <span>{dollars(recoveredCents)} recovered of {dollars(claimedCents)} claimed</span>
      <Meter part={recoveredCents} whole={claimedCents} />
    </div>
  )
}

export function Dashboard({ viewer }: { viewer: Viewer }) {
  const office = viewer.role !== 'team_member'
  const needs: ReactNode[] = []
  let approval: ReactNode = null
  if (viewer.canApprove && !viewer.caughtUp && !viewer.canSeeCosts) {
    // A shared device says only that something is waiting, with nothing about what it is.
    approval = (
      <section className="approval pine-card">
        <div className="stack-small">
          <Badge kind="approval" />
          <h2>Something needs your approval. Sign in with your own login to see it.</h2>
        </div>
      </section>
    )
  } else if (viewer.canApprove && !viewer.caughtUp) {
    const { invoice, line, amountCents } = claimSource(draft)
    approval = (
      <NotchedCard className="approval pine-card" proof={{ name: `Open proof for the ${line.item} shortage`, href: viewer.link(`record/${draft.id}`) }}>
        <div className="approval-text beside-notch">
          <Badge kind="approval" />
          <h2>
            {line.item} was {plural(draft.quantity, line.unit)} short. {dollars(amountCents)} claim ready.
          </h2>
        </div>
        <Link className="approval-photo" href={viewer.link(`record/${invoice.id}`)} prefetch={false}><InvoiceThumb invoice={invoice} /></Link>
        <ApproveButtons viewer={viewer} label="Approve" />
      </NotchedCard>
    )
  }
  if (viewer.canOpen('review')) {
    needs.push(
      <section key="prices" className="panel amber">
        <div className="stack-small"><Badge kind="review" /><h2>{viewer.canSeeCosts ? `Cost went up on ${plural(priceChanges.length, 'item')}.` : `${plural(priceChanges.length, 'shelf price')} to review.`}</h2></div>
        <div className="actions"><Link className="button" href={viewer.link('record/price-changes')} prefetch={false}>Review</Link></div>
      </section>,
    )
  }
  if (viewer.canOpen('inventory')) {
    needs.push(
      <section key="milk" className="panel suggested">
        <div className="stack-small"><Badge kind="suggested" /><h2><Proof viewer={viewer} record="stock-milk">Milk</Proof> may run out {milkNow.runsOut}.</h2></div>
        <SampleButtons buttons={[{ label: 'Count' }]} />
      </section>,
    )
  }
  for (const item of stockItems.filter((i) => i.recountAskedOf === viewer.firstName)) {
    needs.push(
      <section key={item.id} className="panel suggested">
        <div className="stack-small"><Badge kind="count" label="Asked of you" /><h2>Please recount {item.name}.</h2><Proof viewer={viewer} record={`stock-${item.id}`}>Last count</Proof></div>
        <SampleButtons buttons={[{ label: 'Start recount' }]} />
      </section>,
    )
  }
  const count = needs.length + (approval ? 1 : 0)
  const summary = count ? `${words[count]} ${count === 1 ? 'thing needs' : 'things need'} you today.` : 'All caught up today.'
  const frame = (subtitle: ReactNode, children: ReactNode, banner?: ReactNode) => (
    <Shell
      person={person(viewer)} slug="" linkTo={linkTo(viewer)} dark={viewer.dark} banner={banner}
      day={`${todayName} morning`} title={`Good morning, ${viewer.firstName}.`} subtitle={subtitle}
      action={
        <a className="bell" href="#today" aria-label={typeof subtitle === 'string' ? subtitle : 'Alerts'}>
          <Bell aria-hidden size={22} strokeWidth={1.75} />{count > 0 && !viewer.state && <i />}
        </a>
      }
    >{children}</Shell>
  )
  if (viewer.state === 'loading') {
    return frame('Getting today’s news…', (
      <div className="shapes" role="status" aria-label="Loading">
        <div className={viewer.canApprove ? 'shape-card notched' : 'shape-card'}>{viewer.canApprove && <i />}</div>
        <div className="pair"><i /><i /></div>
        <i /><i />
      </div>
    ))
  }
  if (viewer.state === 'error') {
    return frame('Something needs another try.', (
      <section className="panel trouble" role="alert">
        <TriangleAlert aria-hidden size={28} />
        <h2>Couldn’t load today’s cards</h2>
        <p>The app couldn’t reach its records. Nothing was changed.</p>
        <SampleButtons buttons={[{ label: 'Try again', look: 'primary' }]} />
      </section>
    ))
  }
  if (viewer.state === 'offline') {
    return frame('Working offline.', (
      <section className="panel amber">
        <Badge kind="waiting" />
        <h2>1 delivery saved on this device</h2>
        <p>It uploads by itself when the signal is back.</p>
        <SampleButtons buttons={[{ label: 'Try now' }]} />
      </section>
    ), <div className="notice offline" role="status"><WifiOff aria-hidden size={22} /><p><strong>Offline · Saving to this device</strong><br />1 delivery waiting to upload.</p></div>)
  }

  return frame(summary, (
    <div className={office ? 'columns' : ''}>
      <div className="stack" id="today">
        {office && !approval && (
          <section className="panel suggested empty">
            <span className="check"><Check aria-hidden size={26} strokeWidth={3} /></span>
            <h2>All clear, {viewer.firstName}.</h2>
            <p>No approvals are waiting.</p>
          </section>
        )}
        {approval}
        {needs.length > 0 && <div className="pair">{needs}</div>}
      </div>
      {office && (
        <div className="stack beside">
          {viewer.canSeeCosts && (
            <NotchedCard className="panel suggested" proof={{ name: 'Open sales for the last seven days', href: viewer.link('record/sales-week') }}>
              <div className="beside-notch"><h2>Sales today</h2><p className="metric">{wholeDollars(salesDays.at(-1)!.cents)}</p></div>
              <SalesChart days={salesDays} />
            </NotchedCard>
          )}
          <NotchedCard className="panel amber" proof={{ name: 'Open credits', href: viewer.link('invoices/credits') }}>
            <div className="beside-notch">
              <h2>Open credits</h2>
              <p className="metric">{viewer.canSeeCosts && `${dollars(openCents)} `}<small>{plural(openClaims.length, 'open claim')}</small></p>
            </div>
            {viewer.canSeeCosts && <Recovered />}
          </NotchedCard>
          <section className="panel ask-panel">
            <h2>Ask AisleHive</h2>
            <AskBox />
          </section>
        </div>
      )}
      {office && (
        <section className="stack">
          <h2 className="section-title">Handled for you</h2>
          <ul className="handled">
            <li><Done /><span>Filed <Proof viewer={viewer} record="filed">{plural(filedToday.length, 'invoice')}</Proof></span></li>
            {viewer.canOpen('inventory') && stockItems.filter((i) => i.recountAskedOf).map((item) => (
              <li key={item.id}><Done /><span>Asked {item.recountAskedOf} to recount <Proof viewer={viewer} record={`stock-${item.id}`}>yogurt</Proof></span></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  ))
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
      {viewer.canSeeCosts && <Link href={viewer.link(`record/${invoice.id}`)} prefetch={false}><InvoiceThumb invoice={invoice} /><span>Invoice {invoice.number}</span></Link>}
      <Link href={viewer.link(`record/${claim.id}`)} prefetch={false}><DeliveryDrawing claim={claim} /><span>Delivery drawing</span></Link>
    </div>
  )
}

export function Credits({ viewer }: { viewer: Viewer }) {
  const featured = viewer.canApprove && !viewer.caughtUp ? draft : null
  return (
    <Shell
      person={person(viewer)} slug="invoices/credits" linkTo={linkTo(viewer)} dark={viewer.dark}
      title="Credits" subtitle={viewer.canSeeCosts ? `${dollars(openCents)} open · ${plural(openClaims.length, 'claim')}` : plural(openClaims.length, 'open claim')}
      back={<BackButton fallback={viewer.link('invoices')} />}
    >
      {!viewer.canSeeCosts && <p className="note">Amounts are hidden with a PIN. Use your own login to see them.</p>}
      {featured && (
        <NotchedCard className="approval pine-card" proof={{ name: `Open claim #${featured.number}`, href: viewer.link(`record/${featured.id}`) }}>
          <div className="approval-text beside-notch">
            <Badge kind="approval" label="Draft · Needs approval" />
            <h2>{claimSource(featured).invoice.vendor} · Claim #{featured.number}</h2>
            {viewer.canSeeCosts && <strong className="metric">{dollars(claimSource(featured).amountCents)}</strong>}
            <p>{featured.item} · {claimText(featured)}</p>
          </div>
          <Proofs viewer={viewer} claim={featured} />
          <Steps claim={featured} />
          <ApproveButtons viewer={viewer} label="Approve & send" />
        </NotchedCard>
      )}
      <section className="stack">
        <h2 className="section-title">{featured ? 'Other credits' : 'All credits'}</h2>
        <ClaimRows viewer={viewer} list={claims.filter((c) => c !== featured)} />
      </section>
      {viewer.canSeeCosts && <Recovered />}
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
    { record: `delivery-${milk.deliveredSinceCount!.invoiceId}`, label: 'Last delivery' },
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
        <NotchedCard className="pine-card" proof={{ name: `Open how the ${urgent.name} estimate was worked out`, href: viewer.link(`record/stock-${urgent.id}`) }}>
          <div className="beside-notch">
            <Badge kind="count" />
            <h2>{urgent.name}</h2>
            <strong className="metric">About {plural(now.units, urgent.unit)}</strong>
            <p>May run out {now.runsOut}.</p>
            <p className="meta"><Confidence level={now.confidence} /> · {counted(urgent)}</p>
          </div>
          <SampleButtons buttons={[{ label: 'Quick count', look: 'mint' }, { label: 'Log waste' }]} />
        </NotchedCard>
      )}
      <div className="stock">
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
              <SampleButtons buttons={[{ label: 'Quick count', look: 'pine' }, { label: 'Log waste' }]} />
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
        <ul className="list">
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
        <ul className="list"><li><Link href={viewer.link('invoices/credits')} prefetch={false}>Credits</Link></li></ul>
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
  // An invoice shows costs, so a PIN never opens one, not even with the amounts removed.
  if (invoice && !viewer.canSeeCosts) notFound()
  if (invoice) return show('invoices', 'invoices', `Invoice ${invoice.number}`, <InvoicePaper invoice={invoice} />)

  if (id === 'filed') {
    return show('invoices', 'invoices', 'Filed today', (
      <ul className="list">
        {filedToday.map((i) => <li key={i.id}>{viewer.canSeeCosts ? <Link href={viewer.link(`record/${i.id}`)} prefetch={false}>{i.vendor} · Invoice {i.number}</Link> : <strong>{i.vendor} · Invoice {i.number}</strong>}</li>)}
      </ul>
    ))
  }

  if (id === 'sales-week' && viewer.canSeeCosts) {
    return show('sales', 'sales', 'Sales, last seven days', (
      <section className="card">
        <table>
          <tbody>{[...salesDays].reverse().map(({ day, cents }, i) => <tr key={day}><td>{i ? day : `Today, ${day}`}</td><td>{wholeDollars(cents)}</td></tr>)}</tbody>
        </table>
      </section>
    ), 'From the register')
  }
  const delivered = invoices.find((i) => id === `delivery-${i.id}`)
  if (delivered) {
    return show('invoices', 'invoices', `Delivery from ${delivered.vendor}`, (
      <section className="card">
        <table>
          <thead><tr><th>Item</th><th>Delivered</th></tr></thead>
          <tbody>{delivered.lines.map((l) => <tr key={l.item}><td>{l.item}</td><td>{l.quantity}</td></tr>)}</tbody>
        </table>
      </section>
    ), `Delivered ${dayName(delivered.daysAgo)}`)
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
        {viewer.canSeeCosts && <InvoicePaper invoice={bill} />}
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
