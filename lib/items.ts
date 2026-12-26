import 'server-only'
import { asSession } from './db'
import type { Session } from './session'

type Item = {
  id: string
  name: string
  priceCents: number
  costCents?: number
  profitCents?: number
}

/** The database returns no cost rows unless this sign-in may see them, so the fields are left out. */
export async function listItems(session: Session): Promise<Item[]> {
  const rows = await asSession(
    session.tokenHash,
    async (db) =>
      (
        await db.query(
          `select i.id, i.name, i.price_cents as "priceCents", c.cost_cents as "costCents"
           from items i left join item_costs c on c.item_id = i.id order by i.name`,
        )
      ).rows,
  )
  return rows.map(({ costCents, ...item }) =>
    costCents === null ? item : { ...item, costCents, profitCents: item.priceCents - costCents },
  )
}
