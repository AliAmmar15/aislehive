'use client'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import type { LimitChange } from '@/lib/approval-limit'
import { ago } from '@/lib/deliveries'
import { centsFrom, money } from '@/lib/money'
import { NO_CONNECTION, send } from '@/lib/send'

const limitText = (cents: number | null) =>
  cents === null ? 'Managers can approve a claim of any amount.'
    : cents === 0 ? 'An admin approves every claim.'
      : `Managers can approve claims up to ${money(cents)}. An admin approves anything larger.`
const changeText = ({ by, limitCents }: LimitChange) =>
  limitCents === null ? `${by} removed the limit` : `${by} set the limit to ${money(limitCents)}`

/** Starts again from the saved limit whenever it changes. */
export function ApprovalLimit({ changes }: { changes: LimitChange[] }) {
  const [said, setSaid] = useState('')
  return (
    <section className="card stack">
      <h2>Claims managers can approve</h2>
      <p>{limitText(changes[0]?.limitCents ?? null)}</p>
      <LimitForm key={changes[0]?.seq} limitCents={changes[0]?.limitCents ?? null} say={setSaid} />
      <p role="status" className={said ? 'note' : 'hidden-text'}>{said}</p>
      {changes.length > 0 && (
        <>
          <h3>Recent changes</h3>
          <ul className="handled">
            {changes.map((change) => (
              <li key={change.seq}>
                <div>{changeText(change)}<br /><span className="note" suppressHydrationWarning>{ago(new Date(change.at).toISOString())}</span></div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function LimitForm({ limitCents, say }: { limitCents: number | null; say: (message: string) => void }) {
  const router = useRouter()
  const [limited, setLimited] = useState(limitCents !== null)
  const [typed, setTyped] = useState(limitCents === null ? '' : (limitCents / 100).toFixed(2))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cents = limited ? centsFrom(typed) : null
    say('')
    if (limited && cents === null) return setError('Enter an amount, such as 25.00.')
    setBusy(true)
    const failed = await send('/api/approval-limit', { limitCents: cents })
    setBusy(false)
    setError(failed)
    if (!failed) say('Saved.')
    // Without a signal, refreshing would lose the screen.
    if (failed !== NO_CONNECTION) router.refresh()
  }

  return (
    <form method="post" className="stack" onSubmit={submit} noValidate>
      <fieldset className="choice">
        <legend>Largest claim a manager can approve</legend>
        <label><input type="radio" name="limited" checked={!limited} onChange={() => setLimited(false)} />Any amount</label>
        <label><input type="radio" name="limited" checked={limited} onChange={() => setLimited(true)} />Set a limit</label>
      </fieldset>
      {limited && (
        <label>
          Limit for each claim
          <input inputMode="decimal" autoComplete="off" placeholder="25.00" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </label>
      )}
      <p className="note">Claims that are already approved stay approved.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  )
}
