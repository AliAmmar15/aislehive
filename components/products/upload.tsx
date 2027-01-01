'use client'
import { Check } from 'lucide-react'
import Link from 'next/link'
import { ChooseFile, type Chosen, ColumnMatches, FileLayout, useFileUpload } from '@/components/file-upload'
import { ago } from '@/lib/deliveries'
import { dollars } from '@/lib/money'
import type { FileCheck } from '@/lib/products'
import { fields } from '@/lib/register-file'
import { some } from './count'
import { Changes, Problems } from './parts'

type Saved = { added: number; changed: number; unchanged: number; skipped: number }
const chosen = ({ sheets, sheet, headingRow, columns }: FileCheck): Chosen => ({ sheet: sheets.length ? sheet : null, headingRow, columns })

export function UploadItems() {
  const upload = useFileUpload<FileCheck, Saved>('/api/products/import', chosen)
  const { file, check, setCheck, busy, saved, result, look, save, trouble } = upload

  if (saved) {
    return (
      <section className="panel suggested empty">
        <span className="check"><Check aria-hidden size={26} strokeWidth={2.5} /></span>
        <h2 tabIndex={-1} ref={result}>Item list saved</h2>
        <p>
          {some(saved.added, 'product')} added, {saved.changed} changed, {saved.unchanged} the same.
          {saved.skipped > 0 && ` ${some(saved.skipped, 'row')} left out.`}
        </p>
        <div className="actions">
          <Link className="button pine" href="/products" prefetch={false}>See products</Link>
          <Link className="button" href={`/products/files/${saved.id}`} prefetch={false}>See this upload</Link>
        </div>
      </section>
    )
  }

  if (!file || !check) {
    return (
      <ChooseFile upload={upload} title="Choose the item list from your register">
        <p>Export it as CSV or Excel (.xlsx). You’ll check how it was read first. Nothing is saved until you tap Save.</p>
      </ChooseFile>
    )
  }

  const { preview, sameFile } = check
  return (
    <>
      <FileLayout upload={upload} view={check} look={look} />
      <ColumnMatches
        fields={fields} needed={['name']} check={check} saving={busy === 'saving'}
        hints={{ size: 'Added to the end of the name.', cost: 'Use the cost of one, not of a case.' }}
        onChange={(columns) => { setCheck({ ...check, columns }); look({ ...chosen(check), columns }) }}
      />

      {!preview && (
        <section className="panel amber"><h2>Which column is the name?</h2><p>Choose it above to see your products.</p></section>
      )}
      {preview && (
        <>
          {preview.sample.length > 0 && (
            <section className="stack">
              <h2 className="section-title">The first products, as AisleHive reads them</h2>
              <ul className="list">
                {preview.sample.map((row) => (
                  <li key={row.row}>
                    <div><strong>{row.name}</strong><span>{[row.barcode && `Barcode ${row.barcode}`, row.code && `Item number ${row.code}`, row.department].filter(Boolean).join(' · ')}</span></div>
                    <div><strong>{row.price === null ? 'No price' : dollars(row.price)}</strong><span>{row.cost === null ? 'No cost' : `Cost ${dollars(row.cost)}`}</span></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {preview.wholePrices && (
            <section className="panel amber">
              <h2>Are these prices in dollars?</h2>
              <p>No price in this file has cents. If 449 should be $4.49, don’t save this file. Export it again with prices in dollars.</p>
            </section>
          )}
          {sameFile && (
            <section className="panel amber">
              <h2>{sameFile.newest ? 'You already saved this file' : 'This is an older file'}</h2>
              <p>
                {sameFile.newest ? `It was saved ${ago(sameFile.at)}. Saving it again with the same columns changes nothing.`
                  : `It was saved ${ago(sameFile.at)}, and a newer file came after it. Saving it again can bring back old prices.`}
              </p>
            </section>
          )}
          <Changes changes={preview.changes} total={preview.changeCount} />
          <Problems problems={preview.problems} total={preview.problemCount} />
          <section className="pine-card" aria-label="Save this item list" aria-busy={busy === 'checking'}>
            <h2>{preview.ready ? `${some(preview.ready, 'product')} ready to save` : 'Nothing to save yet'}</h2>
            <ul className="plan-counts">
              <li><strong>{preview.added}</strong> new</li>
              <li><strong>{preview.changed}</strong> changed</li>
              <li><strong>{preview.unchanged}</strong> the same</li>
              <li><strong>{preview.skipped}</strong> {preview.skipped === 1 ? 'row' : 'rows'} left out</li>
            </ul>
            {preview.noPrice > 0 && <p>{some(preview.noPrice, 'row')} without a price.</p>}
            {preview.rounded > 0 && <p>{some(preview.rounded, 'amount')} rounded to the nearest cent.</p>}
            {preview.missing > 0 && <p>{some(preview.missing, 'product')} you already have {preview.missing === 1 ? 'isn’t' : 'aren’t'} in this file. Nothing is deleted.</p>}
            {trouble}
            <button className="mint" disabled={!!busy || !preview.ready} onClick={save}>
              {busy === 'saving' ? 'Saving…' : busy === 'checking' ? 'Checking…' : `Save ${some(preview.ready, 'product')}`}
            </button>
          </section>
        </>
      )}
      {!preview && trouble}
    </>
  )
}
