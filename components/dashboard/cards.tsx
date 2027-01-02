import { Check, ChevronRight, Receipt, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ApprovalWaiting } from '@/components/approval-waiting'
import { Badge } from '@/components/badges'
import { Counting } from '@/components/deliveries/parts'
import { Meter } from '@/components/meter'
import { NotchedCard } from '@/components/notched'
import { SalesChart } from '@/components/sales-chart'
import type { CreditsCard, DashboardData, Handled, Need, OpenDelivery, SalesCard } from '@/lib/dashboard'
import { ago } from '@/lib/deliveries'
import { money } from '@/lib/money'
import { isPersonalAdmin, type Session } from '@/lib/session'
import { Approval } from './approval'
import { SalesTitle, TryAgain } from './live'

const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']
export const summaryOf = (data: DashboardData | null, session: Session) =>
  !data ? 'Something needs another try.'
    : data.count ? `${words[data.count] ?? data.count} ${data.count === 1 ? 'thing needs' : 'things need'} you today.`
      : session.role === 'team_member' || session.canSeeCosts ? 'All caught up today.'
        // A PIN hides some things, so this can't promise that nothing is waiting.
        : session.role === 'accounting' ? 'Use your own login to see more.' : 'No deliveries or approvals are waiting.'

const looks = {
  check: ['amber', 'needs-check', undefined], suggested: ['suggested', 'suggested', undefined],
  approved: ['suggested', 'approved', undefined], waiting: ['amber', 'sent', 'Still waiting'],
} as const

/** Deliveries opens without a signal only as a whole page, so links to it are plain ones. */
function To({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith('/deliveries') ? <a className={className} href={href}>{children}</a> : <Link className={className} href={href} prefetch={false}>{children}</Link>
}

function NeedCard({ need }: { need: Need }) {
  const [tone, badge, label] = looks[need.look]
  return (
    <section className={`panel ${tone}`}>
      <div className="stack-small"><Badge kind={badge} label={label} /><h2>{need.text}</h2></div>
      <div className="actions"><To className="button" href={need.href}>{need.button}</To></div>
    </section>
  )
}

const countedOf = (d: OpenDelivery) => (d.lines ? `${d.counted} of ${d.lines} counted` : 'No lines yet')

function OpenRows({ open, more }: { open: OpenDelivery[]; more: number }) {
  return (
    <section className="stack">
      <h2 className="section-title">Open deliveries</h2>
      <ul className="list">
        {open.map((d) => (
          <li key={d.id}>
            <a className="row-link" href={`/deliveries?d=${d.id}`}>
              <span>
                <strong>{d.vendor}</strong>
                <span>{countedOf(d)} · {d.startedBy}, {ago(d.startedAt)}</span>
                {d.lines > 0 && <Meter part={d.counted} whole={d.lines} />}
                <Counting names={d.counting} />
              </span>
              <ChevronRight aria-hidden size={20} />
            </a>
          </li>
        ))}
        {more > 0 && <li><a className="row-link" href="/deliveries"><span><strong>{more} more open</strong></span><ChevronRight aria-hidden size={20} /></a></li>}
      </ul>
    </section>
  )
}

/** What a team member is in the middle of. Quantities only. */
function Carry({ delivery }: { delivery: OpenDelivery }) {
  return (
    <section className="pine-card" aria-label="Open delivery">
      <div className="stack-small">
        <h2>{delivery.vendor}</h2>
        <p>{countedOf(delivery)} · {delivery.startedBy}, {ago(delivery.startedAt)}</p>
        {delivery.lines > 0 && <Meter part={delivery.counted} whole={delivery.lines} />}
        {delivery.counting.length > 0 && <p>{delivery.counting.join(' and ')} {delivery.counting.length === 1 ? 'is' : 'are'} counting now.</p>}
      </div>
      <div className="actions"><a className="button mint" href={`/deliveries?d=${delivery.id}`}>Carry on</a></div>
    </section>
  )
}

function Sales({ sales, admin }: { sales: SalesCard | null; admin: boolean }) {
  if (!sales) {
    return (
      <section className="panel suggested">
        <Receipt aria-hidden size={24} />
        <h2>No sales yet</h2>
        <p>{admin ? 'They come from the sales report your register exports.' : 'They appear once an admin uploads a sales report from the register.'}</p>
        {admin && <Link className="button" href="/pos/sales" prefetch={false}>Upload a sales report</Link>}
      </section>
    )
  }
  return (
    <NotchedCard className="panel suggested" aria-label="Sales" proof={{ name: 'Open the sales behind this total', href: `/sales/periods/${sales.id}` }}>
      <div className="beside-notch"><h2><SalesTitle from={sales.from} to={sales.to} /></h2><p className="metric">{money(sales.cents)}</p></div>
      {sales.chart && <SalesChart days={sales.chart} lastIsShown />}
      <p className="note">From the register’s report, uploaded {ago(sales.at)}.</p>
    </NotchedCard>
  )
}

function Credits({ credits }: { credits: CreditsCard }) {
  return (
    <NotchedCard className="panel amber" aria-label="Open credits" proof={{ name: 'Open Credits', href: '/invoices/credits' }}>
      <div className="beside-notch">
        <h2>Open credits</h2>
        <p className="metric">{money(credits.openCents)} <small>{credits.open} open {credits.open === 1 ? 'claim' : 'claims'}</small></p>
      </div>
      {credits.claimedCents > 0
        ? <div className="progress"><span>{money(credits.recoveredCents)} recovered of {money(credits.claimedCents)} claimed</span><Meter part={credits.recoveredCents} whole={credits.claimedCents} /></div>
        : <p className="note">Nothing has been claimed yet.</p>}
    </NotchedCard>
  )
}

function HandledList({ handled }: { handled: Handled[] }) {
  return (
    <section className="stack">
      <h2 className="section-title">Handled for you</h2>
      <ul className="handled">
        {handled.map((h) => (
          <li key={h.key}>
            <span className="check"><Check aria-hidden size={15} strokeWidth={3} /></span>
            <span>
              {h.kind === 'invoice'
                ? <>Filed the <To className="chip" href={h.href}>{h.vendor}</To> invoice with its delivery</>
                : <>Added up <To className="chip" href={h.href}>{h.rows} {h.rows === 1 ? 'row' : 'rows'}</To> from the register’s sales report</>}
              <span className="meta">{ago(h.at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function Cards({ data, session }: { data: DashboardData | null; session: Session }) {
  const firstName = session.name.split(' ')[0]
  if (!data) {
    return (
      <section className="panel trouble" role="alert">
        <TriangleAlert aria-hidden size={28} />
        <h2>Couldn’t load today’s cards</h2>
        <p>The app couldn’t reach its records. Nothing was changed.</p>
        <TryAgain />
      </section>
    )
  }
  const { role, canSeeCosts } = session
  const floor = role !== 'accounting'
  const mine = role === 'team_member' ? data.open[0] : undefined
  const rows = data.open.filter((d) => d !== mine)
  const clear = !data.count && (canSeeCosts || floor)
  return (
    <div className={role === 'team_member' ? 'stack' : 'columns'}>
      <div className="stack" id="today">
        {canSeeCosts && floor && <Approval next={data.approval} />}
        {data.somethingWaits && <ApprovalWaiting />}
        {mine && <Carry delivery={mine} />}
        {data.needs.length > 0 && <div className="pair needs">{data.needs.map((need) => <NeedCard key={need.key} need={need} />)}</div>}
        {data.later > 0 && <p className="note">{data.later} more will show here as these are done.</p>}
        {clear && (
          <section className="panel suggested empty">
            <span className="check"><Check aria-hidden size={26} strokeWidth={3} /></span>
            <h2>All clear, {firstName}.</h2>
            <p>{role === 'team_member' ? 'No delivery is waiting to be counted.' : canSeeCosts ? 'Nothing needs you right now.' : 'Nothing you can see with a PIN needs you.'}</p>
          </section>
        )}
        {role === 'team_member' && <a className="button pine" href="/deliveries?step=start">Start a delivery</a>}
        {rows.length > 0 && <OpenRows open={rows} more={data.openCount - data.open.length} />}
      </div>
      {role !== 'team_member' && (
        <div className="stack beside">
          {canSeeCosts && <Sales sales={data.sales} admin={isPersonalAdmin(session)} />}
          {data.credits && <Credits credits={data.credits} />}
          {!canSeeCosts && <section className="panel"><h2>Use your own login to see more</h2><p>Sales and costs are hidden with a PIN.</p></section>}
        </div>
      )}
      {data.handled.length > 0 && <HandledList handled={data.handled} />}
    </div>
  )
}

/** The same layout as the finished screen, and never a number. */
export function CardShapes({ session }: { session: Session }) {
  const approves = session.canSeeCosts && session.role !== 'accounting'
  return (
    <div className="shapes" role="status" aria-label="Loading">
      <div className={approves ? 'shape-card notched' : 'shape-card'}>{approves && <i />}</div>
      <div className="pair"><i /><i /></div>
      <i /><i />
    </div>
  )
}
