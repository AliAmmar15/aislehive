// Reads the words and numbers in an Excel file (.xlsx), which is a zip of XML files. Formulas, macros,
// links and styles are never read or run.
import { inflateRawSync } from 'node:zlib'
import type { Table } from './register-file.ts'

/** Limits what a small file can unpack to. */
const LARGEST_PART = 60_000_000
const MOST_COLUMNS = 200
const MOST_ROWS = 60_000

function unzip(file: Buffer) {
  const end = file.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0) throw new Error('Not a zip')
  const parts = new Map<string, () => string>()
  let at = file.readUInt32LE(end + 16)
  for (let n = file.readUInt16LE(end + 10); n > 0; n--) {
    if (file.readUInt32LE(at) !== 0x02014b50) throw new Error('Damaged zip')
    const method = file.readUInt16LE(at + 10), size = file.readUInt32LE(at + 20), local = file.readUInt32LE(at + 42)
    const nameLength = file.readUInt16LE(at + 28)
    const name = file.toString('utf8', at + 46, at + 46 + nameLength)
    parts.set(name, () => {
      const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28)
      const packed = file.subarray(start, start + size)
      if (method === 0) return packed.toString('utf8')
      if (method !== 8) throw new Error('Unknown packing')
      return inflateRawSync(packed, { maxOutputLength: LARGEST_PART }).toString('utf8')
    })
    at += 46 + nameLength + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32)
  }
  return parts
}

const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plainText = (xml: string) => xml.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name: string) => {
  if (name[0] !== '#') return named[name] ?? all
  const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  return code <= 0x10ffff ? String.fromCodePoint(code) : ''
})
const attribute = (tag: string, name: string) => {
  const found = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`))
  return found ? plainText(found[1] ?? found[2]) : null
}
/** Some programs write <x:row> instead of <row>. */
const withoutPrefixes = (xml: string) => xml.replace(/<(\/?)[a-z]\w*:(?=\w)/gi, '<$1')
const textIn = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => plainText(m[1])).join('')

const columnOf = (reference: string) =>
  [...reference.match(/^[A-Z]+/)?.[0] ?? ''].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1

/** Excel keeps 4.49 as 4.4900000000000002 and long barcodes as 4.9E+10. */
const number = (text: string) => {
  const value = Number(text)
  if (text === '' || !Number.isFinite(value)) return text
  return Number.isInteger(value) && Math.abs(value) < 1e15 ? value.toFixed(0) : String(Number(value.toPrecision(15)))
}

export const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b

/** Each sheet's name, and a way to read it. Throws if the file is damaged. */
export function openWorkbook(file: Buffer): { name: string; read: () => Table }[] {
  const parts = unzip(file)
  const xml = (name: string) => withoutPrefixes(parts.get(name)?.() ?? '')
  const targets = new Map([...xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)>/g)]
    .map(([, tag]) => [attribute(tag, 'Id'), attribute(tag, 'Target')] as const))
  let shared: string[] | null = null
  const sharedText = () => shared ??=
    [...xml('xl/sharedStrings.xml').matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textIn(m[1] ?? ''))
  // "r:id" has lost its prefix only on tags, never on attributes.
  const sheets = [...xml('xl/workbook.xml').matchAll(/<sheet\b([^>]*)>/g)].flatMap(([, tag]) => {
    const target = targets.get(tag.match(/\s\w+:id\s*=\s*["']([^"']*)/)?.[1] ?? '')
    const path = target && (target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    return path && parts.has(path) ? [{ name: attribute(tag, 'name') ?? 'Sheet', path }] : []
  })
  if (!sheets.length) throw new Error('No sheets')

  return sheets.map(({ name, path }) => ({
    name,
    read: () => {
      const rows: Table = []
      for (const [, rowTag, inside] of xml(path).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        // Empty rows are often left out of the file, so the row's own number keeps the place.
        const at = Number(attribute(rowTag, 'r') ?? rows.length + 1) - 1
        if (!(at >= 0 && at < MOST_ROWS)) throw new Error('Too many rows')
        while (rows.length <= at) rows.push([])
        const row = rows[at]
        for (const [, tag, cell = ''] of (inside ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const reference = attribute(tag, 'r'), type = attribute(tag, 't')
          const column = reference ? columnOf(reference) : row.length
          if (!(column >= 0 && column < MOST_COLUMNS)) continue
          const value = plainText(cell.match(/<v(?:\s[^>]*)?>([^<]*)<\/v>/)?.[1] ?? '')
          while (row.length <= column) row.push('')
          row[column] = type === 's' ? sharedText()[Number(value)] ?? ''
            : type === 'inlineStr' ? textIn(cell)
              : type === 'e' ? ''
                : type === 'str' || type === 'b' || type === 'd' ? value : number(value)
        }
      }
      return rows
    },
  }))
}
