import Link from 'next/link'
import type { ReactNode } from 'react'
import { roleNames, tabsFor } from '@/lib/roles'
import { type Session, SHARED_DEVICE_IDLE_SECONDS } from '@/lib/session'
import { IdleSignOut, SignOutButton } from './session-controls'

type Props = { session: Session; title: string; slug: string; children: ReactNode }

export function Shell({ session, title, slug, children }: Props) {
  const tabs = tabsFor(session.role)
  const bar = tabs.length > 4 ? tabs.slice(0, 3) : tabs
  const inBar = bar.some((tab) => tab.slug === slug)

  return (
    <>
      <header>
        <div>
          <strong>{session.storeName}</strong>
          <span>{session.name} · {roleNames[session.role]}</span>
        </div>
        <SignOutButton />
      </header>
      <main>
        <h1>{title}</h1>
        {children}
      </main>
      <nav aria-label="Main">
        {bar.map((tab) => (
          <Link key={tab.slug} href={`/${tab.slug}`} prefetch={false} aria-current={tab.slug === slug ? 'page' : undefined}>
            {tab.name}
          </Link>
        ))}
        {tabs.length > 4 && (
          <Link href="/more" prefetch={false} aria-current={inBar ? undefined : 'page'}>More</Link>
        )}
      </nav>
      {session.sharedDevice && <IdleSignOut seconds={SHARED_DEVICE_IDLE_SECONDS} />}
    </>
  )
}
