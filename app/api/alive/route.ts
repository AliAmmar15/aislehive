import { ok, problem } from '@/lib/api'
import { query } from '@/lib/db'

export const dynamic = 'force-dynamic'

/** The "No signal" pages ask this before they reload. It says nothing about anyone. */
export const GET = () => query('select 1').then(() => ok({ alive: true }), () => problem(503, 'Not ready yet.'))
