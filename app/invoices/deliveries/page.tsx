import { notFound, redirect } from 'next/navigation'
import { DeliveriesApp } from '@/components/deliveries/app'
import { pagesUnder } from '@/lib/roles'
import { getSession } from '@/lib/session'

export default async function InvoiceDeliveries() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  if (!pagesUnder('invoices', session.role).some((page) => page.slug === 'invoices/deliveries')) notFound()
  return <DeliveriesApp viewOnly />
}
