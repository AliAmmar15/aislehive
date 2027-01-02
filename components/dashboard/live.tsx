'use client'
import { Bell, WifiOff } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useOutbox, WaitingNotice } from '@/components/device-work'
import { addDays, daysName } from '@/lib/days'
import { setOnline, watchOutbox } from '@/lib/device/outbox'

/** Only the person's device knows what time it is for them, so this is empty until the page is running there. */
function useClock() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    const look = () => setNow(new Date())
    look()
    const timer = setInterval(look, 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
const partOfDay = (now: Date) => (now.getHours() < 12 ? 'morning' : now.getHours() < 17 ? 'afternoon' : 'evening')

export function Greeting({ name }: { name: string }) {
  const now = useClock()
  return <>{now ? `Good ${partOfDay(now)}` : 'Hello'}, {name}.</>
}
export function DayAndTime() {
  const now = useClock()
  return <>{now && `${now.toLocaleDateString('en-US', { weekday: 'long' })} ${partOfDay(now)}`}</>
}
/** "Sales today" only when the newest report really is for today. */
export function SalesTitle({ from, to }: { from: string; to: string }) {
  const now = useClock()
  const today = now?.toLocaleDateString('en-CA')
  if (today && from === to && to === today) return <>Sales today</>
  if (today && from === to && to === addDays(today, -1)) return <>Sales yesterday</>
  return <>Sales, {daysName(from, to)}</>
}

export function TodayBell({ text, dot }: { text: string; dot: boolean }) {
  return <a className="bell" href="#today" aria-label={text}><Bell aria-hidden size={22} strokeWidth={1.75} />{dot && <i />}</a>
}

/** Keeps the cards current: every minute, when the person comes back, and when the signal does. */
export function KeepFresh() {
  const router = useRouter()
  useEffect(() => {
    let last = Date.now(), failed = false, looking = false
    const look = async () => {
      if (looking || document.visibilityState !== 'visible') return
      looking = true
      // Asking first keeps the screen as it is when there's no signal.
      const there = await fetch('/api/alive', { cache: 'no-store', signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false)
      looking = false
      failed = !there
      setOnline(there)
      if (!there) return
      last = Date.now()
      router.refresh()
    }
    // An approval that got no answer also means looking again soon, because it may have been saved.
    const stop = watchOutbox((state) => { if (!state.online) failed = true })
    const timer = setInterval(() => { if (failed || Date.now() - last >= 60_000) look() }, 5000)
    const back = () => { if (Date.now() - last >= 10_000) look() }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('online', look)
    window.addEventListener('offline', look)
    return () => {
      stop()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('online', look)
      window.removeEventListener('offline', look)
    }
  }, [router])
  return null
}

export function DashboardBanner() {
  const outbox = useOutbox()
  if (!outbox || outbox.online || outbox.deliveries) return <WaitingNotice />
  return (
    <div className="notice offline" role="status">
      <WifiOff aria-hidden size={22} />
      <p><strong>No signal</strong><br />What you see may be out of date. It updates when the signal is back.</p>
    </div>
  )
}

export function TryAgain() {
  const router = useRouter()
  return <button className="primary" onClick={() => router.refresh()}>Try again</button>
}
