'use client'
import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { ago, DAY } from '@/lib/deliveries'
import { initialsOf } from '@/lib/initials'
import { type Role, roleNames } from '@/lib/roles'
import { NO_CONNECTION, send, sendFor } from '@/lib/send'
import type { AccessChange, TeamMember } from '@/lib/team'

const roleSummaries: Record<Role, string> = {
  admin: 'Sees and does everything, including adding and removing people.',
  manager: 'Runs the day. Sees costs and approves claims, up to the limit in Settings.',
  accounting: 'Sees invoices, credits, costs and reports. Can’t approve claims.',
  team_member: 'Checks deliveries and counts. Never sees prices or costs.',
}

const pinStates = {
  none: 'No PIN',
  ok: 'PIN set',
  locked: 'PIN locked for 15 minutes',
  needs_reset: 'PIN locked until you set a new one',
}

const daysLeft = (until: Date) => {
  const days = Math.ceil((new Date(until).getTime() - Date.now()) / DAY)
  return days <= 1 ? 'less than a day' : `${days} days`
}

/** Runs one request at a time, and keeps its error beside the button that caused it. */
function useRequest() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run<T>(path: string, body: object = {}, method = 'POST') {
    setBusy(true)
    setError(null)
    const answer = await sendFor<T>(path, body, method)
    setBusy(false)
    setError(answer.failed)
    // A refusal can mean someone else changed this person first. Without a signal, refreshing would lose the screen.
    if (answer.failed !== NO_CONNECTION) router.refresh()
    return answer.body
  }
  return { busy, error: error && <p role="alert" className="error">{error}</p>, run }
}

function RoleField({ role, onChange }: { role: Role; onChange: (role: Role) => void }) {
  return (
    <div className="stack-small">
      <label>
        Role
        <select name="role" value={role} onChange={(event) => onChange(event.target.value as Role)}>
          {(Object.keys(roleNames) as Role[]).reverse().map((id) => <option key={id} value={id}>{roleNames[id]}</option>)}
        </select>
      </label>
      <p className="note">{roleSummaries[role]}</p>
    </div>
  )
}

function InviteLink({ link, person, storeName }: { link: string; person: TeamMember; storeName: string }) {
  const [said, setSaid] = useState('')
  const text = `Set up your AisleHive login for ${storeName}`

  async function copy() {
    setSaid(await navigator.clipboard.writeText(link).then(() => 'Copied.', () => 'Couldn’t copy. Press and hold the link to copy it.'))
  }
  // Closing the phone's share sheet isn't a failure, so nothing is said about it.
  const share = () => navigator.share({ title: 'AisleHive', text, url: link }).catch(() => {})

  return (
    <div className="panel suggested">
      <p><strong>Send this link only to {person.name}.</strong> Whoever opens it first can use it. It works once and lasts 7 days.</p>
      <input readOnly value={link} aria-label={`Link for ${person.name}`} onFocus={(event) => event.currentTarget.select()} />
      <div className="actions">
        <button onClick={copy}>Copy link</button>
        {typeof navigator !== 'undefined' && 'share' in navigator && <button onClick={share}>Share</button>}
      </div>
      <p role="status" className="note">{said || 'AisleHive doesn’t send it for you, and won’t show it again.'}</p>
    </div>
  )
}

function Invite({ person, storeName }: { person: TeamMember; storeName: string }) {
  const { busy, error, run } = useRequest()
  const [link, setLink] = useState<string | null>(null)
  const path = `/api/team/${person.id}/invite`

  async function make() {
    const made = await run<{ path: string }>(path)
    if (made) setLink(window.location.origin + made.path)
  }

  return (
    <div className="stack">
      <h3>{person.email ? 'Own login' : 'Use their own phone'}</h3>
      <p className="note">
        {person.email
          ? `They sign in with ${person.email}. If they forget their password, send them a link to choose a new one.`
          : 'Send them a link, and they choose their own email and password.'}
      </p>
      {person.invitedUntil && link && <InviteLink link={link} person={person} storeName={storeName} />}
      {person.invitedUntil && !link && (
        <p className="note">A link is waiting to be used. It stops working in {daysLeft(person.invitedUntil)}.</p>
      )}
      <div className="actions">
        <button className="outline" disabled={busy} onClick={make}>
          {person.invitedUntil ? 'Make a new link' : person.email ? 'Make a password link' : 'Make an invite link'}
        </button>
        {person.invitedUntil && (
          <button className="plain" disabled={busy} onClick={() => { setLink(null); run(path, {}, 'DELETE') }}>Cancel link</button>
        )}
      </div>
      {person.invitedUntil && <p className="note">Making a new link stops the old one.</p>}
      {error}
    </div>
  )
}

function ChangeRole({ person, say }: { person: TeamMember; say: (message: string) => void }) {
  const { busy, error, run } = useRequest()
  const [role, setRole] = useState(person.role)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!(await run(`/api/team/${person.id}`, { role }, 'PATCH'))) return
    say(`${person.name} is now ${roleNames[role]}.${person.invitedUntil ? ' Their waiting link was cancelled, so make a new one.' : ''}`)
  }

  return (
    <form method="post" onSubmit={submit} className="stack">
      <RoleField role={role} onChange={setRole} />
      {role !== person.role && <button className="primary" disabled={busy}>Save as {roleNames[role]}</button>}
      {error}
    </form>
  )
}

function SetPin({ person }: { person: TeamMember }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const pin = new FormData(event.currentTarget).get('pin')
    const failed = await send('/api/team/pin', { memberId: person.id, pin })
    setMessage(failed ?? 'New PIN saved.')
    if (failed) return
    setOpen(false)
    router.refresh()
  }

  return (
    <div className="stack">
      <h3>PIN for the shared device</h3>
      {open ? (
        <form method="post" onSubmit={submit} className="row">
          <input
            name="pin" type="password" inputMode="numeric" autoComplete="off" pattern="\d{4}" maxLength={4}
            required autoFocus aria-label={`New PIN for ${person.name}`} placeholder="4 digits"
          />
          <button className="primary">Save</button>
        </form>
      ) : (
        <div className="actions">
          <button className="outline" onClick={() => { setOpen(true); setMessage(null) }} aria-label={`Set new PIN for ${person.name}`}>
            Set new PIN
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}

function Remove({ person, say }: { person: TeamMember; say: (message: string) => void }) {
  const { busy, error, run } = useRequest()
  const [asking, setAsking] = useState(false)

  async function remove() {
    if (await run(`/api/team/${person.id}`, {}, 'DELETE')) say(`${person.name} no longer has access.`)
  }

  if (!asking) {
    return (
      <div className="stack">
        <div className="actions">
          <button className="plain danger" onClick={() => setAsking(true)} aria-label={`Remove access for ${person.name}`}>Remove access</button>
        </div>
        {error}
      </div>
    )
  }
  return (
    <div className="panel trouble" role="group" aria-label={`Remove ${person.name}?`}>
      <h3>Remove {person.name}?</h3>
      <p>They’re signed out everywhere right away, and their PIN and login stop working. What they already did stays in the history. Work still waiting on their phone is held for a manager to check.</p>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={remove}>Yes, remove</button>
        <button autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep</button>
      </div>
      {error}
    </div>
  )
}

function Person({ person, me, storeName, say }: { person: TeamMember; me: boolean; storeName: string; say: (message: string) => void }) {
  const access = [
    person.email && 'Own login', pinStates[person.pinState], person.invitedUntil && 'Link waiting',
  ].filter(Boolean).join(' · ')
  return (
    <li>
      <details>
        <summary>
          <span className="initials" aria-hidden>{initialsOf(person.name)}</span>
          <span className="who">
            <strong>{person.name}{me && ' (you)'}</strong>
            <span>{roleNames[person.role]} · {access}</span>
          </span>
          <ChevronDown aria-hidden size={20} />
        </summary>
        <div className="person-access">
          {me
            ? <p className="note">You can’t change your own role, login or access. Another admin can.</p>
            // Starts again from the saved role whenever it changes.
            : <ChangeRole key={person.role} person={person} say={say} />}
          {!me && <Invite person={person} storeName={storeName} />}
          <SetPin person={person} />
          {!me && <Remove person={person} say={say} />}
        </div>
      </details>
    </li>
  )
}

function AddPerson({ say }: { say: (message: string) => void }) {
  const { busy, error, run } = useRequest()
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState<Role>('team_member')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const { name, pin } = Object.fromEntries(new FormData(event.currentTarget))
    if (!(await run('/api/team', { name, role, pin }))) return
    say(`${String(name).trim()} was added. ${pin ? 'They can use their PIN on the shared device now. To' : 'To'} let them use their own phone, open their name and make an invite link.`)
    setOpen(false)
    setRole('team_member')
  }

  if (!open) return <button className="primary" onClick={() => { say(''); setOpen(true) }}>Add a person</button>
  return (
    <form method="post" onSubmit={submit} className="panel">
      <h2>Add a person</h2>
      <label>Name<input name="name" maxLength={60} autoComplete="off" required autoFocus /></label>
      <RoleField role={role} onChange={setRole} />
      <div className="stack-small">
        <label>
          PIN (optional)
          <input name="pin" type="password" inputMode="numeric" autoComplete="off" pattern="\d{4}" maxLength={4} placeholder="4 digits" />
        </label>
        <p className="note">For the shared device. Leave it empty if they’ll only use their own phone.</p>
      </div>
      {error}
      <div className="actions">
        <button className="primary" disabled={busy}>Add to team</button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  )
}

function changeText({ action, role, by, name }: AccessChange) {
  switch (action) {
    case 'added': return `${by} added ${name} as ${roleNames[role!]}`
    case 'role_changed': return `${by} changed ${name} to ${roleNames[role!]}`
    case 'pin_set': return `${by} set a new PIN for ${by === name ? 'themselves' : name}`
    case 'invited': return `${by} made a link for ${name}`
    case 'invite_cancelled': return `${by} cancelled the link for ${name}`
    case 'login_created': return `${name} set up their own login`
    case 'password_changed': return `${name} chose a new password`
    case 'removed': return `${by} removed ${name}`
  }
}

export function TeamScreen({ team, changes, me, storeName }: {
  team: TeamMember[]; changes: AccessChange[]; me: string; storeName: string
}) {
  const [said, say] = useState('')
  return (
    <>
      <p role="status" className={said ? 'notice said' : 'hidden-text'}>{said}</p>
      <AddPerson say={say} />
      <ul className="stock team">
        {team.map((person) => <Person key={person.id} person={person} me={person.id === me} storeName={storeName} say={say} />)}
      </ul>
      {changes.length > 0 && (
        <section className="stack">
          <h2 className="section-title">Recent changes</h2>
          <ul className="handled">
            {changes.map((change) => (
              <li key={change.seq}>
                <div>{changeText(change)}<br /><span className="note" suppressHydrationWarning>{ago(new Date(change.at).toISOString())}</span></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
