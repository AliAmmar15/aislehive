import { Check, ClipboardList, Clock, CloudUpload, Contrast, Lightbulb, PencilLine, Send, Tag, TriangleAlert, X } from 'lucide-react'

const kinds = {
  approval: [TriangleAlert, 'Needs approval'],
  review: [Tag, 'Price review'],
  suggested: [Lightbulb, 'Suggested'],
  count: [ClipboardList, 'Count first'],
  draft: [PencilLine, 'Draft'],
  sent: [Send, 'Sent'],
  promised: [Clock, 'Promised'],
  paid: [Check, 'Paid'],
  approved: [Check, 'Approved'],
  partly: [Contrast, 'Partly paid'],
  denied: [X, 'Denied'],
  cancelled: [X, 'Cancelled'],
  'needs-check': [TriangleAlert, 'Needs a check'],
  open: [ClipboardList, 'Open'],
  finished: [Check, 'Finished'],
  problem: [TriangleAlert, 'Problem'],
  waiting: [CloudUpload, 'Waiting to upload'],
} as const

export function Badge({ kind, label }: { kind: keyof typeof kinds; label?: string }) {
  const [Icon, name] = kinds[kind]
  return <span className={`badge ${kind}`}><Icon aria-hidden size={14} strokeWidth={2.2} />{label ?? name}</span>
}

const levels = { low: 1, medium: 2, high: 3 }

export function Confidence({ level }: { level: keyof typeof levels }) {
  return (
    <span className="confidence">
      <svg aria-hidden width="14" height="14" viewBox="0 0 14 14">
        {[1, 2, 3].map((n) => (
          <rect key={n} x={n * 4.5 - 4} y={14 - n * 4} width="3.4" height={n * 4} rx="1" opacity={n <= levels[level] ? 1 : 0.25} />
        ))}
      </svg>
      {level[0].toUpperCase() + level.slice(1)} confidence
    </span>
  )
}
