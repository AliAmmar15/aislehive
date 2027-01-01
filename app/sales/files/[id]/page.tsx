import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BackButton } from '@/components/back-button'
import { Problems } from '@/components/products/parts'
import { salesSession } from '@/components/sales/page'
import { UndoUpload } from '@/components/sales/undo'
import { SignedInShell } from '@/components/signed-in-shell'
import { When } from '@/components/when'
import { isId } from '@/lib/api'
import { daysName } from '@/lib/days'
import { money } from '@/lib/money'
import { getSalesImport } from '@/lib/sales'
import { salesProblemText } from '@/lib/sales-import'
import { isPersonalAdmin } from '@/lib/session'

/** One uploaded sales report: who saved it, which days it covers and how it compares with the register. */
export default async function SalesFile({ params }: PageProps<'/sales/files/[id]'>) {
  const { session, locked } = await salesSession('Sales')
  if (locked) return locked
  const { id } = await params
  const file = isId(id) ? await getSalesImport(session, id) : null
  if (!file) notFound()
  const facts = [
    ['Saved by', file.by], ['Total', money(file.cents)],
    ['The report’s own total', file.reportCents === null ? 'Not in the file' : `${money(file.reportCents)}, row ${file.reportRow}`],
    ['Rows counted', file.saved], ['Rows left out', file.skipped],
  ] as const
  return (
    <SignedInShell session={session} title={file.fileName} subtitle={<>Sales report saved <When at={file.at} /></>} slug="sales" back={<BackButton fallback="/sales" />}>
      {file.undoneAt && (
        <section className="panel amber"><h2>This upload was undone</h2><p>{file.undoneBy} undid it <When at={file.undoneAt} />. Its sales don’t count.</p></section>
      )}
      {!file.undoneAt && file.reportCents !== null && file.reportCents !== file.cents && (
        <section className="panel amber"><h2>The totals don’t match</h2><p>The report says {money(file.reportCents)} and AisleHive adds up to {money(file.cents)}. Check the rows that were left out.</p></section>
      )}
      <section className="panel">
        <dl className="facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <p className="note">AisleHive keeps what it read, not the file. To see a row again, open the file on your computer or phone.</p>
      </section>
      <section className="stack">
        <h2 className="section-title">Days in this report</h2>
        <ul className="list">
          {file.days.map((d) => (
            <li key={d.id}>
              <Link className="row-link" href={`/sales/periods/${d.id}`} prefetch={false}>
                <span><strong>{daysName(d.from, d.to)}</strong>{d.replacedBy && !file.undoneAt && <span>Replaced by {d.replacedByName}</span>}</span>
                <span className="amounts"><strong>{money(d.cents)}</strong></span>
                <ChevronRight aria-hidden size={20} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <Problems problems={file.problems} text={salesProblemText} />
      {!file.undoneAt && isPersonalAdmin(session) && <UndoUpload id={file.id} />}
    </SignedInShell>
  )
}
