// Used by both the server and the browser. Amounts are always whole cents.

export const claimStates = {
  draft: 'Draft', approved: 'Approved', sent: 'Sent', promised: 'Promised', partly_paid: 'Partly paid',
  paid: 'Paid', denied: 'Denied', cancelled: 'Cancelled',
} as const
export type ClaimState = keyof typeof claimStates
type SavedStatus = Exclude<ClaimState, 'paid' | 'partly_paid'>

/** Only matched money makes a claim paid. Nobody can set it. A denied claim keeps what was paid before. */
export const claimState = (status: SavedStatus, amountCents: number, matchedCents: number): ClaimState =>
  matchedCents === amountCents ? 'paid'
    : matchedCents > 0 && status !== 'denied' ? 'partly_paid'
      : status

export const claimActions = ['approve', 'send', 'promise', 'deny', 'reopen', 'cancel', 'keep'] as const
export type ClaimAction = (typeof claimActions)[number]
export const claimTypes = ['short', 'damaged', 'wrong'] as const
export type ClaimType = (typeof claimTypes)[number]
export const creditKinds = { credit: 'Vendor credit', lower_bill: 'Lower bill' } as const
export type CreditKind = keyof typeof creditKinds

/** True when a draft is over what managers can approve. A null limit means they can approve any claim. */
export const needsAdmin = (claim: Pick<Claim, 'state' | 'amountCents'>, managerLimitCents: number | null) =>
  claim.state === 'draft' && managerLimitCents !== null && claim.amountCents > managerLimitCents

export type Claim = {
  id: string
  number: number
  state: ClaimState
  /** The delivery changed after the claim was made, so a person has to look. */
  flagged: boolean
  vendorId: string
  vendor: string
  deliveryId: string
  lineId: string
  reportId: string | null
  type: ClaimType
  item: string
  unit: string
  /** What the delivery said when the claim was made. */
  billed: number
  received: number | null
  found: number
  quantity: number
  unitCostCents: number
  amountCents: number
  matchedCents: number
  leftCents: number
  createdAt: string
  /** Also the person who typed the cost. */
  createdBy: string
}
export type VendorCredit = {
  id: string
  vendorId: string
  vendor: string
  kind: CreditKind
  number: string | null
  dated: string
  amountCents: number
  matchedCents: number
  leftCents: number
  voided: boolean
}
export type Totals = {
  /** Draft and approved. */
  notSentCents: number
  /** Sent, promised and the unpaid part of partly paid. */
  waitingCents: number
  /** The two above together. */
  openCents: number
  recoveredCents: number
  /** Every claim that wasn't cancelled, whatever came of it. */
  claimedCents: number
}
export type HistoryEntry = {
  id: string
  kind: 'created' | 'approved' | 'sent' | 'promised' | 'denied' | 'reopened' | 'cancelled' | 'kept'
    | 'credit_recorded' | 'credit_voided' | 'matched' | 'unmatched'
  at: string
  by: string
  claimId: string | null
  claimNumber: number | null
  creditId: string | null
  /** The number on the vendor's credit, if it has one. */
  creditNumber: string | null
  amountCents: number | null
  note: string | null
  /** For a match that was taken back later. */
  undone: boolean
}
export type LineCount = {
  id: string
  at: string
  by: string
  received: number
  /** It came in after the delivery was finished, so the delivery shows it but doesn't use it. */
  late: boolean
}
export type Photo = { id: string; of: 'problem' | 'report' | 'invoice'; saved: boolean }
/** Something that came in after the delivery was finished. */
export type Change = { id: string; at: string; by: string; text: string }
export type ClaimDetail = {
  claim: Claim
  /** The largest claim a manager can approve. Null means any. */
  managerLimitCents: number | null
  history: HistoryEntry[]
  /** What changed in the delivery since a person last looked. Send the last ID back as "seen" to keep the claim. */
  changes: Change[]
  source: {
    deliveryId: string
    startedAt: string
    finishedAt: string | null
    finishedBy: string | null
    driver: string | null
    /** What the delivery says now. */
    billed: number | null
    received: number | null
    counts: LineCount[]
    report: { by: string; at: string; note: string } | null
    /** saved is false while a photo is still on somebody's phone. */
    photos: Photo[]
  }
}
export type Claimable = {
  deliveryId: string
  vendor: string
  finishedAt: string
  lineId: string
  item: string
  unit: string
  type: ClaimType
  found: number
  billed: number
  received: number | null
  /** The most that can still be claimed without passing the billed quantity. */
  canClaim: number
  /** Two people's counts disagree, so a manager has to correct the count first. */
  disputed: boolean
  /** The line has another problem or claim, so check that nothing is claimed twice. */
  otherProblems: boolean
  /** Something came in late, disagrees with the delivery, and nobody has settled it. */
  late: boolean
  note: string | null
  photoId: string | null
}
export type ClaimableReport = {
  id: string
  deliveryId: string
  vendor: string
  /** Empty when the report is about the whole delivery. The manager then picks the item. */
  lineId: string | null
  note: string
  photoId: string | null
  /** Claims already made from this report. */
  claims: number
  late: boolean
}
/** One line of a finished delivery, with everything a manager should see before claiming. */
export type ClaimLine = {
  id: string
  item: string
  unit: string
  billed: number
  received: number | null
  disputed: boolean
  counts: LineCount[]
  /** The counts that still stand, when they disagree. The manager picks one. Empty when they agree. */
  choices: { by: string; received: number }[]
  /** Newest last. Send the last ID back as "seen", with a note, to claim in spite of it. */
  late: Change[]
}
export type DeliveryProblems = {
  deliveryId: string
  vendor: string
  finishedAt: string | null
  problems: Claimable[]
  reports: ClaimableReport[]
  lines: ClaimLine[]
  /** Problem, report and invoice photos. */
  photos: Photo[]
  claims: { id: string; number: number; item: string; state: ClaimState }[]
}
