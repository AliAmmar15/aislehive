'use client'
import { ArrowUp } from 'lucide-react'
import { useState } from 'react'

export function AskBox() {
  const [asked, setAsked] = useState(false)
  return (
    <form className="ask-box" onSubmit={(event) => { event.preventDefault(); setAsked(true) }}>
      <div>
        <input name="question" aria-label="Your question" placeholder="Ask about sales, stock, or invoices…" autoComplete="off" />
        <button aria-label="Send question"><ArrowUp aria-hidden size={22} /></button>
      </div>
      <p role="status" className="sample-note">{asked && 'This is a sample. Ask can’t answer questions yet.'}</p>
    </form>
  )
}
