'use client'
import { FileSpreadsheet, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { FileView } from '@/lib/uploaded-file'

// Choosing a file from the register, checking how it was read and saving it. Item lists and sales reports share this.

type Places = Partial<Record<string, number>>
/** What every check of a file answers with. */
type Checked = FileView & { columns: Places; remembered: boolean; basedOn: string | null }
export type Chosen = { sheet: number | null; headingRow?: number | null; columns?: Places; [more: string]: unknown }

async function post(path: string, file: File, about: object): Promise<{ json?: any; message?: string; reason?: string; lost?: boolean }> {
  let response: Response
  try {
    response = await fetch(path, {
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

/** `current` gives the choices to save, exactly as they were checked. */
export function useFileUpload<Check extends Checked, Saved>(path: string, current: (check: Check) => Chosen) {
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [busy, setBusy] = useState<'checking' | 'saving' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<(Saved & { id: string }) | null>(null)
  // The same ID is sent again after a lost reply, so nothing is saved twice.
  const saveId = useRef('')
  const newest = useRef(0)
  const result = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (saved || check) result.current?.focus() }, [saved, !!check])

  async function look(chosen: Chosen, at = file!, keepError = false) {
    const turn = ++newest.current
    setBusy('checking')
    if (!keepError) setError(null)
    saveId.current = crypto.randomUUID()
    const { json, message } = await post(path, at, chosen)
    if (turn !== newest.current) return
    setBusy(null)
    if (json) setCheck(json)
    else setError(message ?? 'The file couldn’t be checked. Nothing was saved. Check your connection and try again.')
  }

  function pick(picked: File | undefined) {
    if (!picked) return
    setCheck(null)
    setFile(picked)
    look({ sheet: null }, picked)
  }

  async function save() {
    setBusy('saving')
    setError(null)
    const { json, message, reason } = await post(path, file!, { ...current(check!), save: { id: saveId.current, basedOn: check!.basedOn } })
    if (json) return setSaved({ id: saveId.current, ...json })
    setBusy(null)
    setError(message ?? 'The connection was lost, so we don’t know if this was saved. Tap Save again. It won’t be saved twice.')
    if (reason === 'changed') await look(current(check!), file!, true)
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
      {file && !check && !busy && <button onClick={() => look({ sheet: null })}>Try again</button>}
    </section>
  )
  return { file, check, setCheck, busy, saved, result, look, save, chooser, trouble }
}
type Upload = Pick<ReturnType<typeof useFileUpload<Checked, unknown>>, 'busy' | 'chooser' | 'trouble' | 'result'> & { file: File | null }

/** The first screen, before a file has been read. */
export function ChooseFile({ upload: { file, busy, chooser, trouble }, title, children }: { upload: Upload; title: string; children: ReactNode }) {
  return (
    <>
      {trouble}
      <section className="panel">
        <FileSpreadsheet aria-hidden size={28} />
        <h2>{title}</h2>
        {children}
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

/** Which sheet and which row of headings. Changing either starts the matches again. */
export function FileLayout({ upload: { file, busy, chooser, result }, view, look }: { upload: Upload; view: FileView; look: (chosen: Chosen) => void }) {
  const { sheets, sheet, headingRow, firstRows } = view
  return (
    <section className="panel">
      <h2 tabIndex={-1} ref={result}>{file?.name}</h2>
      <p className="note">Check each match below. Change any that are wrong.</p>
      {sheets.length > 1 && (
        <label>
          Sheet
          <select value={sheet} disabled={!!busy} onChange={(event) => look({ sheet: Number(event.target.value) })}>
            {sheets.map((name, i) => <option key={i} value={i}>{name}</option>)}
          </select>
        </label>
      )}
      <label>
        Column headings
        <select
          value={headingRow ?? ''} disabled={!!busy}
          onChange={(event) => look({ sheet: sheets.length ? sheet : null, headingRow: event.target.value === '' ? null : Number(event.target.value) })}
        >
          <option value="">This file has no headings</option>
          {firstRows.map((row, i) => row && <option key={i} value={i}>Row {i + 1}: {row}</option>)}
        </select>
      </label>
      {chooser('Choose another file', false)}
    </section>
  )
}

export function ColumnMatches<F extends string>({ fields, needed, check, saving, hints, onChange }: {
  fields: Record<F, string>; needed: NoInfer<F>[]; check: Checked; saving: boolean
  /** Said under a detail that isn't matched. */
  hints: Partial<Record<F, string>>
  onChange: (columns: Partial<Record<F, number>>) => void
}) {
  const names = Object.keys(fields) as F[]
  const columns = check.columns as Partial<Record<F, number>>
  const set = (field: F, value: string) => {
    const next = { ...columns }
    delete next[field]
    if (value !== '') {
      // One column holds one thing, so choosing it here takes it from where it was.
      for (const other of names) if (next[other] === Number(value)) delete next[other]
      next[field] = Number(value)
    }
    onChange(next)
  }
  return (
    <section className="panel">
      <h2>Columns</h2>
      {check.remembered && <p className="note">Matched the same way as last time.</p>}
      {names.map((field) => {
        const at = columns[field]
        return (
          <label key={field}>
            {fields[field]}{needed.includes(field) && ' (needed)'}
            <select value={at ?? ''} disabled={saving} onChange={(event) => set(field, event.target.value)} aria-describedby={`${field}-examples`}>
              <option value="">Not in this file</option>
              {check.columnChoices.map(({ heading, examples }, i) => (
                <option key={i} value={i}>{heading || `Column ${i + 1}`}{!heading && examples[0] ? `: ${examples[0]}` : ''}</option>
              ))}
            </select>
            <span className="note" id={`${field}-examples`}>
              {at === undefined ? hints[field]
                : check.columnChoices[at]?.examples.length ? `Such as ${check.columnChoices[at].examples.join(' · ')}` : 'This column is empty.'}
            </span>
          </label>
        )
      })}
    </section>
  )
}
