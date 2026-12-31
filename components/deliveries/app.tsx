'use client'
import { useSearchParams } from 'next/navigation'
import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { DeviceWork, useOutbox, WaitingNotice } from '@/components/device-work'
import { IdleSignOut, leftTooLong } from '@/components/session-controls'
import { Shell } from '@/components/shell'
import { buildDelivery, type Delivery, type DeliveryEvent, isId, type NewEvent } from '@/lib/deliveries'
import { canOpenPhotos, canReceive, type DeliveryList, type DeliveryRecord, type Person } from '@/lib/delivery-types'
import { leave } from '@/lib/device/leave'
import { addEvent, addPhoto, forgetSaved, type Mine, myEvents, renewPass, setOnline } from '@/lib/device/outbox'
import { save, saved } from '@/lib/device/person'
import { change, read } from '@/lib/device/store'
import { OPEN_DELIVERY_IDLE_SECONDS, SHARED_DEVICE_IDLE_SECONDS } from '@/lib/idle'
import { send } from '@/lib/send'
import { CountStep } from './count'
import { Detail } from './detail'
import { LinesStep } from './lines'
import { List } from './list'
import { Back, Loading, NoSignal, Shapes, Trouble } from './parts'
import { PhotoPage } from './photo-page'
import { PhotosStep } from './photos'
import { ReviewStep } from './review'
import { Start } from './start'

export type Shown = { id: string; record: DeliveryRecord | null; delivery: Delivery; waitingPhotos: Set<string> }
export type Tools = {
  person: Person
  go: (to: Record<string, string>, replace?: boolean) => void
  add: (deliveryId: string, event: NewEvent) => Promise<void>
  addPhoto: (deliveryId: string, photo: Blob) => Promise<string>
  refresh: () => Promise<unknown>
}
export type Frame = (props: {
  title: string; subtitle?: ReactNode; progress?: ReactNode; back?: ReactNode; footer?: ReactNode; children: ReactNode
}) => ReactNode

type Answer<T> = { data: T } | { failed: 'offline' | 'signed-out' | 'missing' | 'error' }

async function ask<T>(url: string): Promise<Answer<T>> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' })
    setOnline(true)
    if (response.ok) return { data: await response.json() }
    return { failed: response.status === 401 ? 'signed-out' : response.status === 404 ? 'missing' : 'error' }
  } catch {
    setOnline(false)
    return { failed: 'offline' }
  }
}

export function DeliveriesApp({ viewOnly = false }: { viewOnly?: boolean }) {
  return <Suspense fallback={<Loading />}><App viewOnly={viewOnly} /></Suspense>
}

function App({ viewOnly }: { viewOnly: boolean }) {
  const search = useSearchParams()
  const wanted = search.get('d')
  const id = isId(wanted) ? wanted : null
  const step = search.get('step')
  const photo = search.get('photo')

  const [person, setPerson] = useState<Person | null>(null)
  const [list, setList] = useState<DeliveryList | null>(null)
  const [records, setRecords] = useState<Record<string, DeliveryRecord>>({})
  const [mine, setMine] = useState<Mine[]>([])
  const [trouble, setTrouble] = useState<'offline' | 'signed-out' | 'missing' | 'error' | null>(null)
  const outbox = useOutbox()

  const keep = useCallback(async (found: DeliveryRecord[], who: Person) => {
    setRecords((old) => ({ ...old, ...Object.fromEntries(found.map((r) => [r.id, r])) }))
    await change(['cache'], (store) => { for (const r of found) store('cache').put(r, r.id) }).catch(() => {})
    const own = await myEvents(who).catch(() => [])
    const arrived = new Set(found.flatMap((r) => r.events.map((e) => e.id)))
    await forgetSaved(own.filter((e) => arrived.has(e.id)))
    setMine(own.filter((e) => !arrived.has(e.id)))
  }, [])

  const loadList = useCallback(async () => {
    const answer = await ask<DeliveryList>('/api/deliveries')
    if ('failed' in answer) return answer.failed
    const { person: who, open, lockingKey } = answer.data
    save('person', who)
    save('key', lockingKey)
    setPerson(who)
    setList(answer.data)
    setTrouble(null)
    await change(['cache'], (store) => store('cache').put(answer.data, 'list')).catch(() => {})
    await keep(open, who)
    if (canReceive(who)) renewPass(who).catch(() => {})
    return null
  }, [keep])

  // Opening the app, with or without a signal.
  useEffect(() => {
    let current = true
    ;(async () => {
      const known = saved('person')
      if (known?.sharedDevice && leftTooLong(known.kind === 'pin' && id ? OPEN_DELIVERY_IDLE_SECONDS : SHARED_DEVICE_IDLE_SECONDS)) {
        return leave()
      }
      const failed = await loadList()
      if (!failed || !current) return
      if (failed === 'signed-out') return window.location.replace('/sign-in')
      if (known) {
        setPerson(known)
        const [cached, all, own] = await Promise.all([
          read<DeliveryList | undefined>('cache', (s) => s.get('list')),
          read<DeliveryRecord[]>('cache', (s) => s.getAll()),
          myEvents(known),
        ])
        if (cached) setList(cached)
        setRecords(Object.fromEntries(all.filter((r) => 'events' in r).map((r) => [r.id, r])))
        setMine(own)
      }
      setTrouble(failed)
    })()
    return () => { current = false }
    // Only once, when the app opens.
  }, [])

  // Keep a copy of the app's files on this device.
  useEffect(() => {
    navigator.serviceWorker?.register('/sw.js').then(() => navigator.serviceWorker.ready).then((worker) => {
      const loaded = performance.getEntriesByType('resource').map((r) => r.name)
      worker.active?.postMessage({ keep: loaded })
      if (viewOnly) return
      return fetch('/deliveries').then(async (page) => {
        if (page.ok && !page.redirected && page.headers.has('x-aislehive')) await (await caches.open('aislehive-files-1')).put('/deliveries', page)
      })
    }).catch(() => {})
  }, [viewOnly])

  const loadOne = useCallback(async () => {
    if (!id || !person) return null
    const answer = await ask<DeliveryRecord>(`/api/deliveries/${id}`)
    if ('failed' in answer) return answer.failed
    setTrouble(null)
    await keep([answer.data], person)
    return null
  }, [id, person, keep])

  const refresh = useCallback(async () => {
    const failed = await (id ? loadOne() : loadList())
    // Someone who kept counting offline may be signed out by the server. Their screen stays open.
    if (failed !== 'missing') setTrouble(failed)
    else if (!(await myEvents(person!)).some((e) => e.deliveryId === id)) setTrouble('missing')
  }, [id, loadOne, loadList, person])

  const record = id ? records[id] ?? null : null
  const events = useMemo<DeliveryEvent[]>(() => {
    const known = record?.events ?? []
    const arrived = new Set(known.map((e) => e.id))
    return [...known, ...mine.filter((e) => e.deliveryId === id && !arrived.has(e.id)).map((e) => ({ ...e, waiting: true }))]
  }, [record, mine, id])
  const delivery = useMemo(() => buildDelivery(events), [events])
  const openId = id && !delivery?.finishedAt ? id : null

  // Look for other people's changes, and tell them who is counting.
  const ready = person !== null
  useEffect(() => {
    if (!ready) return
    const look = () => {
      if (document.visibilityState !== 'visible') return
      if (openId && step && !viewOnly) send('/api/deliveries/here', { deliveryId: openId })
      refresh()
    }
    if (id) look()
    const timer = setInterval(look, 12_000)
    return () => clearInterval(timer)
  }, [ready, id, openId, step, refresh, viewOnly])

  const waitingIds = outbox?.ids.join()
  const shown = useMemo<Shown | null>(
    () => (id && delivery ? { id, record, delivery, waitingPhotos: new Set(waitingIds?.split(',')) } : null),
    [id, record, delivery, waitingIds],
  )

  if (!person) {
    if (trouble === 'offline') return <NoSignal />
    if (trouble) return <main className="sign-in"><h1>Deliveries</h1><Trouble kind={trouble} retry={() => window.location.reload()} /></main>
    return <Loading />
  }

  const base = viewOnly ? '/invoices/deliveries' : '/deliveries'
  const go: Tools['go'] = (to, replace = false) => {
    const query = new URLSearchParams(to).toString()
    window.history[replace ? 'replaceState' : 'pushState'](null, '', query ? `${base}?${query}` : base)
    window.scrollTo(0, 0)
  }
  const tools: Tools = {
    person, go, refresh,
    add: async (deliveryId, event) => {
      await addEvent(person, deliveryId, event)
      setMine(await myEvents(person))
    },
    addPhoto: (deliveryId, blob) => addPhoto(person, deliveryId, blob),
  }

  const frame: Frame = ({ title, subtitle, progress, back, footer, children }) => (
    <>
      <Shell person={person} slug={viewOnly ? 'invoices/deliveries' : 'deliveries'} title={title} subtitle={subtitle} progress={progress} back={back} footer={footer} banner={<WaitingNotice always />}>
        {trouble === 'signed-out' && (
          <div className="notice" role="status">
            <p>You were signed out while the signal was gone. Your work is saved. <a href="/sign-in">Sign in again</a> to see everyone’s changes.</p>
          </div>
        )}
        {trouble === 'error' && <Trouble kind="error" retry={refresh} />}
        {children}
      </Shell>
      <DeviceWork />
      {person.sharedDevice && (
        <IdleSignOut
          seconds={person.kind === 'pin' && openId ? OPEN_DELIVERY_IDLE_SECONDS : SHARED_DEVICE_IDLE_SECONDS}
          openDelivery={person.kind === 'pin' ? openId : null}
        />
      )}
    </>
  )

  if (!id) {
    if (step === 'start' && !viewOnly) return <Start tools={tools} frame={frame} vendors={list?.vendors ?? []} />
    if (!list) return frame({ title: 'Deliveries', children: trouble ? <Trouble kind={trouble} retry={refresh} /> : <Shapes /> })
    return <List tools={tools} frame={frame} list={list} mine={mine} records={records} viewOnly={viewOnly} />
  }
  if (!shown && !record?.held.length) {
    return frame({
      title: 'Delivery', back: <Back onClick={() => go({})} />,
      children: trouble && trouble !== 'signed-out' ? <Trouble kind={trouble} retry={refresh} /> : <Shapes detail arrow={canOpenPhotos(person)} />,
    })
  }
  if (shown && photo && isId(photo)) return <PhotoPage key={photo} tools={tools} frame={frame} shown={shown} photoId={photo} />
  if (shown && !shown.delivery.finishedAt && !viewOnly) {
    if (step === 'photos') return <PhotosStep tools={tools} frame={frame} shown={shown} />
    if (step === 'lines') return <LinesStep tools={tools} frame={frame} shown={shown} />
    if (step === 'count') return <CountStep tools={tools} frame={frame} shown={shown} />
    if (step === 'review') return <ReviewStep tools={tools} frame={frame} shown={shown} />
  }
  return <Detail tools={tools} frame={frame} id={id} shown={shown} record={record} viewOnly={viewOnly} />
}
