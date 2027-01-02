import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import pg from 'pg'
import type { ClaimDetail, DeliveryProblems, Totals } from '../lib/credits.ts'
import { buildDelivery, type DeliveryEvent, type NewEvent } from '../lib/deliveries.ts'
import { hashToken } from '../lib/secrets.ts'
import type { Role } from '../scripts/database.ts'
import { DirectBrowser, photoEntry, Uploader } from './direct-browser.ts'
import { madeUpDatabase, startWeb } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: Awaited<ReturnType<typeof startWeb>>
let app: pg.Client
before(async () => {
  db = await madeUpDatabase()
  web = await startWeb(db.appUrl)
  app = new pg.Client(db.appUrl)
  await app.connect()
})
after(async () => {
  await app?.end()
  await web?.stop()
  await db?.stop()
})

type Kind = 'personal' | 'pin'
const roles = ['admin', 'manager', 'accounting', 'team_member'] as const
const kinds = ['personal', 'pin'] as const
const VENDOR = 'Valley Bakery'

const known = new Map<string, Promise<DirectBrowser>>()
/** Signing in is slow on purpose, so each person signs in once. */
function signedIn(store: string, role: Role, kind: Kind = 'personal') {
  const key = `${store} ${role} ${kind}`
  if (!known.has(key)) {
    known.set(key, (async () => {
      const browser = new DirectBrowser(web.site, kind === 'pin' ? db.deviceTokens[store] : undefined)
      assert.equal((await browser[kind === 'pin' ? 'pin' : 'password'](db.person(store, role))).status, 200)
      return browser
    })())
  }
  return known.get(key)!
}
async function uploader(store = db.maple, role: Role = 'team_member', kind: Kind = 'personal') {
  const device = new Uploader(await signedIn(store, role, kind))
  assert.equal(await device.getPass(), 200)
  return device
}
/** Asks the database directly, past the web server. */
const as = async (browser: DirectBrowser) =>
  app.query(`select set_config('app.session', $1, false)`, [hashToken(browser.cookies.get('aislehive_session')!)])

type LineSpec = { name?: string; billed: number; received: number; damaged?: number; wrong?: number; photoId?: string }
async function deliver(specs: LineSpec[], { store = db.maple, vendor = VENDOR, finish = true } = {}) {
  const device = await uploader(store)
  const id = randomUUID()
  const lines = specs.map(() => randomUUID())
  const add = async (event: NewEvent) => assert.equal((await device.add(id, event)).status, 200)
  await add({ kind: 'start', data: { vendorId: randomUUID(), vendor } })
  for (const [i, spec] of specs.entries()) {
    const lineId = lines[i]
    await add({ kind: 'line', data: { lineId, name: spec.name ?? 'Country White Bread', billed: spec.billed, unit: 'case' } })
    await add({ kind: 'count', data: { lineId, received: spec.received, settles: false } })
    for (const type of ['damaged', 'wrong'] as const) {
      const quantity = spec[type]
      if (quantity) await add({ kind: 'problem', data: { lineId, type, quantity, note: null, expires: null, photoId: spec.photoId ?? null, removed: false } })
    }
  }
  if (finish) await add({ kind: 'finish', data: {} })
  return { id, lines, line: lines[0], device }
}

const post = async (browser: DirectBrowser, url: string, body: object = {}) => browser.request(`/api/credits/${url}`, 'POST', body)
type ClaimBody = { type?: string; quantity?: unknown; unitCostCents?: unknown; reportId?: string; lineId?: string | null }
const claimBody = (d: { id: string; line: string }, more: ClaimBody = {}) =>
  ({ deliveryId: d.id, lineId: d.line, type: 'short', quantity: 2, unitCostCents: 490, ...more })
async function claimFor(d: { id: string; line: string }, more: ClaimBody = {}, browser?: DirectBrowser) {
  const { status, json, text } = await post(browser ?? await signedIn(db.maple, 'manager'), 'claims', claimBody(d, more))
  assert.equal(status, 200, text)
  return json.claim as string
}
const step = async (id: string, action: string, more: object = {}, browser?: DirectBrowser) =>
  post(browser ?? await signedIn(db.maple, 'manager'), `claims/${id}/step`, { action, ...more })
async function steps(id: string, ...actions: string[]) {
  for (const action of actions) assert.equal((await step(id, action)).status, 200, action)
}
const detail = async (id: string, browser?: DirectBrowser): Promise<ClaimDetail> => {
  const { status, json } = await (browser ?? await signedIn(db.maple, 'manager')).request(`/api/credits/claims/${id}`)
  assert.equal(status, 200)
  return json
}
const totals = async (store = db.maple): Promise<Totals> =>
  (await (await signedIn(store, 'accounting')).request('/api/credits')).json.totals
const vendorId = async (name = VENDOR, store = db.maple): Promise<string> =>
  (await db.owner.query('select v.id from vendors v join stores s on s.id = v.store_id where v.name = $1 and s.name = $2', [name, store])).rows[0].id
let day = 0
/** Each credit gets its own date, so only the tests about look-alikes see that warning. */
const creditBody = (vendor: string, amountCents: number, more: object = {}) => ({
  id: randomUUID(), vendorId: vendor, kind: 'credit', number: null, amountCents,
  dated: new Date(Date.UTC(2026, 0, 1 + day++)).toISOString().slice(0, 10), ...more,
})
async function creditOf(amountCents: number, more: object = {}, vendor?: string) {
  const { status, json, text } = await post(await signedIn(db.maple, 'accounting'), 'vendor-credits', creditBody(vendor ?? await vendorId(), amountCents, more))
  assert.equal(status, 200, text)
  return json.credit as string
}
const match = async (claimId: string, creditId: string, amountCents: number, browser?: DirectBrowser, id: string = randomUUID()) =>
  ({ id, ...(await post(browser ?? await signedIn(db.maple, 'accounting'), 'matches', { id, claimId, creditId, amountCents })) })
const correct = async (d: { id: string; line: string }, received: number | null, billed: number | null = null) => {
  const manager = await uploader(db.maple, 'manager')
  assert.equal((await manager.add(d.id, { kind: 'correction', data: { lineId: d.line, billed, received, reason: 'Counted again' } })).status, 200)
}

// The money ---------------------------------------------------------------------------

test('a shortage is followed through to paid, with the math in whole cents and a full history', async () => {
  const before = await totals()
  const d = await deliver([{ billed: 12, received: 10 }])
  const id = await claimFor(d)
  let seen = await detail(id)
  assert.deepEqual(
    [seen.claim.state, seen.claim.quantity, seen.claim.unitCostCents, seen.claim.amountCents, seen.claim.leftCents],
    ['draft', 2, 490, 980, 980],
  )
  assert.deepEqual(await totals(), { ...before, notSentCents: before.notSentCents + 980, openCents: before.openCents + 980, claimedCents: before.claimedCents + 980 })
  await steps(id, 'approve')
  assert.equal((await totals()).notSentCents, before.notSentCents + 980, 'approved is still not sent')
  await steps(id, 'send', 'promise')
  assert.deepEqual(await totals(), { ...before, waitingCents: before.waitingCents + 980, openCents: before.openCents + 980, claimedCents: before.claimedCents + 980 })
  const credit = await creditOf(980, { number: 'CM-1' })
  assert.equal((await match(id, credit, 980)).status, 200)
  assert.deepEqual(await totals(), { ...before, recoveredCents: before.recoveredCents + 980, claimedCents: before.claimedCents + 980 })

  seen = await detail(id)
  assert.deepEqual([seen.claim.state, seen.claim.leftCents], ['paid', 0])
  const manager = db.person(db.maple, 'manager').name, accounting = db.person(db.maple, 'accounting').name
  assert.deepEqual(seen.history.map((h) => [h.kind, h.by, h.amountCents]), [
    ['created', manager, 980], ['approved', manager, null], ['sent', manager, null], ['promised', manager, null], ['matched', accounting, 980],
  ])
  assert.ok(seen.history.every((h) => Math.abs(Date.now() - Date.parse(h.at)) < 60_000))
})

test('amounts that trip up ordinary decimals come out exact, and bad amounts are refused', async () => {
  for (const [quantity, cents, expected] of [[3, 1, 3], [7, 1999, 13993], [9999, 1_000_000, 9_999_000_000], [29, 115, 3335]]) {
    const d = await deliver([{ billed: 9999, received: 0 }])
    const id = await claimFor(d, { quantity, unitCostCents: cents })
    assert.equal((await detail(id)).claim.amountCents, expected)
    assert.equal((await step(id, 'cancel', { note: 'Only a test' })).status, 200)
  }
  const d = await deliver([{ billed: 12, received: 10 }])
  const manager = await signedIn(db.maple, 'manager')
  for (const unitCostCents of [4.9, 0, -490, '490', null, 1_000_001, 1e300]) {
    assert.equal((await post(manager, 'claims', claimBody(d, { unitCostCents }))).status, 400, String(unitCostCents))
  }
  for (const quantity of [0, -1, 1.5, '2', null]) assert.equal((await post(manager, 'claims', claimBody(d, { quantity }))).status, 400)
})

// Finding problems ----------------------------------------------------------------------

test('only short, damaged and wrong items in finished deliveries are offered, never extra ones', async () => {
  const d = await deliver([
    { name: 'Bread', billed: 12, received: 10 }, { name: 'Rolls', billed: 5, received: 5, damaged: 2 },
    { name: 'Bagels', billed: 6, received: 6, wrong: 1 }, { name: 'Muffins', billed: 4, received: 7 }, { name: 'Pita', billed: 3, received: 3 },
  ])
  const open = await deliver([{ billed: 9, received: 1 }], { finish: false })
  const manager = await signedIn(db.maple, 'manager')
  const { json } = await manager.request('/api/credits/problems')
  const mine = json.problems.filter((p: { deliveryId: string }) => p.deliveryId === d.id)
  assert.deepEqual(mine.map((p: any) => [p.item, p.type, p.found, p.canClaim, p.otherProblems]), [
    ['Bagels', 'wrong', 1, 1, false], ['Bread', 'short', 2, 2, false], ['Rolls', 'damaged', 2, 2, false],
  ])
  assert.ok(!json.problems.some((p: { deliveryId: string }) => p.deliveryId === open.id))
  assert.equal((await post(manager, 'claims', claimBody(open))).json.reason, 'unfinished')
  assert.equal((await post(manager, 'claims', claimBody({ id: d.id, line: d.lines[3] }, { type: 'extra' }))).status, 400)
  assert.equal((await post(manager, 'claims', claimBody({ id: d.id, line: d.lines[3] }, { quantity: 1 }))).json.reason, 'no_problem')
  // A claimed problem leaves the list, and one line's claim doesn't touch the others.
  await claimFor(d)
  const after = (await manager.request('/api/credits/problems')).json.problems
  assert.equal(after.filter((p: { deliveryId: string }) => p.deliveryId === d.id).length, 2)
})

test('the list of problems continues past the first 40 deliveries without skipping any', async () => {
  const store = (await db.owner.query('select id from stores where name = $1', [db.harbor])).rows[0].id
  const member = db.person(db.harbor, 'team_member').id
  const vendor = (await db.owner.query(`insert into vendors (store_id, name) values ($1, 'Bay Produce') returning id`, [store])).rows[0].id
  const ids = Array.from({ length: 45 }, () => randomUUID())
  for (const [i, id] of ids.entries()) {
    // Several finish at the same moment.
    await db.owner.query(`insert into deliveries (id, store_id, vendor_id, finished_at) values ($1, $2, $3, now() - make_interval(hours => $4))`, [id, store, vendor, Math.floor(i / 4)])
    await insertEvents(id, store, member, [
      { kind: 'start', data: { vendorId: vendor, vendor: 'Bay Produce' } }, { kind: 'line', data: { lineId: id, name: 'Kale', billed: 3, unit: 'case' } },
      { kind: 'count', data: { lineId: id, received: 1, settles: false } }, { kind: 'finish', data: {} },
    ])
  }
  const manager = await signedIn(db.harbor, 'manager')
  const found: string[] = []
  let next: string | null = null, pages = 0
  do {
    const { json } = await manager.request(`/api/credits/problems${next ? `?before=${next}` : ''}`)
    found.push(...json.problems.map((p: { deliveryId: string }) => p.deliveryId))
    next = json.next
    pages++
  } while (next)
  assert.equal(pages, 2)
  assert.deepEqual(found.sort(), ids.sort())
})

test('a manager can claim fewer than were found, never more, and never more than was billed', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const d = await deliver([{ billed: 5, received: 3, damaged: 4 }])
  const { json } = await manager.request('/api/credits/problems')
  assert.ok(json.problems.filter((p: any) => p.deliveryId === d.id).every((p: any) => p.otherProblems), 'two problems on one line are marked')
  assert.equal((await post(manager, 'claims', claimBody(d, { quantity: 3 }))).json.reason, 'too_many')
  const short = await claimFor(d, { quantity: 1 })
  assert.equal((await detail(short)).claim.found, 2)
  assert.equal((await post(manager, 'claims', claimBody(d, { type: 'damaged', quantity: 5 }))).json.reason, 'too_many')
  await claimFor(d, { type: 'damaged', quantity: 4 })
  // 1 + 4 is all 5 that were billed.
  const other = await deliver([{ billed: 5, received: 3, damaged: 4 }])
  await claimFor(other, { quantity: 2 })
  assert.equal((await post(manager, 'claims', claimBody(other, { type: 'damaged', quantity: 4 }))).json.reason, 'over_billed')
  const left = (await manager.request('/api/credits/problems')).json.problems.find((p: any) => p.deliveryId === other.id)
  assert.deepEqual([left.type, left.found, left.canClaim, left.otherProblems], ['damaged', 4, 3, true])
})

test('a line two people counted differently can’t be claimed until the count is corrected', async () => {
  const d = await deliver([{ billed: 12, received: 10 }], { finish: false })
  const ben = await uploader(db.maple, 'manager')
  await ben.add(d.id, { kind: 'count', data: { lineId: d.line, received: 11, settles: false } })
  await d.device.add(d.id, { kind: 'finish', data: {} })
  const manager = await signedIn(db.maple, 'manager')
  assert.equal((await manager.request('/api/credits/problems')).json.problems.find((p: any) => p.deliveryId === d.id).disputed, true)
  assert.equal((await post(manager, 'claims', claimBody(d, { quantity: 1 }))).json.reason, 'disputed')
  await correct(d, 10)
  await claimFor(d)
})

const insertEvents = async (delivery: string, store: string, member: string | (() => string), events: NewEvent[]) => {
  const rows = events.map((e) => ({ id: randomUUID(), member: typeof member === 'string' ? member : member(), ...e }))
  await db.owner.query(
    `insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
     select (x->>'id')::uuid, $2, $1, (x->>'member')::uuid, x->>'kind', x->'data', now()
     from jsonb_array_elements($3::jsonb) with ordinality t (x, n) order by n`,
    [delivery, store, JSON.stringify(rows)],
  )
  return rows
}

// Late counts before a claim ---------------------------------------------------------------------

const problemsOf = async (id: string): Promise<DeliveryProblems> =>
  (await (await signedIn(db.maple, 'manager')).request(`/api/credits/problems/${id}`)).json
const lateCount = async (d: Awaited<ReturnType<typeof deliver>>, received: number, role: Role = 'team_member') =>
  assert.equal((await (await uploader(db.maple, role)).add(d.id, { kind: 'count', data: { lineId: d.line, received, settles: false } })).status, 200)

test('a late count that disagrees stops a claim until a manager corrects it or goes ahead on purpose', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const d = await deliver([{ billed: 12, received: 10 }, { name: 'Rolls', billed: 5, received: 4 }])
  assert.deepEqual((await problemsOf(d.id)).lines.map((l) => [l.late.length, l.choices.length]), [[0, 0], [0, 0]])
  await lateCount(d, 12, 'admin')
  const inList = (await manager.request('/api/credits/problems')).json.problems.filter((p: any) => p.deliveryId === d.id)
  assert.deepEqual(inList.map((p: any) => [p.item, p.late]), [['Country White Bread', true], ['Rolls', false]])
  const [line] = (await problemsOf(d.id)).lines
  const leo = db.person(db.maple, 'team_member').name, admin = db.person(db.maple, 'admin').name
  assert.deepEqual(line.choices, [{ by: leo, received: 10 }, { by: admin, received: 12 }])
  assert.deepEqual(line.counts.map((c) => [c.by, c.received, c.late]), [[leo, 10, false], [admin, 12, true]])
  assert.match(line.late[0].text, /Counted Country White Bread: 12 cases/)

  // The database refuses, whatever the screen does. The other item isn't held up.
  const seen = line.late[0].id
  assert.equal((await post(manager, 'claims', claimBody(d))).json.reason, 'late_change')
  assert.equal((await post(manager, 'claims', { ...claimBody(d), note: 'Sure' })).json.reason, 'late_change')
  assert.equal((await post(manager, 'claims', { ...claimBody(d), seen: randomUUID(), note: 'Sure' })).json.reason, 'late_change')
  assert.equal((await post(manager, 'claims', { ...claimBody(d), seen })).json.reason, 'needs_reason')
  await claimFor({ id: d.id, line: d.lines[1] }, { quantity: 1 })
  // One more count arrives while the manager is deciding.
  await lateCount(d, 11, 'manager')
  assert.equal((await post(manager, 'claims', { ...claimBody(d), seen, note: 'Sure' })).json.reason, 'late_change')
  const newest = (await problemsOf(d.id)).lines[0].late.at(-1)!.id
  const made = await post(manager, 'claims', { ...claimBody(d), seen: newest, note: 'Counted it myself' })
  assert.equal(made.status, 200)
  const { claim, history } = await detail(made.json.claim)
  assert.deepEqual([claim.amountCents, claim.flagged, history[0].note], [980, false, 'Counted it myself'])
})

test('a late count is settled by a correction, even to the same number, or by the same person agreeing', async () => {
  const same = await deliver([{ billed: 12, received: 10 }])
  await lateCount(same, 12, 'admin')
  await correct(same, 10)
  assert.deepEqual((await problemsOf(same.id)).lines[0].late, [])
  assert.equal((await detail(await claimFor(same))).history[0].note, null)

  const changed = await deliver([{ billed: 12, received: 10 }])
  await lateCount(changed, 11, 'admin')
  await correct(changed, 11)
  await claimFor(changed, { quantity: 1 })

  const agreed = await deliver([{ billed: 12, received: 10 }])
  await lateCount(agreed, 12, 'admin')
  await lateCount(agreed, 10, 'admin')
  await claimFor(agreed)

  const agreeing = await deliver([{ billed: 12, received: 10 }])
  await lateCount(agreeing, 10, 'admin')
  await claimFor(agreeing)

  // Correcting only the billed number doesn't say which count is right.
  const billed = await deliver([{ billed: 12, received: 10 }])
  await lateCount(billed, 11, 'admin')
  await correct(billed, null, 13)
  assert.equal((await post(await signedIn(db.maple, 'manager'), 'claims', claimBody(billed))).json.reason, 'late_change')
})

test('late damage, a late invoice line and a late removal are warned about too', async () => {
  const late: NewEvent[] = [
    { kind: 'problem', data: { lineId: '', type: 'damaged', quantity: 3, note: null, expires: null, photoId: null, removed: false } },
    { kind: 'line', data: { lineId: '', name: 'Country White Bread', billed: 10, unit: 'case' } },
    { kind: 'line_removed', data: { lineId: '' } },
  ]
  for (const event of late) {
    const d = await deliver([{ billed: 12, received: 10 }])
    assert.equal((await d.device.add(d.id, { ...event, data: { ...event.data, lineId: d.line } } as NewEvent)).status, 200)
    const [line] = (await problemsOf(d.id)).lines
    assert.deepEqual([line.late.length, line.choices.length], [1, 0], event.kind)
    const manager = await signedIn(db.maple, 'manager')
    assert.equal((await post(manager, 'claims', claimBody(d))).json.reason, 'late_change', event.kind)
    assert.equal((await post(manager, 'claims', { ...claimBody(d), seen: line.late[0].id, note: 'Checked' })).status, 200, event.kind)
  }
})

test('claiming at the same moment as a late count never slips past the warning', async () => {
  const manager = await signedIn(db.maple, 'manager')
  for (let i = 0; i < 8; i++) {
    const d = await deliver([{ billed: 12, received: 10 }])
    const [, made] = await Promise.all([lateCount(d, 12, 'admin'), post(manager, 'claims', claimBody(d))])
    if (made.status === 200) assert.equal((await detail(made.json.claim)).claim.flagged, true)
    else assert.equal(made.json.reason, 'late_change')
  }
})

test('a PIN learns only whether something waits for approval, and only for admins and managers', async () => {
  const waits = async (role: Role, kind: Kind) => {
    await as(await signedIn(db.harbor, role, kind))
    return (await app.query('select approval_waiting() as waiting')).rows[0].waiting
  }
  const expect = async (now: boolean) => {
    for (const role of roles) {
      for (const kind of kinds) assert.equal(await waits(role, kind), now && (role === 'admin' || role === 'manager'), `${role} with ${kind}`)
    }
  }
  const manager = await signedIn(db.harbor, 'manager')
  // Another store's drafts don't count.
  await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await expect(false)
  const claim = await claimFor(await deliver([{ billed: 12, received: 10 }], { store: db.harbor }), {}, manager)
  await expect(true)
  for (const role of ['admin', 'manager', 'accounting'] as const) {
    for (const url of ['/', '/invoices/credits']) {
      const { text } = await (await signedIn(db.harbor, role, 'pin')).request(url)
      assert.equal(/Something needs your approval\. Sign in with your own login to see it\./.test(text), role !== 'accounting', `${role} on ${url}`)
      assert.doesNotMatch(text, /Valley Bakery|490|9\.80|980|claim/i, `${role} on ${url}`)
    }
  }
  assert.equal((await step(claim, 'approve', {}, manager)).status, 200)
  await expect(false)
})

// The managers' limit ------------------------------------------------------------------

const setLimit = async (limitCents: unknown, store = db.maple, role: Role = 'admin', kind: Kind = 'personal') =>
  (await signedIn(store, role, kind)).request('/api/approval-limit', 'POST', { limitCents })

test('a manager can approve up to the limit and not a cent more, and an admin can approve anything', async () => {
  const manager = await signedIn(db.maple, 'manager'), admin = await signedIn(db.maple, 'admin')
  const draft = async () => claimFor(await deliver([{ billed: 12, received: 10 }]))
  const exact = await draft(), over = await draft(), none = await draft(), free = await draft()
  assert.equal((await setLimit(980)).status, 200)
  assert.equal((await step(exact, 'approve')).status, 200, 'exactly the limit is allowed')
  assert.equal((await setLimit(979)).status, 200)
  const refused = await step(over, 'approve')
  assert.deepEqual([refused.status, refused.json.reason], [403, 'over_limit'])
  await as(manager)
  assert.equal((await app.query(`select change_claim($1, 'approve', null, null) as outcome`, [over])).rows[0].outcome, 'over_limit')
  const seen = await detail(over)
  assert.deepEqual([seen.claim.state, seen.managerLimitCents, seen.history.length], ['draft', 979, 1])
  assert.equal((await step(exact, 'send')).status, 200, 'an earlier approval still stands')
  assert.equal((await step(over, 'send')).status, 409, 'approval can’t be skipped')
  assert.equal((await step(over, 'approve', {}, admin)).status, 200)
  // Zero leaves every approval to an admin, and is not the same as no limit.
  assert.equal((await setLimit(0)).status, 200)
  assert.equal((await step(none, 'approve')).status, 403)
  assert.equal((await step(none, 'cancel', { note: 'Wrong numbers' })).status, 200, 'a manager can still cancel')
  assert.equal((await setLimit(null)).status, 200)
  assert.equal((await step(free, 'approve')).status, 200)
})

test('only an admin’s own login sets the limit, for their own store, and every change is kept', async () => {
  const count = async () => (await db.owner.query('select count(*)::int as n from approval_limits')).rows[0].n
  const before = await count()
  for (const role of roles) {
    for (const kind of kinds) {
      if (role === 'admin' && kind === 'personal') continue
      assert.equal((await setLimit(1, db.maple, role, kind)).status, 403, `${role} with ${kind}`)
      await as(await signedIn(db.maple, role, kind))
      assert.equal((await app.query('select admin_set_manager_limit(1) as outcome')).rows[0].outcome, 'refused')
    }
  }
  const visitor = new DirectBrowser(web.site)
  assert.equal((await visitor.request('/api/approval-limit', 'POST', { limitCents: 1 })).status, 401)
  const admin = await signedIn(db.maple, 'admin')
  for (const bad of [-1, 1.5, '25', 100_000_001, undefined, {}]) assert.equal((await setLimit(bad)).status, 400, String(bad))
  assert.equal((await admin.request('/api/approval-limit', 'POST', { limitCents: 1 }, { Origin: 'https://elsewhere.example' })).status, 403)
  assert.equal(await count(), before, 'none of them changed it')

  await setLimit(2500)
  await setLimit(2500)
  const kept = (await db.owner.query(
    'select m.name, l.limit_cents::int as cents from approval_limits l join members m on m.id = l.member_id order by l.seq offset $1', [before],
  )).rows
  assert.deepEqual(kept, [{ name: db.person(db.maple, 'admin').name, cents: 2500 }], 'saving the same limit again adds nothing')
  await assert.rejects(db.owner.query('update approval_limits set limit_cents = 1'), /cannot be changed/)
  await assert.rejects(db.owner.query('delete from approval_limits'), /cannot be changed/)
  await as(admin)
  for (const sql of ['insert into approval_limits (store_id, member_id) select store_id, member_id from current_session()', 'select manager_limit(my_store_id())']) {
    await assert.rejects(app.query(sql), /permission denied/)
  }

  // The other store neither sees it nor is held to it.
  const other = await signedIn(db.harbor, 'manager')
  assert.equal((await other.request('/api/credits')).json.managerLimitCents, null)
  await as(other)
  assert.equal((await app.query('select 1 from approval_limits')).rowCount, 0)
  const theirs = await claimFor(await deliver([{ billed: 12, received: 10 }], { store: db.harbor }), { unitCostCents: 9000 }, other)
  assert.equal((await step(theirs, 'approve', {}, other)).status, 200)
  // Managers and accounting can read it with their own login. Team members and PINs can't.
  for (const role of roles) {
    for (const kind of kinds) {
      await as(await signedIn(db.maple, role, kind))
      assert.equal((await app.query('select 1 from approval_limits')).rowCount! > 0, kind === 'personal' && role !== 'team_member', `${role} with ${kind}`)
    }
  }
  await setLimit(null)
})

test('a manager isn’t told something waits when only an admin can approve it', async () => {
  const manager = await signedIn(db.harbor, 'manager')
  const claim = await claimFor(await deliver([{ billed: 12, received: 10 }], { store: db.harbor }), {}, manager)
  const waits = async (role: Role, kind: Kind) => {
    await as(await signedIn(db.harbor, role, kind))
    return (await app.query('select approval_waiting() as waiting')).rows[0].waiting
  }
  for (const [limit, told] of [[979, false], [980, true], [null, true]] as const) {
    await setLimit(limit, db.harbor)
    for (const kind of kinds) {
      assert.equal(await waits('admin', kind), true)
      assert.equal(await waits('manager', kind), told, `${limit} with ${kind}`)
    }
  }
  assert.equal((await step(claim, 'cancel', { note: 'Done' }, manager)).status, 200)
})

test('approving at the same moment as the limit is lowered never slips past it', async () => {
  const claim = await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await setLimit(980)
  // Holds the store the way saving a limit does, until the approval is waiting for it.
  let approving: ReturnType<typeof step> | undefined
  await db.owner.query('begin')
  try {
    await db.owner.query('select 1 from stores where name = $1 for no key update', [db.maple])
    await db.owner.query(
      'insert into approval_limits (store_id, member_id, limit_cents) select store_id, id, 979 from members where id = $1', [db.person(db.maple, 'admin').id],
    )
    approving = step(claim, 'approve')
    const deadline = Date.now() + 20_000
    while (!(await db.owner.query(`select 1 from pg_stat_activity where wait_event_type = 'Lock' and query like '%change_claim%'`)).rowCount) {
      assert.ok(Date.now() < deadline, 'the approval never waited')
      // Otherwise the list of connections stays as it was when this transaction first looked.
      await db.owner.query('select pg_stat_clear_snapshot()')
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  } finally {
    await db.owner.query('commit')
  }
  assert.equal((await approving!).json.reason, 'over_limit')
  await setLimit(null)
})

test('the database reads a delivery exactly as the app does, over 400 random histories', async () => {
  // A fixed sequence, so a failure can be repeated.
  let seed = 20261231
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  const pick = <T>(list: readonly T[]) => list[random(list.length)]
  const store = (await db.owner.query('select id from stores where name = $1', [db.maple])).rows[0].id
  const vendor = (await db.owner.query(`insert into vendors (store_id, name) values ($1, 'Random Foods') returning id`, [store])).rows[0].id
  const people = [db.person(db.maple, 'manager').id, db.person(db.maple, 'team_member').id]
  let problems = 0, disputes = 0, changes = 0
  for (let round = 0; round < 400; round++) {
    const id = randomUUID(), lines = [randomUUID(), randomUUID()]
    const any = (): NewEvent => {
      const lineId = pick(lines)
      return pick<() => NewEvent>([
        () => ({ kind: 'line', data: { lineId, name: pick(['Bread', 'Rolls']), billed: random(6), unit: pick(['case', 'single'] as const) } }),
        () => ({ kind: 'line_removed', data: { lineId } }),
        ...Array(4).fill(() => ({ kind: 'count', data: { lineId, received: random(7), settles: random(3) === 0 } })),
        ...Array(3).fill(() => ({ kind: 'problem', data: { lineId, type: pick(['short', 'damaged', 'wrong', 'extra'] as const), quantity: pick([null, 0, 1, 2, 3]), note: null, expires: null, photoId: null, removed: random(4) === 0 } })),
        ...Array(3).fill(() => ({ kind: 'correction', data: { lineId, billed: pick([null, random(6)]), received: pick([null, random(6)]), reason: 'Counted again' } })),
        () => ({ kind: 'driver', data: { answer: 'agreed' } }),
        () => ({ kind: 'report', data: { lineId, note: 'Found later', photoId: null } }),
      ])()
    }
    const events: NewEvent[] = [
      { kind: 'start', data: { vendorId: vendor, vendor: 'Random Foods' } },
      ...lines.map((lineId): NewEvent => ({ kind: 'line', data: { lineId, name: 'Bread', billed: 1 + random(6), unit: 'case' } })),
      ...Array.from({ length: random(10) }, any), { kind: 'finish', data: {} }, ...Array.from({ length: random(7) }, any),
      ...(random(8) === 0 ? [{ kind: 'finish', data: {} } as NewEvent, any()] : []),
    ]
    await db.owner.query('insert into deliveries (id, store_id, vendor_id, finished_at) values ($1, $2, $3, now())', [id, store, vendor])
    const rows = await insertEvents(id, store, () => pick(people), events)
    const history = rows.map(({ member, ...e }) => ({ ...e, memberId: member, by: member, madeAt: '2026-12-31T00:00:00.000Z' })) as DeliveryEvent[]
    const expected = buildDelivery(history)!
    const actual = (await db.owner.query(
      `select line_id, item, unit, billed, received, disputed, changes,
         quantity_found('short', billed, received, marked) as short, quantity_found('damaged', billed, received, marked) as damaged,
         quantity_found('wrong', billed, received, marked) as wrong from delivery_lines($1)`, [id])).rows
    const number = (l: (typeof expected.lines)[number], type: string) => l.problems.find((p) => p.type === type)?.quantity ?? 0
    const byId = (a: { line_id: string }, b: { line_id: string }) => (a.line_id < b.line_id ? -1 : 1)
    assert.deepEqual(
      actual.map(({ changes: _, ...l }) => l).sort(byId),
      expected.lines.map((l) => ({
        line_id: l.id, item: l.name, unit: l.unit, billed: l.billed, received: l.received, disputed: !!l.conflict,
        short: number(l, 'short'), damaged: number(l, 'damaged'), wrong: number(l, 'wrong'),
      })).sort(byId), `round ${round}: ${JSON.stringify(events)}`,
    )
    // Every correction that moved a number is listed, and none that didn't.
    const moved = history.flatMap((e, i) => {
      if (e.kind !== 'correction') return []
      const at = (end: number) => {
        const l = buildDelivery(history.slice(0, end))!.lines.find((x) => x.id === e.data.lineId)
        return l && [l.billed, l.received]
      }
      return JSON.stringify(at(i)) === JSON.stringify(at(i + 1)) ? [] : [e.id]
    })
    const listed = new Set<string>(actual.flatMap((l) => l.changes.map((c: { id: string }) => c.id)))
    assert.deepEqual(history.filter((e) => e.kind === 'correction' && listed.has(e.id)).map((e) => e.id), moved)
    problems += expected.lines.reduce((n, l) => n + l.problems.length, 0)
    disputes += expected.lines.filter((l) => l.conflict).length
    changes += listed.size
  }
  assert.ok(problems > 100 && disputes > 20 && changes > 100, `the histories were too plain: ${[problems, disputes, changes]}`)
})

// Claiming once -----------------------------------------------------------------------------

test('the same problem can’t be claimed twice, even by two people at the same moment', async () => {
  const manager = await signedIn(db.maple, 'manager'), admin = await signedIn(db.maple, 'admin')
  for (let round = 0; round < 5; round++) {
    const d = await deliver([{ billed: 12, received: 10 }])
    const tries = await Promise.all([manager, admin, manager, admin, manager, admin].map((b, i) =>
      post(b, 'claims', claimBody(d, { quantity: 1 + (i % 2), unitCostCents: 100 + i }))))
    assert.deepEqual(tries.map((t) => t.status).sort(), [200, 409, 409, 409, 409, 409])
    const made = tries.find((t) => t.status === 200)!.json.claim
    assert.ok(tries.filter((t) => t.status === 409).every((t) => t.json.reason === 'claimed' && t.json.claim === made))
  }
  // The table refuses it too, whoever asks.
  const d = await deliver([{ billed: 12, received: 10 }])
  const id = await claimFor(d)
  await assert.rejects(db.owner.query(
    `insert into claims (store_id, number, delivery_id, vendor_id, line_id, type, item, unit, billed, received, found, quantity, unit_cost_cents, checked_seq)
     select store_id, 99999, delivery_id, vendor_id, line_id, type, item, unit, billed, received, found, 1, 1, 0 from claims where id = $1`, [id]), { code: '23505' })
  // Two different problems on one line, at once, still stay within what was billed.
  const both = await deliver([{ billed: 4, received: 1, damaged: 3 }])
  const pair = await Promise.all([post(manager, 'claims', claimBody(both, { quantity: 3 })), post(admin, 'claims', claimBody(both, { type: 'damaged', quantity: 3 }))])
  assert.deepEqual(pair.map((t) => t.status).sort(), [200, 409])
  assert.equal(pair.find((t) => t.status === 409)!.json.reason, 'over_billed')
  // Different claims made at once each get their own number.
  const many = await Promise.all([1, 2, 3, 4].map(() => deliver([{ billed: 12, received: 10 }])))
  const ids = await Promise.all(many.map((x) => claimFor(x)))
  assert.equal(new Set(await Promise.all(ids.map(async (x) => (await detail(x)).claim.number))).size, 4)
})

test('cancelling frees the problem, but a denied claim still counts and can only be reopened', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const d = await deliver([{ billed: 12, received: 10 }])
  const first = await claimFor(d)
  assert.equal((await step(first, 'cancel', { note: 'Wrong cost' })).status, 200)
  for (const action of ['approve', 'send', 'promise', 'deny', 'reopen', 'cancel']) {
    assert.equal((await step(first, action, { note: 'Try' })).status, 409, action)
  }
  const second = await claimFor(d, { unitCostCents: 500 })
  await steps(second, 'approve', 'send')
  const before = await totals()
  assert.equal((await step(second, 'deny')).json.reason, 'needs_reason')
  assert.equal((await step(second, 'deny', { note: 'Driver says all 12 were left' })).status, 200)
  assert.equal((await totals()).waitingCents, before.waitingCents - 1000)
  assert.equal((await post(manager, 'claims', claimBody(d))).json.reason, 'claimed')
  assert.ok(!(await manager.request('/api/credits/problems')).json.problems.some((p: any) => p.deliveryId === d.id))
  for (const action of ['approve', 'send', 'promise', 'deny', 'cancel']) {
    assert.equal((await step(second, action, { note: 'Try' })).json.reason, 'wrong_step', action)
  }
  assert.equal((await match(second, await creditOf(1000), 100)).json.reason, 'not_waiting')
  assert.equal((await step(second, 'reopen')).json.reason, 'needs_reason')
  assert.equal((await step(second, 'reopen', { note: 'Vendor found the pallet' })).status, 200)
  const seen = await detail(second)
  assert.equal(seen.claim.state, 'sent')
  assert.deepEqual(seen.history.map((h) => [h.kind, h.note]).slice(-2), [['denied', 'Driver says all 12 were left'], ['reopened', 'Vendor found the pallet']])
})

test('no step can be skipped, except that a sent claim may be paid without a promise', async () => {
  const at = async (...actions: string[]) => {
    const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
    await steps(id, ...actions)
    return id
  }
  const credit = await creditOf(100_000)
  for (const [path, allowed] of [
    [[], ['approve', 'cancel']], [['approve'], ['send', 'cancel']], [['approve', 'send'], ['promise', 'deny', 'cancel']],
    [['approve', 'send', 'promise'], ['deny', 'cancel']],
  ] as [string[], string[]][]) {
    const id = await at(...path)
    for (const action of ['approve', 'send', 'promise', 'deny', 'reopen', 'cancel', 'keep']) {
      if (allowed.includes(action)) continue
      const { status, json } = await step(id, action, { note: 'Try' })
      assert.deepEqual([status, json.reason], [409, action === 'keep' ? 'not_flagged' : 'wrong_step'], `${action} after ${path}`)
    }
    assert.equal((await match(id, credit, 980)).status, path.length < 2 ? 409 : 200, `match after ${path}`)
    if (path.length < 2) assert.equal((await step(id, 'cancel', { note: 'Done' })).status, 200)
  }
  // Nobody can simply say it was paid.
  const id = await at('approve', 'send')
  for (const action of ['paid', 'pay', 'partly_paid', '', null]) assert.equal((await step(id, action as string)).status, 400)
  assert.equal((await step(id, 'cancel')).json.reason, 'needs_reason')
  for (const note of ['', '   ', 'x'.repeat(301), 5]) assert.equal((await step(id, 'cancel', { note })).status, 400)
})

test('two people changing one claim at once leave one result', async () => {
  const manager = await signedIn(db.maple, 'manager'), admin = await signedIn(db.maple, 'admin')
  for (let round = 0; round < 4; round++) {
    const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
    const approvals = await Promise.all([manager, admin, manager].map((b) => step(id, 'approve', {}, b)))
    assert.deepEqual(approvals.map((r) => r.status).sort(), [200, 409, 409])
    const ends = await Promise.all([step(id, 'send', {}, manager), step(id, 'cancel', { note: 'Not worth it' }, admin)])
    const { claim, history } = await detail(id)
    // Cancelling works before or after sending. Sending never works after cancelling.
    assert.equal(ends[1].status, 200)
    assert.equal(claim.state, 'cancelled')
    assert.equal(history.length, 3 + (ends[0].status === 200 ? 1 : 0))
  }
})

// Late changes ---------------------------------------------------------------------------------

test('a correction, a late count or held work flags the claim and never changes its amount', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const late = {
    'a correction': (d: Awaited<ReturnType<typeof deliver>>) => correct(d, 11),
    'a correction to the billed number': (d: Awaited<ReturnType<typeof deliver>>) => correct(d, null, 11),
    'a count uploaded late': async (d: Awaited<ReturnType<typeof deliver>>) => {
      assert.deepEqual((await d.device.add(d.id, { kind: 'count', data: { lineId: d.line, received: 12, settles: false } })).json, { held: false })
    },
    'a problem uploaded late': async (d: Awaited<ReturnType<typeof deliver>>) => {
      await d.device.add(d.id, { kind: 'problem', data: { lineId: d.line, type: 'damaged', quantity: 3, note: null, expires: null, photoId: null, removed: false } })
    },
    'a held count accepted later': (d: Awaited<ReturnType<typeof deliver>>) =>
      held(d, 'team_member', { kind: 'count', data: { lineId: d.line, received: 12, settles: false } }),
    'a held correction accepted later': (d: Awaited<ReturnType<typeof deliver>>) =>
      held(d, 'admin', { kind: 'correction', data: { lineId: d.line, billed: null, received: 11, reason: 'Found one' } }),
  }
  async function held(d: { id: string }, role: Role, event: NewEvent) {
    const device = await uploader(db.maple, role)
    await db.owner.query(`update upload_passes set expires_at = now() - interval '1 minute' where token_hash = $1`, [hashToken(device.pass)])
    assert.deepEqual((await device.add(d.id, event)).json, { held: true })
    const [claim] = (await manager.request('/api/credits')).json.claims.filter((c: any) => c.deliveryId === d.id)
    assert.equal(claim.flagged, false, 'held work changes nothing until it is accepted')
    assert.equal((await manager.request('/api/deliveries/held', 'POST', { deliveryId: d.id, memberId: db.person(db.maple, role).id, accept: true })).status, 200)
  }

  for (const [name, change] of Object.entries(late)) {
    const d = await deliver([{ billed: 12, received: 10 }, { name: 'Rolls', billed: 5, received: 4 }])
    const id = await claimFor(d), other = await claimFor({ id: d.id, line: d.lines[1] }, { quantity: 1 })
    const before = await detail(id), sums = await totals()
    assert.equal(before.claim.flagged, false)
    await change(d)
    const after = await detail(id)
    assert.deepEqual(after.claim, { ...before.claim, flagged: true }, `${name}: only the flag changed`)
    assert.deepEqual(await totals(), sums, name)
    assert.equal(after.changes.length, 1, name)
    assert.ok(after.changes[0].text.length > 10 && after.changes[0].by)
    assert.equal((await manager.request('/api/credits')).json.claims.find((c: any) => c.id === id).flagged, true)
    assert.equal((await detail(other)).claim.flagged, false, `${name}: other items’ claims are left alone`)
    // Nothing moves until a person has looked.
    assert.equal((await step(id, 'approve')).json.reason, 'flagged', name)
    assert.equal((await step(id, 'keep', { seen: after.changes[0].id })).json.reason, 'needs_reason')
    assert.equal((await step(id, 'keep', { note: 'Still short' })).json.reason, 'changed_again', 'what was seen has to be named')
    assert.equal((await step(id, 'keep', { note: 'Still short', seen: after.changes[0].id })).status, 200)
    const kept = await detail(id)
    assert.deepEqual([kept.claim.flagged, kept.claim.amountCents, kept.history.at(-1)!.kind], [false, 980, 'kept'])
    await steps(id, 'approve')
  }
})

test('a flagged approved claim can’t be sent, and a newer change needs another look', async () => {
  const d = await deliver([{ billed: 12, received: 10 }])
  const id = await claimFor(d)
  await steps(id, 'approve')
  await correct(d, 11)
  assert.equal((await step(id, 'send')).json.reason, 'flagged')
  const seen = (await detail(id)).changes.at(-1)!.id
  await correct(d, 9)
  assert.equal((await step(id, 'keep', { note: 'Fine', seen })).json.reason, 'changed_again')
  assert.equal((await detail(id)).changes.length, 2)
  assert.equal((await step(id, 'cancel', { note: 'Start again with 3' })).status, 200)
  const again = await claimFor(d, { quantity: 3 })
  assert.deepEqual([(await detail(again)).claim.received, (await detail(again)).claim.flagged], [9, false])
})

test('something that agrees with the delivery, or concerns another item, doesn’t flag the claim', async () => {
  const d = await deliver([{ billed: 12, received: 10, damaged: 1 }, { name: 'Rolls', billed: 5, received: 5 }])
  const id = await claimFor(d)
  await d.device.add(d.id, { kind: 'count', data: { lineId: d.line, received: 10, settles: false } })
  await d.device.add(d.id, { kind: 'problem', data: { lineId: d.line, type: 'damaged', quantity: 1, note: 'Torn', expires: null, photoId: null, removed: false } })
  await d.device.add(d.id, { kind: 'count', data: { lineId: d.lines[1], received: 1, settles: false } })
  await d.device.add(d.id, { kind: 'driver', data: { answer: 'agreed' } })
  await correct(d, 10)
  assert.equal((await detail(id)).claim.flagged, false)
})

test('approving at the same moment as a correction never slips past the flag', async () => {
  const boss = await uploader(db.maple, 'manager')
  for (let round = 0; round < 8; round++) {
    const d = await deliver([{ billed: 12, received: 10 }])
    const id = await claimFor(d)
    const [, approved] = await Promise.all([
      boss.add(d.id, { kind: 'correction', data: { lineId: d.line, billed: null, received: 12, reason: 'Found them' } }), step(id, 'approve'),
    ])
    const { claim } = await detail(id)
    // Either order is fine. What matters is that the claim is flagged and can't be sent.
    assert.deepEqual([claim.flagged, claim.state], [true, approved.status === 200 ? 'approved' : 'draft'])
    assert.equal((await step(id, 'send')).status, 409)
  }
})

test('a flagged claim with money matched can be kept or closed, but not cancelled', async () => {
  const d = await deliver([{ billed: 12, received: 10 }])
  const before = await totals()
  const id = await claimFor(d)
  await steps(id, 'approve', 'send')
  const paid = await match(id, await creditOf(980), 400)
  await correct(d, 11)
  assert.equal((await step(id, 'cancel', { note: 'Counted wrong' })).json.reason, 'has_money')
  assert.equal((await step(id, 'deny')).json.reason, 'needs_reason')
  const kept = await step(id, 'keep', { note: 'Vendor agreed to both', seen: (await detail(id)).changes[0].id })
  assert.equal(kept.status, 200)
  assert.equal((await detail(id)).claim.state, 'partly_paid')
  await correct(d, 12)
  assert.equal((await step(id, 'cancel', { note: 'Counted wrong' })).json.reason, 'has_money')
  assert.equal((await step(id, 'deny', { note: 'Only one was missing' })).status, 200)
  const { claim, history } = await detail(id)
  assert.deepEqual([claim.state, claim.matchedCents, claim.leftCents], ['denied', 400, 580])
  assert.deepEqual([history.at(-1)!.kind, history.at(-1)!.amountCents, history.at(-1)!.note], ['denied', 580, 'Only one was missing'])
  assert.deepEqual(await totals(), { ...before, recoveredCents: before.recoveredCents + 400, claimedCents: before.claimedCents + 980 }, 'the payment is kept and nothing is open')
  // Reopening keeps the payment too.
  assert.equal((await step(id, 'reopen', { note: 'Vendor changed their mind' })).status, 200)
  assert.deepEqual([(await detail(id)).claim.state, (await totals()).waitingCents], ['partly_paid', before.waitingCents + 580])
  // Taking the match back makes cancelling possible again.
  assert.equal((await post(await signedIn(db.maple, 'accounting'), `matches/${paid.id}/undo`, { note: 'Wrong claim' })).status, 200)
  assert.equal((await step(id, 'cancel', { note: 'Counted wrong' })).status, 200)
  assert.deepEqual(await totals(), before)
})

test('damage found after finishing is claimed from an accepted report, within what was billed', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const d = await deliver([{ billed: 6, received: 4 }, { name: 'Rolls', billed: 3, received: 3 }])
  await claimFor(d)
  const report = async (lineId: string | null) => {
    const photo = photoEntry(d.id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 7)]))
    await d.device.send(photo)
    const id = randomUUID()
    await d.device.send({ id, deliveryId: d.id, type: 'event', content: Buffer.from(JSON.stringify({ kind: 'report', data: { lineId, note: 'Crushed inside the case', photoId: photo.id } })) })
    return { id, photo: photo.id }
  }
  const decide = async (reportId: string, accept: boolean) =>
    assert.equal((await manager.request('/api/deliveries/report', 'POST', { deliveryId: d.id, reportId, accept })).status, 200)
  const offered = async () => (await manager.request('/api/credits/problems')).json.reports.filter((r: any) => r.deliveryId === d.id)
  const claim = (reportId: string, more: ClaimBody = {}) => post(manager, 'claims', claimBody(d, { type: 'damaged', quantity: 3, reportId, lineId: null, ...more }))

  const one = await report(d.line)
  assert.equal((await claim(one.id)).json.reason, 'report_not_accepted')
  await decide(one.id, true)
  assert.deepEqual((await offered()).map((r: any) => [r.id, r.lineId, r.claims]), [[one.id, d.line, 0]])
  assert.equal((await claim(one.id, { type: 'short' })).json.reason, 'correct_the_count', 'missing items go through the count')
  assert.equal((await claim(one.id, { lineId: d.lines[1] })).json.reason, 'other_item')
  assert.equal((await claim(one.id, { quantity: 5 })).json.reason, 'over_billed', '2 of the 6 are already claimed')
  const made = await claim(one.id)
  assert.equal(made.status, 200)
  assert.equal((await claim(one.id, { quantity: 1, type: 'wrong' })).json.reason, 'claimed')
  assert.deepEqual(await offered(), [])
  const seen = await detail(made.json.claim)
  assert.equal(seen.source.report?.note, 'Crushed inside the case')
  assert.deepEqual(seen.source.photos, [{ id: one.photo, of: 'report', saved: true }])

  // About the whole delivery: the manager picks the item first, and may pick several.
  const all = await report(null)
  await decide(all.id, true)
  assert.equal((await claim(all.id, { quantity: 1 })).json.reason, 'pick_item')
  assert.equal((await claim(all.id, { quantity: 2, lineId: d.line })).json.reason, 'over_billed', '5 of the 6 are already claimed')
  assert.equal((await claim(all.id, { quantity: 1, lineId: d.line })).status, 200)
  assert.equal((await claim(all.id, { quantity: 4, lineId: d.lines[1] })).json.reason, 'too_many')
  assert.equal((await claim(all.id, { quantity: 3, lineId: d.lines[1] })).status, 200)
  assert.deepEqual((await offered()).map((r: any) => [r.id, r.claims]), [[all.id, 2]])

  const dismissed = await report(d.lines[1])
  await decide(dismissed.id, false)
  assert.equal((await claim(dismissed.id)).json.reason, 'report_not_accepted')
})

// Credits ------------------------------------------------------------------------------------------

test('a credit is never used for more than its amount, nor a claim paid more than it is owed', async () => {
  const claims = []
  for (let i = 0; i < 3; i++) {
    const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
    await steps(id, 'approve', 'send')
    claims.push(id)
  }
  const credit = await creditOf(1500, { kind: 'lower_bill', number: 'Bill 88' })
  assert.equal((await match(claims[0], credit, 981)).json.reason, 'over_claim')
  assert.equal((await match(claims[0], credit, 300)).status, 200)
  assert.deepEqual([(await detail(claims[0])).claim.state, (await detail(claims[0])).claim.leftCents], ['partly_paid', 680])
  assert.equal((await match(claims[0], credit, 681)).json.reason, 'over_claim')
  assert.equal((await match(claims[0], credit, 680)).status, 200)
  assert.equal((await match(claims[0], credit, 1)).json.reason, 'not_waiting', 'it is already paid')
  assert.equal((await match(claims[1], credit, 521)).json.reason, 'over_credit')
  for (const amount of [0, -5, 1.5, '20', null]) assert.equal((await match(claims[1], credit, amount as number)).status, 400)
  // Two people using the last $5.20 at the same moment.
  const both = await Promise.all([match(claims[1], credit, 520), match(claims[2], credit, 520, await signedIn(db.maple, 'manager'))])
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
  const seen = (await (await signedIn(db.maple, 'accounting')).request(`/api/credits/vendor-credits/${credit}`)).json
  assert.deepEqual([seen.credit.matchedCents, seen.credit.leftCents], [1500, 0])
  assert.deepEqual(seen.history.map((h: any) => h.kind), ['credit_recorded', 'matched', 'matched', 'matched'])
  await assert.rejects(db.owner.query('update vendor_credits set matched_cents = amount_cents + 1 where id = $1', [credit]), { code: '23514' })
  await assert.rejects(db.owner.query('update claims set matched_cents = amount_cents + 1 where id = $1', [claims[1]]), { code: '23514' })
})

test('many matches and undos at once keep the credit, the claims and the history in step', async () => {
  const claims: string[] = []
  for (let i = 0; i < 3; i++) {
    const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
    await steps(id, 'approve', 'send')
    claims.push(id)
  }
  const credits = [await creditOf(700), await creditOf(900)]
  const people = [await signedIn(db.maple, 'accounting'), await signedIn(db.maple, 'manager'), await signedIn(db.maple, 'admin')]
  const results = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
    const made = await match(claims[i % 3], credits[i % 2], 100 + i * 7, people[i % 3])
    if (made.status !== 200 || i % 4) return [made.status]
    return [200, (await post(people[(i + 1) % 3], `matches/${made.id}/undo`, { note: 'Try again' })).status]
  }))
  assert.ok(results.flat().every((s) => s === 200 || s === 409), 'nobody gets stuck or sees an error')
  assert.ok(results.some((r) => r.length === 2))
  for (const [table, column, ids] of [['claims', 'claim_id', claims], ['vendor_credits', 'credit_id', credits]] as const) {
    const { rows } = await db.owner.query(
      `select t.matched_cents::int as saved, (select coalesce(sum(case kind when 'matched' then amount_cents else -amount_cents end), 0)::int
         from claim_history h where h.${column} = t.id and kind in ('matched', 'unmatched')) as history, t.amount_cents::int as most
       from ${table} t where t.id = any($1)`, [ids])
    for (const row of rows) {
      assert.equal(row.saved, row.history)
      assert.ok(row.saved <= row.most)
    }
  }
})

test('a wrong match is undone with a reason, once, and both entries stay', async () => {
  const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await steps(id, 'approve', 'send', 'promise')
  const credit = await creditOf(980), accounting = await signedIn(db.maple, 'accounting')
  const before = await totals()
  const made = await match(id, credit, 980)
  assert.equal((await match(id, credit, 980, accounting, made.id)).status, 200, 'the same request again counts once')
  assert.equal((await match(id, credit, 100, accounting, made.id)).json.reason, 'id_used')
  assert.equal((await detail(id)).claim.matchedCents, 980)
  assert.equal((await post(accounting, `matches/${made.id}/undo`)).status, 400)
  const undos = await Promise.all([1, 2, 3].map(() => post(accounting, `matches/${made.id}/undo`, { note: 'Wrong claim' })))
  assert.deepEqual(undos.map((u) => u.status).sort(), [200, 409, 409])
  const { claim, history } = await detail(id)
  assert.deepEqual([claim.state, claim.matchedCents], ['promised', 0])
  assert.deepEqual(history.slice(-2).map((h) => [h.kind, h.amountCents, h.note, h.undone]), [['matched', 980, null, true], ['unmatched', 980, 'Wrong claim', false]])
  assert.deepEqual(await totals(), before)
})

test('a credit is voided with a reason only once nothing is matched to it', async () => {
  const accounting = await signedIn(db.maple, 'accounting')
  const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await steps(id, 'approve', 'send')
  const credit = await creditOf(980, { number: 'VOID-1' })
  const made = await match(id, credit, 100)
  assert.equal((await post(accounting, `vendor-credits/${credit}/void`, { note: 'Typed wrong' })).json.reason, 'in_use')
  await post(accounting, `matches/${made.id}/undo`, { note: 'Wrong credit' })
  assert.equal((await post(accounting, `vendor-credits/${credit}/void`)).status, 400)
  // Matching and voiding at the same moment never leaves money on a voided credit.
  const [matched, voided] = await Promise.all([match(id, credit, 100), post(accounting, `vendor-credits/${credit}/void`, { note: 'Typed wrong' })])
  assert.deepEqual([matched.status, voided.status].sort(), [200, 409])
  if (voided.status !== 200) {
    await post(accounting, `matches/${matched.id}/undo`, { note: 'Wrong credit' })
    assert.equal((await post(accounting, `vendor-credits/${credit}/void`, { note: 'Typed wrong' })).status, 200)
  }
  assert.equal((await match(id, credit, 100)).json.reason, 'voided')
  assert.equal((await post(accounting, `vendor-credits/${credit}/void`, { note: 'Again' })).json.reason, 'voided')
  const { json } = await accounting.request(`/api/credits/vendor-credits/${credit}`)
  assert.equal(json.credit.voided, true)
  const ends = json.history.filter((h: any) => h.kind.startsWith('credit_')).map((h: any) => [h.kind, h.note])
  assert.deepEqual(ends, [['credit_recorded', null], ['credit_voided', 'Typed wrong']])
  // Its number can be used again, correctly this time.
  await creditOf(890, { number: 'VOID-1' })
})

test('the same credit number is refused, and a look-alike without a number gives a warning', async () => {
  const accounting = await signedIn(db.maple, 'accounting'), manager = await signedIn(db.maple, 'manager')
  await deliver([{ billed: 1, received: 1 }], { vendor: 'Oak Dairy' })
  const vendor = await vendorId(), dairy = await vendorId('Oak Dairy')
  const record = (body: object, browser = accounting) => post(browser, 'vendor-credits', body)
  const first = await creditOf(1200, { number: 'CM 104' })
  for (const number of ['CM 104', 'cm104', '#CM104', ' CM 104 ', 'ＣＭ104']) {
    const { status, json } = await record(creditBody(vendor, 5, { number, confirmed: true }))
    assert.deepEqual([status, json.reason, json.credit], [409, 'duplicate', first], number)
  }
  assert.equal((await record(creditBody(dairy, 1200, { number: 'CM 104' }))).status, 200, 'another vendor may use that number')
  assert.equal((await record(creditBody(vendor, 1200, { number: 'CM 105' }))).status, 200)
  const pair = await Promise.all([accounting, manager, accounting, manager].map((b) => record(creditBody(vendor, 700, { number: 'CM 200' }), b)))
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409, 409, 409])

  const dated = '2025-06-15'
  const plain = creditBody(vendor, 3300, { dated })
  assert.equal((await record(plain)).status, 200)
  assert.equal((await record(plain)).status, 200, 'the same request again counts once')
  assert.equal((await record({ ...plain, amountCents: 1 })).json.reason, 'id_used')
  const twin = creditBody(vendor, 3300, { dated })
  assert.equal((await record(twin)).json.reason, 'similar')
  assert.equal((await record({ ...twin, number: 'CM 300' })).json.reason, 'similar', 'the first may be the same credit without its number')
  for (const different of [{ dated: '2025-06-16' }, { amountCents: 3301 }, { vendorId: dairy }]) {
    assert.equal((await record({ ...twin, id: randomUUID(), ...different })).status, 200)
  }
  assert.equal((await record({ ...twin, confirmed: true })).status, 200, 'a person can say it is a different one')
  const count = await db.owner.query('select 1 from vendor_credits where vendor_id = $1 and dated = $2 and amount_cents = 3300', [vendor, dated])
  assert.equal(count.rowCount, 2)
  for (const bad of [{ dated: '2026-02-30' }, { dated: 'soon' }, { kind: 'gift' }, { number: '---' }, { number: '' }, { amountCents: 9.8 }, { amountCents: 0 }, { vendorId: 'x' }]) {
    assert.equal((await record({ ...creditBody(vendor, 100), ...bad })).status, 400, JSON.stringify(bad))
  }
})

test('one vendor’s credit can’t pay another vendor’s claim', async () => {
  await deliver([{ billed: 1, received: 1 }], { vendor: 'Metro Dry Goods' })
  const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await steps(id, 'approve', 'send')
  assert.equal((await match(id, await creditOf(980, {}, await vendorId('Metro Dry Goods')), 980)).json.reason, 'other_vendor')
})

// Proof and history ------------------------------------------------------------------------------------

test('a claim opens its delivery, counts and photos', async () => {
  const device = await uploader()
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 7)])
  const id = randomUUID(), line = randomUUID(), page = photoEntry(id, jpeg), damage = photoEntry(id, jpeg)
  for (const event of [
    { kind: 'start', data: { vendorId: randomUUID(), vendor: VENDOR } }, { kind: 'page', data: { photoId: page.id, replaces: null } },
    { kind: 'line', data: { lineId: line, name: 'Dinner Rolls', billed: 6, unit: 'case' } }, { kind: 'count', data: { lineId: line, received: 6, settles: false } },
    { kind: 'problem', data: { lineId: line, type: 'damaged', quantity: 1, note: 'Torn', expires: null, photoId: damage.id, removed: false } },
    { kind: 'driver', data: { answer: 'agreed' } }, { kind: 'finish', data: {} },
  ] as NewEvent[]) assert.equal((await device.add(id, event)).status, 200)
  await device.send(page)
  const claim = await claimFor({ id, line }, { type: 'damaged', quantity: 1 })
  const accounting = await signedIn(db.maple, 'accounting')
  const { source } = await detail(claim, accounting)
  const leo = db.person(db.maple, 'team_member').name
  assert.deepEqual([source.deliveryId, source.billed, source.received, source.finishedBy, source.driver], [id, 6, 6, leo, 'agreed'])
  assert.deepEqual(source.counts.map((c) => [c.by, c.received]), [[leo, 6]])
  assert.deepEqual(source.photos, [{ id: damage.id, of: 'problem', saved: false }, { id: page.id, of: 'invoice', saved: true }])
  await device.send(damage)
  for (const { id: photo, saved } of (await detail(claim)).source.photos) {
    assert.equal(saved, true)
    assert.equal((await accounting.request(`/api/photos/${photo}`)).status, 200)
  }
  assert.equal((await accounting.request(`/api/deliveries/${source.deliveryId}`)).status, 200)
})

test('claims, credits and history can’t be edited or deleted, not even by the database’s owner', async () => {
  const id = await claimFor(await deliver([{ billed: 12, received: 10 }]))
  await creditOf(50)
  for (const sql of [
    `update claims set unit_cost_cents = 1 where id = '${id}'`, `update claims set quantity = 1 where id = '${id}'`, 'delete from claims',
    'update vendor_credits set amount_cents = amount_cents + 1', 'delete from vendor_credits',
    `update claim_history set note = 'x'`, 'update claim_history set at = now()', 'delete from claim_history',
  ]) await assert.rejects(db.owner.query(sql), /cannot be changed/, sql)
  await as(await signedIn(db.maple, 'admin'))
  for (const table of ['claims', 'vendor_credits', 'claim_history']) {
    for (const sql of [`delete from ${table}`, `update ${table} set store_id = store_id`, `insert into ${table} default values`]) {
      await assert.rejects(app.query(sql), { code: '42501' }, sql)
    }
  }
  for (const sql of [
    `select add_claim_history('approved', '${id}', null, null, null)`, `select * from delivery_lines('${id}')`,
  ]) await assert.rejects(app.query(sql), { code: '42501' }, sql)
})

// Who sees and does what -----------------------------------------------------------------------------------

/** Every Credits route, and every database function behind them, aimed at real records. */
async function everything(store: string) {
  const manager = await signedIn(store, 'manager')
  const d = await deliver([{ billed: 12, received: 10 }], { store }), fresh = await deliver([{ billed: 12, received: 10 }], { store })
  const claim = await claimFor(d, {}, manager)
  const vendor = await vendorId(VENDOR, store)
  for (const action of ['approve', 'send']) assert.equal((await step(claim, action, {}, manager)).status, 200)
  const credit = (await post(manager, 'vendor-credits', creditBody(vendor, 980))).json.credit as string
  const made = await match(claim, credit, 100, manager)
  assert.equal(made.status, 200)
  const draft = await claimFor(await deliver([{ billed: 12, received: 10 }], { store }), {}, manager)
  const spare = (await post(manager, 'vendor-credits', creditBody(vendor, 5))).json.credit as string
  type Call = { url: string; body?: object }
  return {
    ids: { claim, credit },
    look: [{ url: '' }, { url: `/claims/${claim}` }, { url: `/vendor-credits/${credit}` }] as Call[],
    manage: [
      { url: '/problems' }, { url: `/problems/${fresh.id}` }, { url: '/claims', body: claimBody(fresh) }, { url: `/claims/${draft}/step`, body: { action: 'approve' } },
      { url: `/claims/${claim}/step`, body: { action: 'promise' } }, { url: `/claims/${claim}/step`, body: { action: 'deny', note: 'No' } },
      { url: `/claims/${claim}/step`, body: { action: 'reopen', note: 'Yes' } }, { url: `/claims/${draft}/step`, body: { action: 'cancel', note: 'No' } },
    ] as Call[],
    money: [
      { url: '/matches', body: { id: randomUUID(), claimId: claim, creditId: credit, amountCents: 100 } },
      { url: `/matches/${made.id}/undo`, body: { note: 'Wrong' } },
      { url: '/vendor-credits', body: creditBody(vendor, 40) }, { url: `/vendor-credits/${spare}/void`, body: { note: 'Wrong' } },
    ] as Call[],
    manageSql: [
      ['select outcome from create_claim($1, $2, $3, null, 1, 100)', [fresh.id, fresh.line, 'short']],
      ...['approve', 'cancel', 'send', 'promise', 'deny', 'reopen', 'keep'].map((a) => [`select change_claim($1, $2, 'x', null) as outcome`, [draft, a]]),
    ] as [string, unknown[]][],
    moneySql: [
      ['select match_credit(gen_random_uuid(), $1, $2, 1) as outcome', [claim, credit]], [`select undo_match($1, 'x') as outcome`, [made.id]],
      [`select void_vendor_credit($1, 'x') as outcome`, [spare]],
      [`select outcome from record_vendor_credit(gen_random_uuid(), $1, 'credit', null, '2024-01-01', 7, true)`, [vendor]],
    ] as [string, unknown[]][],
    problemDelivery: fresh.id,
  }
}
const call = (browser: DirectBrowser, { url, body }: { url: string; body?: object }) => browser.request(`/api/credits${url}`, body ? 'POST' : 'GET', body)
const snapshot = async () => JSON.stringify((await db.owner.query(
  `select (select jsonb_agg(c order by id) from claims c) as claims, (select jsonb_agg(v order by id) from vendor_credits v) as credits,
          (select count(*) from claim_history) as history`)).rows)

test('team members, and anyone using a PIN, get no claims, costs or amounts on any route', async () => {
  for (const store of [db.maple, db.harbor]) {
    const all = await everything(store)
    const before = await snapshot()
    for (const role of roles) {
      for (const kind of kinds) {
        if (kind === 'personal' && role !== 'team_member') continue
        const who = `${role} with ${kind}`
        const browser = await signedIn(store, role, kind)
        for (const request of [...all.look, ...all.manage, ...all.money]) {
          const { status, json } = await call(browser, request)
          assert.equal(status, 403, `${who} on ${request.url}`)
          assert.deepEqual(Object.keys(json), ['message'], 'nothing but a plain message')
          assert.doesNotMatch(json.message, /\d/)
        }
        // Straight to the database, past the web server.
        await as(browser)
        for (const table of ['claims', 'vendor_credits', 'claim_history']) assert.equal((await app.query(`select 1 from ${table}`)).rowCount, 0, who)
        assert.equal((await app.query('select * from claimable_problems($1)', [all.problemDelivery])).rowCount, 0)
        assert.equal((await app.query('select * from claim_changes($1)', [all.ids.claim])).rowCount, 0)
        assert.equal((await app.query('select * from late_changes($1)', [all.problemDelivery])).rowCount, 0)
        for (const [sql, values] of [...all.manageSql, ...all.moneySql]) {
          assert.equal((await app.query(sql, values)).rows[0].outcome, 'refused', `${who}: ${sql}`)
        }
        // The rest of the app doesn't give it away either.
        for (const url of ['/api/deliveries', `/api/deliveries/${all.problemDelivery}`]) {
          assert.doesNotMatch((await browser.request(url)).text, /claim|cents/i, `${who} on ${url}`)
        }
      }
    }
    const visitor = new DirectBrowser(web.site)
    for (const request of [...all.look, ...all.manage, ...all.money]) assert.equal((await call(visitor, request)).status, 401)
    assert.equal(await snapshot(), before, 'nothing was changed by any of them')
  }
})

test('accounting sees claims and matches credits, but can’t create, approve or decide claims', async () => {
  const all = await everything(db.maple)
  const accounting = await signedIn(db.maple, 'accounting')
  for (const request of all.look) assert.equal((await call(accounting, request)).status, 200, request.url)
  assert.match((await accounting.request('/api/credits')).text, /"amountCents":980/)
  const before = await snapshot()
  for (const request of all.manage) assert.equal((await call(accounting, request)).status, 403, request.url)
  await as(accounting)
  for (const [sql, values] of all.manageSql) assert.equal((await app.query(sql, values)).rows[0].outcome, 'refused', sql)
  assert.equal((await app.query('select * from claimable_problems($1)', [all.problemDelivery])).rowCount, 0)
  assert.equal(await snapshot(), before)
  for (const request of all.money) assert.equal((await call(accounting, request)).status, 200, request.url)
})

test('admins and managers can do everything with their own login', async () => {
  for (const role of ['admin', 'manager'] as const) {
    const all = await everything(db.maple)
    const browser = await signedIn(db.maple, role)
    for (const request of [...all.look, ...all.manage, ...all.money]) {
      assert.equal((await call(browser, request)).status, 200, `${role} on ${request.url} ${JSON.stringify(request.body)}`)
    }
  }
})

test('one store can never see or change another store’s claims', async () => {
  for (const [mine, theirs] of [[db.maple, db.harbor], [db.harbor, db.maple]]) {
    const all = await everything(theirs), own = await everything(mine)
    const before = await snapshot()
    for (const role of ['admin', 'manager', 'accounting'] as const) {
      const browser = await signedIn(mine, role)
      for (const request of [...all.look.slice(1), ...all.manage.slice(1), ...all.money]) {
        const { status, text } = await call(browser, request)
        assert.equal(status, role === 'accounting' && all.manage.includes(request) ? 403 : 404, `${role} on ${request.url}`)
        assert.doesNotMatch(text, /980|490|Valley/)
      }
      // Mixing one store's claim with the other's credit fails both ways.
      for (const [claimId, creditId] of [[own.ids.claim, all.ids.credit], [all.ids.claim, own.ids.credit]]) {
        assert.equal((await match(claimId, creditId, 1, browser)).status, 404)
      }
      const list = (await browser.request('/api/credits')).json
      assert.ok(list.claims.some((c: any) => c.id === own.ids.claim))
      assert.ok(!list.claims.some((c: any) => c.id === all.ids.claim) && !list.credits.some((c: any) => c.id === all.ids.credit))

      await as(browser)
      const store = (await app.query('select my_store_id() as id')).rows[0].id
      for (const table of ['claims', 'vendor_credits', 'claim_history']) {
        const { rows } = await app.query(`select store_id from ${table}`)
        assert.ok(rows.length > 0 && rows.every((r) => r.store_id === store), table)
      }
      assert.equal((await app.query('select * from claimable_problems($1)', [all.problemDelivery])).rowCount, 0)
      assert.equal((await app.query('select * from claim_changes($1)', [all.ids.claim])).rowCount, 0)
      for (const [sql, values] of [...all.manageSql, ...all.moneySql]) {
        assert.match((await app.query(sql, values)).rows[0].outcome, /^(refused|missing|missing_vendor)$/, sql)
      }
    }
    assert.equal(await snapshot(), before)
  }
})

test('other websites can’t send Credits requests, and answers are never stored by the browser', async () => {
  const all = await everything(db.maple), manager = await signedIn(db.maple, 'manager')
  const before = await snapshot()
  for (const { url, body } of [...all.manage, ...all.money]) {
    if (body) assert.equal((await manager.request(`/api/credits${url}`, 'POST', body, { Origin: 'https://elsewhere.example' })).status, 403, url)
  }
  assert.equal(await snapshot(), before)
  const response = await fetch(`${web.site}/api/credits`, { headers: { Cookie: manager.cookieHeader() } })
  assert.equal(response.headers.get('cache-control'), 'no-store')
})
