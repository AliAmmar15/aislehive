import type { PoolClient } from "pg";
import type { Role } from "./roles";

// What each screen and its matching API route may read. Both use these same functions, and
// the database decides which rows come back.

export type Me = {
  staffId: string;
  name: string;
  role: Role;
  storeName: string;
  canSeeCosts: boolean;
  isAdmin: boolean;
  onSharedDevice: boolean;
  signedInWith: "password" | "pin";
  needsNewPin: boolean;
};

export async function readMe(db: PoolClient): Promise<Me | null> {
  await db.query("select app.touch_session()");
  const { rows } = await db.query(`
    select s.staff_id as "staffId", s.name, s.role, coalesce(stores.name, '') as "storeName",
      app.can_see_costs() as "canSeeCosts", app.is_admin() as "isAdmin",
      s.on_shared_device as "onSharedDevice", s.method as "signedInWith", s.needs_new_pin as "needsNewPin"
    from app.live_session() s left join stores on stores.id = s.store_id`);
  return rows[0] ?? null;
}

export type Item = { id: string; name: string; size: string; priceCents: number; source: string; costCents?: number };

export async function readItems(db: PoolClient, me: Me): Promise<Item[]> {
  if (!me.canSeeCosts) {
    const { rows } = await db.query(
      `select id, name, size, price_cents as "priceCents", source from items order by name`);
    return rows;
  }
  const { rows } = await db.query(`
    select i.id, i.name, i.size, i.price_cents as "priceCents", i.source, c.cost_cents as "costCents"
    from items i left join item_costs c on c.item_id = i.id order by i.name`);
  return rows;
}

export type Person = { id: string; name: string; role: Role; email: string | null; pinIsTemporary: boolean; pinLocked: boolean };
export type Device = { id: string; name: string };

export async function readTeam(db: PoolClient): Promise<{ people: Person[]; devices: Device[] }> {
  const people = await db.query(`
    select id, name, role, email, pin_is_temporary as "pinIsTemporary",
      coalesce(pin_locked_until > now(), false) as "pinLocked"
    from staff where active order by name`);
  const devices = await db.query("select id, name from devices where revoked_at is null order by name");
  return { people: people.rows, devices: devices.rows };
}
