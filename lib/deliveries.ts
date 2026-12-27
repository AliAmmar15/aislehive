// Used by both the server and the browser, so a delivery looks the same online and offline.

export const units = { case: ['case', 'cases'], single: ['single', 'singles'] } as const
export type Unit = keyof typeof units
export const amount = (n: number, unit: Unit) => `${n} ${units[unit][n === 1 ? 0 : 1]}`

export const problemNames = { short: 'Short', damaged: 'Damaged', wrong: 'Wrong item', extra: 'Extra' } as const
export type ProblemType = keyof typeof problemNames

export const driverAnswers = {
  agreed: 'Driver agreed and noted it',
  refused: 'Driver refused to note it',
  left: 'Driver had already left',
} as const
export type DriverAnswer = keyof typeof driverAnswers

type ProblemDetails = {
  type: ProblemType
  /** Typed for damaged and wrong items. Short and extra are worked out from the count. */
  quantity: number | null
  note: string | null
  expires: string | null
  photoId: string | null
}

export type EventData = {
  start: { vendorId: string; vendor: string }
  no_photo: { reason: string }
  page: { photoId: string; replaces: string | null }
  line: { lineId: string; name: string; billed: number; unit: Unit }
  line_removed: { lineId: string }
  count: { lineId: string; received: number; settles: boolean }
  problem: ProblemDetails & { lineId: string; removed: boolean }
  driver: { answer: DriverAnswer }
  finish: Record<string, never>
  correction: { lineId: string; billed: number | null; received: number | null; reason: string }
  retake: { photoId: string; reason: string }
  /** Found after finishing. Never changes the numbers. */
  report: { lineId: string | null; note: string; photoId: string | null }
  report_decided: { reportId: string; accepted: boolean }
}
export type EventKind = keyof EventData
export type NewEvent = { [K in EventKind]: { kind: K; data: EventData[K] } }[EventKind]
export type DeliveryEvent = NewEvent & {
  id: string
  by: string
  memberId: string
  madeAt: string
  held?: boolean
  /** Still only on this device. */
  waiting?: boolean
}

// Checking what arrives from a device ----------------------------------------------

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)

// Everyone in the store reads names and notes, including people who may not see money.
// The database checks the same rules in mentions_money().
const CURRENCY = /[$¢£¤¥\u20A0-\u20CF]|(?<![a-z])(dollars?|usd)(?![a-z])|[0-9] *(cents?|euros?|eur|gbp|cad)(?![a-z])|(?<![a-z])(euros?|eur|gbp|cad) *[0-9]/i
const AMOUNT = /[0-9][.,][0-9]{2}(?![0-9]|\.[0-9])|(?<![a-z0-9_.])\.[0-9]{2}(?![0-9])/i
/** Turns full-width and other look-alike characters into plain ones, and drops invisible ones. */
const plain = (text: string) => text.normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]/g, '')

/** Item and vendor names may hold a size, such as "Soda 1.25 L". */
export const moneyInName = (text: string) => CURRENCY.test(plain(text))
/** Notes and reasons may not hold anything that looks like a price, such as "4.90". */
export const moneyInNote = (text: string) => CURRENCY.test(plain(text)) || AMOUNT.test(plain(text))
export const NO_MONEY = 'Leave prices and dollar amounts out. Everyone in the store can read this.'
export const NO_MONEY_IN_NOTES = 'Leave prices out, and numbers that look like one, such as 4.90. Everyone in the store can read this.'

const text = (max: number, money: (text: string) => boolean) => (v: unknown) =>
  typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max && !money(v)
const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 9999
const yesNo = (v: unknown) => typeof v === 'boolean'
const oneOf = (names: object) => (v: unknown) => typeof v === 'string' && Object.hasOwn(names, v)
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v)
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v))

const fields: { [K in EventKind]: Record<keyof EventData[K], (v: unknown) => boolean> } = {
  start: { vendorId: isId, vendor: text(80, moneyInName) },
  no_photo: { reason: text(200, moneyInNote) },
  page: { photoId: isId, replaces: orNull(isId) },
  line: { lineId: isId, name: text(80, moneyInName), billed: whole, unit: oneOf(units) },
  line_removed: { lineId: isId },
  count: { lineId: isId, received: whole, settles: yesNo },
  problem: {
    lineId: isId, type: oneOf(problemNames), quantity: orNull(whole), note: orNull(text(300, moneyInNote)),
    expires: orNull(day), photoId: orNull(isId), removed: yesNo,
  },
  driver: { answer: oneOf(driverAnswers) },
  finish: {},
  correction: { lineId: isId, billed: orNull(whole), received: orNull(whole), reason: text(200, moneyInNote) },
  retake: { photoId: isId, reason: text(200, moneyInNote) },
  report: { lineId: orNull(isId), note: text(300, moneyInNote), photoId: orNull(isId) },
  report_decided: { reportId: isId, accepted: yesNo },
}

export function isValidEvent(event: { kind: unknown; data: unknown }): event is NewEvent {
  const { kind, data } = event
  if (typeof kind !== 'string' || !Object.hasOwn(fields, kind) || !data || typeof data !== 'object') return false
  const checks = Object.entries(fields[kind as EventKind])
  return Object.keys(data).length === checks.length
    && checks.every(([name, check]) => check((data as Record<string, unknown>)[name]))
}

// Working out a delivery from its history --------------------------------------------

export type Problem = ProblemDetails & { quantity: number }
export type Line = {
  id: string
  name: string
  unit: Unit
  billed: number
  received: number | null
  countedBy: string | null
  /** Two people counted this line differently and nobody has said which is right. */
  conflict: { by: string; received: number }[] | null
  problems: Problem[]
  /** What it said when the delivery was finished, if it was corrected afterwards. */
  before: { billed: number; received: number | null } | null
}
export type Page = { photoId: string; by: string; wanted: { by: string; reason: string } | null; earlier: string[] }
export type Report = {
  id: string
  by: string
  at: string
  item: string
  note: string
  photoId: string | null
  waiting: boolean
  decision: { by: string; accepted: boolean } | null
}
export type Delivery = {
  vendor: string
  startedBy: string
  startedAt: string
  noPhoto: string | null
  pages: Page[]
  lines: Line[]
  driver: DriverAnswer | null
  /** It was finished with a problem, but nobody recorded what the driver said. */
  driverMissing: boolean
  reports: Report[]
  finishedBy: string | null
  finishedAt: string | null
  history: { id: string; at: string; by: string; text: string; waiting: boolean }[]
}

export function buildDelivery(events: DeliveryEvent[]): Delivery | null {
  const start = events.find((e) => e.kind === 'start')
  if (start?.kind !== 'start') return null

  type Working = Line & { counts: Map<string, { by: string; received: number }>; details: Map<ProblemType, ProblemDetails> }
  const lines = new Map<string, Working>()
  const pages: Page[] = []
  const history: Delivery['history'] = []
  let noPhoto: string | null = null
  let driver: DriverAnswer | null = null
  let finish: DeliveryEvent | null = null
  let problemsAtFinish = false
  const reports: Report[] = []

  for (const event of events) {
    let said = ''
    // Work that arrives after the delivery was finished is shown, but changes nothing by itself.
    let late = false
    const line = 'lineId' in event.data && event.data.lineId ? lines.get(event.data.lineId) : undefined
    const called = line?.name ?? 'an item'

    switch (event.kind) {
      case 'start':
        said = event === start ? 'Started the delivery' : ''
        break
      case 'no_photo':
        noPhoto = event.data.reason
        said = `Continued without an invoice photo: ${event.data.reason}`
        break
      case 'page': {
        const { photoId, replaces } = event.data
        const old = pages.find((p) => p.photoId === replaces)
        if (old) {
          Object.assign(old, { photoId, by: event.by, wanted: null, earlier: [...old.earlier, old.photoId] })
          said = `Took a new photo of page ${pages.indexOf(old) + 1}. The original is kept.`
        } else {
          pages.push({ photoId, by: event.by, wanted: null, earlier: [] })
          said = `Photographed page ${pages.length}`
        }
        break
      }
      case 'retake': {
        const page = pages.find((p) => p.photoId === event.data.photoId)
        if (page) page.wanted = { by: event.by, reason: event.data.reason }
        said = `Asked for a new photo: ${event.data.reason}`
        break
      }
      case 'line': {
        const { lineId, name, billed, unit } = event.data
        said = `${line ? 'Changed' : 'Entered'} ${name}: ${amount(billed, unit)} billed`
        if (finish) late = true
        else if (line) Object.assign(line, { name, billed, unit })
        else {
          lines.set(lineId, {
            id: lineId, name, unit, billed, received: null, countedBy: null, conflict: null,
            problems: [], before: null, counts: new Map(), details: new Map(),
          })
        }
        break
      }
      case 'line_removed':
        said = `Removed ${called}`
        if (finish) late = true
        else lines.delete(event.data.lineId)
        break
      case 'count':
        said = `Counted ${called}: ${line ? amount(event.data.received, line.unit) : event.data.received}`
        if (finish) late = true
        else if (line) {
          if (event.data.settles) line.counts.clear()
          line.counts.set(event.memberId, { by: event.by, received: event.data.received })
          line.received = event.data.received
          line.countedBy = event.by
        }
        break
      case 'problem': {
        const { lineId: _, removed, ...details } = event.data
        said = `${removed ? 'Removed' : 'Noted'} ${problemNames[details.type].toLowerCase()} on ${called}`
        if (finish) late = true
        else if (removed) line?.details.delete(details.type)
        else line?.details.set(details.type, details)
        break
      }
      case 'driver':
        said = driverAnswers[event.data.answer]
        // Two people can be on one delivery, so an answer may arrive after the other person finished.
        if (finish && driver) late = true
        else driver = event.data.answer
        break
      case 'finish':
        if (!finish) {
          finish = event
          said = 'Finished the delivery'
          for (const l of lines.values()) {
            l.before = { billed: l.billed, received: l.received }
            if (problemsOn(l.billed, l.received, l.details).length) problemsAtFinish = true
          }
        }
        break
      case 'correction':
        if (finish && line) {
          const { billed, received, reason } = event.data
          const changes = [
            billed !== null && `billed ${line.billed} to ${billed}`,
            received !== null && `received ${line.received ?? 'not counted'} to ${received}`,
          ].filter(Boolean).join(', ')
          said = `Corrected ${called}: ${changes}. ${reason}`
          if (billed !== null) line.billed = billed
          if (received !== null) {
            line.received = received
            line.countedBy = event.by
            line.counts.clear()
          }
        }
        break
      case 'report': {
        const { note, photoId } = event.data
        const item = line?.name ?? 'This delivery'
        reports.push({ id: event.id, by: event.by, at: event.madeAt, item, note, photoId, waiting: !!event.waiting, decision: null })
        said = `Reported after finishing. ${item}: ${note}`
        break
      }
      case 'report_decided': {
        const { reportId, accepted } = event.data
        const report = reports.find((r) => r.id === reportId)
        if (report) report.decision = { by: event.by, accepted }
        said = `${accepted ? 'Accepted' : 'Dismissed'} the report${report ? ` about ${report.item === 'This delivery' ? 'this delivery' : report.item}` : ''}`
        break
      }
    }
    if (said) {
      history.push({
        id: event.id, at: event.madeAt, by: event.by, waiting: !!event.waiting,
        text: late ? `${said}. This came in after the delivery was finished, so nothing changed.` : said,
      })
    }
  }

  return {
    vendor: start.data.vendor, startedBy: start.by, startedAt: start.madeAt,
    noPhoto, pages, driver, history, reports,
    driverMissing: problemsAtFinish && !driver,
    finishedBy: finish?.by ?? null, finishedAt: finish?.madeAt ?? null,
    lines: [...lines.values()].map(({ counts, details, ...line }) => {
      const answers = [...counts.values()]
      const changed = line.before && (line.before.billed !== line.billed || line.before.received !== line.received)
      return {
        ...line,
        before: changed ? line.before : null,
        conflict: new Set(answers.map((a) => a.received)).size > 1 ? answers : null,
        problems: problemsOn(line.billed, line.received, details),
      }
    }),
  }
}

function problemsOn(billed: number, received: number | null, details: Map<ProblemType, ProblemDetails>): Problem[] {
  const quantities: Record<ProblemType, number> = {
    short: received === null ? 0 : Math.max(0, billed - received),
    extra: received === null ? 0 : Math.max(0, received - billed),
    damaged: details.get('damaged')?.quantity ?? 0,
    wrong: details.get('wrong')?.quantity ?? 0,
  }
  return (Object.keys(problemNames) as ProblemType[])
    .filter((type) => quantities[type] > 0)
    .map((type) => ({
      note: null, expires: null, photoId: null, ...details.get(type), type, quantity: quantities[type],
    }))
}

export const problemLines = (delivery: Delivery) => delivery.lines.filter((line) => line.problems.length > 0)

/** One finished delivery, as shown in the list. */
export const finishedSummary = (delivery: Delivery) => ({
  vendor: delivery.vendor, finishedAt: delivery.finishedAt!, finishedBy: delivery.finishedBy!,
  lines: delivery.lines.length, problems: problemLines(delivery).length,
  photoWanted: delivery.pages.some((p) => p.wanted),
  driverMissing: delivery.driverMissing,
  reports: delivery.reports.filter((r) => !r.decision).length,
})

/** What still has to happen before a delivery can be finished. */
export function beforeFinishing(delivery: Delivery) {
  return {
    uncounted: delivery.lines.filter((line) => line.received === null).length,
    conflicts: delivery.lines.filter((line) => line.conflict).length,
    needsDriver: problemLines(delivery).length > 0 && !delivery.driver,
    noLines: delivery.lines.length === 0,
  }
}

export function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}
export const DAY = 24 * 60 * 60 * 1000
