import { Badge } from './badges'

/**
 * All that an admin or manager using a PIN may learn. It doesn't say what is waiting.
 * With their own login, the button opens it.
 */
export function ApprovalWaiting({ own = false }: { own?: boolean }) {
  return (
    <section className="approval pine-card">
      <div className="stack-small">
        <Badge kind="approval" />
        <h2>{own ? 'A claim needs your approval.' : 'Something needs your approval. Sign in with your own login to see it.'}</h2>
      </div>
      {own && <div className="actions"><a className="button mint" href="/invoices/credits">Open Credits</a></div>}
    </section>
  )
}
