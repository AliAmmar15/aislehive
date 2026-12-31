'use client'
import { TriangleAlert } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { moneyInNote, NO_MONEY_IN_NOTES } from '@/lib/deliveries'
import { canManage } from '@/lib/delivery-types'
import { send } from '@/lib/send'
import type { Frame, Shown, Tools } from './app'
import { Back } from './parts'

export function PhotoPage({ tools, frame, shown, photoId }: { tools: Tools; frame: Frame; shown: Shown; photoId: string }) {
  const { delivery, id } = shown
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  const [large, setLarge] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const page = delivery.pages.find((p) => p.photoId === photoId)

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason')).trim()
    if (!reason) return setError('Say what is hard to read.')
    if (moneyInNote(reason)) return setError(NO_MONEY_IN_NOTES)
    const failed = await send('/api/deliveries/new-photo', { deliveryId: id, photoId, reason })
    setError(failed)
    if (failed) return
    setAsking(false)
    await tools.refresh()
  }

  return frame({
    title: page ? `Invoice page ${delivery.pages.indexOf(page) + 1}` : 'Photo',
    subtitle: delivery.vendor,
    back: <Back onClick={() => tools.go({ d: id })} />,
    children: (
      <>
        {state === 'failed' ? (
          <section className="panel trouble" role="alert">
            <TriangleAlert aria-hidden size={28} />
            <h2>Couldn’t open this photo</h2>
            <p>It needs a signal and your own login. If this keeps happening, ask for a new photo.</p>
            <button className="primary" onClick={() => { setState('loading'); setTries(tries + 1) }}>Try again</button>
          </section>
        ) : (
          <button className="photo slides-up" aria-label={large ? 'Make the photo smaller' : 'Make the photo larger'} onClick={() => setLarge(!large)}>
            {state === 'loading' && <span role="status">Opening the photo…</span>}
            <img key={tries} className={large ? 'large' : ''} src={`/api/photos/${photoId}`} alt={page ? 'The vendor’s invoice' : 'The problem that was photographed'} onLoad={() => setState('shown')} onError={() => setState('failed')} />
          </button>
        )}
        {page?.wanted && <p className="note" role="status">{page.wanted.by} asked for a new photo: {page.wanted.reason}</p>}
        {page && !page.wanted && canManage(tools.person) && (asking ? (
          <form method="post" className="card" onSubmit={ask}>
            <label>What’s hard to read?<input name="reason" maxLength={200} autoFocus autoComplete="off" placeholder="The bottom lines are blurry" /></label>
            <p className="note">The original photo is kept.</p>
            {error && <p role="alert" className="error">{error}</p>}
            <button className="primary">Ask for a new photo</button>
          </form>
        ) : <button onClick={() => setAsking(true)}>Ask for a new photo</button>)}
      </>
    ),
  })
}
