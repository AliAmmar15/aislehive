'use client'
import { Check, ImageIcon, Lock, TriangleAlert, WifiOff } from 'lucide-react'
import { type FormEvent, type MouseEvent, type ReactNode, useState } from 'react'
import { Badge } from '@/components/badges'
import { needsAdmin, type Claim, type ClaimState, type ClaimType, type Change, type HistoryEntry, type LineCount, type Photo, type VendorCredit, creditKinds } from '@/lib/credits'
import { ago, amount, type Unit } from '@/lib/deliveries'
import { money } from '@/lib/money'
import { addressOf, type Tools } from './app'
import { type Failed, useBusy } from './talk'

export const units = (n: number, unit: string) => amount(n, unit as Unit)
export const problemText = (type: ClaimType, n: number, unit: string) =>
  type === 'wrong' ? `${units(n, unit)} of the wrong item` : `${units(n, unit)} ${type}`
export const day = (date: string) =>
  new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
export const creditName = (c: { number: string | null; kind: VendorCredit['kind'] }) =>
  c.number ? `${creditKinds[c.kind]} ${c.number}` : creditKinds[c.kind]

const badges: Record<ClaimState, Parameters<typeof Badge>[0]['kind']> = {
  draft: 'draft', approved: 'approved', sent: 'sent', promised: 'promised', partly_paid: 'partly', paid: 'paid', denied: 'denied', cancelled: 'cancelled',
}
export const ClaimBadge = ({ state }: { state: ClaimState }) => <Badge kind={badges[state]} />

/** A link inside Credits. It works without asking the server for a new page. */
export function To({ tools, to, children, className, label }: { tools: Tools; to: Record<string, string>; children: ReactNode; className?: string; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return
    event.preventDefault()
    tools.go(to)
  }
  return <a href={addressOf(to)} className={className} aria-label={label} onClick={open}>{children}</a>
}

export function ClaimRows({ tools, claims }: { tools: Tools; claims: Claim[] }) {
  return (
    <ul className="rows">
      {claims.map((c) => (
        <li key={c.id}>
          <To tools={tools} to={{ claim: c.id }} className="money-row">
            <span><strong>{c.vendor}</strong><span>#{c.number} · {c.item}, {problemText(c.type, c.quantity, c.unit)}</span></span>
            <b>{money(c.amountCents)}</b>
            <span className="badge-row"><ClaimBadge state={c.state} />{needsAdmin(c, tools.overview.data?.managerLimitCents ?? null) && <Badge kind="approval" label="Needs an admin" />}{c.flagged && <Badge kind="needs-check" />}</span>
          </To>
        </li>
      ))}
    </ul>
  )
}

export function Shapes() {
  return <div className="shapes" role="status" aria-label="Loading"><div className="shape-card" />{[0, 1, 2].map((n) => <i key={n} />)}</div>
}
export function NoSignalBanner() {
  return (
    <div className="notice offline" role="status">
      <WifiOff aria-hidden size={22} />
      <p><strong>No signal</strong><br />Credits needs one. What you see may be out of date, and nothing new can be saved here.</p>
    </div>
  )
}
const troubles: Record<Failed, [string, string]> = {
  offline: ['No signal', 'Credits needs a signal. This opens by itself when the signal is back.'],
  missing: ['Not found', 'It isn’t in this store’s credits.'],
  refused: ['This isn’t available with this sign-in', 'Sign in with your own login, then try again.'],
  error: ['Couldn’t load this', 'Something went wrong on our side. Nothing was changed.'],
}
export function Trouble({ kind, retry }: { kind: Failed; retry: () => unknown }) {
  const [title, text] = troubles[kind]
  return (
    <section className="panel trouble" role="alert">
      <TriangleAlert aria-hidden size={28} /><h2>{title}</h2><p>{text}</p>
      <button className="primary" onClick={retry}>Try again</button>
    </section>
  )
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="panel suggested empty">
      <span className="check"><Check aria-hidden size={26} strokeWidth={3} /></span><h2>{title}</h2>{children}
    </section>
  )
}
export const Problem = ({ children }: { children: ReactNode }) => children ? <p role="alert" className="error">{children}</p> : null
export const Warning = ({ title, badge = 'Needs a check', children }: { title: string; badge?: string; children?: ReactNode }) => (
  <section className="panel amber"><Badge kind="needs-check" label={badge} /><h2>{title}</h2>{children}</section>
)

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <dialog ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal() }} onCancel={(event) => { event.preventDefault(); onClose() }} aria-label={title}>
      <div className="stack"><h2>{title}</h2>{children}</div>
    </dialog>
  )
}

/** Asks why before something that needs a reason. "save" returns what went wrong, or null. */
export function ReasonDialog({ title, text, button, save, onClose }: {
  title: string; text: string; button: string; save: (note: string) => Promise<string | null>; onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const note = String(new FormData(event.currentTarget).get('note')).trim()
    if (!note) return setError('Say why, in a few words.')
    run(async () => {
      setError(null)
      const failed = await save(note)
      if (failed) setError(failed)
      else onClose()
    })
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form method="post" className="stack" onSubmit={submit} noValidate>
        <p>{text}</p>
        <label>Why?<input name="note" maxLength={300} autoComplete="off" /></label>
        <Problem>{error}</Problem>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : button}</button>
        <button type="button" onClick={onClose}>Go back</button>
      </form>
    </Modal>
  )
}

const photoNames = { problem: 'Problem photo', report: 'Photo from the report', invoice: 'Invoice' }
export function Photos({ photos }: { photos: Photo[] }) {
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null)
  const pages = photos.filter((p) => p.of === 'invoice')
  const nameOf = (p: Photo) => p.of === 'invoice' && pages.length > 1 ? `Invoice page ${pages.indexOf(p) + 1}` : photoNames[p.of]
  return (
    <section className="card">
      <h2>Photos</h2>
      {!photos.length && <p className="note">No photos were taken.</p>}
      <ul className="photo-list">
        {photos.map((p) => (
          <li key={p.id}>
            {p.saved
              ? <button className="row-link" onClick={() => setOpen({ id: p.id, name: nameOf(p) })}><span className="with-icon"><ImageIcon aria-hidden size={22} /><strong>{nameOf(p)}</strong></span></button>
              : <div className="row-link"><span className="with-icon"><Lock aria-hidden size={22} /><span><strong>{nameOf(p)}</strong><span>Still on its way from another device</span></span></span></div>}
          </li>
        ))}
      </ul>
      {open && <PhotoView {...open} onClose={() => setOpen(null)} />}
    </section>
  )
}
function PhotoView({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  const [tries, setTries] = useState(0)
  const [large, setLarge] = useState(false)
  return (
    <Modal title={name} onClose={onClose}>
      {state === 'failed'
        ? <><p role="alert">Couldn’t open this photo. It needs a signal.</p><button className="primary" onClick={() => { setState('loading'); setTries(tries + 1) }}>Try again</button></>
        : (
          <button className="photo slides-up" aria-label={large ? 'Make the photo smaller' : 'Make the photo larger'} onClick={() => setLarge(!large)}>
            {state === 'loading' && <span role="status">Opening the photo…</span>}
            <img key={tries} className={large ? 'large' : ''} src={`/api/photos/${id}`} alt={name} onLoad={() => setState('shown')} onError={() => setState('failed')} />
          </button>
        )}
      <button onClick={onClose}>Close</button>
    </Modal>
  )
}

/** Who counted what, oldest first, with late counts marked. */
export function Counts({ counts, unit }: { counts: LineCount[]; unit: string }) {
  if (!counts.length) return <p className="note">Nobody counted this item.</p>
  return (
    <ul className="history">
      {counts.map((c) => (
        <li key={c.id}><p><strong>{c.by}</strong> counted {units(c.received, unit)}</p><span className="meta">{ago(c.at)}{c.late && ' · Came in after the delivery was finished'}</span></li>
      ))}
    </ul>
  )
}
export const Changes = ({ changes }: { changes: Change[] }) => (
  <ul className="history">{changes.map((c) => <li key={c.id}><p>{c.text}</p><span className="meta">{c.by}, {ago(c.at)}</span></li>)}</ul>
)

const said: Record<HistoryEntry['kind'], string> = {
  created: 'Made the claim', approved: 'Approved it', sent: 'Marked it as sent', promised: 'The vendor promised a credit', denied: 'The vendor said no',
  reopened: 'Reopened it', cancelled: 'Cancelled it', kept: 'Kept it after a change', credit_recorded: 'Recorded the credit', credit_voided: 'Voided the credit',
  matched: 'Matched', unmatched: 'Took back a match of',
}
export function History({ entries, on }: { entries: HistoryEntry[]; on: 'claim' | 'credit' }) {
  return (
    <section className="card">
      <h2>History</h2>
      <ol className="history">
        {[...entries].reverse().map((h) => {
          const matching = h.kind === 'matched' || h.kind === 'unmatched'
          const other = on === 'claim' ? (h.creditNumber ? `credit ${h.creditNumber}` : 'a vendor credit') : `claim #${h.claimNumber}`
          const text = matching ? `${said[h.kind]} ${money(h.amountCents!)} ${h.kind === 'matched' ? 'with' : 'from'} ${other}`
            : h.kind === 'denied' ? `${said.denied}. ${money(h.amountCents!)} was still owed`
            : h.amountCents !== null ? `${said[h.kind]} for ${money(h.amountCents)}` : said[h.kind]
          return <li key={h.id}><p>{text}{h.undone && ', undone later'}{h.note && `. ${h.note}`}</p><span className="meta">{h.by}, {ago(h.at)}</span></li>
        })}
      </ol>
    </section>
  )
}
