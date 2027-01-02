import { Badge } from './badges'

/** All that an admin or manager using a PIN may learn. It doesn't say what is waiting. */
export function ApprovalWaiting() {
  return (
    <section className="approval pine-card">
      <div className="stack-small">
        <Badge kind="approval" />
        <h2>Something needs your approval. Sign in with your own login to see it.</h2>
      </div>
    </section>
  )
}
