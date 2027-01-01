import { NextResponse } from 'next/server'
import { adminOnly, fromAnotherSite, isId, ok, problem } from '@/lib/api'
import { type Choices, checkFile, FileProblem, LARGEST_FILE, saveFile } from '@/lib/products'
import { type Columns, fieldNames } from '@/lib/register-file'

const answers: Record<string, [number, string]> = {
  refused: [403, 'Only an admin using their own login can do this.'],
  id_used: [409, 'This upload was already used for another file. Choose the file again.'],
  changed: [409, 'Another file was saved since you checked this one. Check the new numbers, then save again.'],
  empty: [400, 'There are no products to save in this file.'],
}

const isPlace = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < most

function readColumns(value: unknown): Columns | undefined | false {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  const places = entries.map(([, at]) => at)
  return entries.every(([field, at]) => (fieldNames as string[]).includes(field) && isPlace(at, 200))
    && new Set(places).size === places.length ? value as Columns : false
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

/**
 * Takes an item list exported from the register. It answers with what the file would change, and saves
 * only when asked to with "save". The browser makes the ID, so a repeated request counts once.
 * The file itself is never stored.
 */
export async function POST(request: Request) {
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
  const columns = readColumns(about.columns)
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
  if (!bytes) return problem(413, 'This file is larger than 5 MB. Export only the item list, or save it as CSV.')
  const choices: Choices = { sheet: sheet as number | null, headingRow: headingRow as number | null | undefined, columns }
  try {
    if (save === undefined) return ok(await checkFile(session, bytes, choices))
    const { outcome, counts } = await saveFile(session, bytes, fileName, choices, id as string, basedOn as string | null)
    if (outcome === 'done') return ok({ ok: true, ...counts })
    const [status, message] = answers[outcome]
    return NextResponse.json({ message, reason: outcome }, { status })
  } catch (error) {
    if (error instanceof FileProblem) return problem(422, error.message)
    throw error
  }
}
