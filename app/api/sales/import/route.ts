import { isDay } from '@/lib/days'
import { problem } from '@/lib/api'
import { refusal, takeFile } from '@/lib/file-request'
import { checkSales, latestDay, type SalesOutcome, saveSales } from '@/lib/sales'
import { type Period, periodFits, salesFieldNames } from '@/lib/sales-import'

const answers: Record<Exclude<SalesOutcome, 'done'>, [number, string]> = {
  refused: [403, 'Only an admin using their own login can do this.'],
  id_used: [409, 'This upload was already used for another file. Choose the file again.'],
  changed: [409, 'Another sales report was saved or undone since you checked this one. Check the new numbers, then save again.'],
  empty: [400, 'There are no sales to save in this file.'],
  same_file: [409, 'This file is already saved, so nothing was added. To change its days or columns, undo that upload first.'],
  bad_dates: [400, 'Check the days this report covers.'],
  overlap: [409, 'You already have one total for several days, and this report covers only some of them. Undo that upload first, or nothing would add up.'],
}

/** Undefined when nobody chose yet, null when they cleared it, false when it can't be right. */
function readDays(value: unknown): Period | null | undefined | false {
  if (value === undefined || value === null) return value
  const { from, to } = Object(value) as Record<string, unknown>
  return isDay(from) && isDay(to) && periodFits({ from, to }, latestDay()) ? { from, to } : false
}

/** Takes a sales report. It answers with what saving would do, and saves only when asked to with "save". */
export const POST = (request: Request) =>
  takeFile(request, salesFieldNames, 'This file is larger than 5 MB. Export fewer days, or save it as CSV.', async ({ session, bytes, fileName, choices, save, about }) => {
    const days = readDays(about.days)
    if (days === false) return problem(400, 'Choose days that have already happened, a year at most.')
    const all = { ...choices, days }
    if (!save) return checkSales(session, bytes, all)
    // The dates are never guessed when saving.
    if (!save.basedOn || (days === undefined)) return problem(400, 'Check the file before saving it.')
    const outcome = await saveSales(session, bytes, fileName, all, save.id, save.basedOn)
    return outcome === 'done' ? { ok: true } : refusal(outcome, answers[outcome])
  })
