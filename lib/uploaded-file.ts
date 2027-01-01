import 'server-only'
import { createHash } from 'node:crypto'
import { clean, decode, findHeadings, guessColumns, type Headings, readTable, type Table } from './register-file'
import { isZip, openWorkbook } from './xlsx'

// Reading a file exported from the register, whatever it holds.

export const LARGEST_FILE = 5_000_000
const MOST_ROWS = 50_000
const MOST_COLUMNS = 200

/** A message for the person, saying why a file can't be used. */
export class FileProblem extends Error {}

function readFile<F extends string>(bytes: Buffer, wantedSheet: number | null, guesses: Headings<F>, what: string): { rows: Table; sheets: string[]; sheet: number } {
  if (!bytes.length) throw new FileProblem('This file is empty.')
  if (isZip(bytes)) {
    let sheets, tables: Table[]
    try {
      sheets = openWorkbook(bytes)
      if (wantedSheet !== null && !sheets[wantedSheet]) throw new FileProblem('That sheet isn’t in the file.')
      tables = wantedSheet !== null ? [sheets[wantedSheet].read()] : sheets.slice(0, 20).map((sheet) => sheet.read())
    } catch (error) {
      if (error instanceof FileProblem) throw error
      throw new FileProblem('This Excel file couldn’t be read. Open it in Excel or Google Sheets, save it as CSV and choose that file.')
    }
    // The list is on the sheet with the most headings we recognize.
    const found = tables.map((rows) => {
      const at = findHeadings(rows, guesses)
      return at === null ? 0 : Object.keys(guessColumns(rows[at], guesses)).length
    })
    const best = found.indexOf(Math.max(...found))
    return { rows: tables[best], sheets: sheets.map((s) => s.name.slice(0, 100)), sheet: wantedSheet ?? best }
  }
  const start = bytes.subarray(0, 2000).toString('latin1')
  if (start.startsWith('\xd0\xcf\x11\xe0')) {
    throw new FileProblem('This is an older Excel file (.xls). Open it in Excel or Google Sheets, save it as CSV or .xlsx and choose that file.')
  }
  const text = start.startsWith('%PDF') || /^\s*<(!doctype|html|table|\?xml)/i.test(start.replace(/^\xef\xbb\xbf/, '')) ? null : decode(bytes)
  if (text === null) throw new FileProblem(`This isn’t a file AisleHive can read. Export the ${what} as CSV or Excel (.xlsx).`)
  const { rows, openQuote } = readTable(text)
  if (openQuote) throw new FileProblem(`A quote mark that starts on row ${openQuote} never ends, so the rows after it can’t be read safely. Fix that row and choose the file again.`)
  return { rows, sheets: [], sheet: 0 }
}

export type FileChoices = { sheet: number | null; headingRow?: number | null }

/** Reads the rows and finds the headings, or uses the ones the person chose. */
export function openFile<F extends string>(bytes: Buffer, choices: FileChoices, guesses: Headings<F>, what: string) {
  const { rows, sheets, sheet } = readFile(bytes, choices.sheet, guesses, what)
  if (rows.length > MOST_ROWS) throw new FileProblem('This file has more than 50,000 rows. Split it into smaller files.')
  const headingRow = choices.headingRow === undefined ? findHeadings(rows, guesses) : choices.headingRow
  const width = Math.min(MOST_COLUMNS, rows.reduce((most, row) => Math.max(most, row.length), 0))
  const headings = headingRow === null ? [] : Array.from({ length: width }, (_, i) => clean(rows[headingRow]?.[i]).slice(0, 100))
  return { rows, sheets, sheet, headingRow, width, headings, fileHash: createHash('sha256').update(bytes).digest('hex') }
}
export type OpenFile = ReturnType<typeof openFile>

export type FileView = {
  sheets: string[]; sheet: number; headingRow: number | null
  /** The first rows, for choosing where the headings are. */
  firstRows: string[]
  columnChoices: { heading: string; examples: string[] }[]
}
/** What the screen needs so a person can check how the file was read. */
export function viewOf({ rows, sheets, sheet, headingRow, width, headings }: OpenFile): FileView {
  const body = rows.slice(headingRow === null ? 0 : headingRow + 1, 200)
  return {
    sheets, sheet, headingRow,
    firstRows: rows.slice(0, 20).map((row) => row.map(clean).filter(Boolean).join(' · ').slice(0, 80)),
    columnChoices: Array.from({ length: width }, (_, i) => ({
      heading: headings[i] ?? '',
      examples: body.map((row) => clean(row[i]).slice(0, 40)).filter(Boolean).slice(0, 3),
    })),
  }
}
