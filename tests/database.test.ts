// Talks to the database directly with the app's own account, skipping the app completely.
// Even a badly written screen should not be able to get past these rules.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { DEMO_PASSWORD } from "../scripts/setup-database.ts";
import { hashToken, isEasyPin, newTemporaryPin, scramble } from "../src/lib/secrets.ts";
import { freshDatabase } from "./helpers.ts";

let admin: pg.Pool, app: pg.Pool;
before(async () => {
  const db = await freshDatabase("aislehive_test_database");
  admin = db.admin;
  app = new pg.Pool({ connectionString: db.appUrl });
});
after(() => Promise.all([admin?.end(), app?.end()]));

async function as<T>(token: string, work: (db: pg.PoolClient) => Promise<T>) {
  const db = await app.connect();
  try {
    await db.query("begin");
    await db.query("select set_config('app.session', $1, true)", [hashToken(token)]);
    const result = await work(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    db.release();
  }
}
const signIn = (who: string) => as(who, async (db) => {
  const { rows } = await db.query("select app.sign_in_password($1, $2, '', $3) as answer",
    [`${who}@example.com`, scramble(DEMO_PASSWORD), hashToken(who)]);
  assert.equal(rows[0].answer, "ok");
});
const denied = { code: "42501" };
const storeTables = ["stores", "staff", "devices", "access_log", "items", "item_costs"];

test("every table has row rules switched on and belongs to a store", async () => {
  const { rows } = await admin.query(`
    select c.relname as name, c.relrowsecurity as rules, exists (select from pg_attribute a
      where a.attrelid = c.oid and a.attname = 'store_id' and a.attnotnull) as has_store
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`);
  assert.ok(rows.length >= 8);
  for (const table of rows) {
    assert.ok(table.rules, `${table.name} has no row rules`);
    assert.ok(table.has_store || table.name === "stores", `${table.name} has no store_id`);
  }
});

test("the app's account has no special powers", async () => {
  const { rows } = await app.query(
    "select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = current_user");
  assert.deepEqual(rows[0], { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
});

test("without signing in, every table looks empty", async () => {
  for (const token of ["", "made-up-token"]) {
    for (const table of storeTables) {
      const { rows } = await as(token, (db) => db.query(`select count(*)::int as n from ${table}`));
      assert.equal(rows[0].n, 0, table);
    }
  }
});

test("each store's admin reads only their own store, even when asking for the other", async () => {
  const { rows: stores } = await admin.query("select id, name from stores");
  for (const [who, storeName] of [["nora", "Maple Corner Market"], ["lena", "Harbor Street Grocery"]]) {
    await signIn(who);
    const mine = stores.find((s) => s.name === storeName)!.id;
    const other = stores.find((s) => s.name !== storeName)!.id;
    for (const table of ["staff", "items", "item_costs"]) {
      const own = await as(who, (db) => db.query(`select distinct store_id from ${table}`));
      assert.deepEqual(own.rows, [{ store_id: mine }], table);
      const theirs = await as(who, (db) => db.query(`select count(*)::int as n from ${table} where store_id = $1`, [other]));
      assert.equal(theirs.rows[0].n, 0, table);
    }
    const seen = await as(who, (db) => db.query("select name from stores"));
    assert.deepEqual(seen.rows, [{ name: storeName }]);
  }
});

test("sign-in does not leak to the next request on the same connection", async () => {
  await signIn("nora");
  const one = await app.connect();
  try {
    await one.query("begin");
    await one.query("select set_config('app.session', $1, true)", [hashToken("nora")]);
    assert.ok((await one.query("select from items")).rowCount);
    await one.query("commit");
    assert.equal((await one.query("select from items")).rowCount, 0);
  } finally {
    one.release();
  }
});

test("the database gives costs to cost roles and never to a team member", async () => {
  for (const [who, count] of [["nora", 6], ["theo", 6], ["iris", 6], ["sam", 0]] as const) {
    await signIn(who);
    assert.equal((await as(who, (db) => db.query("select from item_costs"))).rowCount, count, who);
    assert.equal((await as(who, (db) => db.query("select from items"))).rowCount, 6, who);
  }
});

test("the app's account cannot write to tables or read password and PIN hashes", async () => {
  await signIn("nora");
  for (const sql of [
    "update stores set name = 'x'",
    "insert into items (store_id, name, size, price_cents, source) select id, 'x', 'x', 1, 'x' from stores",
    "delete from item_costs",
    "update staff set role = 'admin'",
    "select password_hash from staff",
    "select pin_hash from staff",
    "select token_hash from devices",
    "select * from sessions",
    "select * from invites",
    "select app.start_session(null, 'password', null, false, 'x')",
    "select app.log_change('x', null)",
    "alter table items disable row level security",
  ]) {
    await assert.rejects(as("nora", (db) => db.query(sql)), denied, sql);
  }
});

test("the database refuses to link records from two stores", async () => {
  await assert.rejects(
    admin.query(`insert into item_costs (item_id, store_id, cost_cents, source)
      select i.id, s.id, 1, 'x' from items i join stores s on s.id <> i.store_id limit 1`),
    (e: { code: string }) => ["23503", "23505"].includes(e.code));
  await assert.rejects(
    admin.query(`insert into sessions (token_hash, store_id, staff_id, method, on_shared_device)
      select 'x', s.id, p.id, 'password', false from staff p join stores s on s.id <> p.store_id limit 1`),
    { code: "23503" });
});

test("two admins removing each other at the same moment leaves one", async () => {
  await admin.query(`update staff set role = 'admin' where email = 'theo@example.com'`);
  await Promise.all([signIn("nora"), signIn("theo")]);
  const { rows } = await admin.query("select id, email from staff where email in ('nora@example.com', 'theo@example.com')");
  const id = (who: string) => rows.find((r) => r.email.startsWith(who)).id;
  // Nora's removal of Theo is still being saved when Theo tries to remove Nora.
  let theosTry!: Promise<unknown>;
  await as("nora", async (db) => {
    await db.query("select app.remove_access($1)", [id("theo")]);
    theosTry = assert.rejects(as("theo", (db2) => db2.query("select app.remove_access($1)", [id("nora")])), denied);
    await Promise.race([theosTry, new Promise((r) => setTimeout(r, 300))]);
  });
  await theosTry;
  const left = await admin.query("select from staff where active and email = 'nora@example.com'");
  assert.equal(left.rowCount, 1);
});

test("easy PINs are recognised and never handed out", () => {
  for (const pin of ["0000", "7777", "1234", "9876"]) assert.ok(isEasyPin(pin), pin);
  for (const pin of ["2846", "1357", "1122", "9012"]) assert.ok(!isEasyPin(pin), pin);
  for (let i = 0; i < 2000; i++) {
    const pin = newTemporaryPin();
    assert.match(pin, /^\d{4}$/);
    assert.ok(!isEasyPin(pin));
  }
});
