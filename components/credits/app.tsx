'use client'
import { useSearchParams } from 'next/navigation'
import { type ReactNode, Suspense } from 'react'
import { BackButton } from '@/components/back-button'
import { DeviceWork, WaitingNotice } from '@/components/device-work'
import { IdleSignOut } from '@/components/session-controls'
import { Shell } from '@/components/shell'
import type { Claim, Totals, VendorCredit } from '@/lib/credits'
import { isId } from '@/lib/deliveries'
import { isManager, type Person } from '@/lib/delivery-types'
import { SHARED_DEVICE_IDLE_SECONDS } from '@/lib/idle'
import { ClaimPage } from './claim'
import { Home } from './home'
import { NoSignalBanner, Shapes } from './parts'
import { ClaimForm, DeliveryProblemsPage, ProblemsPage } from './problems'
import { useLoad, useOffline } from './talk'
import { CreditPage, CreditsList, RecordCredit } from './vendor-credits'

export type Overview = { totals: Totals; claims: Claim[]; credits: VendorCredit[]; vendors: { id: string; name: string }[]; managerLimitCents: number | null }
export type Tools = {
  person: Person
  /** Accounting can match money, but never creates, approves or changes a claim. */
  manager: boolean
  go: (to: Record<string, string>, replace?: boolean) => void
  overview: ReturnType<typeof useLoad<Overview>>
}
export type Frame = (title: string, subtitle: ReactNode, children: ReactNode) => ReactNode

export const addressOf = (to: Record<string, string>) => {
  const query = new URLSearchParams(to).toString()
  return query ? `/invoices/credits?${query}` : '/invoices/credits'
}

export function CreditsApp({ person }: { person: Person }) {
  return <Suspense><App person={person} /></Suspense>
}

function App({ person }: { person: Person }) {
  const search = useSearchParams()
  const offline = useOffline()
  const overview = useLoad<Overview>('/api/credits')
  const manager = isManager(person)
  const go: Tools['go'] = (to, replace = false) => {
    window.history[replace ? 'replaceState' : 'pushState'](null, '', addressOf(to))
    window.scrollTo(0, 0)
  }
  const tools: Tools = { person, manager, go, overview }
  const frame: Frame = (title, subtitle, children) => (
    <>
      <Shell
        person={person} slug="invoices/credits" title={title} subtitle={subtitle} back={<BackButton fallback="/invoices" />}
        banner={offline ? <NoSignalBanner /> : <WaitingNotice />}
      >{children}</Shell>
      <DeviceWork />
      {person.sharedDevice && <IdleSignOut seconds={SHARED_DEVICE_IDLE_SECONDS} />}
    </>
  )
  const at = (name: string) => { const id = search.get(name); return isId(id) ? id : null }
  const claim = at('claim'), credit = at('credit'), delivery = at('delivery'), line = at('line'), report = at('report')
  const show = search.get('show')

  if (claim) return <ClaimPage key={claim} tools={tools} frame={frame} id={claim} />
  if (credit) return <CreditPage key={credit} tools={tools} frame={frame} id={credit} />
  if (show === 'record') return <RecordCredit tools={tools} frame={frame} vendorId={at('vendor')} />
  if (show === 'credits') return <CreditsList tools={tools} frame={frame} />
  if (manager && delivery && (line || report)) {
    return <ClaimForm key={`${delivery} ${line} ${report}`} tools={tools} frame={frame} deliveryId={delivery} lineId={line} reportId={report} type={search.get('type')} />
  }
  if (manager && delivery) return <DeliveryProblemsPage key={delivery} tools={tools} frame={frame} id={delivery} />
  if (manager && show === 'problems') return <ProblemsPage tools={tools} frame={frame} />
  if (!overview.data && !overview.failed) return frame('Credits', null, <Shapes />)
  return <Home tools={tools} frame={frame} />
}
