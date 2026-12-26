import { dollars } from '@/lib/money'
import { type Claim, claimSource, dayName, type Invoice } from './records'

/** A small drawing of an invoice. It carries no amounts, so anyone may see it. */
export function InvoiceThumb({ invoice }: { invoice: Invoice }) {
  return (
    <svg viewBox="0 0 160 104" preserveAspectRatio="xMidYMin slice" role="img" aria-label={`Sample invoice ${invoice.number} from ${invoice.vendor}`}>
      <rect width="160" height="104" fill="#dbe4df" />
      <rect x="24" y="10" width="112" height="110" rx="3" fill="#fff" />
      <text x="33" y="25" fontSize="8.5" fontWeight="700" fill="#0f2922">{invoice.vendor}</text>
      <text x="33" y="35" fontSize="6.5" fill="#4a5b55">Invoice {invoice.number}</text>
      <path d="M33 42H127" stroke="#0f2922" />
      {invoice.lines.map((line, i) => (
        <g key={line.item} fontSize="6.5" fill="#0f2922">
          <text x="33" y={52 + i * 11}>{line.item}</text>
          <text x="127" y={52 + i * 11} textAnchor="end">{line.quantity}</text>
          <path d={`M33 ${55 + i * 11}H127`} stroke="#dbe4df" />
        </g>
      ))}
    </svg>
  )
}

/** Drawn delivery: solid boxes arrived in good shape, dashed or crossed ones are the claim. */
export function DeliveryDrawing({ claim }: { claim: Claim }) {
  const { line } = claimSource(claim)
  const good = line.quantity - claim.quantity
  return (
    <svg
      viewBox="0 0 160 104" preserveAspectRatio="xMidYMid slice" role="img"
      aria-label={`Sample delivery drawing: ${line.quantity} billed, ${claim.quantity} ${claim.problem}`}
    >
      <rect width="160" height="104" fill="#dbe4df" />
      {Array.from({ length: line.quantity }, (_, i) => {
        const x = 16 + (i % 4) * 33
        const y = 9 + Math.floor(i / 4) * 24
        if (i < good) {
          return (
            <g key={i}>
              <rect x={x} y={y} width="29" height="18" rx="3" fill="#c98f4e" />
              <path d={`M${x} ${y + 6}h29`} stroke="#8f5f2b" />
            </g>
          )
        }
        return claim.problem === 'short'
          ? <rect key={i} x={x} y={y} width="29" height="18" rx="3" fill="none" stroke="#a5381b" strokeWidth="1.5" strokeDasharray="3 2" />
          : (
            <g key={i} stroke="#a5381b" strokeWidth="1.5">
              <rect x={x} y={y} width="29" height="18" rx="3" fill="#f3d9c6" />
              <path d={`M${x + 9} ${y + 4}l11 10m0-10l-11 10`} />
            </g>
          )
      })}
    </svg>
  )
}

export function InvoicePaper({ invoice, showCosts }: { invoice: Invoice; showCosts: boolean }) {
  const total = invoice.lines.reduce((sum, l) => sum + l.quantity * l.unitCostCents, 0)
  return (
    <article className="paper">
      <h2>{invoice.vendor}</h2>
      <p>Invoice {invoice.number} · Delivered {dayName(invoice.daysAgo)}</p>
      <table>
        <thead><tr><th>Item</th><th>Billed</th>{showCosts && <><th>Each</th><th>Total</th></>}</tr></thead>
        <tbody>
          {invoice.lines.map((l) => (
            <tr key={l.item}>
              <td>{l.item}</td><td>{l.quantity}</td>
              {showCosts && <><td>{dollars(l.unitCostCents)}</td><td>{dollars(l.quantity * l.unitCostCents)}</td></>}
            </tr>
          ))}
        </tbody>
        {showCosts && <tfoot><tr><td colSpan={3}>Total</td><td>{dollars(total)}</td></tr></tfoot>}
      </table>
      <p className="paper-mark">Made-up sample</p>
    </article>
  )
}
