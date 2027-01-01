import { refusal, takeFile } from '@/lib/file-request'
import { checkFile, saveFile } from '@/lib/products'
import { fieldNames } from '@/lib/register-file'

const answers: Record<string, [number, string]> = {
  refused: [403, 'Only an admin using their own login can do this.'],
  id_used: [409, 'This upload was already used for another file. Choose the file again.'],
  changed: [409, 'Another file was saved since you checked this one. Check the new numbers, then save again.'],
  empty: [400, 'There are no products to save in this file.'],
}

/** Takes an item list. It answers with what the file would change, and saves only when asked to with "save". */
export const POST = (request: Request) =>
  takeFile(request, fieldNames, 'This file is larger than 5 MB. Export only the item list, or save it as CSV.', async ({ session, bytes, fileName, choices, save }) => {
    if (!save) return checkFile(session, bytes, choices)
    const { outcome, counts } = await saveFile(session, bytes, fileName, choices, save.id, save.basedOn)
    return outcome === 'done' ? { ok: true, ...counts } : refusal(outcome, answers[outcome])
  })
