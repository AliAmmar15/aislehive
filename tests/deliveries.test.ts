import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { buildDelivery, type Delivery, type DeliveryEvent, moneyInName, moneyInNote } from '../lib/deliveries.ts'
import type { DeliveryRecord } from '../lib/delivery-types.ts'
import { newPhotoKey } from '../lib/photo-keys.ts'
import { hashToken } from '../lib/secrets.ts'
import { sampleLines, sampleVendor } from '../samples/invoice-20-lines.ts'
import type { Role } from '../scripts/database.ts'
import { DirectBrowser, eventEntry, photoEntry, Uploader } from './direct-browser.ts'
import { madeUpDatabase, startWeb } from './setup.ts'

let db: Awaited<ReturnType<typeof madeUpDatabase>>
let web: Awaited<ReturnType<typeof startWeb>>
before(async () => {
  db = await madeUpDatabase()
  web = await startWeb(db.appUrl)
})
after(async () => {
  await web?.stop()
  await db?.stop()
})

const jpeg = (size = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size, 7)])
type Kind = 'personal' | 'pin'

async function signedIn(store: string, role: Role, kind: Kind = 'personal') {
  const browser = new DirectBrowser(web.site, kind === 'pin' ? db.deviceTokens[store] : undefined)
  assert.equal((await browser[kind === 'pin' ? 'pin' : 'password'](db.person(store, role))).status, 200)
  return browser
}
async function receiver(store = db.maple, role: Role = 'team_member', kind: Kind = 'pin') {
  const device = new Uploader(await signedIn(store, role, kind))
  assert.equal(await device.getPass(), 200)
  return device
}
const read = async (browser: DirectBrowser, id: string) => {
  const { status, json } = await browser.request(`/api/deliveries/${id}`)
  assert.equal(status, 200)
  return { record: json as DeliveryRecord, delivery: buildDelivery(json.events)! as Delivery }
}
async function startDelivery(device: Uploader, vendor = sampleVendor) {
  const id = randomUUID(), lineId = randomUUID(), photo = photoEntry(id, jpeg())
  for (const entry of [
    eventEntry(id, { kind: 'start', data: { vendorId: randomUUID(), vendor } }),
    eventEntry(id, { kind: 'page', data: { photoId: photo.id, replaces: null } }),
    eventEntry(id, { kind: 'line', data: { lineId, name: 'Country White Bread', billed: 12, unit: 'case' } }),
    photo,
  ]) assert.equal((await device.send(entry)).status, 200)
  return { id, lineId, photoId: photo.id }
}

test('a 20-line delivery goes from start to finish, keeping billed and received apart', async () => {
  const device = await receiver()
  const id = randomUUID(), photo = photoEntry(id, jpeg())
  const ids = sampleLines.map(() => randomUUID())
  await device.add(id, { kind: 'start', data: { vendorId: randomUUID(), vendor: sampleVendor } })
  await device.add(id, { kind: 'page', data: { photoId: photo.id, replaces: null } })
  for (const [i, [name, billed, unit]] of sampleLines.entries()) {
    assert.equal((await device.add(id, { kind: 'line', data: { lineId: ids[i], name, billed, unit } })).status, 200)
  }
  const { delivery: before } = await read(device.browser, id)
  assert.ok(before.lines.every((l) => l.received === null), 'nothing is counted for you')
  for (const [i, [, billed]] of sampleLines.entries()) {
    await device.add(id, { kind: 'count', data: { lineId: ids[i], received: i === 0 ? billed - 2 : i === 4 ? billed + 1 : billed, settles: false } })
  }
  await device.add(id, { kind: 'problem', data: { lineId: ids[1], type: 'damaged', quantity: 1, note: 'Torn bags', expires: '2027-01-09', photoId: null, removed: false } })
  await device.add(id, { kind: 'driver', data: { answer: 'agreed' } })
  await device.add(id, { kind: 'finish', data: {} })
  await device.send(photo)

  const { delivery, record } = await read(device.browser, id)
  assert.equal(delivery.lines.length, 20)
  assert.deepEqual([delivery.lines[0].billed, delivery.lines[0].received], [12, 10])
  assert.deepEqual(delivery.lines.flatMap((l) => l.problems.map((p) => [p.type, p.quantity])), [['short', 2], ['damaged', 1], ['extra', 1]])
  assert.equal(delivery.driver, 'agreed')
  assert.ok(delivery.finishedAt)
  assert.deepEqual(record.savedPhotos, [photo.id])
  // Nothing became stock.
  assert.equal((await db.owner.query('select 1 from items')).rowCount, 6)
})

test('invoice and problem photos open only with an office role’s own login', async () => {
  for (const store of [db.maple, db.harbor]) {
    const device = await receiver(store)
    const { id, photoId, lineId } = await startDelivery(device)
    const damage = photoEntry(id, jpeg())
    await device.send(damage)
    await device.add(id, { kind: 'problem', data: { lineId, type: 'damaged', quantity: 1, note: null, expires: null, photoId: damage.id, removed: false } })
    for (const role of ['admin', 'manager', 'accounting', 'team_member'] as const) {
      for (const kind of ['personal', 'pin'] as const) {
        const browser = await signedIn(store, role, kind)
        for (const photo of [photoId, damage.id]) {
          const { status, text } = await browser.request(`/api/photos/${photo}`)
          assert.equal(status, kind === 'personal' && role !== 'team_member' ? 200 : 404, `${role} with ${kind}`)
          if (status !== 200) assert.ok(text.length < 200)
        }
        assert.equal((await browser.request(`/api/deliveries/${id}`)).status, 200)
      }
    }
    const other = await signedIn(store === db.maple ? db.harbor : db.maple, 'admin')
    assert.equal((await other.request(`/api/photos/${photoId}`)).status, 404)
    assert.equal((await new DirectBrowser(web.site).request(`/api/photos/${photoId}`)).status, 401)
  }
})

test('the database itself keeps photos and deliveries apart', async () => {
  const device = await receiver()
  const { id, photoId } = await startDelivery(device)
  const app = new pg.Client(db.appUrl)
  await app.connect()
  const as = async (browser: DirectBrowser) =>
    app.query(`select set_config('app.session', $1, false)`, [hashToken(browser.cookies.get('aislehive_session')!)])
  const count = async (table: string, column: string, value: string) =>
    (await app.query(`select 1 from ${table} where ${column} = $1`, [value])).rowCount
  await as(device.browser)
  assert.equal(await count('delivery_photo_files', 'photo_id', photoId), 0)
  assert.equal(await count('deliveries', 'id', id), 1)
  await as(await signedIn(db.maple, 'manager', 'pin'))
  assert.equal(await count('delivery_photo_files', 'photo_id', photoId), 0)
  await as(await signedIn(db.maple, 'manager'))
  assert.equal(await count('delivery_photo_files', 'photo_id', photoId), 1)
  await as(await signedIn(db.harbor, 'admin'))
  for (const [table, column] of [['deliveries', 'id'], ['delivery_events', 'delivery_id'], ['delivery_photos', 'delivery_id']]) {
    assert.equal(await count(table, column, id), 0, table)
  }
  assert.equal(await count('delivery_photo_files', 'photo_id', photoId), 0)
  assert.equal((await app.query(`select 1 from vendors where name = $1 and store_id <> my_store_id()`, [sampleVendor])).rowCount, 0)
  for (const change of [`update delivery_events set data = '{}'`, 'delete from delivery_events', 'select * from upload_passes']) {
    await assert.rejects(app.query(change), { code: '42501' })
  }
  await app.end()
  await assert.rejects(db.owner.query(`update delivery_events set data = '{}' where delivery_id = $1`, [id]), /cannot be changed/)
  await assert.rejects(db.owner.query('delete from delivery_events where delivery_id = $1', [id]), /cannot be changed/)
  // Photos are stored locked, so a copied database doesn't show an invoice.
  const { rows } = await db.owner.query('select sealed from delivery_photo_files where photo_id = $1', [photoId])
  assert.notDeepEqual([...rows[0].sealed.subarray(0, 3)], [0xff, 0xd8, 0xff])
})

test('nobody can add to another store’s delivery, or copy a pass to another browser', async () => {
  const maple = await receiver()
  const { id } = await startDelivery(maple)
  const harbor = await receiver(db.harbor)
  const count = { kind: 'line', data: { lineId: randomUUID(), name: 'Planted', billed: 1, unit: 'case' } } as const
  assert.equal((await harbor.add(id, count)).status, 409)
  assert.equal((await harbor.send(photoEntry(id, jpeg()))).status, 409)
  assert.equal((await maple.send(eventEntry(id, count), maple.pass, '')).status, 403)
  assert.equal((await maple.send(eventEntry(id, count), maple.pass, harbor.browser.cookieHeader())).status, 403)
  assert.equal((await maple.send(eventEntry(id, count), 'made-up-pass')).status, 403)
  assert.equal((await maple.browser.request('/api/deliveries', 'GET', undefined, { Cookie: `aislehive_session=${maple.pass}` })).status, 401)
})

test('waiting work can’t be copied into something new, but a full pass can be replaced', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  const count = eventEntry(id, { kind: 'count', data: { lineId, received: 12, settles: false } })
  // The server checks that each piece was locked for its own ID.
  assert.equal((await device.send(count, device.pass, undefined, { id: randomUUID() })).status, 400)
  assert.equal((await device.send(photoEntry(id, jpeg()), device.pass, undefined, { id: randomUUID() })).status, 400)
  const full = device.pass
  await db.owner.query('update upload_passes set used_entries = 5000 where token_hash = $1', [hashToken(full)])
  assert.equal((await device.send(count)).status, 413)
  await device.getPass()
  const newPass = device.pass
  assert.equal((await device.send(count, full)).status, 413)
  assert.equal((await device.send(count, full, undefined, { newPass })).status, 200)
})

test('accounting can look but not add, and only accounting has the link under Invoices', async () => {
  const device = await receiver()
  const { id } = await startDelivery(device)
  for (const kind of ['personal', 'pin'] as const) {
    const accounting = await signedIn(db.maple, 'accounting', kind)
    assert.equal((await accounting.request('/invoices/deliveries')).status, 200)
    assert.equal((await accounting.request('/deliveries')).status, 404)
    assert.equal((await accounting.request(`/api/deliveries/${id}`)).status, 200)
    assert.equal(await new Uploader(accounting).getPass(), 403)
  }
  assert.equal((await (await signedIn(db.maple, 'team_member')).request('/invoices/deliveries')).status, 404)
})

test('sending the same work twice, even at the same moment, keeps one copy', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  const count = eventEntry(id, { kind: 'count', data: { lineId, received: 11, settles: false } })
  const photo = photoEntry(id, jpeg(300_000))
  const results = await Promise.all([count, count, count, photo, photo, photo].map((e) => device.send(e)))
  assert.ok(results.every((r) => r.status === 200))
  const kept = await db.owner.query(
    'select (select count(*)::int from delivery_events where id = $1) as events, (select count(*)::int from delivery_photos where id = $2) as photos',
    [count.id, photo.id],
  )
  assert.deepEqual(kept.rows[0], { events: 1, photos: 1 })
})

test('work still uploads after signing out, and the pass can’t read anything', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  await device.browser.request('/api/sign-out', 'POST', {})
  const result = await device.add(id, { kind: 'count', data: { lineId, received: 12, settles: false } })
  assert.deepEqual(result, { status: 200, json: { held: false } })
  assert.equal((await device.browser.request(`/api/deliveries/${id}`)).status, 401)
  const { delivery } = await read(await signedIn(db.maple, 'manager'), id)
  assert.equal(delivery.lines[0].received, 12)
  assert.equal(delivery.lines[0].countedBy, db.person(db.maple, 'team_member').name)
})

test('work is held for a manager when the pass expired, the device was removed or access ended', async () => {
  const manager = await signedIn(db.maple, 'manager')
  const reasons = {
    expired: `update upload_passes set expires_at = now() - interval '1 minute' where token_hash = $1`,
    device: 'update devices set removed_at = now() where id = (select device_id from upload_passes where token_hash = $1)',
    access: 'update members set active = false where id = (select member_id from upload_passes where token_hash = $1)',
  }
  const undo = { expired: null, device: 'update devices set removed_at = null', access: 'update members set active = true' }
  for (const [reason, change] of Object.entries(reasons)) {
    const device = await receiver()
    const { id, lineId } = await startDelivery(device)
    await db.owner.query(change, [hashToken(device.pass)])
    const photo = photoEntry(id, jpeg())
    assert.deepEqual((await device.add(id, { kind: 'count', data: { lineId, received: 9, settles: false } })).json, { held: true }, reason)
    assert.deepEqual((await device.send(photo)).json, { held: true })
    const back = undo[reason as keyof typeof undo]
    if (back) await db.owner.query(back)

    const seen = await read(manager, id)
    assert.equal(seen.delivery.lines[0].received, null, 'held work changes nothing yet')
    assert.equal(seen.record.held[0].events.length, 1)
    assert.equal(seen.record.held[0].photos, 1)
    const { json: list } = await manager.request('/api/deliveries')
    assert.ok(list.held.some((h: { id: string }) => h.id === id))
    assert.equal(list.alerts.held, 1)
    const decision = { deliveryId: id, memberId: db.person(db.maple, 'team_member').id, accept: true }
    for (const other of [await signedIn(db.maple, 'team_member'), await signedIn(db.maple, 'manager', 'pin'), await signedIn(db.harbor, 'admin')]) {
      const { json } = await other.request(`/api/deliveries/${id}`)
      assert.ok(!json.held?.length, 'only a manager’s own login sees held work')
      assert.equal((await other.request('/api/deliveries/held', 'POST', decision)).status, 403)
    }
    const accept = reason !== 'access'
    assert.equal((await manager.request('/api/deliveries/held', 'POST', { ...decision, accept })).status, 200)
    const decided = await read(manager, id)
    assert.equal(decided.delivery.lines[0].received, accept ? 9 : null)
    assert.equal(decided.record.savedPhotos.includes(photo.id), accept)
    assert.equal(decided.record.held.length, 0)
    const kept = await db.owner.query('select 1 from delivery_events where delivery_id = $1', [id])
    assert.equal(kept.rowCount, 4, 'rejected work is still on record')
  }
})

test('the pass has size limits', async () => {
  const device = await receiver()
  const { id } = await startDelivery(device)
  assert.equal((await device.send(photoEntry(id, jpeg(4_100_000)))).status, 413)
  await db.owner.query('update upload_passes set used_bytes = 499999000 where token_hash = $1', [hashToken(device.pass)])
  assert.equal((await device.send(photoEntry(id, jpeg(5000)))).status, 413)
  const { rows } = await db.owner.query(`select expires_at - now() < interval '7 days 1 minute' as soon from upload_passes`)
  assert.ok(rows.every((r) => r.soon))
})

test('changing the photo key keeps saved and waiting photos readable', async () => {
  const device = await receiver()
  const { id, photoId } = await startDelivery(device)
  const waiting = photoEntry(id, jpeg()), count = eventEntry(id, { kind: 'driver', data: { answer: 'left' } })
  const before = process.env.PHOTO_KEYS!
  process.env.PHOTO_KEYS = JSON.stringify([newPhotoKey(), ...JSON.parse(before)])
  const later = await startWeb(db.appUrl)
  process.env.PHOTO_KEYS = before
  try {
    device.browser.site = later.site
    assert.equal((await device.send(waiting)).status, 200)
    assert.equal((await device.send(count)).status, 200)
    const manager = await signedIn(db.maple, 'manager')
    manager.site = later.site
    for (const photo of [photoId, waiting.id]) assert.equal((await manager.request(`/api/photos/${photo}`)).status, 200)
    const { json } = await manager.request('/api/deliveries')
    assert.notEqual(json.lockingKey.id, device.key.id, 'devices get the new key')
  } finally {
    await later.stop()
  }
})

test('after finishing, corrections add to the history and late counts change nothing', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  await device.add(id, { kind: 'count', data: { lineId, received: 9, settles: false } })
  await device.add(id, { kind: 'finish', data: {} })
  await device.add(id, { kind: 'count', data: { lineId, received: 3, settles: false } })
  const manager = await receiver(db.maple, 'manager')
  await manager.add(id, { kind: 'correction', data: { lineId, billed: null, received: 10, reason: 'Found one more behind the door' } })
  const { delivery, record } = await read(device.browser, id)
  assert.equal(delivery.lines[0].received, 10)
  assert.deepEqual(delivery.lines[0].before, { billed: 12, received: 9 })
  assert.equal(record.events.filter((e: DeliveryEvent) => e.kind === 'count').length, 2)
  assert.match(delivery.history.map((h) => h.text).join('\n'), /Counted Country White Bread: 3 cases\. This came in after/)
  assert.match(delivery.history.at(-1)!.text, /received 9 to 10\. Found one more/)
})

test('only an admin or manager can correct a finished delivery, and the database refuses anyone else', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  await device.add(id, { kind: 'count', data: { lineId, received: 12, settles: false } })
  await device.add(id, { kind: 'finish', data: {} })
  const fix = (received: number) => ({ kind: 'correction', data: { lineId, billed: null, received, reason: 'Counted again' } }) as const
  for (const kind of ['personal', 'pin'] as const) {
    assert.equal((await (await receiver(db.maple, 'team_member', kind)).add(id, fix(1))).status, 409, kind)
  }
  assert.equal((await (await receiver(db.harbor, 'admin')).add(id, fix(2))).status, 409, 'another store')
  // Straight to the database, past the web server.
  const app = new pg.Client(db.appUrl)
  await app.connect()
  const direct = async (from: Uploader) => (await app.query(
    'select add_delivery_event($1, p.browser_hash, gen_random_uuid(), $2, $3, $4, now()) as outcome from (select $5::text as browser_hash) p',
    [hashToken(from.pass), id, 'correction', JSON.stringify(fix(3).data), (await db.owner.query('select browser_hash from upload_passes where token_hash = $1', [hashToken(from.pass)])).rows[0].browser_hash],
  )).rows[0].outcome
  assert.equal(await direct(device), 'refused')
  // An expired pass must not turn it into held work that someone could accept by mistake.
  await db.owner.query('update upload_passes set expires_at = now() where token_hash = $1', [hashToken(device.pass)])
  assert.equal(await direct(device), 'refused')
  await assert.rejects(app.query(
    `insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
     select gen_random_uuid(), store_id, id, gen_random_uuid(), 'correction', '{}', now() from deliveries`), { code: '42501' })
  await app.end()
  assert.equal((await read(device.browser, id)).delivery.lines[0].received, 12)

  let expected = 5
  for (const role of ['admin', 'manager'] as const) {
    for (const kind of ['personal', 'pin'] as const) {
      const boss = await receiver(db.maple, role, kind)
      assert.equal((await boss.add(id, fix(++expected))).status, 200, `${role} with ${kind}`)
      assert.equal((await read(boss.browser, id)).delivery.lines[0].received, expected)
    }
  }
})

test('something found after finishing goes to a manager and never changes the numbers', async () => {
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  await device.add(id, { kind: 'count', data: { lineId, received: 12, settles: false } })
  await device.add(id, { kind: 'finish', data: {} })
  const manager = await signedIn(db.maple, 'manager')
  const alerts = async () => (await manager.request('/api/deliveries')).json.alerts.reports
  const before = await alerts()
  const photo = photoEntry(id, jpeg())
  const first = eventEntry(id, { kind: 'report', data: { lineId, note: 'Three loaves crushed inside the case', photoId: photo.id } })
  const second = eventEntry(id, { kind: 'report', data: { lineId: null, note: 'The boxes smell of fuel', photoId: null } })
  for (const entry of [first, photo, second, first]) assert.equal((await device.send(entry)).status, 200)
  assert.equal(await alerts(), before + 1)

  const seen = await read(device.browser, id)
  assert.deepEqual(seen.delivery.reports.map((r) => [r.item, r.note, r.decision]), [
    ['Country White Bread', 'Three loaves crushed inside the case', null], ['This delivery', 'The boxes smell of fuel', null],
  ])
  assert.equal((await device.browser.request(`/api/photos/${photo.id}`)).status, 404, 'its photo is locked like the others')
  assert.equal((await manager.request(`/api/photos/${photo.id}`)).status, 200)

  const decide = (browser: DirectBrowser, reportId: string, accept: boolean) =>
    browser.request('/api/deliveries/report', 'POST', { deliveryId: id, reportId, accept })
  for (const [store, role, kind] of [
    [db.maple, 'team_member', 'personal'], [db.maple, 'team_member', 'pin'], [db.maple, 'manager', 'pin'],
    [db.maple, 'accounting', 'personal'], [db.harbor, 'admin', 'personal'],
  ] as const) assert.equal((await decide(await signedIn(store, role, kind), first.id, true)).status, 403, `${role} with ${kind}`)
  assert.equal((await device.add(id, { kind: 'report_decided', data: { reportId: first.id, accepted: true } })).status, 409)
  assert.equal(await new Uploader(await signedIn(db.maple, 'accounting')).getPass(), 403, 'accounting can’t report')

  // Two managers answering at the same moment leave one decision.
  const admin = await signedIn(db.maple, 'admin')
  const both = await Promise.all([decide(manager, first.id, true), decide(admin, first.id, false)])
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
  assert.equal((await decide(admin, second.id, false)).status, 200)
  assert.equal(await alerts(), before)
  const { delivery } = await read(device.browser, id)
  assert.equal(delivery.reports[0].decision?.accepted, both[0].status === 200)
  assert.equal(delivery.reports[1].decision?.accepted, false)
  assert.deepEqual([delivery.lines[0].billed, delivery.lines[0].received, delivery.lines[0].before, delivery.lines[0].problems], [12, 12, null, []])
})

test('a delivery finished with a problem but no driver answer is kept and marked', async () => {
  const device = await receiver()
  const finished = async (received: number) => {
    const { id, lineId } = await startDelivery(device)
    await device.add(id, { kind: 'count', data: { lineId, received, settles: false } })
    assert.equal((await device.add(id, { kind: 'finish', data: {} })).status, 200)
    return { id, lineId }
  }
  const { id } = await finished(10), { id: fine, lineId } = await finished(12)
  const manager = await receiver(db.maple, 'manager')
  // A problem that only appears through a later correction isn't something the driver could have answered.
  await manager.add(fine, { kind: 'correction', data: { lineId, billed: null, received: 11, reason: 'Counted again' } })
  const marked = async (which: string) => {
    const { json } = await manager.browser.request('/api/deliveries')
    const listed = json.finished.find((d: { id: string }) => d.id === which).driverMissing
    assert.equal((await read(manager.browser, which)).delivery.driverMissing, listed)
    return listed
  }
  assert.deepEqual([await marked(id), await marked(fine)], [true, false])
  // The answer was given on another phone and arrives late.
  await device.add(id, { kind: 'driver', data: { answer: 'refused' } })
  assert.equal(await marked(id), false)
  await device.add(id, { kind: 'driver', data: { answer: 'agreed' } })
  assert.equal((await read(manager.browser, id)).delivery.driver, 'refused', 'a second late answer changes nothing')
})

test('two people’s different counts are both kept until someone says which is right', async () => {
  const leo = await receiver()
  const { id, lineId } = await startDelivery(leo)
  const ben = await receiver(db.maple, 'manager')
  await leo.browser.request('/api/deliveries/here', 'POST', { deliveryId: id })
  await leo.add(id, { kind: 'count', data: { lineId, received: 10, settles: false } })
  await ben.add(id, { kind: 'count', data: { lineId, received: 11, settles: false } })
  const seen = await read(ben.browser, id)
  assert.deepEqual(seen.record.counting, [db.person(db.maple, 'team_member').name])
  assert.deepEqual(seen.delivery.lines[0].conflict?.map((c) => c.received), [10, 11])
  await ben.add(id, { kind: 'count', data: { lineId, received: 10, settles: true } })
  const after = await read(ben.browser, id)
  assert.equal(after.delivery.lines[0].conflict, null)
  assert.equal(after.delivery.lines[0].received, 10)
})

test('only a manager’s own login can ask for a new photo, and the original is kept', async () => {
  const device = await receiver()
  const { id, photoId } = await startDelivery(device)
  const ask = { deliveryId: id, photoId, reason: 'The bottom lines are blurry' }
  for (const [role, kind] of [['team_member', 'personal'], ['manager', 'pin'], ['accounting', 'personal']] as const) {
    assert.equal((await (await signedIn(db.maple, role, kind)).request('/api/deliveries/new-photo', 'POST', ask)).status, 403)
  }
  assert.equal((await device.add(id, { kind: 'retake', data: { photoId, reason: 'x' } })).status, 409)
  const manager = await signedIn(db.maple, 'manager')
  assert.equal((await manager.request('/api/deliveries/new-photo', 'POST', ask)).status, 200)
  assert.equal((await read(device.browser, id)).delivery.pages[0].wanted?.reason, ask.reason)
  const better = photoEntry(id, jpeg())
  await device.add(id, { kind: 'page', data: { photoId: better.id, replaces: photoId } })
  await device.send(better)
  const { delivery } = await read(manager, id)
  assert.deepEqual([delivery.pages[0].photoId, delivery.pages[0].earlier, delivery.pages[0].wanted], [better.id, [photoId], null])
  for (const photo of [photoId, better.id]) assert.equal((await manager.request(`/api/photos/${photo}`)).status, 200)
})

test('no dollar amount can be written into a delivery, by the server or the database', async () => {
  const device = await receiver()
  const { id } = await startDelivery(device)
  const line = (name: string) => ({ kind: 'line', data: { lineId: randomUUID(), name, billed: 1, unit: 'case' } }) as const
  assert.equal((await device.add(id, line('Bread $4.90'))).status, 400)
  assert.equal((await device.add(id, line('Soda 1.25 L'))).status, 200)
  await assert.rejects(
    db.owner.query(
      `insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
       select gen_random_uuid(), store_id, delivery_id, member_id, 'line', '{"name":"$4"}', now() from delivery_events limit 1`,
    ), { code: '23514' },
  )
})

test('notes refuse anything like a price, names keep sizes, and the database agrees', async () => {
  // [text, refused in a name, refused in a note]
  const examples: [string, boolean, boolean][] = [
    ['4.90', false, true], ['4,90', false, true], ['was 1,234.50 before', false, true], ['only .99', false, true],
    ['4,90 EUR', true, true], ['EUR4.90', true, true], ['5 euros', true, true], ['50 cents', true, true], ['¥500', true, true], ['₹20', true, true],
    ['５ ＤＯＬＬＡＲＳ', true, true], ['＄4', true, true], ['￡4', true, true], ['４．９０', false, true], ['４，９０', false, true], ['4\u200b.90', false, true],
    ['Soda 1.25 L', false, true], ['Milk 0.5 gal', false, false], ['Bread 24 oz', false, false], ['Juice 1.5 L', false, false],
    ['Euro Style Yogurt', false, false], ['Two trays missing, 12 left', false, false], ['1,234 bags', false, false],
    ['Truck came 12.27.2026', false, false], ['Pounds of cheese', false, false], ['Cadbury 3 packs', false, false],
  ]
  const device = await receiver()
  const { id, lineId } = await startDelivery(device)
  for (const [text, inName, inNote] of examples) {
    assert.deepEqual([moneyInName(text), moneyInNote(text)], [inName, inNote], `app: ${text}`)
    const { rows } = await db.owner.query('select mentions_money($1, false) as name, mentions_money($1, true) as note', [text])
    assert.deepEqual([rows[0].name, rows[0].note], [inName, inNote], `database: ${text}`)
  }
  assert.equal((await device.add(id, { kind: 'line', data: { lineId: randomUUID(), name: 'Soda 1.25 L', billed: 1, unit: 'case' } })).status, 200)
  const manager = await signedIn(db.maple, 'manager')
  for (const note of ['4.90', '4,90 EUR', '４．９０']) {
    for (const event of [
      { kind: 'problem', data: { lineId, type: 'damaged', quantity: 1, note, expires: null, photoId: null, removed: false } },
      { kind: 'correction', data: { lineId, billed: 1, received: null, reason: note } },
      { kind: 'report', data: { lineId, note, photoId: null } }, { kind: 'no_photo', data: { reason: note } },
    ] as const) assert.equal((await device.add(id, event)).status, 400, `${event.kind}: ${note}`)
    assert.equal((await manager.request('/api/deliveries/new-photo', 'POST', { deliveryId: id, photoId: randomUUID(), reason: note })).status, 400)
    await assert.rejects(db.owner.query(
      `insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
       select gen_random_uuid(), store_id, delivery_id, member_id, 'report', jsonb_build_object('note', $1::text), now() from delivery_events limit 1`, [note]),
    { code: '23514' })
  }
})

test('10 idle minutes only for a PIN with an open delivery', async () => {
  const idle = (browser: DirectBrowser, seconds: number) => db.owner.query(
    'update sessions set last_active_at = now() - make_interval(secs => $2) where token_hash = $1',
    [hashToken(browser.cookies.get('aislehive_session')!), seconds],
  )
  const status = async (browser: DirectBrowser) => (await browser.request('/api/me')).status
  const device = await receiver()
  const { id } = await startDelivery(device)
  const open = (browser: DirectBrowser, openDelivery: string | null) => browser.request('/api/activity', 'POST', { openDelivery })
  const pin = device.browser
  await open(pin, id)
  await idle(pin, 590)
  assert.equal(await status(pin), 200)
  await open(pin, null)
  await idle(pin, 181)
  assert.equal(await status(pin), 401, 'leaving the delivery brings back 3 minutes')

  const personal = new DirectBrowser(web.site, db.deviceTokens[db.maple])
  await personal.password(db.person(db.maple, 'manager'))
  await open(personal, id)
  await idle(personal, 181)
  assert.equal(await status(personal), 401, 'a personal login on a shared device stays at 3')

  const other = await receiver()
  await open(other.browser, id)
  await idle(other.browser, 601)
  assert.equal(await status(other.browser), 401)
  const last = await receiver()
  await open(last.browser, id)
  await last.add(id, { kind: 'finish', data: {} })
  await idle(last.browser, 181)
  assert.equal(await status(last.browser), 401, 'finishing brings back 3 minutes')
})

test('managers are alerted about photos and deliveries left for more than a day', async () => {
  const device = await receiver(db.harbor)
  const id = randomUUID(), old = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString()
  await device.add(id, { kind: 'start', data: { vendorId: randomUUID(), vendor: 'Bay Produce' } }, old)
  await device.add(id, { kind: 'page', data: { photoId: randomUUID(), replaces: null } }, old)
  const before = (await (await signedIn(db.harbor, 'manager')).request('/api/deliveries')).json.alerts
  assert.equal(before.missingPhotos, 1)
  await db.owner.query(`update deliveries set created_at = now() - interval '26 hours' where id = $1`, [id])
  for (const kind of ['personal', 'pin'] as const) {
    const manager = await signedIn(db.harbor, 'manager', kind)
    assert.equal((await manager.request('/api/deliveries')).json.alerts.unfinished, 1)
    assert.match((await manager.request('/')).text, /missing a photo from more than a day ago/)
  }
  for (const role of ['team_member', 'accounting'] as const) {
    const browser = await signedIn(db.harbor, role)
    assert.equal((await browser.request('/api/deliveries')).json.alerts, null)
    assert.doesNotMatch((await browser.request('/')).text, /more than a day/)
  }
})

test('signing out with no signal ends the sign-in as soon as the browser is back', async () => {
  const browser = await signedIn(db.maple, 'manager', 'pin')
  browser.cookies.set('aislehive_left', '1')
  assert.equal((await browser.request('/api/me')).status, 401)
  assert.equal((await browser.request('/')).status, 307)
  assert.equal((await browser.pin(db.person(db.maple, 'team_member'))).status, 200)
  assert.equal(browser.cookies.has('aislehive_left'), false)
  assert.equal((await browser.request('/api/me')).json.role, 'team_member')
})

test('the page devices keep for offline use says nothing about the person', async () => {
  const { text } = await (await signedIn(db.maple, 'admin')).request('/deliveries')
  assert.doesNotMatch(text, /Rosa|Delgado|Maple Street/)
})
