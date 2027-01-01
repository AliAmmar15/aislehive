import 'server-only'
import { NextResponse } from 'next/server'
import { adminOnly, fromAnotherSite, isId, ok, problem } from './api'
import type { Session } from './session'
import { FileProblem, LARGEST_FILE } from './uploaded-file'

const isPlace = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < most

function readColumns<F extends string>(value: unknown, fields: readonly F[]): Partial<Record<F, number>> | undefined | false {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  const places = entries.map(([, at]) => at)
  return entries.every(([field, at]) => (fields as readonly string[]).includes(field) && isPlace(at, 200))
    && new Set(places).size === places.length ? value as Partial<Record<F, number>> : false
}

/** Stops reading as soon as the file is too large. */
async function readBytes(request: Request) {
  const parts: Uint8Array[] = []
  let size = 0
  const reader = request.body?.getReader()
  for (;;) {
    const part = await reader?.read()
    if (!part || part.done) return Buffer.concat(parts)
    size += part.value.length
    if (size > LARGEST_FILE) return reader?.cancel().then(() => null)
    parts.push(part.value)
  }
}

export type Upload<F extends string> = {
  session: Session; bytes: Buffer; fileName: string
  choices: { sheet: number | null; headingRow?: number | null; columns?: Partial<Record<F, number>> }
  /** Set when the person checked the file and asked to save it. */
  save: { id: string; basedOn: string | null } | null
  about: Record<string, unknown>
}

/**
 * Takes a file exported from the register, from an admin using their own login. The browser makes the
 * ID, so a repeated request counts once. The file itself is never stored.
 */
export async function takeFile<F extends string>(
  request: Request, fields: readonly F[], tooLarge: string, work: (upload: Upload<F>) => Promise<object | NextResponse>,
) {
  if (fromAnotherSite(request)) return problem(403, 'This request came from another website.')
  if (!request.headers.get('content-type')?.startsWith('application/octet-stream')) return problem(415, 'Expected a file.')
  const session = await adminOnly()
  if (session instanceof NextResponse) return session

  let about: Record<string, unknown> | null = null
  try {
    about = JSON.parse(decodeURIComponent(request.headers.get('x-file') ?? ''))
  } catch {}
  if (!about || typeof about !== 'object') return problem(400, 'Missing file details.')
  const { sheet = null, headingRow, save } = about
  const fileName = typeof about.fileName === 'string' ? about.fileName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : ''
  const columns = readColumns(about.columns, fields)
  if (!fileName || (sheet !== null && !isPlace(sheet, 200)) || (headingRow !== undefined && headingRow !== null && !isPlace(headingRow, 20))) {
    return problem(400, 'Missing file details.')
  }
  if (columns === false) return problem(400, 'Choose a different column for each detail.')
  const { id, basedOn } = (save && typeof save === 'object' ? save : {}) as Record<string, unknown>
  // Saving needs the exact choices the person checked, never new guesses.
  if (save !== undefined && (!isId(id) || (basedOn !== null && !isId(basedOn)) || !columns || headingRow === undefined)) {
    return problem(400, 'Check the file before saving it.')
  }

  const bytes = await readBytes(request)
  if (!bytes) return problem(413, tooLarge)
  try {
    const answer = await work({
      session, bytes, fileName, about,
      choices: { sheet: sheet as number | null, headingRow: headingRow as number | null | undefined, columns },
      save: save === undefined ? null : { id: id as string, basedOn: basedOn as string | null },
    })
    return answer instanceof NextResponse ? answer : ok(answer)
  } catch (error) {
    if (error instanceof FileProblem) return problem(422, error.message)
    throw error
  }
}

/** An answer the screen can tell apart by its reason. */
export const refusal = (reason: string, [status, message]: [number, string]) => NextResponse.json({ message, reason }, { status })
