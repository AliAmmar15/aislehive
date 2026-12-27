import { TriangleAlert } from 'lucide-react'
import type { DeliveryList } from '@/lib/delivery-types'

const say = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null)

export function DeliveryAlerts({ alerts, link }: { alerts: DeliveryList['alerts']; link?: boolean }) {
  const lines = alerts ? [
    say(alerts.held, 'delivery has work held for your decision.', 'deliveries have work held for your decision.'),
    say(alerts.reports, 'delivery has something found after finishing to check.', 'deliveries have something found after finishing to check.'),
    say(alerts.missingPhotos, 'delivery is missing a photo from more than a day ago.', 'deliveries are missing photos from more than a day ago.'),
    say(alerts.unfinished, 'delivery has been open for more than a day.', 'deliveries have been open for more than a day.'),
  ].filter(Boolean) : []
  if (!lines.length) return null
  return (
    <section className="panel amber" aria-label="Deliveries to look at">
      <span className="badge review"><TriangleAlert aria-hidden size={14} strokeWidth={2.2} />Check deliveries</span>
      <ul className="stack-small">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      {link && <a className="button pine" href="/deliveries">Open Deliveries</a>}
    </section>
  )
}
