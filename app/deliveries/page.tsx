import { notFound, redirect } from 'next/navigation'
import { DeliveriesApp } from '@/components/deliveries/app'
import { tabsFor } from '@/lib/roles'
import { getSession } from '@/lib/session'

/** Devices keep a copy of this page to open without a signal, so it holds nothing about the person. */
export default async function Deliveries() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!tabsFor(session.role).some((tab) => tab.slug === 'deliveries')) notFound()
  return <DeliveriesApp />
}
