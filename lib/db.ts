import pg from 'pg'

const globals = globalThis as { aislehivePool?: pg.Pool }

function pool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  if (!globals.aislehivePool) {
    globals.aislehivePool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
    // A database restart drops idle connections. The next request opens a new one.
    globals.aislehivePool.on('error', (error) => console.error('Lost an idle database connection:', error.message))
  }
  return globals.aislehivePool
}

export async function query<Row extends pg.QueryResultRow>(sql: string, values: unknown[] = []) {
  return (await pool().query<Row>(sql, values)).rows
}

/** Runs queries as one signed-in person. The database works out their store and role itself. */
export async function asSession<T>(tokenHash: string, work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool().connect()
  let failure: Error | undefined
  try {
    await db.query('begin')
    await db.query(`select set_config('app.session', $1, true)`, [tokenHash])
    const result = await work(db)
    await db.query('commit')
    return result
  } catch (error) {
    failure = error as Error
    throw error
  } finally {
    // Passing the error discards the connection, so a half-finished sign-in can never be reused.
    db.release(failure)
  }
}
