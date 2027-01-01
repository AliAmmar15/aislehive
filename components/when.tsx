'use client'
import { useEffect, useState } from 'react'
import { ago } from '@/lib/deliveries'

/** A date in the person's own time zone, which only their device knows. */
export function When({ at }: { at: string }) {
  const [text, setText] = useState(() => ago(at))
  useEffect(() => setText(new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })), [at])
  return <time dateTime={at} suppressHydrationWarning>{text}</time>
}
