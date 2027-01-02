import 'server-only'
import { asSession } from './db'
import type { Session } from './session'

type Item = {
  id: string
  name: string
  priceCents?: number
  costCents?: number
  profitCents?: number
}

/** The database returns no price or cost rows unless this sign-in may see them, so those fields are left out. */
export async function listItems(session: Session): Promise<Item[]> {
  const rows = await asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          `select i.id, i.name, p.price_cents as "priceCents", c.cost_cents as "costCents"
           from items i
           left join item_prices p on p.item_id = i.id
           left join item_costs c on c.item_id = i.id
           order by lower(i.name), i.id`,
        )
      ).rows,
  )
  return rows.map(({ priceCents, costCents, ...item }) => ({
    ...item,
    ...(priceCents !== null && { priceCents }),
    ...(costCents !== null && { costCents, ...(priceCents !== null && { profitCents: priceCents - costCents }) }),
  }))
}
