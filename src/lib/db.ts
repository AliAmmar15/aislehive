import pg from "pg";

let pool: Promise<pg.Pool> | undefined;

async function connect() {
  const newPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  // An idle connection dropping must not crash the server; the next query reconnects.
  newPool.on("error", (error) => console.error("Database connection lost:", error.message));
  try {
    // Refuse to run with an account that could ignore the store separation rules.
    const { rows } = await newPool.query(`
      select r.rolsuper or r.rolbypassrls or pg_has_role(current_user, c.relowner, 'member') as unsafe
      from pg_roles r, pg_class c
      where r.rolname = current_user and c.oid = 'public.stores'::regclass`);
    if (rows[0].unsafe) {
      throw new Error("DATABASE_URL uses an account that can bypass store separation. Use aislehive_app.");
    }
    return newPool;
  } catch (error) {
    await newPool.end();
    throw error;
  }
}

/**
 * Runs database work as whoever holds this sign-in token. The database works out the person,
 * store and role from the token, so nothing here chooses a store.
 */
export async function asSession<T>(tokenHash: string, work: (db: pg.PoolClient) => Promise<T>) {
  pool ??= connect().catch((error) => {
    pool = undefined;
    throw error;
  });
  const db = await (await pool).connect();
  let broken: Error | undefined;
  try {
    await db.query("begin");
    // "true" limits this to the current transaction, so it cannot leak to the next request.
    await db.query("select set_config('app.session', $1, true)", [tokenHash]);
    const result = await work(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback").catch((e) => (broken = e));
    throw error;
  } finally {
    db.release(broken);
  }
}
