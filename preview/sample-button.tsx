'use client'
import { type ReactNode, useState } from 'react'

/** Buttons for features that don't exist yet. They say so instead of pretending to work. */
export function SampleButtons({ buttons, children }: { buttons: { label: string; look?: string }[]; children?: ReactNode }) {
  const [pressed, setPressed] = useState<string | null>(null)
  return (
    <>
      <div className="actions">
        {buttons.map(({ label, look }) => (
          <button key={label} className={look} onClick={() => setPressed(label)}>{label}</button>
        ))}
        {children}
      </div>
      <p role="status" className="sample-note">{pressed && `“${pressed}” is a sample. It isn’t built yet.`}</p>
    </>
  )
}
