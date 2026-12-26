import { Ask, Credits, Dashboard, Inventory, OtherTab, SourceRecord } from '@/preview/screens'
import { readViewer } from '@/preview/viewer'
import { notFound } from 'next/navigation'

export default async function PreviewScreen({ params, searchParams }: PageProps<'/preview/[...path]'>) {
  const search = await searchParams
  const viewer = readViewer(search)
  const path = (await params).path.join('/')

  if (path === 'dashboard') return <Dashboard viewer={viewer} />
  if (path === 'ask' && viewer.canOpen('ask')) return <Ask viewer={viewer} />
  if (path === 'invoices/credits' && viewer.canOpen('invoices')) return <Credits viewer={viewer} />
  if (path === 'inventory' && viewer.canOpen('inventory')) {
    return <Inventory viewer={viewer} show={typeof search.show === 'string' ? search.show : undefined} />
  }
  if (path.startsWith('record/')) return <SourceRecord viewer={viewer} id={path.slice('record/'.length)} />
  if (path.includes('/')) notFound()
  return <OtherTab viewer={viewer} slug={path} />
}
