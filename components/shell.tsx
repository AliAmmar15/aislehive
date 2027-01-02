import {
  Archive, ChartNoAxesColumn, ClipboardCheck, CreditCard, Ellipsis, FileText, House, type LucideIcon,
  MessageCircle, Plug, Receipt, Settings, Tag, Truck, Users,
} from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { menuFor, pagesUnder, type Role, roleNames, tabsFor } from '@/lib/roles'
import { initialsOf } from '@/lib/initials'
import { SignOutButton } from './session-controls'

const icons: Record<string, LucideIcon> = {
  '': House, deliveries: Truck, inventory: Archive, ask: MessageCircle, invoices: FileText,
  sales: Receipt, review: ClipboardCheck, products: Tag, reporting: ChartNoAxesColumn,
  team: Users, pos: Plug, settings: Settings, more: Ellipsis, 'invoices/credits': CreditCard,
  'invoices/deliveries': Truck,
}

type Props = {
  person: { name: string; role: Role; storeName: string }
  slug: string
  title: ReactNode
  subtitle?: ReactNode
  /** Shown above the title on laptops, where the store name is already in the sidebar. */
  day?: ReactNode
  back?: ReactNode
  action?: ReactNode
  linkTo?: (slug: string) => string
  dark?: boolean
  /** One main action that takes the place of the bottom bar on phones. */
  footer?: ReactNode
  /** A progress bar under the title. */
  progress?: ReactNode
  /** The offline banner, above everything else. */
  banner?: ReactNode
  children: ReactNode
}

export function Shell({ person, slug, title, subtitle, day, back, action, linkTo = (s) => `/${s}`, dark, footer, progress, banner, children }: Props) {
  const { bar, more } = menuFor(person.role)
  const tabs = tabsFor(person.role)
  const section = slug.split('/')[0]
  const firstName = person.name.split(' ')[0]
  const barSlug = bar.some((tab) => tab.slug === section) ? section : 'more'

  const link = (to: string, name: string, current: boolean, quiet = false) => {
    const Icon = icons[to]
    return (
      <Link key={to} href={linkTo(to)} prefetch={false} aria-current={current ? 'page' : undefined}>
        <Icon aria-hidden size={22} strokeWidth={current ? 2 : 1.75} />
        <span className={quiet && !current ? 'hidden-text' : undefined}>{name}</span>
      </Link>
    )
  }
  const sideLinks = (adminTool: boolean) =>
    tabs.filter((tab) => !!tab.adminTool === adminTool).map((tab) => (
      <li key={tab.slug}>
        {link(tab.slug, tab.name, slug === tab.slug)}
        {pagesUnder(tab.slug, person.role).map((page) => (
          <div key={page.slug} className="nested">{link(page.slug, page.name, slug === page.slug)}</div>
        ))}
      </li>
    ))

  return (
    <div className="app" data-theme={dark ? 'dark' : undefined}>
      <aside className="side">
        <div className="side-brand"><strong>AisleHive</strong><span>{person.storeName}</span></div>
        <nav aria-label="All tabs">
          <ul>{sideLinks(false)}</ul>
          {tabs.some((tab) => tab.adminTool) && (
            <><h2 id="admin-tabs">Admin</h2><ul aria-labelledby="admin-tabs">{sideLinks(true)}</ul></>
          )}
        </nav>
        <div className="side-person">
          <span className="initials" aria-hidden>{initialsOf(person.name)}</span>
          <span>{firstName} · {roleNames[person.role]}</span>
          <SignOutButton />
        </div>
      </aside>

      <div className="page">
        {banner}
        <header className={day ? 'top' : 'top no-day'}>
          {back ?? <span className="top-store">{person.storeName}</span>}
          {day && <span className="top-day">{day}</span>}
          <div className="top-end">
            <details className="person">
              <summary>{action ? firstName : `${firstName} · ${roleNames[person.role]}`}</summary>
              <div><SignOutButton /></div>
            </details>
            {action}
          </div>
        </header>
        <main>
          <div className="heading">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
            {progress}
          </div>
          {children}
          {footer && <div className="footer-action">{footer}</div>}
        </main>
      </div>

      {!footer && (
        <nav className="bar" aria-label="Main tabs">
          {bar.map((tab) => link(tab.slug, tab.name, tab.slug === barSlug, true))}
          {more.length > 0 && link('more', 'More', barSlug === 'more', true)}
        </nav>
      )}
    </div>
  )
}
