'use client'
import { ChevronRight, Truck } from 'lucide-react'
import { Badge } from '@/components/badges'
import { Meter } from '@/components/meter'
import { ago, buildDelivery, type DeliveryEvent, finishedSummary } from '@/lib/deliveries'
import { type DeliveryList, type DeliveryRecord, isManager } from '@/lib/delivery-types'
import type { Mine } from '@/lib/device/outbox'
import { DeliveryAlerts } from './alerts'
import type { Frame, Tools } from './app'
import { Counting } from './parts'

type Props = {
  tools: Tools; frame: Frame; list: DeliveryList; mine: Mine[]; records: Record<string, DeliveryRecord>; viewOnly: boolean
}
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function List({ tools, frame, list, mine, records, viewOnly }: Props) {
  const ids = new Set([...list.open.map((r) => r.id), ...mine.map((e) => e.deliveryId)])
  const here = [...ids].flatMap((id) => {
    const record = records[id]
    const known = record?.events ?? []
    const extra = mine.filter((e) => e.deliveryId === id && !known.some((k) => k.id === e.id))
    const delivery = buildDelivery([...known, ...(extra as DeliveryEvent[])])
    return delivery ? [{ id, delivery, counting: record?.counting ?? [], waiting: extra.length > 0 }] : []
  })
  const open = here.filter((d) => !d.delivery.finishedAt)
  const finished = [
    ...here.filter((d) => d.delivery.finishedAt).map(({ id, delivery, waiting }) => ({ id, waiting, ...finishedSummary(delivery) })),
    // Something may be waiting for a delivery this device doesn't hold in full.
    ...list.finished.filter((d) => !here.some((h) => h.id === d.id)).map((d) => ({ ...d, waiting: ids.has(d.id) })),
  ]
  const start = <button className="primary big" onClick={() => tools.go({ step: 'start' })}>Start a delivery</button>

  return frame({
    title: 'Deliveries',
    subtitle: viewOnly ? 'What arrived, checked against the invoice.' : 'Check it in while the driver is here.',
    children: (
      <>
        {!viewOnly && start}
        <DeliveryAlerts alerts={list.alerts} />
        {list.held.length > 0 && (
          <section className="stack">
            <h2 className="section-title">Held for you</h2>
            <ul className="list">
              {list.held.map((d) => (
                <li key={d.id}><button className="row-link" onClick={() => tools.go({ d: d.id })}>
                  <span><strong>{d.vendor}</strong><span>From {d.by.join(' and ')}. Accept or reject it.</span></span>
                  <ChevronRight aria-hidden size={20} />
                </button></li>
              ))}
            </ul>
          </section>
        )}
        {!open.length && !finished.length && (
          <section className="panel suggested empty">
            <Truck aria-hidden size={28} />
            <h2>No deliveries yet</h2>
            <p>{viewOnly ? 'They appear here once someone checks one in.' : 'When a truck arrives, start a delivery and photograph the invoice.'}</p>
          </section>
        )}
        {open.length > 0 && (
          <section className="stack">
            <h2 className="section-title">Open</h2>
            <ul className="list">
              {open.map(({ id, delivery, counting, waiting }) => (
                <li key={id}><button className="row-link" onClick={() => tools.go({ d: id })}>
                  <span>
                    <strong>{delivery.vendor}</strong>
                    <span>
                      {delivery.lines.length
                        ? `${delivery.lines.filter((l) => l.received !== null).length} of ${delivery.lines.length} lines counted`
                        : 'No lines yet'}
                      {' · '}{delivery.startedBy.split(' ')[0]}, {ago(delivery.startedAt)}
                    </span>
                    {waiting && <Badge kind="waiting" />}
                    {delivery.lines.length > 0 && <Meter part={delivery.lines.filter((l) => l.received !== null).length} whole={delivery.lines.length} />}
                    <Counting names={counting} />
                  </span>
                  <Badge kind="open" />
                </button></li>
              ))}
            </ul>
          </section>
        )}
        {finished.length > 0 && (
          <section className="stack">
            <h2 className="section-title">Finished</h2>
            <ul className="list">
              {finished.map((d) => (
                <li key={d.id}><button className="row-link" onClick={() => tools.go({ d: d.id })}>
                  <span>
                    <strong>{d.vendor}</strong>
                    <span>{some(d.lines, 'line')} · {d.finishedBy.split(' ')[0]}, {ago(d.finishedAt)}</span>
                    {d.waiting && <Badge kind="waiting" />}
                    {d.photoWanted && <span>New photo needed</span>}
                    {d.driverMissing && isManager(tools.person) && <span>Driver’s answer missing</span>}
                    {d.reports > 0 && <span>{some(d.reports, 'report')} waiting for a manager</span>}
                  </span>
                  {d.problems ? <Badge kind="problem" label={some(d.problems, 'problem')} /> : <Badge kind="finished" label="All here" />}
                </button></li>
              ))}
            </ul>
          </section>
        )}
      </>
    ),
  })
}
