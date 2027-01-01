'use client'
import { Check, FileSpreadsheet, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ago } from '@/lib/deliveries'
import { dollars } from '@/lib/money'
import type { FileCheck } from '@/lib/products'
import { type Columns, type Field, fieldNames, fields } from '@/lib/register-file'
import { some } from './count'
import { Changes, Problems } from './parts'

type Chosen = { sheet: number | null; headingRow?: number | null; columns?: Columns }
type Saved = { id: string; added: number; changed: number; unchanged: number; skipped: number }

async function post(file: File, about: object): Promise<{ json?: any; message?: string; reason?: string; lost?: boolean }> {
  let response: Response
  try {
    response = await fetch('/api/products/import', {
      method: 'POST', body: file, signal: AbortSignal.timeout(90_000),
      headers: { 'Content-Type': 'application/octet-stream', 'X-File': encodeURIComponent(JSON.stringify({ fileName: file.name.slice(0, 200), ...about })) },
    })
  } catch {
    return { lost: true }
  }
  const json = await response.json().catch(() => null)
  if (response.ok && json) return { json }
  // An answer without a message may not be ours, so it says nothing about what was saved.
  return json?.message ? { message: json.message, reason: json.reason } : { lost: true }
}

export function UploadItems() {
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<FileCheck | null>(null)
  const [busy, setBusy] = useState<'checking' | 'saving' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<Saved | null>(null)
  // The same ID is sent again after a lost reply, so nothing is saved twice.
  const saveId = useRef('')
  const newest = useRef(0)
  const result = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (saved || check) result.current?.focus() }, [saved, !!check])

  async function look(at: File, chosen: Chosen, keepError = false) {
    const turn = ++newest.current
    setBusy('checking')
    if (!keepError) setError(null)
    saveId.current = crypto.randomUUID()
    const { json, message } = await post(at, chosen)
    if (turn !== newest.current) return
    setBusy(null)
    if (json) setCheck(json)
    else setError(message ?? 'The file couldn’t be checked. Nothing was saved. Check your connection and try again.')
    return !!json
  }

  function pick(picked: File | undefined) {
    if (!picked) return
    setCheck(null)
    setFile(picked)
    look(picked, { sheet: null })
  }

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

  const chooser = (label: string, main: boolean) => (
    <label className={`button ${main ? 'pine' : ''}`}>
      {label}
      <input className="hidden-input" type="file" disabled={busy === 'saving'} onChange={(event) => { pick(event.target.files?.[0]); event.target.value = '' }} />
    </label>
  )
  const trouble = error && (
    <section className="panel trouble" role="alert">
      <TriangleAlert aria-hidden size={22} />
      <p>{error}</p>
      {file && !check && !busy && <button onClick={() => look(file, { sheet: null })}>Try again</button>}
    </section>
  )

  if (!file || !check) {
    return (
      <>
        {trouble}
        <section className="panel">
          <FileSpreadsheet aria-hidden size={28} />
          <h2>Choose the item list from your register</h2>
          <p>Export it as CSV or Excel (.xlsx). You’ll check how it was read first. Nothing is saved until you tap Save.</p>
          {chooser(file ? 'Choose another file' : 'Choose a file', !file)}
        </section>
        {busy && (
          <div aria-busy="true">
            <p role="status" className="note">Reading {file?.name}…</p>
            <div className="shapes" aria-hidden><i /><i /><i className="shape-card" /></div>
          </div>
        )}
      </>
    )
  }

  const { columns, columnChoices, headingRow, sheets, sheet, firstRows, preview, sameFile } = check
  const current: Chosen = { sheet: sheets.length ? sheet : null, headingRow, columns }
  const setColumn = (field: Field, value: string) => {
    const next: Columns = { ...columns }
    delete next[field]
    if (value !== '') {
      // One column holds one thing, so choosing it here takes it from where it was.
      for (const other of fieldNames) if (next[other] === Number(value)) delete next[other]
      next[field] = Number(value)
    }
    setCheck({ ...check, columns: next })
    look(file, { ...current, columns: next })
  }

  async function save() {
    setBusy('saving')
    setError(null)
    const { json, message, reason } = await post(file!, { ...current, save: { id: saveId.current, basedOn: check!.basedOn } })
    if (json) return setSaved({ id: saveId.current, ...json })
    setBusy(null)
    setError(message ?? 'The connection was lost, so we don’t know if this was saved. Tap Save again. It won’t be saved twice.')
    if (reason === 'changed') await look(file!, current, true)
  }

  return (
    <>
      <section className="panel">
        <h2 tabIndex={-1} ref={result}>{file.name}</h2>
        <p className="note">Check each match below. Change any that are wrong.</p>
        {sheets.length > 1 && (
          <label>
            Sheet
            <select value={sheet} disabled={!!busy} onChange={(event) => look(file, { sheet: Number(event.target.value) })}>
              {sheets.map((name, i) => <option key={i} value={i}>{name}</option>)}
            </select>
          </label>
        )}
        <label>
          Column headings
          <select
            value={headingRow ?? ''} disabled={!!busy}
            onChange={(event) => look(file, { sheet: current.sheet, headingRow: event.target.value === '' ? null : Number(event.target.value) })}
          >
            <option value="">This file has no headings</option>
            {firstRows.map((row, i) => row && <option key={i} value={i}>Row {i + 1}: {row}</option>)}
          </select>
        </label>
        {chooser('Choose another file', false)}
      </section>

      <section className="panel">
        <h2>Columns</h2>
        {check.remembered && <p className="note">Matched the same way as last time.</p>}
        {fieldNames.map((field) => {
          const at = columns[field]
          return (
            <label key={field}>
              {fields[field]}{field === 'name' && ' (needed)'}
              <select value={at ?? ''} disabled={busy === 'saving'} onChange={(event) => setColumn(field, event.target.value)} aria-describedby={`${field}-examples`}>
                <option value="">Not in this file</option>
                {columnChoices.map(({ heading, examples }, i) => (
                  <option key={i} value={i}>{heading || `Column ${i + 1}`}{!heading && examples[0] ? `: ${examples[0]}` : ''}</option>
                ))}
              </select>
              <span className="note" id={`${field}-examples`}>
                {at !== undefined && (columnChoices[at]?.examples.length ? `Such as ${columnChoices[at].examples.join(' · ')}` : 'This column is empty.')}
                {at === undefined && field === 'size' && 'Added to the end of the name.'}
                {at === undefined && field === 'cost' && 'Use the cost of one, not of a case.'}
              </span>
            </label>
          )
        })}
      </section>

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
