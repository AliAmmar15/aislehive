'use client'
import { ChevronLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'

/** Returns to the previous screen, or to the fallback when this one was opened directly. */
export function BackButton({ fallback }: { fallback: string }) {
  const router = useRouter()
  return (
    <button
      className="back"
      onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))}
    >
      <span><ChevronLeft aria-hidden size={22} /></span>
      Back
    </button>
  )
}
