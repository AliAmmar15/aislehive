# Credits: what the screens can use

The screens are in `components/credits`. This lists the routes they use. The types are in `lib/credits.ts`, which works in the browser too. The rules live in `db/migrations/005_credits.sql`, `006_late_counts.sql` and `010_approval_limit.sql`.

All amounts are whole cents. Every route needs an admin, manager or accounting **personal** login. Anyone else, and anyone using a PIN, gets a 403 with a plain message.

| Route | Who | What it does |
| --- | --- | --- |
| `GET /api/credits` | Office | `totals`, `claims`, `credits`, `vendors` and `managerLimitCents`. Everything open, plus the newest 100 closed ones. Totals cover everything. |
| `GET /api/credits/problems?before=` | Admin, manager | What can be claimed, and accepted reports. 40 deliveries at a time: send `next` back as `before`. |
| `GET /api/credits/problems/[id]` | Admin, manager | One delivery's problems and reports, with each line's counts, late changes, photos and claims. |
| `POST /api/credits/claims` | Admin, manager | `deliveryId`, `lineId`, `type`, `quantity`, `unitCostCents`, and `reportId` for something found after finishing. Makes a draft. After a late change, also `seen` and `note`. |
| `GET /api/credits/claims/[id]` | Office | The claim, `managerLimitCents`, its history, late changes, delivery, counts and photos. |
| `POST /api/credits/claims/[id]/step` | Admin, manager | `action` and `note`. See below. |
| `POST /api/credits/vendor-credits` | Office | `id`, `vendorId`, `kind`, `number`, `dated`, `amountCents`, `confirmed`. |
| `GET /api/credits/vendor-credits/[id]` | Office | One credit and its history. |
| `POST /api/credits/vendor-credits/[id]/void` | Office | `note`. Only when nothing is matched. |
| `POST /api/credits/matches` | Office | `id`, `claimId`, `creditId`, `amountCents`. |
| `POST /api/credits/matches/[id]/undo` | Office | `note`. |
| `POST /api/approval-limit` | Admin | `limitCents`: the largest claim a manager can approve. `null` means any amount, and 0 means an admin approves every claim. |

Office means admin, manager and accounting.

## Steps

| Action | From | To |
| --- | --- | --- |
| `approve` | Draft | Approved. Over the limit, a manager is refused with `over_limit`. |
| `send` | Approved | Sent. The manager sent it themselves; the app sends nothing. |
| `promise` | Sent | Promised |
| `deny` | Sent, Promised, Partly paid | Denied. On a partly paid claim, this closes the rest and keeps the payments. |
| `reopen` | Denied | Sent, or Partly paid if money is matched |
| `cancel` | Any open state with no money matched | Cancelled. The problem can be claimed again. |
| `keep` | Flagged | Clears the flag. Send the last ID in `changes` as `seen`. |

`deny`, `reopen`, `cancel` and `keep` need a `note`. Paid and Partly paid come only from matches.

## Good to know

- The browser makes the `id` for a credit or match and keeps it when trying again, so a lost answer never records money twice.
- A refusal has a `message` to show and usually a `reason` to act on. `similar` is a warning: ask "Is this a different credit?" and send again with `confirmed: true`.
- `flagged` means the delivery changed after the claim was made. The claim's `billed` and `received` are from when it was made; `source` has today's numbers.
- `late` means something came in after the delivery was finished and disagrees with it. The database refuses the claim with `late_change` until a manager corrects the delivery, or sends the newest late change's ID as `seen` with a `note`. The note goes in the claim's history.
- Choosing between two counts saves an ordinary correction through the upload queue, the same as in Deliveries. Choosing the number already showing also settles it.
- `approval_waiting()` tells an admin or manager using a PIN only whether a draft they can approve is waiting, never what or how many.
- When `otherProblems` is true, ask the manager to check that the same items aren't claimed twice.
- A store has no limit until an admin sets one in Settings. Lowering it doesn't undo an approval, so a claim approved earlier can still be marked as sent. Every change is kept in `approval_limits`.

## Known gaps

- The limit is for each claim. There is no daily total for managers, and a manager can still approve their own claim when it is within the limit.
- A typed cost isn't checked against the invoice. That can come with invoice reading.
