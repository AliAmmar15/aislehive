'use client'
import { Check } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ChooseFile, type Chosen, ColumnMatches, FileLayout, useFileUpload } from '@/components/file-upload'
import { some } from '@/components/products/count'
import { Problems } from '@/components/products/parts'
import { daysName, isDay } from '@/lib/days'
import { ago } from '@/lib/deliveries'
import { money } from '@/lib/money'
import type { SalesCheck } from '@/lib/sales'
import { type Period, periodFits, salesFields, salesProblemText } from '@/lib/sales-import'
import { units } from './units'

const chosen = ({ sheets, sheet, headingRow, columns, days }: SalesCheck): Chosen => ({ sheet: sheets.length ? sheet : null, headingRow, columns, days })

/** Most registers leave the dates out of the file, so a person has to say which days it covers. */
function Days({ days, saving, onChange }: { days: Period | null; saving: boolean; onChange: (days: Period) => void }) {
  const [from, setFrom] = useState(days?.from ?? ''), [to, setTo] = useState(days?.to ?? '')
  const today = new Date().toLocaleDateString('en-CA')
  const ready = isDay(from) && isDay(to)
  const wrong = ready && !periodFits({ from, to }, today)
  const change = (first: string, last: string) => {
    setFrom(first)
    setTo(last)
    if (isDay(first) && isDay(last) && periodFits({ from: first, to: last }, today)) onChange({ from: first, to: last })
  }
  return (
    <section className={`panel ${ready && !wrong ? '' : 'amber'}`}>
      <h2>Which days does this report cover?</h2>
      <p>{days ? 'Check that these are the days you chose on the register.' : 'The file doesn’t say. Use the days you chose on the register.'}</p>
      <div className="pair">
        <label>First day<input type="date" value={from} max={today} disabled={saving} onChange={(event) => change(event.target.value, to && to >= event.target.value ? to : event.target.value)} /></label>
        <label>Last day<input type="date" value={to} min={from} max={today} disabled={saving} onChange={(event) => change(from, event.target.value)} /></label>
      </div>
      {wrong && <p role="alert" className="error">Choose days that have already happened, a year at most.</p>}
      <p className="note">For daily totals, export one day at a time, or a report with a date on each row.</p>
    </section>
  )
}

export function UploadSales() {
  const upload = useFileUpload<SalesCheck, object>('/api/sales/import', chosen)
  const { file, check, setCheck, busy, saved, result, look, save, trouble } = upload

  if (saved) {
    return (
      <section className="panel suggested empty">
        <span className="check"><Check aria-hidden size={26} strokeWidth={2.5} /></span>
        <h2 tabIndex={-1} ref={result}>Sales saved</h2>
        {check?.preview?.from && <p>{money(check.preview.totalCents)} for {daysName(check.preview.from, check.preview.to!)}.</p>}
        <div className="actions">
          <Link className="button pine" href="/sales" prefetch={false}>See sales</Link>
          <Link className="button" href={`/sales/files/${saved.id}`} prefetch={false}>See this upload</Link>
        </div>
      </section>
    )
  }
  if (!file || !check) {
    return (
      <ChooseFile upload={upload} title="Choose a sales report from your register">
        <p>Look for a report called “sales by item” or “item sales”, and export it as CSV or Excel (.xlsx). You’ll check how it was read first. Nothing is saved until you tap Save.</p>
      </ChooseFile>
    )
  }

  const { preview, sameFile, columns } = check
  const blocked = !!sameFile || !!preview?.clashes.length || !!preview?.needsDays || !preview?.ready
  return (
    <>
      <FileLayout upload={upload} view={check} look={look} />
      <ColumnMatches
        fields={salesFields} needed={['name', 'amount']} check={check} saving={busy === 'saving'}
        hints={{
          size: 'Added to the end of the name.', quantity: 'Without this, AisleHive can’t tell how fast items sell.',
          amount: 'Use net sales: after discounts and refunds, before tax.', date: 'Choose the days below instead.',
        }}
        onChange={(next) => { setCheck({ ...check, columns: next }); look({ ...chosen(check), columns: next }) }}
      />
      {!preview && (
        <section className="panel amber"><h2>Which columns are the name and the sales amount?</h2><p>Choose them above to see the total.</p></section>
      )}
      {preview && columns.date === undefined && (
        <Days key={file.name + check.headingRow} days={check.days} saving={busy === 'saving'} onChange={(days) => look({ ...chosen(check), days })} />
      )}
      {preview && (
        <>
          {preview.sample.length > 0 && (
            <section className="stack">
              <h2 className="section-title">The first rows, as AisleHive reads them</h2>
              <ul className="list">
                {preview.sample.map((row) => (
                  <li key={row.row}>
                    <div><strong>{row.name}</strong><span>{[row.barcode && `Barcode ${row.barcode}`, row.code && `Item number ${row.code}`, row.department].filter(Boolean).join(' · ')}</span></div>
                    <div><strong>{money(row.cents)}</strong><span>{row.quantity === null ? 'No quantity' : `${units(row.quantity)} sold`}</span></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {sameFile && (
            <section className="panel amber">
              <h2>You already saved this file</h2>
              <p>It was saved {ago(sameFile.at)} and counts once. If its days or columns were wrong, undo that upload first, then choose the file again.</p>
              <Link className="button" href={`/sales/files/${sameFile.id}`} prefetch={false}>See that upload</Link>
            </section>
          )}
          {!sameFile && preview.clashes.length > 0 && (
            <section className="panel amber">
              <h2>These days overlap an earlier report</h2>
              <p>{preview.clashes[0].fileName} has one total for {daysName(preview.clashes[0].from, preview.clashes[0].to)}. This report covers only some of those days, so saving both would count them twice.</p>
              <p>Upload a report for all of those days, or undo the earlier one first.</p>
              <Link className="button" href={`/sales/files/${preview.clashes[0].importId}`} prefetch={false}>See the earlier upload</Link>
            </section>
          )}
          {!sameFile && preview.replaces.length > 0 && (
            <section className="stack">
              <h2 className="section-title">{some(preview.replaceCount, 'earlier total')} would be replaced</h2>
              <ul className="list">
                {preview.replaces.slice(0, 7).map((old) => (
                  <li key={`${old.from}${old.importId}`}>
                    <div><strong>{daysName(old.from, old.to)}</strong><span>From {old.fileName}</span></div>
                    {/* A longer report has no amount for just these days. */}
                    <strong>{preview.periods.some((p) => p.from === old.from && p.to === old.to) ? `${money(old.cents)} to ${money(old.newCents)}` : money(old.cents)}</strong>
                  </li>
                ))}
              </ul>
              {preview.periods[0].from !== preview.periods[0].to && preview.replaces.some((old) => old.from === old.to) && (
                <p className="note">You have some of these days one by one. This report has only one total for all of them, so their daily totals would no longer show.</p>
              )}
            </section>
          )}
          {preview.utc && <section className="panel amber"><h2>Check the days</h2><p>The times in this file are in UTC, not your store’s time. Evening sales may be counted on the next day.</p></section>}
          {preview.reportTotal && !preview.reportTotal.same && (
            <section className="panel amber">
              <h2>The totals don’t match</h2>
              <p>Row {preview.reportTotal.row} of the report says {money(preview.reportTotal.cents)}. AisleHive adds up to {money(preview.totalCents)}.</p>
              <p>A wrong column, a row that was left out or a subtotal inside the list can cause this. Check before you save.</p>
            </section>
          )}
          <Problems problems={preview.problems} total={preview.problemCount} text={salesProblemText} />
          <section className="pine-card" aria-label="Save this sales report" aria-busy={busy === 'checking'}>
            <div className="stack-small">
              <h2>{preview.from ? daysName(preview.from, preview.to!) : 'Sales in this report'}</h2>
              <p className="metric">{money(preview.totalCents)}</p>
              <p>{preview.reportTotal?.same ? `The same as the report’s own total on row ${preview.reportTotal.row}.` : 'Compare this with the total on your register’s report.'}</p>
            </div>
            <ul className="plan-counts">
              <li><strong>{preview.ready}</strong> {preview.ready === 1 ? 'row' : 'rows'}</li>
              <li><strong>{preview.skipped}</strong> left out</li>
            </ul>
            {preview.periodCount > 1 && <p>{preview.periodCount} days, each with its own total.</p>}
            {preview.noItemCents > 0 && <p>{money(preview.noItemCents)} was rung without an item.</p>}
            {!preview.hasProducts ? <p>You have no item list yet. These sales join your products once you upload one.</p>
              : preview.unlisted > 0 && <p>{some(preview.unlisted, 'row')} {preview.unlisted === 1 ? 'isn’t' : 'aren’t'} in your item list. The sales still count.</p>}
            {preview.notSold > 0 && <p>{some(preview.notSold, 'item')} that didn’t sell {preview.notSold === 1 ? 'isn’t' : 'aren’t'} saved.</p>}
            {preview.rounded > 0 && <p>{some(preview.rounded, 'amount')} rounded to the nearest cent.</p>}
            {trouble}
            <button className="mint" disabled={!!busy || blocked} onClick={save}>
              {busy === 'saving' ? 'Saving…' : busy === 'checking' ? 'Checking…' : preview.needsDays ? 'Choose the days first' : 'Save these sales'}
            </button>
          </section>
        </>
      )}
      {!preview && trouble}
    </>
  )
}
