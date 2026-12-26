import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { scramble } from "../src/lib/secrets.ts";

const isLocal = (url: URL) => ["localhost", "127.0.0.1"].includes(url.hostname);

async function withClient<T>(url: string, work: (db: pg.Client) => Promise<T>) {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

/** Creates the database and app account if needed, then applies any new migrations. */
export async function setupDatabase(adminUrl: string, appUrl: string, { reset = false } = {}) {
  const admin = new URL(adminUrl);
  const app = new URL(appUrl);
  const name = admin.pathname.slice(1);
  if (app.username !== "aislehive_app") throw new Error("DATABASE_URL must use the aislehive_app account.");
  if (reset && !isLocal(admin)) throw new Error("Reset deletes everything, so it only runs on your own computer.");

  if (isLocal(admin)) {
    const server = new URL(adminUrl);
    server.pathname = "/postgres";
    await withClient(server.href, async (db) => {
      await db.query("select pg_advisory_lock(727001)"); // one setup at a time
      const role = await db.query("select from pg_roles where rolname = 'aislehive_app'");
      await db.query(`${role.rowCount ? "alter" : "create"} role aislehive_app login password
        ${pg.escapeLiteral(decodeURIComponent(app.password))}`);
      if (reset) await db.query(`drop database if exists ${pg.escapeIdentifier(name)} with (force)`);
      const exists = await db.query("select from pg_database where datname = $1", [name]);
      if (!exists.rowCount) await db.query(`create database ${pg.escapeIdentifier(name)}`);
    });
  }

  await withClient(adminUrl, async (db) => {
    await db.query("select pg_advisory_lock(727002)");
    await db.query("create schema if not exists setup");
    await db.query("create table if not exists setup.migrations (name text primary key, at timestamptz default now())");
    const folder = new URL("../db/migrations/", import.meta.url);
    for (const file of (await readdir(folder)).sort()) {
      const done = await db.query("select from setup.migrations where name = $1", [file]);
      if (done.rowCount) continue;
      await db.query("begin");
      await db.query(await readFile(new URL(file, folder), "utf8"));
      await db.query("insert into setup.migrations (name) values ($1)", [file]);
      await db.query("commit");
    }
  });
}

export const DEMO_PASSWORD = "made-up-password";

// Everything here is invented. [name, role, email, PIN, PIN is temporary]
const demoStores = [
  {
    name: "Maple Corner Market",
    staff: [
      ["Nora Fields", "admin", "nora@example.com", "2846", false],
      ["Theo Grant", "manager", "theo@example.com", "7391", false],
      ["Iris Cole", "accounting", "iris@example.com", "5064", false],
      ["Sam Ortiz", "team_member", "sam@example.com", "4172", false],
      ["Jo Park", "team_member", null, "8035", true],
    ],
    // [name, size, price, cost] in cents
    items: [
      ["Sandwich bread", "20 oz loaf", 399, 245],
      ["Whole milk", "1 gallon", 479, 362],
      ["Large eggs", "1 dozen", 449, 318],
      ["Plain yogurt", "32 oz tub", 529, 371],
      ["Ground coffee", "12 oz bag", 899, 590],
      ["Black beans", "15 oz can", 129, 71],
    ],
  },
  {
    name: "Harbor Street Grocery",
    staff: [
      ["Lena Brook", "admin", "lena@example.com", "6203", false],
      ["Max Reed", "team_member", "max@example.com", "9518", false],
    ],
    items: [
      ["Sourdough loaf", "24 oz loaf", 649, 402],
      ["Oat milk", "64 oz carton", 499, 341],
      ["Sea salt chips", "8 oz bag", 379, 214],
    ],
  },
] as const;

/** Fills an empty local database with made-up stores. */
export async function addDemoStores(adminUrl: string) {
  // The demo passwords are public, so they must never exist on a real server.
  if (!isLocal(new URL(adminUrl))) return false;
  return withClient(adminUrl, async (db) => {
    if ((await db.query("select from stores")).rowCount) return false;
    await db.query("begin");
    for (const store of demoStores) {
      const { rows: [{ id }] } = await db.query("insert into stores (name) values ($1) returning id", [store.name]);
      for (const [name, role, email, pin, temporary] of store.staff) {
        await db.query(
          `insert into staff (store_id, name, role, email, password_hash, pin_hash, pin_is_temporary)
           values ($1, $2, $3, $4::text, case when $4::text is not null then crypt($5, gen_salt('bf', 11)) end,
             crypt($6, gen_salt('bf', 11)), $7)`,
          [id, name, role, email, scramble(DEMO_PASSWORD), scramble(pin), temporary]);
      }
      for (const [name, size, price, cost] of store.items) {
        await db.query(
          `with item as (insert into items (store_id, name, size, price_cents, source)
             values ($1, $2, $3, $4, 'Made-up sample') returning id)
           insert into item_costs (item_id, store_id, cost_cents, source)
             select id, $1, $5, 'Made-up sample' from item`,
          [id, name, size, price, cost]);
      }
    }
    await db.query("commit");
    return true;
  });
}
