import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

/** What the arrow opens. Leave it out unless a real record exists and this person may open it. */
export type ProofLink = { name: string } & ({ href: string } | { open: () => void })

/** A card with the lime proof arrow in its corner, or a normal corner when there is no proof to open. */
export function NotchedCard({ className, proof, children, ...rest }: {
  className: string; proof?: ProofLink | null; children: ReactNode; 'aria-label'?: string
}) {
  const icon = <ArrowUpRight aria-hidden size={22} strokeWidth={2} />
  return (
    <section className={`${className}${proof ? ' notched' : ''}`} {...rest}>
      {children}
      {proof && ('href' in proof
        ? <Link className="proof-arrow" href={proof.href} prefetch={false} aria-label={proof.name}>{icon}</Link>
        : <button type="button" className="proof-arrow" onClick={proof.open} aria-label={proof.name}>{icon}</button>)}
    </section>
  )
}
